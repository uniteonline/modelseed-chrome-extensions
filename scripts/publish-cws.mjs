#!/usr/bin/env node
/**
 * Chrome Web Store API v2 publisher (Service Account RS256 JWT, zero external deps).
 *
 * Credentials & mapping are read STRICTLY from local user config (never stored in Git):
 *   - Service Account JSON key: process.env.CWS_SA_KEY_PATH || ~/.config/modelseed/cws-sa.json
 *   - Publisher/Items mapping : process.env.CWS_CONFIG_PATH || ~/.config/modelseed/cws-config.json
 *     Example cws-config.json:
 *     {
 *       "publisherId": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
 *       "items": {
 *         "modelseed-ai-browser": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
 *         "hh-letter-ai": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
 *       }
 *     }
 *
 * Usage:
 *   node scripts/publish-cws.mjs auth-check
 *   node scripts/publish-cws.mjs init-config --publisher <PUBLISHER_ID> --item <slug>=<ITEM_ID> [--item ...]
 *   node scripts/publish-cws.mjs status [--all | <slug>]
 *   node scripts/publish-cws.mjs upload [--all | <slug>] [--zip <path>]
 *   node scripts/publish-cws.mjs publish [--all | <slug>]
 *   node scripts/publish-cws.mjs release [--all | <slug>]
 *   node scripts/publish-cws.mjs cancel <slug>
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_SA_KEY_PATH = path.join(os.homedir(), '.config', 'modelseed', 'cws-sa.json');
const DEFAULT_CONFIG_PATH = path.join(os.homedir(), '.config', 'modelseed', 'cws-config.json');
const CWS_SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API_BASE = 'https://chromewebstore.googleapis.com/v2';
const UPLOAD_BASE = 'https://chromewebstore.googleapis.com/upload/v2';

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function getSaKeyPath() {
  return process.env.CWS_SA_KEY_PATH || DEFAULT_SA_KEY_PATH;
}

function getConfigPath() {
  return process.env.CWS_CONFIG_PATH || DEFAULT_CONFIG_PATH;
}

function loadServiceAccount() {
  const keyPath = getSaKeyPath();
  if (!fs.existsSync(keyPath)) {
    throw new Error(`Service Account key not found at: ${keyPath}`);
  }
  const sa = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  if (!sa.client_email || !sa.private_key) {
    throw new Error(`Invalid Service Account JSON at ${keyPath} (missing client_email or private_key).`);
  }
  return sa;
}

function loadConfig() {
  const cfgPath = getConfigPath();
  if (!fs.existsSync(cfgPath)) {
    return { publisherId: '', items: {} };
  }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function saveConfig(cfg) {
  const cfgPath = getConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return cfgPath;
}

function getPackageVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return pkg.version;
}

export async function getAccessToken(sa = loadServiceAccount()) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: sa.private_key_id || undefined }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: CWS_SCOPE,
    aud: sa.token_uri || TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = b64url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(sa.token_uri || TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (${resp.status}): ${JSON.stringify(data)}`);
  }
  return {
    accessToken: data.access_token,
    tokenType: data.token_type || 'Bearer',
    expiresIn: data.expires_in || 3600,
    clientEmail: sa.client_email,
    projectId: sa.project_id || '',
  };
}

async function apiRequest(url, { method = 'GET', token, headers = {}, body } = {}) {
  const resp = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'x-goog-api-version': '2',
      ...headers,
    },
    body,
  });
  const raw = await resp.text();
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch {
    json = { raw };
  }
  return { ok: resp.ok, status: resp.status, data: json };
}

function resolveTargets(args, cfg) {
  const publisherId = args.publisher || cfg.publisherId || process.env.CWS_PUBLISHER_ID || '';
  if (!publisherId) {
    throw new Error(
      `Missing publisherId. Run:\n  node scripts/publish-cws.mjs init-config --publisher <PUBLISHER_ID> --item <slug>=<ITEM_ID>`
    );
  }
  if (args.item) {
    const [slug, itemId] = args.item.includes('=') ? args.item.split('=') : ['custom', args.item];
    return { publisherId, targets: [{ slug, itemId }] };
  }
  const items = cfg.items || {};
  if (args.all || !args.slug) {
    const entries = Object.entries(items);
    if (entries.length === 0) {
      throw new Error(`No items configured in ${getConfigPath()}. Use init-config first.`);
    }
    return { publisherId, targets: entries.map(([slug, itemId]) => ({ slug, itemId })) };
  }
  const itemId = items[args.slug];
  if (!itemId) {
    throw new Error(`Unknown slug "${args.slug}". Configured items: ${Object.keys(items).join(', ') || '(none)'}`);
  }
  return { publisherId, targets: [{ slug: args.slug, itemId }] };
}

function parseCli(argv) {
  const cmd = argv[0] || 'help';
  const out = { cmd, all: false, slug: '', publisher: '', item: '', items: [], zip: '', version: '' };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') out.all = true;
    else if (a === '--publisher') out.publisher = argv[++i] || '';
    else if (a === '--item') {
      const v = argv[++i] || '';
      out.item = v;
      out.items.push(v);
    } else if (a === '--zip') out.zip = argv[++i] || '';
    else if (a === '--version') out.version = argv[++i] || '';
    else if (!a.startsWith('-') && !out.slug) out.slug = a;
  }
  return out;
}

async function fetchStatus(publisherId, itemId, token) {
  const url = `${API_BASE}/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:fetchStatus`;
  return apiRequest(url, { method: 'GET', token });
}

async function uploadPackage(publisherId, itemId, zipPath, token) {
  if (!fs.existsSync(zipPath)) {
    throw new Error(`ZIP package not found: ${zipPath}`);
  }
  const zipBytes = fs.readFileSync(zipPath);
  const url = `${UPLOAD_BASE}/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:upload`;
  return apiRequest(url, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/zip' },
    body: zipBytes,
  });
}

async function publishItem(publisherId, itemId, token) {
  const url = `${API_BASE}/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:publish`;
  return apiRequest(url, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

async function cancelSubmission(publisherId, itemId, token) {
  const url = `${API_BASE}/publishers/${encodeURIComponent(publisherId)}/items/${encodeURIComponent(itemId)}:cancelSubmission`;
  return apiRequest(url, {
    method: 'POST',
    token,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

async function main() {
  const args = parseCli(process.argv.slice(2));

  if (args.cmd === 'help' || args.cmd === '--help' || args.cmd === '-h') {
    console.log(
      [
        'Chrome Web Store API v2 Publisher (Service Account)',
        '  node scripts/publish-cws.mjs auth-check',
        '  node scripts/publish-cws.mjs init-config --publisher <ID> --item <slug>=<ITEM_ID> [--item ...]',
        '  node scripts/publish-cws.mjs status [--all | <slug>]',
        '  node scripts/publish-cws.mjs upload [--all | <slug>] [--zip <path>] [--version <ver>]',
        '  node scripts/publish-cws.mjs publish [--all | <slug>]',
        '  node scripts/publish-cws.mjs release [--all | <slug>] [--version <ver>]',
        '  node scripts/publish-cws.mjs cancel <slug>',
      ].join('\n')
    );
    return;
  }

  if (args.cmd === 'auth-check') {
    const res = await getAccessToken();
    console.log(JSON.stringify({
      ok: true,
      projectId: res.projectId,
      clientEmail: res.clientEmail,
      tokenType: res.tokenType,
      expiresIn: res.expiresIn,
      scope: CWS_SCOPE,
      keyPath: getSaKeyPath(),
      configPath: getConfigPath(),
      configExists: fs.existsSync(getConfigPath()),
    }, null, 2));
    return;
  }

  if (args.cmd === 'init-config') {
    const cfg = loadConfig();
    if (args.publisher) cfg.publisherId = args.publisher.trim();
    cfg.items = cfg.items || {};
    for (const pair of args.items) {
      const idx = pair.indexOf('=');
      if (idx <= 0) throw new Error(`Invalid --item "${pair}". Expected format: <slug>=<32-char-item-id>`);
      const slug = pair.slice(0, idx).trim();
      const id = pair.slice(idx + 1).trim();
      cfg.items[slug] = id;
    }
    const saved = saveConfig(cfg);
    console.log(JSON.stringify({ ok: true, saved, config: cfg }, null, 2));
    return;
  }

  const cfg = loadConfig();
  const { publisherId, targets } = resolveTargets(args, cfg);
  const { accessToken } = await getAccessToken();
  const version = args.version || getPackageVersion();

  let anyFailed = false;
  for (const { slug, itemId } of targets) {
    console.log(`\n=== [${args.cmd}] ${slug} (${itemId}) ===`);
    if (args.cmd === 'status') {
      const r = await fetchStatus(publisherId, itemId, accessToken);
      console.log(`HTTP ${r.status}:`, JSON.stringify(r.data, null, 2));
      if (!r.ok) anyFailed = true;
    } else if (args.cmd === 'upload') {
      const zipPath = args.zip ? path.resolve(args.zip) : path.join(ROOT, 'dist', 'store', `${slug}-v${version}-store.zip`);
      console.log(`Uploading: ${zipPath}`);
      const r = await uploadPackage(publisherId, itemId, zipPath, accessToken);
      console.log(`HTTP ${r.status}:`, JSON.stringify(r.data, null, 2));
      if (!r.ok || r.data?.uploadState === 'FAILED') anyFailed = true;
    } else if (args.cmd === 'publish') {
      const r = await publishItem(publisherId, itemId, accessToken);
      console.log(`HTTP ${r.status}:`, JSON.stringify(r.data, null, 2));
      if (!r.ok) {
        anyFailed = true;
        if (JSON.stringify(r.data).toLowerCase().includes('privacy')) {
          console.error('NOTE: New manifest permissions require filling Privacy practices once in Chrome Web Store Dashboard before publishing.');
        }
      }
    } else if (args.cmd === 'release') {
      const zipPath = args.zip ? path.resolve(args.zip) : path.join(ROOT, 'dist', 'store', `${slug}-v${version}-store.zip`);
      console.log(`1) Uploading: ${zipPath}`);
      const up = await uploadPackage(publisherId, itemId, zipPath, accessToken);
      console.log(`   Upload HTTP ${up.status}:`, JSON.stringify(up.data, null, 2));
      if (!up.ok || up.data?.uploadState === 'FAILED') {
        anyFailed = true;
        continue;
      }
      console.log(`2) Publishing...`);
      const pub = await publishItem(publisherId, itemId, accessToken);
      console.log(`   Publish HTTP ${pub.status}:`, JSON.stringify(pub.data, null, 2));
      if (!pub.ok) {
        anyFailed = true;
        if (JSON.stringify(pub.data).toLowerCase().includes('privacy')) {
          console.error('NOTE: Package uploaded as draft, but new manifest permissions require filling Privacy practices once in the CWS web dashboard before submitting.');
        }
      }
    } else if (args.cmd === 'cancel') {
      const r = await cancelSubmission(publisherId, itemId, accessToken);
      console.log(`HTTP ${r.status}:`, JSON.stringify(r.data, null, 2));
      if (!r.ok) anyFailed = true;
    } else {
      throw new Error(`Unknown command: ${args.cmd}`);
    }
  }

  if (anyFailed) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[publish-cws] ERROR:', err.message);
    process.exit(1);
  });
}
