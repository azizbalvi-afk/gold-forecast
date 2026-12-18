// Encrypts a JSON file for the site with the key saved from the Claude app
// page (config/lock). The site asks for the password, derives the same key
// with PBKDF2 and decrypts in the browser.
// Usage: node tools/encrypt.mjs <lock.json> <in.json> <out.enc.json>
// <lock.json> is the db_get output for config/lock (or the bare document).
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, randomBytes } from 'node:crypto';

const [lockPath, inPath, outPath] = process.argv.slice(2);
if (!lockPath || !inPath || !outPath) {
  console.error('usage: node tools/encrypt.mjs <lock.json> <in.json> <out.enc.json>');
  process.exit(2);
}
const raw = readFileSync(lockPath, 'utf8');
let lock = JSON.parse(raw.slice(raw.indexOf('{')));
if (lock.data) lock = lock.data;
const key = Buffer.from(lock.key || '', 'base64');
if (key.length !== 32 || !lock.salt || !lock.iter) {
  console.error('lock document is missing salt, iter or a 32-byte key');
  process.exit(1);
}
const plain = Buffer.from(JSON.stringify(JSON.parse(readFileSync(inPath, 'utf8'))), 'utf8');
const iv = randomBytes(12);
const c = createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
writeFileSync(outPath, JSON.stringify({
  v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: lock.iter, salt: lock.salt,
  iv: iv.toString('base64'), ct: ct.toString('base64'),
}));
console.log(`encrypted ${inPath} -> ${outPath} (${ct.length} bytes)`);
