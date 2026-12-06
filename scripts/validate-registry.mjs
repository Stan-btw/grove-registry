#!/usr/bin/env node
/**
 * CI validator for Stan-btw/grove-registry/registry.json.
 * Supports `--verify-remote` to download every .grovepack and verify its SHA-256
 * checksum and size against registry.json.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const VALID_CATEGORIES = new Set([
  'essentials',
  'workspace',
  'creative',
  'media',
  'devops',
  'games',
  'utilities',
  'learning',
]);

export function validateRegistryJson(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object') {
    return ['registry.json must be a JSON object'];
  }
  if (raw.schema_version !== 1) {
    errors.push(`Unsupported registry schema_version: ${raw.schema_version}`);
  }
  if (!Array.isArray(raw.extensions)) {
    return ['registry.json "extensions" must be an array'];
  }

  const seen = new Set();
  for (const ext of raw.extensions) {
    if (!ext.id || !/^[a-z0-9-]+$/.test(ext.id)) {
      errors.push(`Invalid extension id: ${ext.id}`);
    } else if (seen.has(ext.id)) {
      errors.push(`Duplicate extension id: ${ext.id}`);
    } else {
      seen.add(ext.id);
    }
    if (!ext.name) errors.push(`${ext.id}: missing name`);
    if (!VALID_CATEGORIES.has(ext.category)) {
      errors.push(`${ext.id}: invalid category "${ext.category}"`);
    }
    if (!ext.latestVersion || !/^\d+\.\d+\.\d+/.test(ext.latestVersion)) {
      errors.push(`${ext.id}: invalid latestVersion "${ext.latestVersion}"`);
    }
    if (!ext.downloadUrl || !/^https:\/\//.test(ext.downloadUrl)) {
      errors.push(`${ext.id}: downloadUrl must be https://`);
    }
    if (!ext.sha256 || !/^[a-f0-9]{64}$/i.test(ext.sha256)) {
      errors.push(`${ext.id}: sha256 must be a 64-character hex string`);
    }
  }
  return errors;
}

async function verifyRemoteArtifacts(raw) {
  const errors = [];
  for (const ext of raw.extensions) {
    const resp = await fetch(ext.downloadUrl, { redirect: 'follow' });
    if (!resp.ok) {
      errors.push(`${ext.id}: downloadUrl returned HTTP ${resp.status} (${ext.downloadUrl})`);
      continue;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    const actualSha = createHash('sha256').update(buf).digest('hex');
    if (actualSha !== ext.sha256.toLowerCase()) {
      errors.push(
        `${ext.id}: SHA-256 mismatch (registry=${ext.sha256}, downloaded=${actualSha})`
      );
    }
    if (ext.sizeBytes > 0 && buf.length !== ext.sizeBytes) {
      errors.push(`${ext.id}: sizeBytes mismatch (registry=${ext.sizeBytes}, actual=${buf.length})`);
    }
  }
  return errors;
}

const isCli =
  process.argv[1] && path.resolve(process.argv[1]).endsWith('validate-registry.mjs');

if (isCli) {
  const args = process.argv.slice(2);
  const verifyRemote = args.includes('--verify-remote');
  const fileArg = args.find((a) => !a.startsWith('--')) || 'registry.json';
  const target = path.resolve(fileArg);
  const data = JSON.parse(readFileSync(target, 'utf8'));

  const errors = validateRegistryJson(data);
  if (verifyRemote && errors.length === 0) {
    errors.push(...(await verifyRemoteArtifacts(data)));
  }

  if (errors.length > 0) {
    console.error('Registry validation failed:\n' + errors.map((e) => `  - ${e}`).join('\n'));
    process.exit(1);
  }
  console.log(
    `OK: ${data.extensions.length} extension(s) validated${verifyRemote ? ' (+ remote SHA-256 verified)' : ''}`
  );
}
