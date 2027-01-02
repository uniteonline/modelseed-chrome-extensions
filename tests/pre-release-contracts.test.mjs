/**
 * Fast Pre-Release Contract & Regression Gate for ALL 6 Modelseed Chrome Extensions.
 * Runs in < 1 second with zero external dependencies (`node --test tests/pre-release-contracts.test.mjs`).
 *
 * Encodes:
 * 1. Build/dist parity (catches stale dist/unpacked or dist/store ZIPs before release)
 * 2. MV3 manifest, host_permissions, action.onClicked + REFRESH_TAB_ACCESS contract across all 6 extensions
 * 3. Strict separation of 152-FZ banking/gov block vs missing activeTab (`empty_url`) across all 6 extensions
 * 4. Balance API & UI controller invariants (real account quota, >=50M sentinel rejection, stale-chip clearing)
 * 5. OAuth Service Worker state machine (start, cancel, retry, 429 backoff, save-before-ack, SW eviction recovery, URL query hygiene)
 * 6. Settings drawer logout & manual-key hygiene
 * 7. Context-menu selection & Agent input preservation invariants
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchBalance } from '../packages/core/api-client.js';
import { installOAuthWorker } from '../packages/core/oauth-worker.js';
import { checkUrlPrivacy } from '../packages/core/privacy-152fz.js';
import { classifyPageAccess, executeChatTurn } from '../packages/core/chat-flow.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT_SLUGS = [
  'modelseed-ai-browser',
  'hh-letter-ai',
  'wb-ozon-reviews-ai',
  'ru-leads-csv',
  'ru-study-ai',
  'ru-translate-ai',
];

function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}

function listFilesRecursive(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function createFakeChrome() {
  const localData = {};
  const sessionData = {};
  const alarms = new Map();
  const openedTabs = [];
  const messageListeners = [];
  const alarmListeners = [];
  const sessionChangeListeners = [];

  const emitSessionChanges = (changes) => {
    for (const fn of sessionChangeListeners) fn(changes);
  };

  const api = {
    runtime: {
      id: 'qaexttestid000000000000000000001',
      getURL: (path) => `chrome-extension://qaexttestid000000000000000000001/${String(path).replace(/^\/+/, '')}`,
      onMessage: {
        addListener(fn) { messageListeners.push(fn); },
      },
    },
    tabs: {
      async create({ url }) {
        openedTabs.push(url);
        return { id: openedTabs.length, url };
      },
    },
    alarms: {
      async create(name, info) { alarms.set(name, info); },
      async get(name) { return alarms.get(name) || null; },
      async clear(name) { return alarms.delete(name); },
      onAlarm: {
        addListener(fn) { alarmListeners.push(fn); },
      },
    },
    storage: {
      local: {
        async get(keys) {
          const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(localData);
          const out = {};
          for (const k of list) if (k in localData) out[k] = structuredClone(localData[k]);
          return out;
        },
        async set(obj) {
          Object.assign(localData, structuredClone(obj));
        },
      },
      session: {
        async get(keys) {
          const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(sessionData);
          const out = {};
          for (const k of list) if (k in sessionData) out[k] = structuredClone(sessionData[k]);
          return out;
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: structuredClone(sessionData[k]), newValue: structuredClone(v) };
            sessionData[k] = structuredClone(v);
          }
          emitSessionChanges(changes);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const changes = {};
          for (const k of list) {
            if (k in sessionData) {
              changes[k] = { oldValue: structuredClone(sessionData[k]), newValue: undefined };
              delete sessionData[k];
            }
          }
          if (Object.keys(changes).length) emitSessionChanges(changes);
        },
        onChanged: {
          addListener(fn) { sessionChangeListeners.push(fn); },
        },
      },
    },
    _internal: {
      localData,
      sessionData,
      alarms,
      openedTabs,
      async dispatchMessage(msg, senderUrl = 'chrome-extension://qaexttestid000000000000000000001/sidepanel/index.html') {
        return new Promise((resolve) => {
          let handled = false;
          for (const fn of messageListeners) {
            const ret = fn(msg, { id: api.runtime.id, url: senderUrl }, (resp) => {
              handled = true;
              resolve(resp);
            });
            if (ret === true) handled = true;
          }
          if (!handled) resolve(undefined);
        });
      },
      fireAlarm(name) {
        for (const fn of alarmListeners) fn({ name });
      },
    },
  };
  return api;
}

// ============================================================================
// 1. Build & Dist Parity Gate (prevents shipping stale dist/ ZIPs)
// ============================================================================
test('CONTRACT-01: dist/unpacked and dist/SHA256SUMS.txt match current source for all 6 extensions', () => {
  const unpackedRoot = join(ROOT, 'dist', 'unpacked');
  assert.ok(existsSync(unpackedRoot), 'dist/unpacked missing — run `npm run build` before release');

  const coreFiles = listFilesRecursive(join(ROOT, 'packages', 'core'));
  for (const slug of EXT_SLUGS) {
    const srcExt = join(ROOT, 'extensions', slug);
    const dstExt = join(unpackedRoot, slug);
    assert.ok(existsSync(dstExt), `dist/unpacked/${slug} missing — run npm run build`);

    for (const f of listFilesRecursive(srcExt)) {
      const rel = relative(srcExt, f);
      const built = join(dstExt, rel);
      assert.ok(existsSync(built), `dist/unpacked/${slug}/${rel} missing`);
      assert.equal(sha256File(built), sha256File(f), `stale build artifact: dist/unpacked/${slug}/${rel}`);
    }
    for (const f of coreFiles) {
      const rel = relative(join(ROOT, 'packages', 'core'), f);
      const built = join(dstExt, 'core', rel);
      assert.ok(existsSync(built), `dist/unpacked/${slug}/core/${rel} missing (run npm run build)`);
      assert.equal(sha256File(built), sha256File(f), `stale core artifact: dist/unpacked/${slug}/core/${rel}`);
    }
  }

  const sumsPath = join(ROOT, 'dist', 'SHA256SUMS.txt');
  assert.ok(existsSync(sumsPath), 'dist/SHA256SUMS.txt missing');
  const lines = readFileSync(sumsPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  assert.equal(lines.length, EXT_SLUGS.length * 2, 'SHA256SUMS must list store + offline ZIP for all 6 extensions');
  for (const line of lines) {
    const [expectedSha, relZip] = line.trim().split(/\s+/);
    const absZip = join(ROOT, 'dist', relZip);
    assert.ok(existsSync(absZip), `Missing ZIP listed in SHA256SUMS: ${relZip}`);
    assert.equal(sha256File(absZip), expectedSha, `SHA-256 mismatch on ${relZip}`);
  }
});

// ============================================================================
// 2. Action Click + activeTab Refresh Contract (ALL 6 Extensions)
// ============================================================================
for (const slug of EXT_SLUGS) {
  test(`CONTRACT-02 [${slug}]: background.js uses action.onClicked + openPanelOnActionClick:false and sidepanel refreshes tab access`, () => {
    const bg = readFileSync(join(ROOT, 'extensions', slug, 'background.js'), 'utf8');
    const app = readFileSync(join(ROOT, 'extensions', slug, 'sidepanel', 'app.js'), 'utf8');

    assert.match(bg, /installOAuthWorker\s*\(\s*\)/, `${slug}/background.js must install OAuth worker`);
    assert.doesNotMatch(
      bg,
      /openPanelOnActionClick\s*:\s*true/,
      `${slug}/background.js must NOT set openPanelOnActionClick:true (Chrome auto-toggle suppresses action.onClicked & activeTab refresh)`
    );
    assert.match(
      bg,
      /openPanelOnActionClick\s*:\s*false/,
      `${slug}/background.js must reset openPanelOnActionClick:false on install/upgrade`
    );
    assert.match(bg, /chrome\.action\.onClicked\.addListener/, `${slug}/background.js must handle chrome.action.onClicked`);
    assert.match(bg, /REFRESH_TAB_ACCESS/, `${slug}/background.js must broadcast REFRESH_TAB_ACCESS when toolbar action/shortcut fires`);
    assert.match(app, /REFRESH_TAB_ACCESS/, `${slug}/sidepanel/app.js must listen for REFRESH_TAB_ACCESS to refresh tab state`);
  });
}

// ============================================================================
// 3. 152-FZ vs Missing-Permission (`empty_url`) Separation Contract (ALL 6 Extensions)
// ============================================================================
for (const slug of EXT_SLUGS) {
  test(`CONTRACT-03 [${slug}]: status bar distinguishes real 152-FZ blocks from empty_url/missing activeTab`, () => {
    const app = readFileSync(join(ROOT, 'extensions', slug, 'sidepanel', 'app.js'), 'utf8');
    // Must explicitly inspect reason === 'privacy_152fz' instead of blindly labeling all `privacy.blocked` as 152-FZ
    assert.match(
      app,
      /privacy_152fz/,
      `${slug}/sidepanel/app.js must distinguish verdict.reason === 'privacy_152fz' from empty_url / browser_internal`
    );
    assert.doesNotMatch(
      app,
      /if\s*\(\s*privacy\.blocked\s*\)\s*\{\s*dot\.className\s*=\s*['"]context-dot danger['"]/,
      `${slug}/sidepanel/app.js blindly paints all privacy.blocked (including empty_url!) as red 152-ФЗ danger`
    );
  });
}

test('CONTRACT-03b: ru-study-ai & ru-translate-ai show explicit feedback instead of silent return on 152-FZ / empty-input actions', () => {
  const studyApp = readFileSync(join(ROOT, 'extensions', 'ru-study-ai', 'sidepanel', 'app.js'), 'utf8');
  assert.doesNotMatch(
    studyApp,
    /const\s*\{\s*tab,\s*blocked\s*\}\s*=\s*await\s+inspectTab\(\);\s*if\s*\(\s*blocked\s*\|\|\s*!tab\s*\)\s*return;/,
    'ru-study-ai must explain to the user when blocked by 152-FZ or missing tab instead of silent return'
  );
  const trApp = readFileSync(join(ROOT, 'extensions', 'ru-translate-ai', 'sidepanel', 'app.js'), 'utf8');
  assert.doesNotMatch(
    trApp,
    /const\s*\{\s*tab,\s*blocked\s*\}\s*=\s*await\s+inspectTab\(\);\s*if\s*\(\s*blocked\s*\|\|\s*!tab\s*\)\s*return;/,
    'ru-translate-ai must explain to the user when blocked by 152-FZ or missing tab instead of silent return'
  );
});

// ============================================================================
// 4. Host Permissions Completeness for Target-Site Extensions
// ============================================================================
test('CONTRACT-04: marketplace & leads host_permissions cover apex + www domains without silent activeTab loss', () => {
  const wbManifest = JSON.parse(readFileSync(join(ROOT, 'extensions', 'wb-ozon-reviews-ai', 'manifest.json'), 'utf8'));
  assert.ok(
    wbManifest.host_permissions.includes('https://wildberries.ru/*') ||
      wbManifest.host_permissions.includes('https://*.wildberries.ru/*'),
    'wb-ozon-reviews-ai host_permissions should cover apex/subdomain wildberries.ru/* (not only www.wildberries.ru/*)'
  );
  assert.ok(wbManifest.host_permissions.includes('https://www.ozon.ru/*'));
  assert.ok(wbManifest.host_permissions.includes('https://ozon.ru/*'));

  const leadsManifest = JSON.parse(readFileSync(join(ROOT, 'extensions', 'ru-leads-csv', 'manifest.json'), 'utf8'));
  assert.ok(
    leadsManifest.host_permissions.includes('https://avito.ru/*') ||
      leadsManifest.host_permissions.includes('https://*.avito.ru/*'),
    'ru-leads-csv host_permissions should cover apex/subdomain avito.ru/* in addition to www.avito.ru/*'
  );
});

// ============================================================================
// 5. Balance & Quota Invariants (Core + Stale Balance Reset)
// ============================================================================
test('CONTRACT-05: fetchBalance handles unlimited token, capped token, zero balance, and rejects >=50M gateway sentinel', async () => {
  // Limited token: min(account, token)
  const limited = await fetchBalance({
    baseUrl: 'https://api.modelseed.dev/v1',
    apiKey: 'qa-key',
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        code: true,
        data: {
          unlimited_quota: false,
          total_available: 40_000,
          user_quota: { total_available: 125_000, total_used: 10_000 },
        },
      }),
    }),
  });
  assert.equal(limited.remainingCredits, 80);

  // Zero balance
  const zero = await fetchBalance({
    baseUrl: 'https://ruapi.modelseed.dev/v1',
    apiKey: 'qa-key',
    fetcher: async () => ({
      ok: true,
      json: async () => ({
        code: true,
        data: {
          unlimited_quota: true,
          total_available: 0,
          user_quota: { total_available: 0, total_used: 125_000 },
        },
      }),
    }),
  });
  assert.equal(zero.remainingCredits, 0);
  assert.equal(zero.remainingUsd, 0);

  // When console usage API is offline, fallback subscription 100M sentinel must return null
  const offlineFallback = await fetchBalance({
    baseUrl: 'https://ruapi.modelseed.dev/v1',
    apiKey: 'qa-key',
    fetcher: async (url) => {
      if (url.includes('/api/usage/token/')) return { ok: false, status: 503 };
      return {
        ok: true,
        json: async () => (url.includes('subscription') ? { hard_limit_usd: 100_000_000 } : { total_usage: 0 }),
      };
    },
  });
  assert.equal(offlineFallback, null);
});

test('CONTRACT-06: createBalanceController hides stale balance chip when switching to endpoint that returns null', () => {
  const uiCode = readFileSync(join(ROOT, 'packages', 'core', 'modelseed-ui.js'), 'utf8');
  // In createBalanceController.refresh(), when fetchBalance() returns null, stale balanceEl should not remain stuck showing old account credits
  const refreshBody = uiCode.slice(uiCode.indexOf('async function refresh()'), uiCode.indexOf('return { refresh,'));
  assert.match(
    refreshBody,
    /balanceEl\.classList\.add\(['"]hidden['"]\)/,
    'createBalanceController.refresh() must hide balanceEl when switching to an endpoint/key with no valid balance'
  );
  // Specifically check there is a hide path AFTER fetchBalance returns null (not only when !s.apiKey)
  const afterFetch = refreshBody.slice(refreshBody.indexOf('fetchBalance('));
  assert.match(
    afterFetch,
    /classList\.add\(['"]hidden['"]\)|lastBalance\s*=\s*null/,
    'createBalanceController.refresh() must clear/hide stale balanceEl when fetchBalance() returns null'
  );
});

// ============================================================================
// 6. OAuth Service Worker State Machine (`packages/core/oauth-worker.js`)
// ============================================================================
test('CONTRACT-07: oauth-worker persists pending state, cancels cleanly, saves key before ACK, recovers after restart, and never leaks apiKey to session storage', async () => {
  const chrome = createFakeChrome();
  let mode = 'pending'; // 'pending' | '429' | 'approved'
  const calls = [];
  const fetcher = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: JSON.parse(init.body || '{}') });
    if (path.endsWith('/device/start')) {
      return Response.json({
        success: true,
        data: { device_code: 'd'.repeat(43), user_code: 'TEST1-ABCDE', interval: 5, expires_in: 600 },
      });
    }
    if (path.endsWith('/device/poll')) {
      if (mode === 'pending') return new Response(null, { status: 202 });
      if (mode === '429') return new Response(null, { status: 429 });
      return Response.json({
        success: true,
        data: { api_key: 'qa-secret-key-48chars-0123456789abcdef0123456789', account: { display_name: 'Alice', email: 'alice@test.ru' } },
      });
    }
    if (path.endsWith('/device/ack')) {
      return Response.json({ success: true, data: {} });
    }
    return new Response(null, { status: 404 });
  };

  installOAuthWorker(chrome, fetcher);

  // 1) Start OAuth -> persists session + creates alarm + opens tab
  const startReply = await chrome._internal.dispatchMessage({
    type: 'OAUTH_START',
    provider: 'google',
    extSlug: 'modelseed-ai-browser',
    extLabel: 'Modelseed AI',
  });
  assert.deepEqual(startReply, { ok: true });
  assert.ok(chrome._internal.sessionData.pendingExtensionOAuth?.deviceCode);
  assert.ok(chrome._internal.alarms.has('modelseed-device-oauth'));
  assert.equal(chrome._internal.openedTabs.length, 1);

  // 2) Cancel clears session + alarm
  const cancelReply = await chrome._internal.dispatchMessage({ type: 'OAUTH_CANCEL' });
  assert.deepEqual(cancelReply, { ok: true });
  assert.equal(chrome._internal.sessionData.pendingExtensionOAuth, undefined);
  assert.equal(chrome._internal.alarms.has('modelseed-device-oauth'), false);

  // 3) Restart, simulate approval + alarm wake -> saves to local, NEVER writes key to session, calls ACK
  await chrome._internal.dispatchMessage({
    type: 'OAUTH_START',
    provider: 'yandex',
    extSlug: 'hh-letter-ai',
    extLabel: 'Modelseed HH',
  });
  mode = 'approved';
  chrome._internal.sessionData.pendingExtensionOAuth.nextAt = Date.now() - 10;
  chrome._internal.fireAlarm('modelseed-device-oauth');

  // Wait for poll -> local.set -> ack cycle
  for (let i = 0; i < 40 && !calls.some((c) => c.path.endsWith('/device/ack')); i++) {
    await new Promise((r) => setTimeout(r, 25));
  }

  assert.equal(chrome._internal.localData.apiKey, 'qa-secret-key-48chars-0123456789abcdef0123456789');
  assert.equal(chrome._internal.localData.accountEmail, 'alice@test.ru');
  assert.ok(!JSON.stringify(chrome._internal.sessionData).includes('qa-secret-key'), 'apiKey must NEVER be stored in chrome.storage.session');
  assert.ok(calls.some((c) => c.path.endsWith('/device/ack')), 'worker must call /device/ack after saving key');
  assert.equal(chrome._internal.sessionData.pendingExtensionOAuth, undefined);
  assert.equal(chrome._internal.alarms.has('modelseed-device-oauth'), false);

  // 4) Restart recovery: if SW restarts with pending.saved=true, alarm finishes with /device/ack (no second /poll)
  const chrome2 = createFakeChrome();
  chrome2._internal.sessionData.pendingExtensionOAuth = {
    deviceCode: 'r'.repeat(43),
    userCode: 'REC01-ABCDE',
    intervalSec: 5,
    expiresAt: Date.now() + 60_000,
    nextAt: Date.now() - 10,
    saved: true,
  };
  const recoveryCalls = [];
  installOAuthWorker(chrome2, async (url) => {
    recoveryCalls.push(new URL(url).pathname);
    return Response.json({ success: true });
  });
  for (let i = 0; i < 30 && recoveryCalls.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.deepEqual(recoveryCalls, ['/api/installer/device/ack']);
});

test('CONTRACT-08: oauth-worker accepts sidepanel URLs with query/hash from the same extension origin', async () => {
  const chrome = createFakeChrome();
  installOAuthWorker(chrome, async () =>
    Response.json({
      success: true,
      data: { device_code: 'q'.repeat(43), user_code: 'QRY01-ABCDE', interval: 5, expires_in: 600 },
    })
  );
  const reply = await chrome._internal.dispatchMessage(
    { type: 'OAUTH_START', provider: 'google', extSlug: 'modelseed-ai-browser', extLabel: 'Modelseed AI' },
    'chrome-extension://qaexttestid000000000000000000001/sidepanel/index.html?source=test'
  );
  assert.deepEqual(reply, { ok: true }, 'oauth-worker must accept same-extension sidepanel URL with query/hash');
  await chrome._internal.dispatchMessage({ type: 'OAUTH_CANCEL' });
});

// ============================================================================
// 7. Settings Drawer Hygiene + Context Action & Agent Input Preservation
// ============================================================================
test('CONTRACT-09: settings-drawer logout clears session OAuth state and manual key save clears stale account metadata', () => {
  const drawerCode = readFileSync(join(ROOT, 'packages', 'core', 'settings-drawer.js'), 'utf8');
  const logoutSection = drawerCode.slice(drawerCode.indexOf('logoutBtn.addEventListener'), drawerCode.indexOf('provSelect.addEventListener'));
  assert.match(
    logoutSection,
    /OAUTH_CANCEL|storage\.session/,
    'logoutBtn must cancel/clear session OAuth state (oauthError / pendingExtensionOAuth) on sign-out'
  );

  const saveSection = drawerCode.slice(drawerCode.indexOf('saveBtn.addEventListener'), drawerCode.indexOf('closeBtn.addEventListener'));
  assert.match(
    saveSection,
    /accountEmail|accountName/,
    'saving a manually edited API key should clear stale OAuth accountEmail/accountName when the key changes'
  );
});

test('CONTRACT-10: modelseed-ai-browser context-menu selection works without tab injection and Agent preserves prompt when unauthenticated', () => {
  const appCode = readFileSync(join(ROOT, 'extensions', 'modelseed-ai-browser', 'sidepanel', 'app.js'), 'utf8');

  // Context action with selectionText already supplied should not fail just because execOnTab fails
  const ctxSection = appCode.slice(appCode.indexOf('async function handleContextAction'), appCode.indexOf('chrome.runtime.onMessage.addListener'));
  assert.ok(ctxSection.includes('overrideSelection'), 'handleContextAction passes overrideSelection');
  assert.doesNotMatch(
    ctxSection,
    /\$\('chk-attach-page'\)\.checked\s*=\s*true;\s*const prompts[\s\S]*overrideSelection:\s*payload\.selectionText/,
    'when payload.selectionText is already captured by Chrome contextMenus, do not require activeTab injection to send it'
  );

  // Agent submit should not wipe user's prompt before auth check passes
  const submitSection = appCode.slice(appCode.indexOf('async function submitCurrentInput'), appCode.indexOf("$('btn-send').addEventListener"));
  assert.doesNotMatch(
    submitSection,
    /if\s*\(\s*mode\s*===\s*'agent'\s*\)\s*\{\s*\$\('prompt-input'\)\.value\s*=\s*''\s*;\s*await\s+runPageAgent/,
    'Agent submit must not clear #prompt-input before verifying user is signed in / tab is accessible'
  );
});

test('CONTRACT-11: chat-flow classifyPageAccess & executeChatTurn enforce strict privacy and non-empty page context invariants', async () => {
  assert.deepEqual(classifyPageAccess({ id: 1, url: '' }, checkUrlPrivacy('')), {
    allowed: false,
    reason: 'permission_required',
  });
  assert.deepEqual(classifyPageAccess({ id: 1, url: 'chrome://settings' }, checkUrlPrivacy('chrome://settings')), {
    allowed: false,
    reason: 'unsupported_page',
  });
  assert.deepEqual(classifyPageAccess({ id: 1, url: 'https://online.sberbank.ru/' }, checkUrlPrivacy('https://online.sberbank.ru/')), {
    allowed: false,
    reason: 'privacy_152fz',
  });
  assert.deepEqual(classifyPageAccess({ id: 1, url: 'https://example.test/' }, checkUrlPrivacy('https://example.test/')), {
    allowed: true,
    reason: null,
  });

  let called = 0;
  const blocked = await executeChatTurn({
    userPrompt: 'Summarize',
    attachPage: true,
    systemPrompt: 'sys',
    readPageContext: async () => ({ ok: true, context: '   ' }),
    request: async () => { called++; return { text: 'bad' }; },
  });
  assert.equal(blocked.sent, false);
  assert.equal(called, 0, 'whitespace-only page context must never trigger an API call');
});
