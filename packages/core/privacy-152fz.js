/**
 * Shared 152-FZ Russian Banking, Government, Accounting, Seller Finance & Credential Privacy Shield
 * + Risky Russian/English action stop-words for Browser Agent confirmation gates.
 */

export const STRICT_BLOCKED_DOMAINS = Object.freeze([
  // Russian banks & payment rails
  'sberbank.ru', 'sberbank.com', 'sber.ru',
  'tbank.ru', 'tinkoff.ru',
  'vtb.ru', 'alfabank.ru', 'gazprombank.ru', 'raiffeisen.ru',
  'psbank.ru', 'sovcombank.ru', 'rshb.ru', 'pochtabank.ru',
  'mtsbank.ru', 'bank.ozon.ru', 'finance.ozon.ru',
  'yoomoney.ru', 'qiwi.com', 'open.ru', 'rosbank.ru',
  'unicreditbank.ru', 'bspb.ru', 'otpbank.ru', 'homecredit.ru',
  'mkb.ru', 'uralsib.ru',
  // Marketplace seller payout & finance portals
  'seller.ozon.ru', 'seller.wildberries.ru', 'partner.market.yandex.ru',
  // Russian government, tax, customs & courts
  'gosuslugi.ru', 'nalog.gov.ru', 'nalog.ru', 'sfr.gov.ru', 'pfr.gov.ru',
  'mos.ru', 'fss.ru', 'fedresurs.ru', 'kad.arbitr.ru', 'zakupki.gov.ru',
  // Accounting, EDI, e-signature & 1C cloud
  '1cfresh.com', 'kontur.ru', 'diadoc.ru', 'sbis.ru', 'saby.ru',
  'cryptopro.ru', 'astral.ru', 'moedelo.org',
  // Password managers & crypto wallets / exchanges
  'bitwarden.com', 'vault.bitwarden.eu', '1password.com',
  'lastpass.com', 'dashlane.com', 'proton.me', 'keepassxc.org',
  'metamask.io', 'bybit.com', 'binance.com', 'okx.com',
]);

export const PARANOID_EXTRA_DOMAINS = Object.freeze([
  'mail.yandex.ru', 'mail.yandex.com', 'e.mail.ru',
  'mail.google.com', 'web.telegram.org', 'web.whatsapp.com',
]);

export const RISKY_ACTION_KEYWORDS = Object.freeze([
  'оплатить', 'перевести', 'подписать', 'эцп', 'списать',
  'купить', 'оформить заказ', 'оформить кредит', 'удалить',
  'отправить платеж', 'отправить платёж', 'провести платеж',
  'сменить пароль', 'выйти из всех', 'подтвердить перевод',
  'откликнуться', 'подтвердить оплату',
  'pay now', 'confirm payment', 'checkout', 'place order',
  'wire transfer', 'delete account', 'change password', 'submit payment',
]);

const INTERNAL_PROTOCOLS = new Set([
  'chrome:', 'chrome-extension:', 'edge:', 'browser:',
  'opera:', 'brave:', 'about:', 'view-source:', 'devtools:',
]);

export function normalizeHost(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

export function normalizeRuText(raw) {
  return String(raw || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

export function getBlockedDomains({ mode = 'strict', extraDomains = [] } = {}) {
  const list = [...STRICT_BLOCKED_DOMAINS];
  if (mode === 'paranoid') list.push(...PARANOID_EXTRA_DOMAINS);
  for (const d of extraDomains || []) {
    const clean = normalizeHost(d);
    if (clean) list.push(clean);
  }
  return [...new Set(list)];
}

export function checkUrlPrivacy(rawUrl, options = {}) {
  const str = String(rawUrl || '').trim();
  if (!str) return { blocked: true, reason: 'empty_url', host: null, matchedRule: null };

  let parsed;
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:/i.test(str) ? str : `https://${str}`;
    parsed = new URL(withProto);
  } catch {
    return { blocked: true, reason: 'invalid_url', host: null, matchedRule: null };
  }

  if (INTERNAL_PROTOCOLS.has(parsed.protocol)) {
    return { blocked: true, reason: 'browser_internal', host: parsed.hostname || parsed.protocol, matchedRule: parsed.protocol };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { blocked: true, reason: 'unsupported_protocol', host: parsed.hostname || parsed.protocol, matchedRule: parsed.protocol };
  }

  const host = normalizeHost(parsed.hostname);
  if (!host) return { blocked: true, reason: 'invalid_host', host: null, matchedRule: null };
  if (options.mode === 'off') return { blocked: false, reason: null, host, matchedRule: null };

  for (const rule of getBlockedDomains(options)) {
    if (host === rule || host.endsWith(`.${rule}`)) {
      return { blocked: true, reason: 'privacy_152fz', host, matchedRule: rule };
    }
  }
  return { blocked: false, reason: null, host, matchedRule: null };
}

export function checkRiskyAction(text, extraKeywords = []) {
  const norm = normalizeRuText(text);
  if (!norm) return { risky: false, matchedKeyword: null };
  const all = [...RISKY_ACTION_KEYWORDS, ...(extraKeywords || [])].map(normalizeRuText).filter(Boolean);
  for (const kw of all) {
    if (norm.includes(kw)) return { risky: true, matchedKeyword: kw };
  }
  return { risky: false, matchedKeyword: null };
}
