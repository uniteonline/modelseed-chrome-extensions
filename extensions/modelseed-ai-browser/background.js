import { installOAuthWorker } from './core/oauth-worker.js';

installOAuthWorker();

const MENU_ITEMS = [
  { id: 'ms-explain', key: 'ctxExplain', contexts: ['selection'] },
  { id: 'ms-translate', key: 'ctxTranslate', contexts: ['selection'] },
  { id: 'ms-rewrite', key: 'ctxRewrite', contexts: ['selection'] },
  { id: 'ms-summarize', key: 'ctxSummarize', contexts: ['page'] },
];

function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    for (const item of MENU_ITEMS) {
      chrome.contextMenus.create({
        id: item.id,
        title: chrome.i18n.getMessage(item.key) || item.id,
        contexts: item.contexts,
      });
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  // Reset the persisted auto-toggle preference on upgrade. Chrome's built-in
  // toggle can open a panel without granting the action's activeTab permission.
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  setupMenus();
});

chrome.action.onClicked.addListener((tab) => {
  // Call open synchronously in the user gesture. An already open panel also
  // needs to refresh its access indicator after the user invokes Alt+M.
  chrome.sidePanel.open({ windowId: tab.windowId })
    .then(() => chrome.runtime.sendMessage({ type: 'REFRESH_TAB_ACCESS' }))
    .catch(() => {});
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const pending = {
    action: info.menuItemId,
    selectionText: String(info.selectionText || '').slice(0, 6000),
    tabId: tab.id,
    createdAt: Date.now(),
  };
  await chrome.storage.session.set({ pendingContextAction: pending });
  try {
    await chrome.sidePanel.open({ tabId: tab.id });
  } catch {}
  chrome.runtime.sendMessage({ type: 'CONTEXT_ACTION', payload: pending }).catch(() => {});
});
