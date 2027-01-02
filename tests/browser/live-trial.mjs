import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';

export async function verifyLiveTrial({panel,output,report,save}) {
  async function quota() {
    return panel.evaluate(async()=>{
      const {apiKey} = await chrome.storage.local.get('apiKey');
      const res = await fetch('https://console.modelseed.dev/api/usage/token/',{
        headers:{Authorization:'Bearer '+apiKey}, cache:'no-store', signal:AbortSignal.timeout(12000)
      });
      const body = await res.json();
      const account = body.data?.user_quota;
      if (!res.ok || body.code!==true || !Number.isSafeInteger(account?.total_available)) throw Error();
      return {available:account.total_available, used:account.total_used, keyUsed:body.data.total_used,
        credits:account.total_available/500};
    });
  }
  const stage = name=>{report.stage=name;save();};
  stage('initial balance');
  report.before=await quota();
  console.log('Initial account quota:',report.before);
  stage('validate initial balance and unused extension key');
  const {credits,used,keyUsed} = report.before;
  const funded = process.env.QA_FUNDED_ACCOUNT==='1';
  report.testType = funded ? 'funded QA account' : 'welcome balance check';
  if (keyUsed!==0 || credits<=0) throw Error();
  if (!funded && (used!==0 || credits<200 || credits>300)) throw Error();
  if (funded && credits!==Number(process.env.QA_EXPECTED_CREDITS)) throw Error();
  await panel.waitForFunction(n=>document.querySelector('.balance-num')?.innerText===n,{},Math.round(credits).toLocaleString('ru-RU'));
  if (await panel.$eval('#chk-attach-page',el=>el.checked)) throw Error();
  stage('first chat');
  const chat='https://ruapi.modelseed.dev/v1/chat/completions';
  const response=panel.waitForResponse(res=>res.url()===chat && res.request().method()==='POST',{timeout:75000});
  await panel.click('[data-quick="try"]');
  const res = await response;
  report.http=res.status();
  const body=JSON.parse(res.request().postData());
  report.model=body.model;
  report.stream=body.stream;
  if (!res.ok()) throw Error();
  stage('rendered reply');
  await panel.waitForSelector('.msg.assistant .msg-footer',{timeout:90000});
  report.reply=await panel.$eval('.msg.assistant',el=>el.firstElementChild.innerText.trim().slice(0,500));
  report.usage=await panel.$eval('.msg-footer span',el=>el.innerText);
  if (!report.reply) throw Error();
  stage('balance after chat');
  for(let i=0;i<15;i++){
    report.after = await quota();
    report.debitQuota=report.before.available-report.after.available;
    if(report.debitQuota>0 && report.after.keyUsed>0) break;
    await delay(2000);
  }
  report.debitCredits=report.debitQuota/500;
  await panel.waitForFunction(n=>document.querySelector('.balance-num')?.innerText===String(n),
    {timeout:5000},Math.round(report.after.credits)).catch(()=>{});
  report.displayedAfter=await panel.$eval('.balance-num',el=>el.innerText);
  console.log('After chat:',report.after,'debit:',report.debitQuota);
  await panel.waitForSelector('#auth-toast',{hidden:true,timeout:8000});
  await panel.screenshot({path:join(output,'trial.png')});
  if (report.debitQuota<=0 || report.after.keyUsed<=0 ||
      Number(report.displayedAfter)!==Math.round(report.after.credits)) throw Error();
}
