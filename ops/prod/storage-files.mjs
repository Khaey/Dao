#!/usr/bin/env node
// Copie des fichiers Storage (#848 T6) : la sauvegarde Supabase ne contient que la base, pas les fichiers.
//   storage-files.mjs export <dossier>   lit objects.json, télécharge et écrit manifest.json (SHA-256)
//   storage-files.mjs import <dossier>   renvoie chaque fichier après contrôle de son empreinte
// SUPABASE_URL et SUPABASE_SERVICE_KEY dans l'environnement. N'affiche ni nom ni contenu de fichier.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [mode, dir] = process.argv.slice(2);
const base = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
if (!['export', 'import'].includes(mode) || !dir || !base || !key) { console.error('STORAGE usage'); process.exit(2); }
const headers = { apikey: key, Authorization: `Bearer ${key}` };
const url = o => `${base}/storage/v1/object/${encodeURIComponent(o.bucket_id)}/${o.name.split('/').map(encodeURIComponent).join('/')}`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function retry(run) {
  for (let attempt = 1; ; attempt++) {
    try { return await run(); } catch (error) { if (attempt === 4) throw error; await new Promise(r => setTimeout(r, 500 * 2 ** attempt)); }
  }
}
async function pool(items, run) {
  const queue = items.entries();
  await Promise.all(Array.from({ length: 6 }, async () => { for (const [index, item] of queue) await run(item, index); }));
}
await mkdir(join(dir, 'files'), { recursive: true });
if (mode === 'export') {
  const objects = JSON.parse(await readFile(join(dir, 'objects.json'), 'utf8'));
  const manifest = new Array(objects.length);
  await pool(objects, async (o, i) => {
    const bytes = await retry(async () => {
      const response = await fetch(url(o), { headers, signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    });
    if (o.size != null && Number(o.size) !== bytes.length) throw Error(`taille inattendue pour l’objet ${o.id}`);
    await writeFile(join(dir, 'files', o.id), bytes, { mode: 0o600 });
    manifest[i] = { id: o.id, bucket_id: o.bucket_id, name: o.name, type: o.type ?? 'application/octet-stream', bytes: bytes.length, sha256: sha(bytes) };
  });
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
  console.log(`STORAGE_EXPORT files=${manifest.length} bytes=${manifest.reduce((n, m) => n + m.bytes, 0)}`);
} else {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  await pool(manifest, async m => {
    const bytes = await readFile(join(dir, 'files', m.id));
    if (sha(bytes) !== m.sha256) throw Error(`empreinte différente pour l’objet ${m.id}`);
    await retry(async () => {
      const response = await fetch(url(m), { method: 'POST', headers: { ...headers, 'content-type': m.type, 'x-upsert': 'true' }, body: bytes, signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      const back = await fetch(url(m), { headers, signal: AbortSignal.timeout(60000) });
      if (!back.ok || sha(Buffer.from(await back.arrayBuffer())) !== m.sha256) throw Error('relecture différente');
    });
  });
  console.log(`STORAGE_IMPORT files=${manifest.length} verified=${manifest.length}`);
}
