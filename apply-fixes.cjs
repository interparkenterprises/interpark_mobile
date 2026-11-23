// Usage (from your React Native project root):
//   node apply-fixes.cjs
// Patches src/screens/PropertiesList.js and src/screens/Register.js.
// Optional: node apply-fixes.cjs path/to/PropertiesList.js path/to/Register.js
// Backups go to .patch-backup/. A file is only written if EVERY edit in it matched.

const fs = require('fs');
const path = require('path');

const root = process.cwd();
const pick = (...cands) => cands.map((c) => path.resolve(root, c)).find((p) => fs.existsSync(p));

const listFile = process.argv[2]
  ? path.resolve(process.argv[2])
  : pick('src/screens/PropertiesList.js');
const registerFile = process.argv[3]
  ? path.resolve(process.argv[3])
  : pick('src/screens/Register.js');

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

// ------------------------------------------------------------ PropertiesList
const NEW_OPEN_CHAT = `const openChat = useCallback(
    async (property) => {
      if (chatBusyId) return; // ignore double taps

      const propertyId = getPropertyId(property);
      if (!propertyId) {
        Alert.alert('Chat unavailable', 'This listing does not have a valid ID.');
        return;
      }

      try {
        setChatBusyId(propertyId); // shows "Opening…" while access is checked

        // Clients without an active subscription are sent to the payment screen.
        // If they pay, execution continues here automatically.
        if (isClient && !(await ensureAccess())) return;

        const clientId = user?.id || (await AsyncStorage.getItem('userId'));
        const agentLandlordId = getAgentId(property);

        if (!agentLandlordId) {
          Alert.alert('Chat unavailable', 'This listing has no agent or landlord attached yet.');
          return;
        }
        if (String(clientId) === agentLandlordId) {
          Alert.alert('This is your listing', 'Open Messages to reply to people who enquire about it.');
          return;
        }

        const response = await axios.post(
          \`\${API_BASE_URL}/api/chat/create\`,
          { propertyId, agentLandlordId, clientId: String(clientId) },
          { headers: await authHeaders() }
        );

        const chatRoomId = response.data?.id;
        if (!chatRoomId) throw new Error('Chat room ID was not returned by the server.');

        navigateTo('chatRoom', {
          chatRoomId,
          clientId: String(clientId),
          agentLandlordId,
          propertyId,
          property,
        });
      } catch (err) {
        // 402: the axios interceptor already opened the paywall, so no alert.
        if (err?.response?.status === 402) return;
        console.error('Error creating or retrieving chat room:', err?.response?.data || err?.message || err);
        Alert.alert(
          'Could not open chat',
          err?.response?.data?.message || 'Check your connection and try again.'
        );
      } finally {
        setChatBusyId(null);
      }
    },
    [user, isClient, ensureAccess, navigateTo, chatBusyId]
  );`;

const okList = patchFile(listFile, 'PropertiesList', 'Clients without an active subscription are sent to the payment screen', [
  [
    'openChat useCallback block',
    /const openChat = useCallback\(\n[\s\S]*?\[user, navigateTo, chatBusyId\]\n\s*\);/,
    () => NEW_OPEN_CHAT,
  ],
]);

// ------------------------------------------------------------------ Register
const okRegister = patchFile(registerFile, 'Register', "from '../config/api'", [
  [
    "import after '../config/firebase'",
    /import \{ auth, db \} from '\.\.\/config\/firebase';\n/,
    (m) => m + "import { API_BASE_URL } from '../config/api';\n",
  ],
  [
    'hardcoded API_BASE_URL constant',
    /\/\/ Android emulator: 10\.0\.2\.2 = your computer\. Same value as AuthContext\.\nconst API_BASE_URL = 'http:\/\/10\.0\.2\.2:8000';\n\n?/,
    () => '',
  ],
]);

console.log(
  okList && okRegister
    ? '\nDone. Press r in the Expo terminal.'
    : '\nSome files were not patched. Send me the messages above.'
);
if (!(okList && okRegister)) process.exit(1);
