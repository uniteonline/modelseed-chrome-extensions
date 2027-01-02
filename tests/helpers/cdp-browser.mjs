/**
 * Zero-dependency headless Chrome for Testing + CDP driver using Node built-in WebSocket & fetch.
 * Loads real MV3 extensions in an isolated temp profile without disturbing the user's desktop windows.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function findChromeForTesting() {
  if (process.env.CHROME_FOR_TESTING && existsSync(process.env.CHROME_FOR_TESTING)) {
    return process.env.CHROME_FOR_TESTING;
  }
  const home = homedir();
  const cacheRoots = [
    join(home, '.cache', 'puppeteer', 'chrome'),
    join(home, 'AppData', 'Local', 'ms-playwright'),
    join(home, '.cache', 'ms-playwright'),
  ];
  for (const root of cacheRoots) {
    if (!existsSync(root)) continue;
    const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse();
    for (const d of dirs) {
      const candidates = [
        join(root, d, 'chrome-win64', 'chrome.exe'),
        join(root, d, 'chrome-win', 'chrome.exe'),
        join(root, d, 'chrome-linux64', 'chrome'),
        join(root, d, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        join(root, d, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      ];
      for (const c of candidates) {
        if (existsSync(c)) return c;
      }
    }
  }
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP WS open failed: ${e.message || e}`)), { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.eventListeners.get(msg.method) || [];
        for (const fn of list) fn(msg.params, msg.sessionId);
      }
    });
  }

  on(method, fn) {
    const list = this.eventListeners.get(method) || [];
    list.push(fn);
    this.eventListeners.set(method, list);
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 15000) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try { this.ws?.close(); } catch {}
    for (const { reject } of this.pending.values()) {
      reject(new Error('CDP connection closed'));
    }
    this.pending.clear();
  }
}

export class CdpSession {
  constructor(conn, sessionId, targetId) {
    this.conn = conn;
    this.sessionId = sessionId;
    this.targetId = targetId;
    this.pageErrors = [];
  }

  send(method, params = {}) {
    return this.conn.send(method, params, this.sessionId);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
      throw new Error(desc);
    }
    return res.result?.value;
  }

  async waitFor(jsPredicate, { timeoutMs = 8000, label = jsPredicate } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await this.eval(`Boolean(${jsPredicate})`).catch(() => false);
      if (val) return true;
      await delay(80);
    }
    const snippet = await this.eval('document.body?.innerText?.slice(0, 400) || ""').catch(() => '');
    throw new Error(`Timeout waiting for ${label}. Body snippet: ${snippet}`);
  }

  async setViewport(width, height = 780) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await delay(80);
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.waitFor('document.readyState === "complete"', { label: `load ${url}` });
  }

  async click(selector) {
    await this.waitFor(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el && !el.closest('.hidden') && getComputedStyle(el).display !== 'none'; })()`, {
      label: `visible ${selector}`,
    });
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({ block: 'center' });
      el.click();
    })()`);
  }

  async setValue(selector, value) {
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error('Missing element: ' + ${JSON.stringify(selector)});
      el.focus();
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }
}

export async function launchExtensionBrowser({ extensionDir, extraArgs = [] }) {
  const exe = findChromeForTesting();
  if (!exe) {
    throw new Error(
      'Chrome for Testing binary not found. Set CHROME_FOR_TESTING=/path/to/chrome.exe (or install Puppeteer chrome cache).'
    );
  }

  const resolvedExtDir = realpathSync.native(extensionDir);
  const port = await getFreePort();
  const profileDir = realpathSync.native(mkdtempSync(join(tmpdir(), 'ms-ext-e2e-')));
  const proc = spawn(
    exe,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1280,960',
      '--enable-unsafe-extension-debugging',
      `--disable-extensions-except=${resolvedExtDir}`,
      ...extraArgs,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  proc.unref();

  let conn = null;
  const cleanupOnError = () => {
    try { conn?.close(); } catch {}
    if (proc.pid) {
      if (process.platform === 'win32') {
        try { execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch {}
      } else {
        try { proc.kill('SIGKILL'); } catch {}
      }
    }
    try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  };

  try {
    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (r.ok) {
          const info = await r.json();
          wsUrl = info.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await delay(100);
    }
    if (!wsUrl) throw new Error('Failed to connect to headless Chrome CDP');

    conn = new CdpConnection(wsUrl);
    await conn.connect();
    await conn.send('Target.setDiscoverTargets', { discover: true });

    const sessionMap = new Map();
    conn.on('Runtime.exceptionThrown', (params, sid) => {
      const sess = sessionMap.get(sid);
      if (sess) {
        const desc = params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text || 'Uncaught exception';
        sess.pageErrors.push(desc);
      }
    });

    async function listTargets() {
      const { targetInfos } = await conn.send('Target.getTargets');
      return targetInfos || [];
    }

    async function waitForTarget(predicate, timeoutMs = 8000, label = 'target') {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const targets = await listTargets();
        const found = targets.find(predicate);
        if (found) return found;
        await delay(100);
      }
      throw new Error(`Timeout waiting for target: ${label}`);
    }

    async function attach(targetId) {
      const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true });
      const sess = new CdpSession(conn, sessionId, targetId);
      sessionMap.set(sessionId, sess);
      await sess.send('Runtime.enable').catch(() => {});
      await sess.send('Page.enable').catch(() => {});
      return sess;
    }

    async function openUrl(url) {
      const { targetId } = await conn.send('Target.createTarget', { url });
      const sess = await attach(targetId);
      await sess.waitFor('document.readyState === "complete"', { label: `open ${url}` });
      return sess;
    }

    async function closeTarget(targetId) {
      await conn.send('Target.closeTarget', { targetId }).catch(() => {});
    }

    // Load our MV3 unpacked extension via CDP Extensions.loadUnpacked (Chrome 137+ standard)
    const { id: extensionId } = await conn.send('Extensions.loadUnpacked', { path: resolvedExtDir });

    // Wait for THIS exact extension's Service Worker (avoiding built-in component extensions!)
    const swUrl = `chrome-extension://${extensionId}/background.js`;
    const swTarget = await waitForTarget(
      (t) => t.type === 'service_worker' && t.url === swUrl,
      10000,
      `extension service worker ${swUrl}`
    );
    const worker = await attach(swTarget.targetId);
    await worker.waitFor('typeof chrome !== "undefined" && Boolean(chrome.runtime?.id)', {
      timeoutMs: 8000,
      label: 'service worker chrome API ready',
    });

    return {
      extensionId,
      worker,
      conn,
      listTargets,
      waitForTarget,
      attach,
      openUrl,
      closeTarget,
      async close() {
        try { await conn.send('Browser.close', {}, undefined, 2500); } catch {}
        conn.close();
        if (proc.pid) {
          if (process.platform === 'win32') {
            try { execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch {}
          } else {
            try { proc.kill('SIGKILL'); } catch {}
          }
        }
        await delay(200);
        try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
      },
    };
  } catch (err) {
    cleanupOnError();
    throw err;
  }
}
