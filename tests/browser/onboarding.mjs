// Native side panel E2E, based on GoogleChrome/chrome-extensions-samples/functional-samples/tutorial.puppeteer.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { fixtures, puppeteer } from './fixtures.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(process.env.QA_OUTPUT || join(root,'dist','qa-browser'));
const build = join(output, 'modelseed-ai-browser');
mkdirSync(output,{recursive:true});
cpSync(join(root,'extensions/modelseed-ai-browser'), build, {recursive:true});
cpSync(join(root,'packages/core'), join(build,'core'), {recursive:true});
const fixture = await fixtures();
const {state} = fixture;
let browser, panel, worker, ext;
const results = [];
const screenshot = (name, page = panel) => page.screenshot({path:join(output,name+'.png')});
const isPanel = t => t.url().endsWith('/sidepanel/index.html');
const visible = (selector, page = panel) => page.waitForSelector(selector,{visible:true,timeout:8500});
const wait = async (fn, label) => {
  for(let i=0;i<100;i++) {
    if(await fn()) return;
    await delay(100);
  }
  throw Error('Timeout: ' + label);
};
async function check(name, fn) {
  await fn();
  results.push(name);
  console.log('PASS', name);
}
async function openPanel(tab) {
  await ext.triggerAction(tab);
  panel = await (await browser.waitForTarget(isPanel,{timeout:6000})).asPage();
  panel.setDefaultTimeout(6500);
  panel.on('pageerror', e=>state.errors.push(e.message));
  await panel.waitForFunction(()=>innerWidth>0 && document.querySelector('.mp-trigger'));
  assert.equal(await worker.evaluate(async() =>
    (await chrome.runtime.getContexts({contextTypes:['SIDE_PANEL']})).length),1);
}
async function closePanel() {
  await worker.evaluate(async () => {
    const win = await chrome.windows.getLastFocused();
    await chrome.sidePanel.close({windowId:win.id});
  });
  await wait(()=>!browser.targets().some(isPanel),'closing native panel');
}
const text = (selector) => panel.$eval(selector,el=>el.innerText);
const click = async (selector) => { await panel.waitForSelector(selector,{visible:true}); await panel.$eval(selector,el=>{el.scrollIntoView({block:'center'});el.click();}); };
const clear = async (mode='chat') => {
  await click('#btn-clear-chat');
  await click('#tab-'+mode);
};
const pending = () => worker.evaluate(async()=>Boolean((await chrome.storage.session.get('pendingExtensionOAuth')).pendingExtensionOAuth));
const balance = credits => panel.waitForFunction(n=>document.querySelector('.balance-num')?.innerText===String(n),{},credits);

try {
  browser = await puppeteer.launch({headless:true, pipe:true, defaultViewport:null, enableExtensions:[build],
    args:[...fixture.args,'--window-size=1280,960']});
  console.log(await browser.version());
  worker = await (await browser.waitForTarget(t=>t.type()==='service_worker' && t.url().endsWith('/background.js'),{timeout:8000})).worker();
  ext = (await browser.extensions()).get(await worker.evaluate(()=>chrome.runtime.id));
  const page = (await browser.pages())[0];
  await page.goto('https://example.test/');
  await check('Toolbar action opens native panel with access to invoked page',async()=>{
    await openPanel(page);
    await visible('.oauth-google');
    await panel.waitForFunction(()=>document.querySelector('#shield-status').innerText.includes('example.test'));
    assert.match(await text('#auth-card'),/первой регистрации.*200–300 кредитов/);
    await screenshot('01-welcome');
  });
  let login, portalAddress;
  await check('Open sign-in, poll twice, close panel while pending',async()=>{
    await click('.oauth-google');
    await visible('.auth-code');
    assert.equal(await pending(),true);
    const target = await browser.waitForTarget(t=>t.url().startsWith('https://console.modelseed.dev/api/installer/desktop/login?'),{timeout:6000});
    login = await target.page();
    portalAddress = login.url();
    await visible('#continue-existing',login);
    await screenshot('02-pending');
    await wait(()=>state.polls>=1,'first pending poll');
    await wait(()=>state.polls>=2,'second pending poll');
    await closePanel();
    assert.equal(await pending(),true);
    assert.equal(state.calls.length,0);
  });
  await check('Approval with panel closed saves the key and ACKs before reopening',async()=>{
    await login.click('#continue-existing');
    await visible('#done-close',login);
    await screenshot('03-portal',login);
    assert.equal(await login.$eval('#done .primary',el=>el.id),'done-close');
    assert.match(await login.$eval('#done-close',el=>el.innerText),/Вернуться в расширение/);
    assert.equal(await login.$eval('#done-topup',el=>el.classList.contains('btn')),false);
    assert.equal(await login.$eval('#done-topup',el=>el.pathname),'/wallet');
    await wait(()=>state.acks===1,'device ACK while panel closed');
    await wait(async()=>!await pending(),'pending record cleanup');
    assert.equal(browser.targets().some(isPanel),false);
    assert.equal(await worker.evaluate(async()=>Boolean((await chrome.storage.local.get('apiKey')).apiKey)),true);
    assert.equal(await worker.evaluate(async()=>Boolean(await chrome.alarms.get('modelseed-device-oauth'))),false);
    assert.equal(state.polls,3);
    assert.deepEqual(state.wallets,[]);
  });
  await check('Return closes the portal; opening the panel lands in chat without a wallet detour',async()=>{
    await login.click('#done-close');
    await wait(()=>login.isClosed(),'return button closes the login tab');
    assert.deepEqual(state.wallets,[]);
    await openPanel(page);
    await balance(200);
    await visible('#auth-toast');
    assert.equal(state.starts,1);
    assert.equal(state.calls.length,0);
    assert.equal(await panel.evaluate(()=>document.activeElement.id),'prompt-input');
    assert.equal(await panel.evaluate(()=>document.querySelector('#chk-attach-page').checked),false);
    assert.match(await text('#auth-toast'),/200/);
  });
  await check('Wallet-first path shows the fixture 200-credit grant, without a sentinel',async()=>{
    assert.equal(await panel.$eval('#balance-pill',e=>e.innerText.replaceAll(String.fromCharCode(10),' ')),'200 кред.');
    assert.doesNotMatch(await panel.$eval('.topbar',e=>e.innerText),/100\s*000\s*000/);
    await click('#balance-pill');
    const walletTarget = await browser.waitForTarget(t=>t.url().startsWith('https://console.modelseed.dev/wallet?'),{timeout:5000});
    const walletPage = await walletTarget.page();
    await visible('main',walletPage);
    assert.deepEqual(state.wallets,['balance_pill']);
    assert.equal(state.calls.length,0);
    await walletPage.close();
    await screenshot('04-balance');
  });
  await check('Unavailable quota lookup hides the gateway sentinel instead of showing fake credits',async()=>{
    await closePanel();
    state.quotaOffline=true;
    await openPanel(page);
    await panel.waitForFunction(()=>document.querySelector('#balance-pill').classList.contains('hidden'));
    assert.doesNotMatch(await panel.$eval('.topbar',e=>e.innerText),/100[\s\u00a0]*000[\s\u00a0]*000/);
    await screenshot('04-sentinel-hidden');
    state.quotaOffline=false;
    await closePanel();
    await openPanel(page);
    await balance(200);
  });
  await check('One-click AI trial sends a streaming request without page context',async()=>{
    await openPanel(page);
    await click('[data-quick="try"]');
    await panel.waitForFunction(()=>document.querySelector('.msg.assistant')?.innerText.includes('Тестовый ответ AI'));
    assert.equal(state.calls.length,1);
    assert.equal(state.calls[0].stream,true);
    assert.equal(state.calls[0].messages[0].content.includes('QA-CONTENT-'),false);
    assert.equal(state.calls[0].messages.at(-1).content,'Помоги составить простой план на сегодня из трёх важных дел.');
    await balance(199);
    await screenshot('05-first-chat');
  });
  await check('360px and 380px layouts keep the full product title visible',async()=>{
    for (const width of [360,380]) {
      await panel.setViewport({width,height:780});
      const box=await panel.$eval('.brand-title',e=>({width:e.clientWidth,scroll:e.scrollWidth,text:e.innerText}));
      assert.ok(box.width>=box.scroll,JSON.stringify({width,box}));
      assert.equal(box.text,'Modelseed AI');
      await screenshot(width+'-layout');
    }
  });
  await check('Unavailable page context gives a clear message, never a fake 152-FZ block or empty API call',async()=>{
    await panel.setViewport({width:380,height:780});
    login = await browser.newPage();
    await login.goto('https://other.test/');
    await panel.waitForFunction(()=>document.querySelector('#shield-status').innerText.includes('Alt+M'));
    const active=await worker.evaluate(async()=>{const [t]=await chrome.tabs.query({active:true,lastFocusedWindow:true});return {url:t?.url,id:t?.id};});
    assert.equal(active.url,undefined);
    const initial=state.calls.length;
    await click('#btn-clear-chat');
    await click('#tab-agent');
    await click('[data-agent]');
    await panel.waitForFunction(()=>[...document.querySelectorAll('.msg.assistant')].some(x=>/Агент не видит активную вкладку/.test(x.innerText)));
    assert.doesNotMatch(await panel.$eval('#chat-feed',e=>e.innerText),/152-ФЗ.*остановлен/i);
    await click('#btn-clear-chat');
    await click('#tab-chat');
    await click('#chk-attach-page');
    await panel.$eval('#prompt-input',e=>e.value='Summarize this page');
    await click('#btn-send');
    await panel.waitForFunction(()=>[...document.querySelectorAll('.msg.assistant')].some(x=>/Не удалось прочитать вкладку/.test(x.innerText)));
    assert.equal(state.calls.length,initial,'no request should be sent with empty page context');
    await screenshot('06-unavailable-page');
  });
  await check('Reinvoking toolbar action restores tab access and summary includes actual page text',async()=>{
    await click('#btn-clear-chat');
    await ext.triggerAction(login);
    await panel.waitForFunction(()=>document.querySelector('#shield-status').innerText.includes('other.test'));
    assert.equal(await worker.evaluate(async()=>{const [t]=await chrome.tabs.query({active:true,lastFocusedWindow:true});return t.url;}),'https://other.test/');
    await click('[data-quick="summarize"]');
    await panel.waitForFunction(()=>document.querySelector('.msg.assistant')?.innerText.includes('Тестовый ответ AI'));
    assert.equal(state.calls.length,2);
    assert.equal(state.calls[1].messages[0].content.includes('QA-CONTENT-other.test'),true);
    await screenshot('07-page-context');
  });
  await check('Agent waits for confirmation before the risky payment action',async()=>{
    await click('#btn-clear-chat');
    state.agent='confirm';
    await click('#tab-agent');
    await click('[data-agent]');
    await visible('#confirm-bar');
    assert.match(await text('#confirm-detail'),/Оплатить/);
    assert.equal(await login.$eval('body',e=>e.innerText.includes('CLICKED')),false);
    const count=state.calls.length;
    await click('#btn-confirm-no');
    assert.equal(state.calls.length,count);
    assert.equal(state.errors.length,0,JSON.stringify(state.errors));
    await screenshot('08-agent-confirmation');
  });
  await check('Protected banking pages remain a real 152-FZ block with zero AI requests',async()=>{
    await login.goto('https://sberbank.ru/');
    await ext.triggerAction(login);
    await panel.waitForFunction(()=>document.querySelector('#shield-pill').innerText.includes('152-ФЗ БЛОК'));
    assert.equal(await worker.evaluate(async()=>{const [t]=await chrome.tabs.query({active:true,lastFocusedWindow:true});return t.url;}),'https://sberbank.ru/');
    await click('#btn-clear-chat');
    await click('#tab-agent');
    await click('[data-agent]');
    await panel.waitForFunction(()=>[...document.querySelectorAll('.msg.assistant')].some(x=>/правилом 152-ФЗ/.test(x.innerText)));
    assert.equal(state.calls.length,3);
    await screenshot('09-152fz-block');
  });
  await check('A zero-credit account sees the actual balance and no wallet opens on a rejected chat',async()=>{
    const visits=state.wallets.length;
    const initial=state.calls.length;
    state.credits=0;
    await closePanel();
    await login.close();
    await openPanel(page);
    await balance(0);
    assert.equal(await panel.$eval('#btn-topup',el=>getComputedStyle(el).display),'none');
    await click('[data-quick="try"]');
    await visible('.msg.assistant a[href*="zero_balance"]');
    assert.match(await text('.msg.assistant'),/Недостаточно кредитов/);
    assert.equal(state.calls.length,initial+1);
    assert.equal(state.wallets.length,visits);
    await screenshot('10-zero-balance');
  });
  await check('English and Chinese fallback tells the user how to return when Chrome refuses to close',async()=>{
    const visits=state.wallets.length;
    for(const [lang,primary,hint] of [
      ['en','Return to the extension and try AI','Close this tab'],
      ['zh','返回扩展，立即体验 AI','请手动关闭此标签页'],
    ]) {
      const localized=await browser.newPage();
      const url=new URL(portalAddress);
      url.searchParams.set('lng',lang);
      await localized.evaluateOnNewDocument(()=>{window.close=()=>{};});
      await localized.goto(url.href);
      await visible('#continue-existing',localized);
      await localized.click('#continue-existing');
      await visible('#done-close',localized);
      assert.equal(await localized.$eval('#done .primary',el=>el.innerText),primary);
      await localized.click('#done-close');
      assert.ok((await localized.$eval('#done-desc',el=>el.innerText)).startsWith(hint));
      assert.equal(state.wallets.length,visits);
      await localized.close();
    }
  });
} catch (error) {
  console.error(error);
  process.exitCode=1;
  if (panel && !panel.isClosed()) {
    await screenshot('failure').catch(()=>{});
    console.error(await text('body').catch(()=>'panel closed'));
  }
} finally {
  const report = {live:false,browser:await browser?.version(),passed:results, success:!process.exitCode,
    starts:state.starts,polls:state.polls,acks:state.acks, walletVisits:state.wallets, quotaQueries:state.usage,
    chatCalls:state.calls.map(c=>({model:c.model,stream:c.stream,containsFixture:c.messages.some(m=>m.content.includes('QA-CONTENT-'))})),
    errors:state.errors};
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
  console.log('Passed:',results.length,'Errors:',state.errors,'Artifacts:',output);
  await browser?.close();
  fixture.close();
}
