// Fails the build check if a part of dist/ is over its budget, a model file that does not belong there ended up in
// dist/, the offline rules for the AI models are missing, or a secret / .env file is tracked by git.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execSync } from 'node:child_process';
import { CACHE_HOSTS, startsWith } from '../src/ai/shared/cdn.js';

const DIST = new URL('../dist', import.meta.url).pathname;
const MB = 1024 * 1024;
// Firebase Hosting (free) sends 360 MB a day. Only the app itself loads for everyone; the rest loads when it is needed.
const PARTS = [
  { name: 'Website pictures and film (load while scrolling)', folder: 'site', limit: 2.5 * MB },
  { name: 'Hairstyles (one at a time)', folder: 'hair', limit: 1.2 * MB },
  { name: 'Own networks for nails and hair (once per device)', folder: 'models', limit: 0.8 * MB },
  { name: 'App', folder: '', limit: 2 * MB },
];
const OWN_MODELS = new Set(['models/nailnet-v3.tflite', 'models/hairnet-v1.tflite']); // small and ours; every other model comes from a pinned CDN
const MODEL_EXT = new Set(['.tflite', '.task', '.onnx', '.wasm', '.bin', '.safetensors', '.pb', '.h5']);
const COMPRESSED = new Set(['.woff2', '.woff', '.png', '.jpg', '.jpeg', '.webp', '.mp4']);

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let failed = false;
if (!existsSync(DIST)) {
  console.error('dist/ not found: run npm run build first');
  process.exit(1);
}
const rows = walk(DIST).map((f) => {
  const name = relative(DIST, f).split(sep).join('/');
  const ext = extname(f).toLowerCase();
  if (MODEL_EXT.has(ext) && !OWN_MODELS.has(name)) {
    console.error(`MODEL FILE IN dist/: ${name}`);
    failed = true;
  }
  const raw = readFileSync(f);
  return { name, size: COMPRESSED.has(ext) ? raw.length : gzipSync(raw, { level: 9 }).length };
});
rows.sort((a, b) => b.size - a.size);
console.log('Largest files (gzipped):');
for (const r of rows.slice(0, 8)) console.log(`  ${(r.size / 1024).toFixed(1).padStart(8)} KB  ${r.name}`);
const left = new Set(rows);
for (const part of PARTS) {
  const mine = [...left].filter((r) => !part.folder || r.name.startsWith(`${part.folder}/`));
  mine.forEach((r) => left.delete(r));
  const total = mine.reduce((s, r) => s + r.size, 0);
  const over = total > part.limit;
  console.log(`${over ? 'FAIL' : 'ok  '}  ${(total / MB).toFixed(2)} MB of ${(part.limit / MB).toFixed(2)} MB  ${part.name}, ${mine.length} files`);
  if (over) failed = true;
}

// offline: the service worker must hold the address of every model host, or nothing works without a signal
const worker = existsSync(join(DIST, 'sw.js')) ? readFileSync(join(DIST, 'sw.js'), 'utf8') : '';
const missing = CACHE_HOSTS.filter(({ prefix }) => !worker.includes(startsWith(prefix).source));
if (missing.length) {
  console.error(`FAIL: no offline rule in sw.js for ${missing.map((m) => m.prefix).join(', ')}`);
  failed = true;
} else console.log(`ok    offline rules for ${CACHE_HOSTS.length} model hosts`);

// secrets: no tracked .env (except .env.example), no obvious tokens in tracked files
try {
  const root = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
  const tracked = execSync('git ls-files', { encoding: 'utf8', cwd: root }).split('\n').filter(Boolean);
  const envFiles = tracked.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example'));
  if (envFiles.length) {
    console.error(`FAIL: tracked env files: ${envFiles.join(', ')}`);
    failed = true;
  }
  const patterns = [/AIza[0-9A-Za-z_-]{35}/, /CLOUDFLARE_API_TOKEN\s*=\s*\S+/, /CF_API_TOKEN\s*=\s*\S+/, /-----BEGIN (RSA )?PRIVATE KEY-----/];
  const own = /^(careandus|khusla|\.github)\//;
  let scanned = 0;
  for (const f of tracked.filter((x) => own.test(x) && !x.includes('node_modules') && /\.(js|mjs|cjs|jsx|json|toml|md|html|yml|yaml|env\.example)$/.test(x))) {
    if (!existsSync(join(root, f))) continue; // deleted, not committed yet
    scanned += 1;
    const text = readFileSync(join(root, f), 'utf8');
    for (const p of patterns) {
      if (p.test(text)) {
        console.error(`FAIL: possible secret in ${f} (${p})`);
        failed = true;
      }
    }
  }
  console.log(`Secret scan: ${scanned} files`);
} catch {
  console.log('Secret scan skipped (not a git checkout)');
}
process.exit(failed ? 1 : 0);
