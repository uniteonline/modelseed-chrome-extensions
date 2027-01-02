import {
  createPendingExtensionOAuth, OAUTH_EXPIRED, PENDING_EXTENSION_OAUTH_KEY as PENDING,
  requestDeviceStatus, startExtensionOAuth,
} from './auth-flow.js';
import { PROVIDER_PRESETS } from './api-client.js';

const ALARM = 'modelseed-device-oauth';

// One owner per extension, even with panels open in several windows. The short
// timer is for responsiveness; the alarm recovers an evicted MV3 worker.
export function installOAuthWorker(api = chrome, fetcher = fetch) {
  const session = api.storage.session;
  let timer, inFlight;
  let queue = Promise.resolve();
  const enqueue = fn => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };
  const read = async () => (await session.get(PENDING))[PENDING];
  const schedule = pending => {
    clearTimeout(timer);
    timer = setTimeout(wake, Math.max(0, Math.min(pending.nextAt || 0, pending.expiresAt) - Date.now()));
  };

  async function stop(error = '') {
    clearTimeout(timer);
    inFlight = null;
    await session.remove(PENDING);
    await api.alarms.clear(ALARM);
    if (error) await session.set({ oauthError: error });
  }

  async function begin({ provider, extSlug, extLabel }) {
    const current = await read();
    if (current?.expiresAt > Date.now()) return;
    await session.remove(['oauthError', 'oauthConnected']);
    try {
      await startExtensionOAuth({
        provider, extSlug, extLabel, fetcher, signal: AbortSignal.timeout(15_000),
        openTab: url => api.tabs.create({url}),
        onStarted: async started => {
          const pending = createPendingExtensionOAuth(started, provider, extSlug);
          pending.nextAt = Date.now() + pending.intervalSec * 1000;
          await api.alarms.create(ALARM, { periodInMinutes: 1 });
          await session.set({ [PENDING]: pending });
          schedule(pending);
        },
      });
    } catch (err) {
      await stop(err.message || 'Не удалось начать вход.');
    }
  }

  async function applyResult(pending, result) {
    // Cancellation or a new login can race a delayed HTTP response.
    if (inFlight !== pending) return;
    inFlight = null;
    if (pending.expiresAt <= Date.now()) return stop(pending.saved ? '' : OAUTH_EXPIRED);
    if (result.retry) {
      if (result.slowDown) pending.intervalSec += 1;
      pending.nextAt = Date.now() + pending.intervalSec * 1000;
    } else if (pending.saved || result.error) {
      return stop(result.error);
    } else {
      const {apiKey, account} = result;
      const local = api.storage.local;
      const settings = await local.get(['apiKey','provider']);
      if (settings.provider === 'ollama' || (settings.apiKey && settings.apiKey !== apiKey)) return stop();
      await local.set({
        provider: 'modelseed-ru', baseUrl: PROVIDER_PRESETS['modelseed-ru'].baseUrl,
        apiKey, accountName: account?.display_name || account?.username || '', accountEmail: account?.email || '',
      });
      // Retry only ACK after a restart. Never put the key in session storage.
      pending.saved = true;
      pending.nextAt = Date.now();
    }
    await session.set({ [PENDING]: pending, ...(result.apiKey ? { oauthConnected: true } : {}) });
    schedule(pending);
  }

  async function tick() {
    if (inFlight) return;
    const pending = await read();
    if (!pending) return api.alarms.clear(ALARM);
    if (!pending.deviceCode || !(pending.expiresAt > Date.now())) return stop(pending.saved ? '' : OAUTH_EXPIRED);
    if (pending.nextAt > Date.now()) return schedule(pending);
    pending.nextAt = Date.now() + pending.intervalSec * 1000;
    await session.set({ [PENDING]: pending });
    inFlight = pending;
    // Leave the queue free for Cancel while the network is slow.
    requestDeviceStatus(pending, fetcher)
      .then(result => enqueue(() => applyResult(pending, result)))
      .catch(wake);
  }

  function wake() {
    return enqueue(tick).catch(() => {}); // The alarm will retry storage failures.
  }

  const expectedOrigin = new URL(api.runtime.getURL('sidepanel/index.html')).origin;
  const isSidepanelSender = (sender) => {
    if (sender?.id !== api.runtime.id || !sender?.url) return false;
    try {
      const u = new URL(sender.url);
      return u.origin === expectedOrigin && u.pathname === '/sidepanel/index.html';
    } catch {
      return false;
    }
  };

  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (!isSidepanelSender(sender)) return;
    if (!['OAUTH_START','OAUTH_CANCEL'].includes(message?.type)) return;
    enqueue(() => message.type === 'OAUTH_CANCEL' ? stop() : begin(message))
      .then(() => respond({ok:true}), () => respond({ok:false}));
    return true;
  });
  api.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) wake(); });
  void wake();
}
