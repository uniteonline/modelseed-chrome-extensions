import { installOAuthWorker } from './core/oauth-worker.js';

installOAuthWorker();

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false }).catch(() => {});
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.windowId) return;
  chrome.sidePanel
    ?.open?.({ windowId: tab.windowId })
    .then(() => chrome.runtime.sendMessage({ type: 'REFRESH_TAB_ACCESS' }))
    .catch(() => {});
});
