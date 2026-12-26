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
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
  setupMenus();
});

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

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
