// Usage (from your React Native project root, the folder with package.json):
//   node fix-api-url-and-auth.cjs http://172.31.60.73:8000
//
// 1. Replaces the backend address EVERYWHERE in src/ (every file, every string
//    style) and updates API_BASE_URL in src/config/api.js. Safe to re-run with
//    a new address later, e.g. when your Wi-Fi changes.
// 2. Makes the subscription services (src/services) use API_BASE_URL.
// 3. AuthContext: closes the chat socket when the signed-in user changes.
// Originals are copied to .patch-backup/ first.

const fs = require('fs');
const path = require('path');

const url = process.argv[2];
const root = process.cwd();
const srcDir = path.join(root, 'src');
const apiFile = path.join(srcDir, 'config', 'api.js');

if (!fs.existsSync(srcDir)) {
  console.error('Run this from the project root (the folder that contains src/).');
  process.exit(1);
}
if (!url || !/^https?:\/\/[^\s'"/]+(:\d+)?$/.test(url.replace(/\/+$/, ''))) {
  console.error('Give the backend address WITHOUT any path, e.g.\n  node fix-api-url-and-auth.cjs http://172.31.60.73:8000');
  process.exit(1);
}
const newOrigin = url.replace(/\/+$/, '');

const backupRoot = path.join(root, '.patch-backup');
const read = (f) => {
  const raw = fs.readFileSync(f, 'utf8');
  return { raw, crlf: raw.includes('\r\n'), text: raw.replace(/\r\n/g, '\n') };
};
const save = (f, raw, text, crlf) => {
  const dest = path.join(backupRoot, path.relative(root, f));
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, raw);
  }
  fs.writeFileSync(f, crlf ? text.replace(/\n/g, '\r\n') : text);
};
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', '.patch-backup'].includes(e.name) ? [] : walk(p);
    return /\.(js|jsx|ts|tsx)$/.test(e.name) ? [p] : [];
  });
const rel = (f) => path.relative(root, f).split(path.sep).join('/');

// ---- which addresses count as "old"? the one in api.js + the usual dev ones
const oldOrigins = new Set(['http://10.0.2.2:8000', 'http://localhost:8000', 'http://127.0.0.1:8000']);
if (fs.existsSync(apiFile)) {
  const m =
    /const\s+API_BASE_URL\s*=\s*(['"`])(https?:\/\/[^'"`/\s]+(?::\d+)?)\/*\1/.exec(read(apiFile).text) ||
    /export const API_URL\s*=\s*(['"`])(https?:\/\/[^'"`/\s]+(?::\d+)?)\/*\1/.exec(read(apiFile).text);
  if (m) oldOrigins.add(m[2]);
} else {
  console.warn('src/config/api.js not found. Run install-frontend.sh first so the services have it.');
}
oldOrigins.delete(newOrigin);

const changed = [];

// ---- 1. replace the address in every file
for (const file of walk(srcDir)) {
  const { raw, crlf, text } = read(file);
  let next = text;
  let count = 0;
  for (const old of oldOrigins) {
    const parts = next.split(old);
    if (parts.length > 1) {
      count += parts.length - 1;
      next = parts.join(newOrigin);
    }
  }
  if (count) {
    save(file, raw, next, crlf);
    changed.push(`${rel(file)}  (${count} address${count > 1 ? 'es' : ''})`);
  }
}

// ---- 2. services: import the bare address from the user's api.js
for (const name of ['apiClient.js', 'socket.js']) {
  const f = path.join(srcDir, 'services', name);
  if (!fs.existsSync(f)) continue;
  const { raw, crlf, text } = read(f);
  const next = text.replace(
    /import \{ API_URL \} from '\.\.\/config\/api';/,
    "import { API_BASE_URL as API_URL } from '../config/api';"
  );
  if (next !== text) {
    save(f, raw, next, crlf);
    changed.push(`${rel(f)}  (uses API_BASE_URL from config/api)`);
  }
}

// ---- 3. AuthContext: drop the old user's socket whenever the user changes
const authFile = walk(srcDir).find((f) => /AuthContext\.js$/.test(f));
if (authFile) {
  const { raw, crlf, text } = read(authFile);
  if (!text.includes('disconnectSocket')) {
    const importRe = /import \{ auth, db \} from '\.\.\/config\/firebase';\n/;
    const hookRe = /onAuthStateChanged\(auth, \(firebaseUser\) => \{\n/;
    if (importRe.test(text) && hookRe.test(text)) {
      const next = text
        .replace(importRe, (m) => m + "import { disconnectSocket } from '../services/socket';\n")
        .replace(
          hookRe,
          (m) =>
            m +
            '      // A different user (or no user) is now signed in: close the old chat socket.\n' +
            '      disconnectSocket();\n'
        );
      save(authFile, raw, next, crlf);
      changed.push(`${rel(authFile)}  (socket closed on user change)`);
    } else {
      console.warn('AuthContext: expected lines not found, socket step skipped.');
    }
  }
}

console.log('\nBackend address is now: ' + newOrigin);
console.log('Changed:');
changed.forEach((c) => console.log('  - ' + c));
if (!changed.length) console.log('  (nothing, already up to date)');

// ---- anything still pointing at an emulator/localhost address in real code?
const left = [];
for (const file of walk(srcDir)) {
  read(file).text.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (/10\.0\.2\.2|127\.0\.0\.1|localhost:8000/.test(line) && !/^(\/\/|\||\*|\/\*)/.test(t)) {
      left.push(`${rel(file)}:${i + 1}  ${t}`);
    }
  });
}
if (left.length) {
  console.log('\nStill pointing at an emulator/localhost address:');
  left.forEach((l) => console.log('  ' + l));
}
console.log('\nBackups: .patch-backup/    Now press r in the Expo terminal.');
