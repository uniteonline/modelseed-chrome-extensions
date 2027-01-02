// Worker eviction follows GoogleChrome/chrome-extensions-samples/tutorial.terminate-sw.
import assert from 'node:assert/strict';
import {cpSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {fixtures,puppeteer} from './fixtures.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const output=resolve(process.env.QA_OUTPUT || join(root,'dist','qa-workers'));
mkdirSync(output,{recursive:true});
const passed=[];
const isWorker=t=>t.type()==='service_worker' && t.url().endsWith('/background.js');
const isPanel=t=>t.url().endsWith('/sidepanel/index.html');
async function run(slug) {
  const build=join(output,slug);
  cpSync(join(root,'extensions',slug),build,{recursive:true});
  cpSync(join(root,'packages/core'),join(build,'core'),{recursive:true});
  const fixture=await fixtures();
  const {state}=fixture;
  let browser;
  try {
    browser=await puppeteer.launch({headless:true,pipe:true,defaultViewport:null,enableExtensions:[build],
      args:[...fixture.args,'--window-size=1280,960']});
    const worker=await (await browser.waitForTarget(isWorker,{timeout:9000})).worker();
    const ext=(await browser.extensions()).get(await worker.evaluate(()=>chrome.runtime.id));
    const tab=(await browser.pages())[0];
    await tab.goto('https://example.test/');
    await ext.triggerAction(tab);
    const panel=await (await browser.waitForTarget(isPanel,{timeout:8000})).asPage();
    panel.setDefaultTimeout(12000);
    panel.on('pageerror',e=>state.errors.push(e.message));
    await panel.waitForSelector('.oauth-yandex',{visible:true});
    async function start(){
      await panel.$eval('.oauth-yandex',el=>el.click());
      await panel.waitForSelector('.auth-code',{visible:true});
      const login=await (await browser.waitForTarget(t=>t.url().includes('/desktop/login?'))).page();
      await login.waitForSelector('#continue-existing',{visible:true});
      return login;
    }
    const abandoned=await start();
    await panel.$eval('.auth-wait button',el=>el.click());
    await panel.waitForSelector('.auth-wait',{hidden:true});
    await abandoned.close();
    assert.equal(await worker.evaluate(async()=>Boolean(await chrome.alarms.get('modelseed-device-oauth'))),false);
    const login=await start();
    const evict=slug==='modelseed-ai-browser';
    if(evict) {
      await worker.evaluate(async()=>chrome.sidePanel.close({windowId:(await chrome.windows.getLastFocused()).id}));
      await worker.close();
      console.log('Terminated worker with side panel closed; waiting for the scheduled alarm.');
    }
    await login.click('#continue-existing');
    await login.waitForSelector('#done-close',{visible:true});
    if(evict) {
      const until=Date.now()+85000;
      while(!state.acks && Date.now()<until) await delay(250);
      assert.equal(browser.targets().some(isPanel),false);
    } else {
      await panel.waitForFunction(()=>document.querySelector('.balance-num')?.innerText==='200');
      await panel.waitForSelector('.auth-hero',{hidden:true});
    }
    const current=await (await browser.waitForTarget(isWorker,{timeout:7000})).worker();
    for(let i=0;i<40 && !state.acks;i++) await delay(100);
    assert.equal(await current.evaluate(async()=>Boolean((await chrome.storage.local.get('apiKey')).apiKey)),true);
    assert.deepEqual([state.starts,state.polls,state.acks,state.calls.length],[2,1,1,0]);
    assert.deepEqual(state.errors,[]);
    passed.push({slug,evict,cancelledFirstAttempt:true,polls:state.polls,acks:state.acks});
    console.log('PASS',slug);
  } finally {
    await browser?.close();
    fixture.close();
  }
}
const slugs=readdirSync(join(root,'extensions'),{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name);
for(const slug of slugs) {
  try {await run(slug);}
  catch(err){console.error('FAIL',slug,err);process.exitCode=1;}
  writeFileSync(join(output,'report.json'),JSON.stringify({live:false,passed,success:passed.length===slugs.length},null,2));
}
