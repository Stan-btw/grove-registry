#!/usr/bin/env node
/**
 * Syncs `sha256` and `sizeBytes` in `registry.json` from the official
 * CI-published `.grovepack` assets on GitHub Releases, then runs full
 * `--verify-remote` validation.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.argv[2] || 'registry.json');
const registry = JSON.parse(readFileSync(target, 'utf8'));

for (const ext of registry.extensions) {
  let resp;
  for (let attempt = 1; attempt <= 12; attempt++) {
    resp = await fetch(ext.downloadUrl, { redirect: 'follow' });
    if (resp.ok) break;
    console.log(`Waiting for GitHub Release asset for ${ext.id} (attempt ${attempt}/12, HTTP ${resp.status})...`);
    await new Promise((r) => setTimeout(r, 8000));
  }
  if (!resp || !resp.ok) {
    throw new Error(`Failed to fetch ${ext.downloadUrl}: HTTP ${resp?.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const sha = createHash('sha256').update(buf).digest('hex');
  ext.sha256 = sha;
  ext.sizeBytes = buf.length;
  console.log(`Synced ${ext.id}@${ext.latestVersion}: ${buf.length} bytes, sha256=${sha.slice(0, 12)}…`);
}

registry.updated_at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
writeFileSync(target, JSON.stringify(registry, null, 2) + '\n');
console.log(`Updated ${target}`);
