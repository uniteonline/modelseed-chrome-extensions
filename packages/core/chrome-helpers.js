/**
 * Shared Chrome storage & optional host permission helpers for all 4 extensions.
 */

export const DEFAULT_SETTINGS = Object.freeze({
  provider: 'modelseed-ru',
  baseUrl: 'https://ruapi.modelseed.dev/v1',
  apiKey: '',
  model: 'DeepSeek-V4.1-Flash-1214',
  accountName: '',
  accountEmail: '',
  theme: 'dark', // 'dark' | 'light'
  privacyMode: 'strict', // 'strict' | 'paranoid'
  extraBlockedDomains: '',
  agentAutoSafe: true,
});

export async function loadSettings(overrides = {}) {
  const defaults = { ...DEFAULT_SETTINGS, ...overrides };
  const stored = await chrome.storage.local.get(Object.keys(defaults));
  return { ...defaults, ...stored };
}

export async function saveSettings(partial) {
  await chrome.storage.local.set(partial);
}

export async function ensureHostPermission(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    if (
      parsed.hostname === 'ruapi.modelseed.dev' ||
      parsed.hostname === 'api.modelseed.dev' ||
      parsed.hostname === 'console.modelseed.dev'
    ) {
      return true;
    }
    const originPattern = `${parsed.protocol}//${parsed.host}/*`;
    const already = await chrome.permissions.contains({ origins: [originPattern] });
    if (already) return true;
    return await chrome.permissions.request({ origins: [originPattern] });
  } catch {
    return false;
  }
}

export async function getActiveTab() {
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const ownPrefix = typeof chrome !== 'undefined' && chrome.runtime?.id
    ? `chrome-extension://${chrome.runtime.id}/`
    : '';
  if (active && (!ownPrefix || !String(active.url || '').startsWith(ownPrefix))) {
    return active;
  }
  const activeAny = await chrome.tabs.query({ active: true });
  const other = activeAny.find(
    (t) => t.url && (!ownPrefix || !t.url.startsWith(ownPrefix)) && !t.url.startsWith('chrome-extension://')
  );
  if (other) return other;
  const sameWin = await chrome.tabs.query({ currentWindow: true });
  const sibling = sameWin.find(
    (t) => t.url && (!ownPrefix || !t.url.startsWith(ownPrefix)) && !t.url.startsWith('chrome-extension://')
  );
  return sibling || active || null;
}

export function triggerCsvDownload(csvText, filenameBase) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenameBase}-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
