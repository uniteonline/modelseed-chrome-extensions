// Explicit opt-in: fresh Chrome profile, the tester signs up, one real trial request.
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

if (process.env.MODELSEED_LIVE_QA !== '1') throw Error('Live QA requires MODELSEED_LIVE_QA=1');
const requireTool = createRequire(process.env.MODELSEED_QA_TOOLS
  ? resolve(process.env.MODELSEED_QA_TOOLS, 'package.json') : import.meta.url);
const puppeteer = (await import(pathToFileURL(requireTool.resolve('puppeteer')))).default;
const output = resolve(process.env.QA_OUTPUT || 'dist/qa-live');
mkdirSync(output, {recursive:true});
const root = fileURLToPath(new URL('../../', import.meta.url));
const build = join(output, 'modelseed-ai-browser');
cpSync(join(root,'extensions/modelseed-ai-browser'),build,{recursive:true});
cpSync(join(root,'packages/core'),join(build,'core'),{recursive:true});
const browser = await puppeteer.launch({headless:true,pipe:true,defaultViewport:null,enableExtensions:[build]});
const report = {browser:await browser.version(), live:true, success:false, stage:'start'};
const save = () => writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2));
const isPanel = t=>t.url().endsWith('/sidepanel/index.html');
try {
  const worker = await (await browser.waitForTarget(t=>t.type()==='service_worker' && t.url().endsWith('/background.js'))).worker();
  const ext = (await browser.extensions()).get(await worker.evaluate(()=>chrome.runtime.id));
  const page = (await browser.pages())[0];
  const openPanel = async () => {
    await page.bringToFront();
    await ext.triggerAction(page);
    const panel = await (await browser.waitForTarget(isPanel,{timeout:8000})).asPage();
    await panel.waitForSelector('.mp-trigger');
    return panel;
  };
  const panel = await openPanel();
  await panel.waitForSelector('.oauth-google',{visible:true});
  await panel.click('.oauth-google');
  await panel.waitForSelector('.auth-code',{visible:true,timeout:20000});
  const loginUrl = await panel.$eval('.auth-wait a',e=>e.href);
  const target = new URL(loginUrl);
  if(target.origin !== 'https://console.modelseed.dev' || target.pathname !== '/api/installer/desktop/login') throw Error();
  await worker.evaluate(async()=>chrome.sidePanel.close({windowId:(await chrome.windows.getLastFocused()).id}));
  // This is the same short-lived user-facing link as "Reopen login tab".
  // The device secret and key are never sent to the tester or written to disk.
  if (target.searchParams.has('device_code')) throw Error();
  report.stage='manual approval';
  save();
  console.log('Open in the signed-in QA browser:',target.href);
  const until=Date.now()+590000;
  while (Date.now()<until) {
    const ready = await worker.evaluate(async()=>{
      const {apiKey} = await chrome.storage.local.get('apiKey');
      const {pendingExtensionOAuth,oauthError} = await chrome.storage.session.get(['pendingExtensionOAuth','oauthError']);
      if(oauthError) return 'failed';
      return apiKey && !pendingExtensionOAuth ? 'ready' : 'pending';
    });
    if (ready==='failed') throw Error();
    if (ready==='ready') break;
    await delay(1000);
  }
  if (Date.now()>=until || browser.targets().some(isPanel)) throw Error();
  report.stage='authorized while closed';
  save();
  const {verifyLiveTrial} = await import('./live-trial.mjs');
  await verifyLiveTrial({panel:await openPanel(),output,report,save});
  report.success = true;
  report.stage='complete';
} catch {
  console.error('Live QA stopped at stage:',report.stage);
  process.exitCode=1;
} finally {
  save();
  await browser.close().catch(()=>{});
}
