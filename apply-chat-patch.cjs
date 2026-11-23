// Usage (from your React Native project root):
//   node apply-chat-patch.cjs
// Patches src/screens/ChatList.js and src/screens/ChatRoom.js (or ChatRooms.js).
// Optional: node apply-chat-patch.cjs path/to/ChatList.js path/to/ChatRoom.js
// Backups go to .patch-backup/. A file is only written if EVERY edit in it matched.

const fs = require('fs');
const path = require('path');

const root = process.cwd();
const pick = (...cands) => cands.map((c) => path.resolve(root, c)).find((p) => fs.existsSync(p));

const chatListFile = process.argv[2]
  ? path.resolve(process.argv[2])
  : pick('src/screens/ChatList.js');
const chatRoomFile = process.argv[3]
  ? path.resolve(process.argv[3])
  : pick('src/screens/ChatRoom.js', 'src/screens/ChatRooms.js');

const backupRoot = path.join(root, '.patch-backup');

function patchFile(file, label, doneMarker, edits) {
  if (!file || !fs.existsSync(file)) {
    console.log(`[${label}] not found, skipped.`);
    return false;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const crlf = raw.includes('\r\n');
  let src = raw.replace(/\r\n/g, '\n');

  if (src.includes(doneMarker)) {
    console.log(`[${label}] already patched.`);
    return true;
  }

  const failures = [];
  for (const [name, pattern, replacement] of edits) {
    if (!pattern.test(src)) {
      failures.push(name);
      continue;
    }
    src = src.replace(pattern, replacement);
  }

  if (failures.length) {
    console.error(`[${label}] NOT patched. Could not find:`);
    failures.forEach((f) => console.error('   - ' + f));
    return false;
  }

  const dest = path.join(backupRoot, path.relative(root, file));
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, raw);
  }
  fs.writeFileSync(file, crlf ? src.replace(/\n/g, '\r\n') : src);
  console.log(`[${label}] patched: ${path.relative(root, file)}`);
  return true;
}

const TOKEN_AUTH = (indent) =>
  `${indent}// Firebase ID token, re-read on every (re)connect so it never expires mid-session.\n` +
  `${indent}auth: async (cb) => cb({ token: await auth.currentUser?.getIdToken() }),\n`;

// ---------------------------------------------------------------- ChatList
const okList = patchFile(chatListFile, 'ChatList', "auth.currentUser?.getIdToken()", [
  [
    'import (after useAuth import)',
    /import \{ useAuth \} from '\.\.\/contexts\/AuthContext';\n/,
    (m) => m + "import { auth } from '../config/firebase';\n",
  ],
  [
    'io(API_BASE_URL, { transports ... })',
    /(const socket = io\(API_BASE_URL, \{\n)(\s*)(transports: \['websocket', 'polling'\],\n)/,
    (m, a, indent, c) => a + indent + c + TOKEN_AUTH(indent),
  ],
]);

// ---------------------------------------------------------------- ChatRoom
const NEW_MESSAGE_ERROR = `socket.on('message_error', (err) => {
      // Stop the "no echo" timers and flag everything still sending as failed.
      Object.values(sendTimersRef.current).forEach(clearTimeout);
      setMessages((prev) =>
        prev.map((m) => (m.pending ? { ...m, pending: false, failed: true } : m))
      );

      // Free access ended: open the subscription screen instead of a generic alert.
      if (err?.code === 'PAYMENT_REQUIRED') {
        emitPaywall(err);
        return;
      }
      Alert.alert('Message not sent', err?.error || 'Something went wrong. Tap the message to try again.');
    });`;

const okRoom = patchFile(chatRoomFile, 'ChatRoom', 'emitPaywall', [
  [
    'imports (after useAuth import)',
    /import \{ useAuth \} from '\.\.\/contexts\/AuthContext';\n/,
    (m) =>
      m +
      "import { auth } from '../config/firebase';\n" +
      "import { useSubscription } from '../contexts/SubscriptionContext';\n" +
      "import { emitPaywall } from '../services/paywallEvents';\n",
  ],
  [
    'const { user } = useAuth();',
    /const \{ user \} = useAuth\(\);\n/,
    (m) => m + '  const { ensureAccess } = useSubscription();\n',
  ],
  [
    'io(SOCKET_URL, { transports ... })',
    /(const socket = io\(SOCKET_URL, \{\n)(\s*)(transports: \['websocket', 'polling'\],\n)/,
    (m, a, indent, c) => a + indent + c + TOKEN_AUTH(indent),
  ],
  [
    "send_message emit (remove senderId, the server uses the token)",
    /(socketRef\.current\.emit\('send_message', \{\n\s*chatRoomId,\n)\s*senderId: currentUserId,\n/,
    (m, a) => a,
  ],
  [
    'message_error handler',
    /socket\.on\('message_error', \(\) => \{\n\s*Alert\.alert\('Message not sent', 'Something went wrong\. Tap the message to try again\.'\);\n\s*\}\);/,
    () => NEW_MESSAGE_ERROR,
  ],
  [
    'callContact head',
    /const callContact = useCallback\(\(\) => \{\n/,
    () =>
      'const callContact = useCallback(async () => {\n' +
      '    if (!isAgent && !(await ensureAccess())) return undefined;\n',
  ],
  [
    'callContact deps',
    /\}, \[otherPhone, openUrl\]\);/,
    () => '}, [otherPhone, openUrl, isAgent, ensureAccess]);',
  ],
  [
    'whatsappContact head',
    /const whatsappContact = useCallback\(\(\) => \{\n/,
    () =>
      'const whatsappContact = useCallback(async () => {\n' +
      '    if (!isAgent && !(await ensureAccess())) return undefined;\n',
  ],
  [
    'whatsappContact deps',
    /\}, \[otherPhone, property, openUrl\]\);/,
    () => '}, [otherPhone, property, openUrl, isAgent, ensureAccess]);',
  ],
]);

console.log(okList && okRoom ? '\nDone. Press r in the Expo terminal.' : '\nSome files were not patched. Send me the messages above.');
if (!(okList && okRoom)) process.exit(1);
