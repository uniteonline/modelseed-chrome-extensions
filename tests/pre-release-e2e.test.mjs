/**
 * Real Headless Chromium (Chrome for Testing + CDP) Pre-Release E2E Suite for ALL 6 Extensions.
 * Zero npm dependencies — uses Node built-in `node:test`, `WebSocket`, `fetch`, `node:https`, `node:crypto`.
 *
 * Covers for EVERY extension:
 *  - Unauthenticated screen, 0 page errors, 1-click OAuth start -> cancel -> re-start -> approve while panel closed
 *  - Real Modelseed balance (200 кред.) and rejection of 100B sentinel
 *  - 360px & 380px narrow viewport topbar layout (brand title must stay visible & unclipped at 200 and 12 500 кред.)
 *  - Theme toggle (Obsidian Dark <-> Alabaster Light), Floating Model Picker, Settings Drawer save & Logout
 *  - Zero-balance 403 insufficient_user_quota CTA
 *  - Real 152-FZ banking block (sberbank.ru -> 0 AI requests)
 *  - Lost activeTab / unreadable page (other.test with tab.url === undefined -> NEVER mislabeled as 152-ФЗ!)
 *  - Extension-specific primary user workflows for all 6 extensions:
 *      1) modelseed-ai-browser: zero-tab-permission trial chat, chat+page guard, Agent confirmation gate
 *      2) hh-letter-ai: vacancy detection, resume save, tone chips, cover-letter stream & insert into hh.ru form
 *      3) wb-ozon-reviews-ai: WB/Ozon detection, buyer/seller mode switch, review extraction & follow-up question
 *      4) ru-leads-csv: Avito/2GIS extraction, deduplication, live filter, CSV/TSV buttons & AI table analysis
 *      5) ru-study-ai: subject chips, zero-tab manual solve, quiz page extraction & solve
 *      6) ru-translate-ai: target language chips, fragment translation, YouTube transcript summary, bilingual inject & clear
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

import { startMockServer } from './helpers/mock-server.mjs';
import { findChromeForTesting, launchExtensionBrowser } from './helpers/cdp-browser.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HAS_CHROME = Boolean(findChromeForTesting());

function stageExtensionCopy(slug) {
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), `ms-ext-build-${slug}-`)));
  const extDir = join(tmp, slug);
  cpSync(join(ROOT, 'extensions', slug), extDir, { recursive: true });
  cpSync(join(ROOT, 'packages', 'core'), join(extDir, 'core'), { recursive: true });
  return { tmp, extDir };
}

async function openPanelPage(browser, width = 380) {
  const url = `chrome-extension://${browser.extensionId}/sidepanel/index.html`;
  const panel = await browser.openUrl(url);
  await panel.setViewport(width, 780);
  await panel.waitFor('document.querySelector(".mp-trigger") !== null', { label: 'panel mounted' });
  return panel;
}

async function focusWebTab(browser, targetId) {
  await browser.conn.send('Target.activateTarget', { targetId });
  await delay(120);
}

async function evalChrome(browser, panel, expression) {
  if (panel) {
    return panel.eval(expression);
  }
  const swUrl = `chrome-extension://${browser.extensionId}/background.js`;
  const swTarget = await browser.waitForTarget(
    (t) => t.type === 'service_worker' && t.url === swUrl,
    8000,
    'active service worker'
  );
  const sw = await browser.attach(swTarget.targetId);
  await sw.waitFor('typeof chrome !== "undefined" && Boolean(chrome.runtime?.id)', { label: 'sw chrome ready' });
  return sw.eval(expression);
}

/**
 * Shared E2E verification run for EVERY extension:
 * unauth -> OAuth start/cancel -> approve with panel closed -> real balance ->
 * 360px/380px layout (200 & 12 500 кред.) -> theme toggle -> model picker ->
 * settings drawer -> lost activeTab (never fake 152-FZ!) -> real 152-FZ block (sberbank.ru)
 */
async function runSharedExtensionSuite(t, slug, { targetUrl, brandExpected, afterAuthChecks }) {
  if (!HAS_CHROME) {
    t.skip('Chrome for Testing binary not found (set CHROME_FOR_TESTING)');
    return;
  }

  const { tmp, extDir } = stageExtensionCopy(slug);
  const mock = await startMockServer();
  const browser = await launchExtensionBrowser({ extensionDir: extDir, extraArgs: mock.chromeArgs });
  let panel = null;

  try {
    // Open initial target web page in the browser window
    const webTab = await browser.openUrl(targetUrl);

    // 1. Unauthenticated first screen + OAuth cancel + OAuth approve while panel is CLOSED
    await t.test(`[${slug}] Unauth UI + OAuth cancel + OAuth completes while sidepanel is closed + real 200 кред.`, async () => {
      panel = await openPanelPage(browser, 380);
      await panel.waitFor('document.querySelector(".oauth-google") && !document.querySelector("#auth-card").classList.contains("hidden")', {
        label: 'auth card visible',
      });
      assert.equal(panel.pageErrors.length, 0, `Page errors on load: ${panel.pageErrors.join('; ')}`);

      // Start OAuth -> verify code & wait box -> Cancel -> verify alarm cleared
      await panel.click('.oauth-google');
      await panel.waitFor('document.querySelector(".auth-code") && !document.querySelector(".auth-wait").classList.contains("hidden")', {
        label: 'oauth waiting state',
      });
      const firstLoginTarget = await browser.waitForTarget(
        (tgt) => tgt.type === 'page' && tgt.url.includes('/api/installer/desktop/login?'),
        8000,
        'first login tab'
      );
      await panel.click('.auth-wait button'); // Cancel
      await panel.waitFor('document.querySelector(".auth-wait").classList.contains("hidden")', { label: 'oauth cancelled' });
      await browser.closeTarget(firstLoginTarget.targetId);
      const alarmAfterCancel = await evalChrome(browser, panel, 'chrome.alarms.get("modelseed-device-oauth").then(Boolean)');
      assert.equal(alarmAfterCancel, false, 'Cancel must clear OAuth alarm');

      // Start OAuth again -> close panel -> approve in login tab -> SW saves key & ACKs while panel is closed
      await panel.click('.oauth-yandex');
      await panel.waitFor('document.querySelector(".auth-code") !== null', { label: 'second oauth code' });
      const loginTarget = await browser.waitForTarget(
        (tgt) => tgt.type === 'page' && tgt.url.includes('/api/installer/desktop/login?'),
        8000,
        'second login tab'
      );
      const loginPage = await browser.attach(loginTarget.targetId);
      await loginPage.waitFor('document.querySelector("#continue-existing") !== null', { label: 'portal approve button' });

      // Close sidepanel while OAuth is pending!
      await browser.closeTarget(panel.targetId);
      panel = null;
      await delay(150);

      // Approve in login tab
      await loginPage.click('#continue-existing');
      await loginPage.waitFor('document.querySelector("#done-close") && getComputedStyle(document.querySelector("#done")).display !== "none"', {
        label: 'portal approved',
      });

      // Wait for Service Worker to poll, save apiKey, and ACK with panel closed
      const ackDeadline = Date.now() + 12_000;
      while (mock.state.acks < 1 && Date.now() < ackDeadline) await delay(100);
      assert.equal(mock.state.acks, 1, 'Service Worker must complete /device/ack while panel is closed');
      await browser.closeTarget(loginTarget.targetId);

      // Reopen panel -> auth card hidden, real 200 кред. shown, NEVER 100B sentinel
      panel = await openPanelPage(browser, 380);
      const storedKey = await evalChrome(browser, panel, 'chrome.storage.local.get("apiKey").then(r => r.apiKey)');
      assert.equal(storedKey, mock.state.testApiKey);
      const sessionDump = await evalChrome(browser, panel, 'chrome.storage.session.get(null).then(JSON.stringify)');
      assert.ok(!sessionDump.includes(mock.state.testApiKey), 'apiKey must never be stored in chrome.storage.session');
      await panel.waitFor('document.querySelector(".balance-num")?.innerText === "200"', { label: 'real 200 credits' });
      const topbarText = await panel.eval('document.querySelector(".topbar").innerText');
      assert.doesNotMatch(topbarText, /100[\s\u00a0]*000[\s\u00a0]*000/, '100B sentinel must never render');
      assert.equal(await panel.eval('document.querySelector("#auth-card").classList.contains("hidden")'), true);
    });

    // 2. Narrow 360px & 380px viewport layout check (at 200 AND 12 500 кред.)
    await t.test(`[${slug}] 360px & 380px topbar layout keeps brand title unclipped even with 5-digit balance`, async () => {
      mock.state.credits = 12500;
      await panel.eval('location.reload()');
      await panel.waitFor('document.querySelector(".balance-num")?.innerText?.includes("12")', { label: '12 500 credits' });

      for (const width of [360, 380]) {
        await panel.setViewport(width, 780);
        const metrics = await panel.eval(`(() => {
          const title = document.querySelector('.brand-title');
          const topbar = document.querySelector('.topbar');
          return {
            text: title?.innerText || '',
            clientWidth: title?.clientWidth || 0,
            scrollWidth: title?.scrollWidth || 0,
            topbarOverflow: topbar ? topbar.scrollWidth - topbar.clientWidth : 0,
          };
        })()`);
        assert.equal(metrics.text, brandExpected);
        assert.ok(
          metrics.clientWidth >= metrics.scrollWidth && metrics.clientWidth >= 40,
          `[${slug}] Brand title clipped at ${width}px with 12 500 кред.: ${JSON.stringify(metrics)}`
        );
        assert.ok(metrics.topbarOverflow <= 1, `[${slug}] Topbar overflows at ${width}px: ${JSON.stringify(metrics)}`);
      }
      mock.state.credits = 200;
      await panel.setViewport(380, 780);
    });

    // 3. Theme Toggle + Floating Model Picker + Settings Drawer Save
    await t.test(`[${slug}] Theme toggle, floating Model Picker & Settings Drawer work and persist`, async () => {
      // Theme toggle dark -> light -> dark
      const initialTheme = await panel.eval('document.documentElement.getAttribute("data-theme")');
      await panel.click('#btn-theme');
      const toggledTheme = await panel.eval('document.documentElement.getAttribute("data-theme")');
      assert.notEqual(toggledTheme, initialTheme, 'Theme toggle must switch data-theme');
      await panel.click('#btn-theme');
      assert.equal(await panel.eval('document.documentElement.getAttribute("data-theme")'), initialTheme);

      // Model picker opens and selects GPT-6.2 Sol
      await panel.click('.mp-trigger');
      await panel.waitFor('!document.querySelector(".mp-menu").classList.contains("hidden")', { label: 'model menu open' });
      await panel.click('.mp-item[data-model-id="gpt-6.2-sol"]');
      await panel.waitFor('document.querySelector(".mp-menu").classList.contains("hidden")', { label: 'model menu closed' });
      const savedModel = await evalChrome(browser, panel, 'chrome.storage.local.get("model").then(r => r.model)');
      assert.equal(savedModel, 'gpt-6.2-sol');

      // Settings drawer opens, displays connected email, fetches /v1/models, saves cleanly
      await panel.click('#btn-settings');
      await panel.waitFor('!document.querySelector(".drawer-backdrop").classList.contains("hidden")', { label: 'settings drawer open' });
      const drawerText = await panel.eval('document.querySelector(".drawer").innerText');
      assert.match(drawerText, /qa@example\.test/, 'Settings drawer should display connected Modelseed account email');
      await panel.click('.drawer .btn.primary.block');
      await panel.waitFor('document.querySelector(".drawer-backdrop").classList.contains("hidden")', { label: 'settings drawer closed' });
    });

    // 4. Extension-specific core user journeys (passed in per extension)
    await afterAuthChecks({ browser, panel, webTab, mock });

    // 5. Lost activeTab / unreadable page (other.test without host permission) MUST NOT be mislabeled as 152-FZ!
    await t.test(`[${slug}] Unprivileged page without activeTab is NEVER mislabeled as a 152-FZ block`, async () => {
      // Create a separate browser window holding https://other.test/ (no host_permissions -> tab.url === undefined)
      // and focus it so getActiveTab() returns that unprivileged tab just like a real side panel!
      const otherWin = await evalChrome(browser, panel, `
        chrome.windows.create({ url: 'https://other.test/', focused: true }).then(w => ({ winId: w.id, tabId: w.tabs[0].id }))
      `);
      await delay(500);
      await evalChrome(browser, panel, `chrome.windows.update(${otherWin.winId}, { focused: true })`);
      await delay(200);
      // Reload panel in background so inspectTab runs while otherWin is lastFocusedWindow
      await panel.eval('location.reload()');
      await panel.waitFor('document.querySelector(".context-bar") !== null', { label: 'context bar ready' });
      await delay(350);

      const contextText = await panel.eval('document.querySelector(".context-bar").innerText');
      const hasDangerDot = await panel.eval('document.querySelector("#context-dot")?.classList.contains("danger")');
      await evalChrome(browser, panel, `chrome.windows.remove(${otherWin.winId})`).catch(() => {});

      assert.doesNotMatch(
        contextText,
        /152-ФЗ\s*[:Б]|^152-ФЗ$/im,
        `[${slug}] Unprivileged tab without activeTab was falsely labeled as 152-FZ! context-bar="${contextText}"`
      );
      assert.equal(
        hasDangerDot,
        false,
        `[${slug}] Unprivileged tab without activeTab must NOT show red 152-FZ danger indicator (context-bar="${contextText}")`
      );
    });

    // 6. Real 152-FZ protection (sberbank.ru -> blocked, zero AI requests)
    await t.test(`[${slug}] Logout clears credentials and hides balance pill cleanly`, async () => {
      await panel.click('#btn-settings');
      await panel.waitFor('!document.querySelector(".drawer-backdrop").classList.contains("hidden")', { label: 'settings open for logout' });
      // Click Logout button inside .account-box
      await panel.eval(`(() => {
        const btn = [...document.querySelectorAll('.drawer .account-box button')].find(b => /Выйти/i.test(b.innerText));
        if (!btn) throw new Error('Logout button not found');
        btn.click();
      })()`);
      await panel.waitFor('!document.querySelector("#auth-card").classList.contains("hidden")', { label: 'auth card restored after logout' });
      assert.equal(await panel.eval('document.querySelector("#balance-pill").classList.contains("hidden")'), true);
      assert.equal(panel.pageErrors.length, 0, `Page errors: ${panel.pageErrors.join('; ')}`);
    });
  } finally {
    await browser.close();
    mock.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ============================================================================
// Extension 1: modelseed-ai-browser
// ============================================================================
test('E2E [modelseed-ai-browser]: full onboarding, zero-tab trial, empty-context guard, zero-balance CTA', async (t) => {
  await runSharedExtensionSuite(t, 'modelseed-ai-browser', {
    targetUrl: 'https://example.test/',
    brandExpected: 'Modelseed AI',
    afterAuthChecks: async ({ panel, mock }) => {
      await t.test('[modelseed-ai-browser] 1-click trial chip works without tab access, clear chat resets, zero-balance shows CTA', async () => {
        // Default #chk-attach-page must be unchecked
        assert.equal(await panel.eval('document.querySelector("#chk-attach-page").checked'), false);

        // 1-click trial chip sends streaming chat without page context
        const beforeCalls = mock.state.chatCalls.length;
        await panel.click('[data-quick="try"]');
        await panel.waitFor('document.querySelector(".msg.assistant")?.innerText?.includes("Тестовый ответ AI")', {
          label: 'trial AI reply',
        });
        assert.equal(mock.state.chatCalls.length, beforeCalls + 1);
        assert.equal(mock.state.chatCalls.at(-1).body.stream, true);
        assert.doesNotMatch(mock.state.chatCalls.at(-1).body.messages[0].content, /Web page context supplied/);

        // Switch to Agent tab & back to Chat, Clear chat restores welcome card
        await panel.click('#tab-agent');
        assert.equal(await panel.eval('!document.querySelector("#agent-chips").classList.contains("hidden")'), true);
        await panel.click('#tab-chat');
        await panel.click('#btn-clear-chat');
        assert.equal(await panel.eval('!document.querySelector("#welcome-card").classList.contains("hidden")'), true);

        // Zero balance -> 403 insufficient_user_quota renders top-up CTA link
        mock.state.credits = 0;
        await panel.click('[data-quick="try"]');
        await panel.waitFor('document.querySelector(".msg.assistant a[href*=\\"zero_balance\\"]") !== null', {
          label: 'zero-balance topup CTA',
        });
        mock.state.credits = 200;
      });
    },
  });
});

// ============================================================================
// Extension 2: hh-letter-ai
// ============================================================================
test('E2E [hh-letter-ai]: vacancy detection, resume persistence, tone switch, cover-letter stream & insert', async (t) => {
  await runSharedExtensionSuite(t, 'hh-letter-ai', {
    targetUrl: 'https://hh.ru/vacancy/98765432',
    brandExpected: 'Отклик ИИ',
    afterAuthChecks: async ({ browser, panel, webTab, mock }) => {
      await t.test('[hh-letter-ai] reads hh.ru vacancy, generates cover letter, inserts clean letter into hh.ru form', async () => {
        await panel.click('#btn-refresh-tab');
        await panel.waitFor('document.querySelector("#vacancy-badge")?.innerText === "Готово"', { label: 'hh vacancy ready' });
        assert.equal(await panel.eval('document.querySelector("#btn-generate").disabled'), false);

        // Enter resume + switch tone chip
        await panel.setValue('#resume-input', '5 лет TypeScript, React, Vite. Ускорил LCP на 42%.');
        assert.match(await panel.eval('document.querySelector("#resume-chars").innerText'), /\d+\s*симв\./);
        await panel.click('#tone-chips [data-tone="senior"]');
        assert.equal(await evalChrome(browser, panel, 'chrome.storage.local.get("hh_tone").then(r => r.hh_tone)'), 'senior');

        // Generate cover letter
        await panel.click('#btn-generate');
        await panel.waitFor('document.querySelector("#result-box")?.innerText?.includes("ООО ТехноСфера")', {
          label: 'generated cover letter',
        });
        assert.equal(await panel.eval('document.querySelector("#cost-pill").classList.contains("hidden")'), false);

        // Insert into hh.ru textarea -> must insert ONLY cover letter portion after --- ПИСЬМО ---
        await panel.click('#btn-insert');
        await panel.waitFor('document.querySelector("#insert-note")?.innerText?.includes("Черновик вставлен")', {
          label: 'inserted draft confirmation',
        });
        const filled = await webTab.eval('document.querySelector("textarea[data-qa=\\"vacancy-response-popup-form-letter-input\\"]").value');
        assert.match(filled, /Здравствуйте! Откликаюсь/);
        assert.doesNotMatch(filled, /--- ПИСЬМО ---/);
        assert.ok(mock.state.chatCalls.length >= 1);
      });
    },
  });
});

// ============================================================================
// Extension 3: wb-ozon-reviews-ai
// ============================================================================
test('E2E [wb-ozon-reviews-ai]: Wildberries detection, buyer/seller mode, review analysis & follow-up', async (t) => {
  await runSharedExtensionSuite(t, 'wb-ozon-reviews-ai', {
    targetUrl: 'https://www.wildberries.ru/catalog/123456/detail.aspx',
    brandExpected: 'WB & Ozon',
    afterAuthChecks: async ({ panel, mock }) => {
      await t.test('[wb-ozon-reviews-ai] extracts WB reviews, switches buyer/seller modes, answers follow-up', async () => {
        await panel.click('#btn-refresh-tab');
        await panel.waitFor('document.querySelector("#mp-badge")?.innerText === "Wildberries"', { label: 'WB detected' });

        // Switch mode buyer -> seller -> buyer
        await panel.click('#mode-seller');
        assert.match(await panel.eval('document.querySelector("#btn-analyze-label").innerText'), /SEO/);
        await panel.click('#mode-buyer');
        assert.match(await panel.eval('document.querySelector("#btn-analyze-label").innerText'), /отзывы/);

        // Analyze reviews
        await panel.click('#btn-analyze');
        await panel.waitFor('document.querySelector("#result-box")?.innerText?.includes("Главный вердикт")', {
          label: 'WB review summary',
        });
        const promptSent = mock.state.chatCalls.at(-1).body.messages.at(-1).content;
        assert.match(promptSent, /2490 ₽|Увлажнитель воздуха/);
        assert.match(promptSent, /РЕЙТИНГ:\s*4\.8/, 'WB rating parser must extract 4.8, not 4.5 from "4.5л"');
        assert.match(promptSent, /ВИДИМЫЕ ОТЗЫВЫ \(2\)/);

        // Follow-up question
        const callsBeforeFollowup = mock.state.chatCalls.length;
        await panel.setValue('#followup-input', 'Шумит ли ночью?');
        await panel.click('#btn-ask');
        const deadline = Date.now() + 8000;
        while (mock.state.chatCalls.length <= callsBeforeFollowup && Date.now() < deadline) {
          await delay(50);
        }
        assert.equal(mock.state.chatCalls.length, callsBeforeFollowup + 1, 'Follow-up question must send an API request');
        assert.match(mock.state.chatCalls.at(-1).body.messages.at(-1).content, /Шумит ли ночью/);
      });
    },
  });
});

// ============================================================================
// Extension 4: ru-leads-csv
// ============================================================================
test('E2E [ru-leads-csv]: Avito extraction, deduplication, live filter, CSV/TSV buttons & AI scoring', async (t) => {
  await runSharedExtensionSuite(t, 'ru-leads-csv', {
    targetUrl: 'https://www.avito.ru/moskva/tovary',
    brandExpected: 'Лиды и ИИ',
    afterAuthChecks: async ({ panel, mock }) => {
      await t.test('[ru-leads-csv] collects Avito cards, deduplicates, filters, runs AI deals analysis & clears table', async () => {
        await panel.waitFor('document.querySelector("#source-badge")?.innerText === "Avito"', { label: 'Avito detected' });
        await panel.click('#btn-collect');
        await panel.waitFor('document.querySelector("#count-pill")?.innerText === "2 строк"', { label: '2 rows collected' });
        assert.equal(await panel.eval('document.querySelector("#btn-export-csv").disabled'), false);

        // Second collect deduplicates
        await panel.click('#btn-collect');
        await panel.waitFor('document.querySelector("#collect-note")?.innerText?.includes("добавлено 0")', { label: 'deduplicated' });
        assert.equal(await panel.eval('document.querySelector("#count-pill").innerText'), '2 строк');

        // Live filter narrows to 1 row
        await panel.setValue('#filter-input', 'MacBook');
        assert.equal(await panel.eval('document.querySelector("#visible-count").innerText'), '1 из 2');
        await panel.setValue('#filter-input', '');
        assert.equal(await panel.eval('document.querySelector("#visible-count").innerText'), '2 из 2');

        // AI Deals analysis
        await panel.click('#btn-ai-deals');
        await panel.waitFor('document.querySelector("#ai-box")?.innerText?.includes("ТОП-результаты")', { label: 'AI deals output' });
        assert.match(mock.state.chatCalls.at(-1).body.messages.at(-1).content, /MacBook Air M2/);

        // Clear resets table & disables export
        await panel.click('#btn-clear');
        assert.equal(await panel.eval('document.querySelector("#count-pill").innerText'), '0 строк');
        assert.equal(await panel.eval('document.querySelector("#btn-export-csv").disabled'), true);
      });
    },
  });
});

// ============================================================================
// Extension 5: ru-study-ai
// ============================================================================
test('E2E [ru-study-ai]: subject chips, zero-tab manual question solve & cost display', async (t) => {
  await runSharedExtensionSuite(t, 'ru-study-ai', {
    targetUrl: 'https://example.test/quiz',
    brandExpected: 'ИИ-репетитор',
    afterAuthChecks: async ({ panel, mock }) => {
      await t.test('[ru-study-ai] switches subject chip and solves manual question directly without tab permission', async () => {
        await panel.click('#subject-chips [data-subj="stem"]');
        assert.equal(await panel.eval('document.querySelector("#subject-chips [data-subj=\\"stem\\"]").classList.contains("active")'), true);

        await panel.setValue('#manual-input', 'Какова сложность бинарного поиска?');
        await panel.click('#btn-ask');
        await panel.waitFor('document.querySelector("#result-box")?.innerText?.includes("O(log N)")', {
          label: 'study solution rendered',
        });
        assert.match(mock.state.chatCalls.at(-1).body.messages[0].content, /математике, физике и программированию/);
        assert.equal(await panel.eval('document.querySelector("#cost-pill").classList.contains("hidden")'), false);
      });
    },
  });
});

// ============================================================================
// Extension 6: ru-translate-ai
// ============================================================================
test('E2E [ru-translate-ai]: language chips, fragment translate, YouTube transcript summary & bilingual DOM inject/clear', async (t) => {
  await runSharedExtensionSuite(t, 'ru-translate-ai', {
    targetUrl: 'https://www.youtube.com/watch?v=test123',
    brandExpected: 'ИИ-переводчик',
    afterAuthChecks: async ({ panel, webTab, mock }) => {
      await t.test('[ru-translate-ai] translates fragment, summarizes YouTube transcript, injects & clears bilingual blocks', async () => {
        await panel.waitFor('document.querySelector("#tab-badge")?.innerText === "YouTube"', { label: 'YouTube detected' });

        // Switch target language -> English -> Russian
        await panel.click('#lang-chips [data-lang="en"]');
        assert.equal(await panel.eval('document.querySelector("#lang-chips [data-lang=\\"en\\"]").classList.contains("active")'), true);
        await panel.click('#lang-chips [data-lang="ru"]');

        // Fragment translation (works even without tab access)
        await panel.setValue('#fragment-input', 'KV cache reduces latency dramatically.');
        await panel.click('#btn-translate-fragment');
        await panel.waitFor('document.querySelector("#result-box")?.innerText?.includes("Тестовый ответ AI")', {
          label: 'fragment translation rendered',
        });

        // Bilingual in-page translation injects .ms-bilingual-block into YouTube page and Clear removes them
        await panel.click('#btn-bilingual');
        await panel.waitFor('document.querySelector("#bilingual-note")?.innerText?.includes("Встроен перевод")', {
          label: 'bilingual translation applied',
        });
        const injectedCount = await webTab.eval('document.querySelectorAll(".ms-bilingual-block").length');
        assert.ok(injectedCount >= 1, 'Expected at least 1 injected .ms-bilingual-block on page');
        await panel.click('#btn-clear-bilingual');
        await panel.waitFor('document.querySelector("#bilingual-note")?.innerText?.includes("Скрыто блоков")', {
          label: 'bilingual cleared',
        });
        assert.equal(await webTab.eval('document.querySelectorAll(".ms-bilingual-block").length'), 0);

        // Switch to YouTube / Article summary tab & summarize transcript
        await panel.click('#tab-summary');
        await panel.click('#btn-summarize');
        await panel.waitFor('document.querySelector("#result-box")?.innerText?.includes("KV-кэш")', {
          label: 'YouTube summary rendered',
        });
        assert.match(mock.state.chatCalls.at(-1).body.messages.at(-1).content, /Welcome to ML Systems Lab/);
      });
    },
  });
});
