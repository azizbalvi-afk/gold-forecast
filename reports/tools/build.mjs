// Builds the encrypted data file for the weekly-reports app.
// Usage: node build.mjs <series-list.txt> <reports-list.txt> <lock.txt|-> <out.json>
// The two list files are db_list(as_file) outputs of the private page
// "قفل تقاريري" (collections series and reports): one JSON object per line,
// each with the document under "data". <lock.txt> is db_get(as_file) of
// config/lock, or '-'. With no lock the app is open and the file is plain
// JSON; with a lock it is AES-GCM encrypted (the app then asks for the password).
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, randomBytes } from 'node:crypto';

const [seriesPath, reportsPath, lockPath, outPath] = process.argv.slice(2);
if (!outPath) { console.error('usage: node build.mjs <series> <reports> <lock> <out>'); process.exit(2); }

function lines(p) {
  return readFileSync(p, 'utf8').split('\n').map(s => s.trim()).filter(Boolean).flatMap(s => {
    try { const o = JSON.parse(s); return [o.data && typeof o.data === 'object' ? o.data : o]; } catch { return []; }
  });
}
function readLock(p) {
  const raw = readFileSync(p, 'utf8');
  for (const s of [raw, ...raw.split('\n')]) {
    const i = s.indexOf('{'); if (i < 0) continue;
    try { let o = JSON.parse(s.slice(i)); if (o.data) o = o.data; if (o.key) return o; } catch {}
  }
  return null;
}

const series = lines(seriesPath).filter(s => s.id && s.name).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
const reports = lines(reportsPath).filter(r => r.id && r.series && Array.isArray(r.sections));
const known = new Set(series.map(s => s.id));
for (const r of reports) if (!known.has(r.series)) { series.push({ id: r.series, name: r.series, order: 99 }); known.add(r.series); }
reports.sort((a, b) => String(b.published || b.weekEnd).localeCompare(String(a.published || a.weekEnd)));

const bundle = { v: 1, updated: new Date().toISOString(), series, reports };
const lock = lockPath && lockPath !== '-' ? (() => { try { return readLock(lockPath); } catch { return null; } })() : null;
const key = lock && Buffer.from(lock.key || '', 'base64');
if (!lock || key.length !== 32 || !lock.salt || !lock.iter) {
  // No password set: the app is open, publish plain JSON.
  writeFileSync(outPath, JSON.stringify(bundle));
  console.log(`built ${reports.length} reports in ${series.length} series -> ${outPath} (open, no lock)`);
  process.exit(0);
}
const plain = Buffer.from(JSON.stringify(bundle), 'utf8');
const iv = randomBytes(12);
const c = createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
writeFileSync(outPath, JSON.stringify({ v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: lock.iter, salt: lock.salt, iv: iv.toString('base64'), ct: ct.toString('base64') }));
console.log(`built ${reports.length} reports in ${series.length} series -> ${outPath} (locked)`);
