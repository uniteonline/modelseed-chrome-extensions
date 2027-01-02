// Only the isolated Chrome child maps hosts here. No system DNS, certificates or user profile changes.
import { createServer } from 'node:https';
import { once } from 'node:events';
import { createHash, X509Certificate } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const requireTool = createRequire(process.env.MODELSEED_QA_TOOLS
  ? resolve(process.env.MODELSEED_QA_TOOLS, 'package.json') : import.meta.url);
export const puppeteer = (await import(pathToFileURL(requireTool.resolve('puppeteer')))).default;
const selfsigned = requireTool('selfsigned');
const portal = process.env.MODELSEED_PORTAL
  ? pathToFileURL(resolve(process.env.MODELSEED_PORTAL, 'desktop-oauth.mjs'))
  : new URL('../../../../modelseed-platform/portal/desktop-oauth.mjs', import.meta.url);
const { serveDesktopOAuth } = await import(portal);

export async function fixtures() {
  const cert = await selfsigned.generate([{name: 'commonName', value: 'localhost'}]);
  const spki = new X509Certificate(cert.cert).publicKey.export({type: 'spki', format: 'der'});
  const pin = createHash('sha256').update(spki).digest('base64');
  const key = 'qa-only-not-a-real-modelseed-key';
  const user = { id: 1, role: 1, display_name: 'Demo', email: 'demo@example.test', quota: 100000 };
  const code = 'ABCDE-FGHJK';
  const state = { calls: [], starts: 0, polls: 0, acks: 0, approved: false,
    usage: 0, wallets: [], errors: [], quotaOffline: false, agent: 'done', credits: 200 };
  const server = createServer({key: cert.private, cert: cert.cert}, (req,res) => {
    route(req,res).catch(error => { state.errors.push(error.message); res.writeHead(500); res.end(); });
  });
  async function route(req,res) {
    const {hostname, pathname, searchParams} = new URL(req.url, 'https://' + req.headers.host);
    const json = (obj, status = 200) => {
      res.writeHead(status, {'content-type':'application/json', 'cache-control':'no-store'});
      res.end(JSON.stringify(obj));
    };
    const success = data => json({success:true, data});
    const html = text => {
      res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
      res.end('<!doctype html><title>Fixture</title><main>' + text + '</main>');
    };
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (hostname === 'example.test' || hostname === 'other.test' || hostname === 'sberbank.ru') {
      return html('QA-CONTENT-' + hostname + ' <button onclick="this.textContent=\'Цена: 317 ₽\'">Тарифы</button>' +
        '<button onclick="this.textContent=\'CLICKED\'">Оплатить</button>');
    }
    if (!['console.modelseed.dev','ruapi.modelseed.dev'].includes(hostname)) return json({},404);
    if (pathname === '/api/installer/desktop/login') return serveDesktopOAuth(req, res, 'login');
    if (pathname === '/wallet') {
      state.wallets.push(searchParams.get('utm_medium'));
      return html('QA wallet');
    }
    let raw = '';
    for await (const part of req) raw += part;
    const body = JSON.parse(raw || '{}');
    if (pathname === '/api/user/auth/refresh') {
      return success({user, session:{sid:'test-only'},access_token:'local-only'});
    }
    if (pathname === '/api/installer/device/start' && body.platform === 'chrome-extension') {
      state.starts++;
      state.approved = false;
      return success({device_code:'test-device', user_code:code, expires_in:600, interval:5});
    }
    if (pathname === '/api/installer/device/approve' && body.user_code === code && body.confirm) {
      state.approved = true;
      return success({});
    }
    if (pathname === '/api/installer/device/poll' && body.device_code === 'test-device') {
      state.polls++;
      if (!state.approved) return json({success:false},202);
      return success({api_key:key, account:user, device_id:'fixture'});
    }
    if (pathname === '/api/installer/device/ack' && body.device_code === 'test-device') {
      state.acks++;
      return success({});
    }
    if (req.headers.authorization !== 'Bearer ' + key) {
      state.errors.push('Unexpected request or missing test authentication: ' + pathname);
      return json({},401);
    }
    if (pathname === '/api/usage/token/' && hostname === 'console.modelseed.dev') {
      state.usage++;
      if (state.quotaOffline) return json({},503);
      return json({code:true, data:{unlimited_quota:true, total_available:0,
        user_quota:{total_available:state.credits*500, total_used:0}}});
    }
    if (pathname === '/v1/dashboard/billing/subscription') return json({hard_limit_usd:100000000});
    if (pathname === '/v1/dashboard/billing/usage') return json({total_usage:0});
    if (pathname === '/v1/chat/completions' && hostname === 'ruapi.modelseed.dev') {
      state.calls.push(body);
      if (!state.credits) return json({error:{code:'insufficient_user_quota',message:'余额不足'}},403);
      const usage = {prompt_tokens:14, completion_tokens:7};
      if (!body.stream) {
        const text = body.messages.at(-1).content;
        const decision = state.agent === 'confirm' ? {action:'click',ref:2,reason:'Оплатить'}
          : text.includes('317 ₽') ? {action:'done',answer:'Стоимость: 317 ₽'}
            : {action:'click',ref:1,reason:'Узнать цену'};
        return json({choices:[{message:{content:JSON.stringify(decision)}}], usage});
      }
      state.credits--;
      res.writeHead(200, {'content-type':'text/event-stream; charset=utf-8'});
      for (const content of ['Тестовый ', 'ответ AI']) {
        res.write('data: ' + JSON.stringify({choices:[{delta:{content}}]}) + '\n\n');
      }
      res.end('data: ' + JSON.stringify({choices:[],usage}) + '\n\ndata: [DONE]\n\n');
      return;
    }
    state.errors.push('Unhandled ' + pathname);
    json({},404);
  }
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {state, close:()=>{server.close();server.closeAllConnections();},
    args:['--no-proxy-server','--disable-background-networking',
      '--ignore-certificate-errors-spki-list=' + pin,
      '--host-resolver-rules=MAP * 127.0.0.1:' + server.address().port]};
}
