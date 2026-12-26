/**
 * Generates Chrome Web Store & Microsoft Edge Add-ons promotional graphics for all 6 v0.3.0 extensions:
 * - 01-hero-1280x800.png    (1280x800 lossless 24-bit RGB PNG, zero alpha)
 * - 02-feature-1280x800.png (1280x800 lossless 24-bit RGB PNG, zero alpha)
 * - promo-440x280.png       (440x280  lossless 24-bit RGB PNG, zero alpha)
 */
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const require = createRequire('file:///F:/opendance/modelseed-platform/website/package.json');
const { chromium } = require('playwright');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SHOTS_DIR = 'C:\\Users\\Administrator\\.gemini\\antigravity-cli\\brain\\c68def5f-acca-4552-ac77-3d7c9694bd89';
const OUT_ROOT = join(ROOT, 'dist', 'store-assets');

const fontLatinB64 = readFileSync(join(ROOT, 'packages', 'core', 'fonts', 'inter-latin.woff2')).toString('base64');
const fontCyrB64 = readFileSync(join(ROOT, 'packages', 'core', 'fonts', 'inter-cyrillic.woff2')).toString('base64');

function dataUriPng(filePath) {
  return `data:image/png;base64,${readFileSync(filePath).toString('base64')}`;
}

// Pure-Node PNG RGBA(6) -> RGB(2) 24-bit no-alpha guarantee for Chrome Web Store strict validator
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function ensureRgb24Png(pngBuf) {
  const width = pngBuf.readUInt32BE(16);
  const height = pngBuf.readUInt32BE(20);
  const bitDepth = pngBuf[24];
  const colorType = pngBuf[25];
  if (colorType === 2 && bitDepth === 8) return { buf: pngBuf, width, height, colorType };
  if (colorType !== 6 || bitDepth !== 8) return { buf: pngBuf, width, height, colorType };

  // Collect IDAT chunks
  const idats = [];
  let pos = 8;
  while (pos < pngBuf.length) {
    const len = pngBuf.readUInt32BE(pos);
    const type = pngBuf.subarray(pos + 4, pos + 8).toString('ascii');
    if (type === 'IDAT') idats.push(pngBuf.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = width * bpp;
  const recon = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowIn + i];
      const a = i >= bpp ? recon[rowOut + i - bpp] : 0;
      const b = y > 0 ? recon[rowOut - stride + i] : 0;
      const c = y > 0 && i >= bpp ? recon[rowOut - stride + i - bpp] : 0;
      let v = x;
      if (filter === 1) v = (x + a) & 0xff;
      else if (filter === 2) v = (x + b) & 0xff;
      else if (filter === 3) v = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) v = (x + paeth(a, b, c)) & 0xff;
      recon[rowOut + i] = v;
    }
  }
  // Repack as 24-bit RGB (colorType 2, filter 0)
  const rgbRows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const outStart = y * (1 + width * 3);
    rgbRows[outStart] = 0;
    const inStart = y * stride;
    for (let x = 0; x < width; x++) {
      rgbRows[outStart + 1 + x * 3] = recon[inStart + x * 4];
      rgbRows[outStart + 2 + x * 3] = recon[inStart + x * 4 + 1];
      rgbRows[outStart + 3 + x * 3] = recon[inStart + x * 4 + 2];
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB 24-bit, zero alpha!
  const out = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(rgbRows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
  return { buf: out, width, height, colorType: 2 };
}

const COMMON_CSS = `
  @font-face {
    font-family: 'Inter';
    src: url(data:font/woff2;base64,${fontLatinB64}) format('woff2');
    font-weight: 100 900;
    unicode-range: U+0000-00FF, U+2000-206F, U+20A0-20CF;
  }
  @font-face {
    font-family: 'Inter';
    src: url(data:font/woff2;base64,${fontCyrB64}) format('woff2');
    font-weight: 100 900;
    unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Inter', system-ui, sans-serif;
    background: #0d0e0c;
    color: #f3f3f0;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .canvas-1280 {
    width: 1280px;
    height: 800px;
    position: relative;
    background:
      radial-gradient(58% 68% at 82% 24%, rgba(180, 227, 72, 0.16) 0%, transparent 65%),
      radial-gradient(50% 60% at 14% 92%, rgba(86, 218, 119, 0.08) 0%, transparent 65%),
      linear-gradient(145deg, #131511 0%, #0c0d0b 55%, #11130f 100%);
    padding: 58px 66px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 54px;
  }
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(255,255,255,0.055) 1px, transparent 1px);
    background-size: 28px 28px;
    mask-image: linear-gradient(135deg, rgba(0,0,0,0.55), transparent 70%);
    pointer-events: none;
  }
  .left-col {
    position: relative;
    z-index: 2;
    flex: 1;
    max-width: 660px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    width: max-content;
    padding: 8px 16px 8px 10px;
    border-radius: 999px;
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.12);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: #d6d8d0;
    text-transform: uppercase;
  }
  .brand-pill img { width: 32px; height: 32px; border-radius: 8px; }
  .dot-lime { width: 7px; height: 7px; border-radius: 50%; background: #b4e348; box-shadow: 0 0 12px #b4e348; }
  h1 {
    font-size: 50px;
    line-height: 1.08;
    font-weight: 700;
    letter-spacing: -0.038em;
    color: #f5f5f2;
  }
  h1 .lime { color: #b4e348; }
  .subtitle {
    font-size: 19px;
    line-height: 1.5;
    color: #9fa299;
    max-width: 580px;
  }
  .bullets {
    display: flex;
    flex-direction: column;
    gap: 13px;
    margin-top: 6px;
  }
  .bullet {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 16.5px;
    font-weight: 500;
    color: #e6e7e1;
  }
  .check-circle {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: rgba(180, 227, 72, 0.14);
    border: 1px solid rgba(180, 227, 72, 0.42);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .trust-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 10px;
  }
  .trust-chip {
    padding: 7px 13px;
    border-radius: 9px;
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.09);
    font-size: 13px;
    font-weight: 600;
    color: #c2c5bc;
  }
  .trust-chip.lime {
    background: rgba(180,227,72,0.12);
    border-color: rgba(180,227,72,0.34);
    color: #b4e348;
  }
  .phone-stage {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .panel-frame {
    width: 342px;
    height: 718px;
    border-radius: 20px;
    overflow: hidden;
    border: 1px solid rgba(255,255,255,0.16);
    box-shadow: 0 36px 90px rgba(0,0,0,0.75), 0 0 0 1px rgba(180,227,72,0.16);
    background: #0f100e;
  }
  .panel-frame img { width: 100%; height: 100%; object-fit: contain; object-position: top; display: block; }

  /* Dual panel slide */
  .dual-stage {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 22px;
    flex-shrink: 0;
  }
  .panel-frame.sm {
    width: 314px;
    height: 660px;
    border-radius: 18px;
  }
  .panel-frame.sm.offset { transform: translateY(14px); }
  .browser-frame {
    width: 500px;
    height: 620px;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid rgba(255,255,255,0.16);
    box-shadow: 0 32px 80px rgba(0,0,0,0.68);
    background: #fafbf8;
    display: flex;
    flex-direction: column;
  }
  .browser-top {
    height: 34px;
    background: #1a1b18;
    border-bottom: 1px solid rgba(255,255,255,0.1);
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 14px;
    font-size: 11px;
    color: #9a9b93;
  }
  .b-dot { width: 9px; height: 9px; border-radius: 50%; background: rgba(255,255,255,0.18); }
  .browser-frame img { width: 100%; flex: 1; object-fit: cover; object-position: top; display: block; }

  /* 440x280 Small Promo Tile */
  .promo-440 {
    width: 440px;
    height: 280px;
    position: relative;
    background:
      radial-gradient(75% 80% at 92% 12%, rgba(180, 227, 72, 0.24) 0%, transparent 65%),
      linear-gradient(145deg, #161813 0%, #0c0d0b 100%);
    padding: 28px 30px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .promo-top { display: flex; align-items: center; justify-content: space-between; }
  .promo-icon { width: 58px; height: 58px; border-radius: 15px; box-shadow: 0 10px 26px rgba(0,0,0,0.5); }
  .promo-badge {
    padding: 5px 11px;
    border-radius: 999px;
    background: rgba(180, 227, 72, 0.14);
    border: 1px solid rgba(180, 227, 72, 0.4);
    color: #b4e348;
    font-size: 11.5px;
    font-weight: 700;
  }
  .promo-title {
    font-size: 26px;
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.032em;
    color: #f5f5f2;
  }
  .promo-title .lime { color: #b4e348; }
  .promo-sub { font-size: 13.5px; color: #9fa299; line-height: 1.4; margin-top: 6px; }
  .promo-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: #7c7f76;
    font-weight: 600;
  }
`;

const CHECK_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#b4e348" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

const ITEMS = [
  {
    slug: 'hh-letter-ai',
    eyebrow: 'Modelseed · hh.ru',
    h1: 'Отклик на <span class="lime">hh.ru</span> за 5 секунд',
    sub: 'Анализ совпадения навыков и живое сопроводительное письмо под вакансию с вставкой в 1 клик.',
    bullets: [
      'Читает открытую вакансию и сопоставляет с вашим резюме',
      'Выбор модели прямо в панели: Claude 5.6, GPT-6.3, DeepSeek V4.1',
      'Вставляет черновик в форму отклика — отправку подтверждаете вы',
    ],
    heroShot: 'v3-04-ext1-hh-obsidian.png',
    slide2Title: 'Вход за <span class="lime">1 клик</span> и все топ-модели',
    slide2Sub: 'Google или Яндекс ID — аккаунт Modelseed и +200 бесплатных кредитов создаются автоматически.',
    slide2Type: 'dual',
    slide2A: 'v3-02-obsidian-auth-hero.png',
    slide2B: 'v3-03-floating-model-picker.png',
    promoTitle: 'Отклик ИИ для <span class="lime">hh.ru</span>',
    promoSub: 'Разбор вакансии + живое письмо за 5 секунд',
  },
  {
    slug: 'wb-ozon-reviews-ai',
    eyebrow: 'Modelseed · WB & Ozon',
    h1: 'Честный разбор отзывов <span class="lime">WB и Ozon</span>',
    sub: 'Плюсы, скрытый брак, чек-лист проверки в ПВЗ для покупателя и боли 1–3★ + SEO для селлера.',
    bullets: [
      'Два режима в одной панели: Покупателю и Селлеру · SEO',
      'Показывает реальный брак и вопросы к качеству без воды',
      'Кабинеты seller.wb и seller.ozon защищены 152-ФЗ щитом',
    ],
    heroShot: 'v3-05-ext2-wb-obsidian.png',
    slide2Title: 'Тёмный <span class="lime">Obsidian</span> и светлая тема',
    slide2Sub: 'Комфортная работа рядом с белыми карточками маркетплейсов и переключение темы в 1 клик.',
    slide2Type: 'dual',
    slide2A: 'v3-05-ext2-wb-obsidian.png',
    slide2B: 'v3-06-ext2-wb-light-theme.png',
    promoTitle: 'ИИ-отзывы <span class="lime">WB & Ozon</span>',
    promoSub: 'Брак и вердикт покупателю · Боли и SEO селлеру',
  },
  {
    slug: 'ru-leads-csv',
    eyebrow: 'Modelseed · Avito · 2ГИС · Карты',
    h1: 'Лиды в <span class="lime">Excel CSV</span> + ИИ-скоринг',
    sub: 'Собирайте контакты 2ГИС, Яндекс Карт и объявления Авито без дублей и сразу оценивайте их через ИИ.',
    bullets: [
      'Накопление по страницам и чистый Excel CSV (UTF-8 BOM)',
      'ИИ-скоринг B2B-лидов A/B, поиск лучших цен и оффер в TG/WA',
      'Свободный ИИ-запрос по собранной таблице на любой модели',
    ],
    heroShot: 'v3-07-ext3-leads-obsidian.png',
    slide2Title: 'Быстрый старт через <span class="lime">Google и Яндекс</span>',
    slide2Sub: 'Выбирайте DeepSeek V4.1, GPT-6.2 или Claude прямо над таблицей · ~0,01 ₽ за анализ.',
    slide2Type: 'dual',
    slide2A: 'v3-02-obsidian-auth-hero.png',
    slide2B: 'v3-03-floating-model-picker.png',
    promoTitle: 'Лиды и ИИ · <span class="lime">CSV</span>',
    promoSub: 'Авито, 2ГИС и Яндекс Карты → Excel + ИИ-анализ',
  },
  {
    slug: 'modelseed-ai-browser',
    eyebrow: 'Modelseed · Флагман',
    h1: 'ИИ-ассистент и <span class="lime">Агент</span> в браузере',
    sub: 'Claude 5.6, GPT-6.3, DeepSeek V4.1 и Gemini 4 в боковой панели + безопасный агент на странице.',
    bullets: [
      'Чат с контекстом вкладки + правый клик по выделенному тексту',
      'Интерактивный Агент сам кликает, листает и находит ответы',
      '152-ФЗ щит 58+ банков РФ и подтверждение опасных действий',
    ],
    heroShot: 'v3-08-ext4-modelseed-agent.png',
    slide2Title: 'Все топ-модели в <span class="lime">одном меню</span>',
    slide2Sub: 'Прозрачная цена в рублях, +200 бесплатных кредитов при входе через Google или Яндекс ID.',
    slide2Type: 'dual',
    slide2A: 'v3-02-obsidian-auth-hero.png',
    slide2B: 'v3-03-floating-model-picker.png',
    promoTitle: '<span class="lime">Modelseed AI</span> Браузер',
    promoSub: 'Claude, GPT-6, DeepSeek + безопасный Page Agent',
  },
  {
    slug: 'ru-study-ai',
    eyebrow: 'Modelseed · Education & Vision',
    h1: 'ИИ-репетитор: <span class="lime">тесты и фото</span>',
    sub: 'Пошаговый разбор онлайн-тестов, НМО, математики и скриншотов экрана с формулами и объяснением.',
    bullets: [
      'Читает вопрос и варианты со страницы за 1 клик (Alt+S)',
      'Vision-режим: решает задачи, схемы и формулы по скриншоту',
      'Выбор сильных reasoning-моделей: GPT-6.3 Astra, Opus 5.6, Gemini 4',
    ],
    heroShot: 'v3-09-ext5-study-tutor.png',
    slide2Title: 'Выбор <span class="lime">Vision</span> и reasoning-моделей',
    slide2Sub: 'Переключайте модель под сложность предмета и получайте +200 кредитов при входе через Google / Яндекс.',
    slide2Type: 'dual',
    slide2A: 'v3-03-floating-model-picker.png',
    slide2B: 'v3-02-obsidian-auth-hero.png',
    promoTitle: 'ИИ-репетитор · <span class="lime">Тесты</span>',
    promoSub: 'Пошаговый разбор задач, НМО и фото (Vision)',
  },
  {
    slug: 'ru-translate-ai',
    eyebrow: 'Modelseed · Перевод & YouTube',
    h1: 'Двуязычный <span class="lime">ИИ-перевод</span> и YouTube',
    sub: 'Встраивает естественный перевод под каждый абзац сайта (замена DeepL) и пересказывает видео с таймкодами.',
    bullets: [
      'Двуязычный перевод прямо на странице — включается и скрывается в 1 клик',
      'Пересказ видео YouTube и длинных статей с таймкодами за 5 секунд',
      'Поддержка RU, EN, 中文, Қазақша на DeepSeek V4.1, Claude 5.6, GPT-6',
    ],
    heroShot: 'v3-10-ext6-translate-bilingual.png',
    slide2Title: 'Перевод <span class="lime">внутри сайта</span> + YouTube',
    slide2Sub: 'Наглядные двуязычные блоки под каждым абзацем оригинала и структурированный конспект видео.',
    slide2Type: 'browser+panel',
    slide2Browser: 'v3-11-ext6-inpage-bilingual-dom.png',
    slide2Panel: 'v3-12-ext6-youtube-summary.png',
    promoTitle: 'ИИ-переводчик + <span class="lime">YouTube</span>',
    promoSub: 'Двуязычный перевод сайтов и пересказ видео',
  },
];

function buildHeroHtml(item, iconUri, shotUri) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${COMMON_CSS}</style></head><body>
    <div class="canvas-1280">
      <div class="grid-overlay"></div>
      <div class="left-col">
        <div class="brand-pill"><img src="${iconUri}" alt="" /><span>${item.eyebrow}</span><span class="dot-lime"></span></div>
        <h1>${item.h1}</h1>
        <p class="subtitle">${item.sub}</p>
        <div class="bullets">
          ${item.bullets.map((b) => `<div class="bullet"><span class="check-circle">${CHECK_SVG}</span><span>${b}</span></div>`).join('')}
        </div>
        <div class="trust-strip">
          <span class="trust-chip lime">+200 кредитов на старт</span>
          <span class="trust-chip">Google & Яндекс ID</span>
          <span class="trust-chip">152-ФЗ щит</span>
          <span class="trust-chip">СБП / USDT</span>
        </div>
      </div>
      <div class="phone-stage">
        <div class="panel-frame"><img src="${shotUri}" alt="" /></div>
      </div>
    </div>
  </body></html>`;
}

function buildSlide2Html(item, iconUri, imgA, imgB) {
  if (item.slide2Type === 'browser+panel') {
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${COMMON_CSS}
      .canvas-1280 { padding: 48px 54px; gap: 36px; flex-direction: column; align-items: stretch; justify-content: space-between; }
      .top-head { position:relative; z-index:2; display:flex; align-items:flex-end; justify-content:space-between; gap:24px; }
      .top-head h1 { font-size: 38px; }
      .top-head .subtitle { font-size: 16px; max-width: 500px; text-align:right; }
      .combo-row { position:relative; z-index:2; display:flex; align-items:center; justify-content:space-between; gap:28px; }
      .browser-frame { width: 770px; height: 590px; }
      .panel-frame.sm { width: 350px; height: 590px; }
    </style></head><body>
      <div class="canvas-1280">
        <div class="grid-overlay"></div>
        <div class="top-head">
          <h1>${item.slide2Title}</h1>
          <p class="subtitle">${item.slide2Sub}</p>
        </div>
        <div class="combo-row">
          <div class="browser-frame">
            <div class="browser-top"><span class="b-dot"></span><span class="b-dot"></span><span class="b-dot"></span><span style="margin-left:8px;">techbrief.dev/reasoning-models-2026</span></div>
            <img src="${imgA}" alt="" />
          </div>
          <div class="panel-frame sm"><img src="${imgB}" alt="" /></div>
        </div>
      </div>
    </body></html>`;
  }

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${COMMON_CSS}
    .canvas-1280 { padding: 52px 56px; gap: 40px; }
    .left-col { max-width: 480px; }
    h1 { font-size: 44px; }
    .subtitle { font-size: 18px; }
  </style></head><body>
    <div class="canvas-1280">
      <div class="grid-overlay"></div>
      <div class="left-col">
        <div class="brand-pill"><img src="${iconUri}" alt="" /><span>${item.eyebrow}</span><span class="dot-lime"></span></div>
        <h1>${item.slide2Title}</h1>
        <p class="subtitle">${item.slide2Sub}</p>
        <div class="trust-strip">
          <span class="trust-chip lime">Вход за 1 клик</span>
          <span class="trust-chip">Claude 5.6 · GPT-6.3 · DeepSeek V4.1</span>
          <span class="trust-chip">Прямой доступ в РФ</span>
        </div>
      </div>
      <div class="dual-stage">
        <div class="panel-frame sm"><img src="${imgA}" alt="" /></div>
        <div class="panel-frame sm offset"><img src="${imgB}" alt="" /></div>
      </div>
    </div>
  </body></html>`;
}

function buildMarqueeHtml(item, iconUri, shotUri) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${COMMON_CSS}
    .marquee-1400 {
      width: 1400px;
      height: 560px;
      position: relative;
      background:
        radial-gradient(48% 85% at 78% 28%, rgba(180, 227, 72, 0.18) 0%, transparent 66%),
        radial-gradient(42% 72% at 14% 92%, rgba(86, 218, 119, 0.09) 0%, transparent 64%),
        linear-gradient(135deg, #141712 0%, #0b0c0a 56%, #121510 100%);
      padding: 48px 64px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 48px;
      overflow: hidden;
    }
    .m-left {
      position: relative;
      z-index: 2;
      max-width: 780px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .m-left h1 { font-size: 46px; line-height: 1.08; }
    .m-left .subtitle { font-size: 18px; max-width: 680px; }
    .m-shot {
      position: relative;
      z-index: 2;
      width: 440px;
      height: 468px;
      border-radius: 18px;
      overflow: hidden;
      border: 1px solid rgba(180, 227, 72, 0.34);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
      background: #10120e;
      flex-shrink: 0;
    }
    .m-shot img { width: 100%; height: 100%; object-fit: cover; object-position: top; display: block; }
  </style></head><body>
    <div class="marquee-1400">
      <div class="grid-overlay"></div>
      <div class="m-left">
        <div class="brand-pill"><img src="${iconUri}" alt="" /><span>${item.eyebrow}</span><span class="dot-lime"></span></div>
        <h1>${item.heroTitle}</h1>
        <p class="subtitle">${item.heroSub}</p>
        <div class="trust-strip">
          <span class="trust-chip lime">+200 кредитов Modelseed</span>
          <span class="trust-chip">Google / Яндекс вход за 1 клик</span>
          <span class="trust-chip">152-ФЗ щит · без VPN</span>
        </div>
      </div>
      <div class="m-shot"><img src="${shotUri}" alt="" /></div>
    </div>
  </body></html>`;
}

function buildPromoHtml(item, iconUri) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>${COMMON_CSS}</style></head><body>
    <div class="promo-440">
      <div class="promo-top">
        <img class="promo-icon" src="${iconUri}" alt="" />
        <span class="promo-badge">+200 кред.</span>
      </div>
      <div>
        <div class="promo-title">${item.promoTitle}</div>
        <div class="promo-sub">${item.promoSub}</div>
      </div>
      <div class="promo-foot">
        <span>MODELSEED · CHROME / EDGE / ЯНДЕКС</span>
        <span style="color:#b4e348;">152-ФЗ</span>
      </div>
    </div>
  </body></html>`;
}

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_EXE, headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  let count = 0;
  for (const item of ITEMS) {
    const dir = join(OUT_ROOT, item.slug);
    mkdirSync(dir, { recursive: true });
    const iconUri = dataUriPng(join(ROOT, 'extensions', item.slug, 'icons', 'icon128.png'));

    // 1) Hero 1280x800
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(buildHeroHtml(item, iconUri, dataUriPng(join(SHOTS_DIR, item.heroShot))), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const heroRaw = await page.screenshot({ type: 'png' });
    const heroRgb = ensureRgb24Png(heroRaw);
    writeFileSync(join(dir, '01-hero-1280x800.png'), heroRgb.buf);
    count++;

    // 2) Feature Slide 2 1280x800
    const imgA = dataUriPng(join(SHOTS_DIR, item.slide2Type === 'browser+panel' ? item.slide2Browser : item.slide2A));
    const imgB = dataUriPng(join(SHOTS_DIR, item.slide2Type === 'browser+panel' ? item.slide2Panel : item.slide2B));
    await page.setContent(buildSlide2Html(item, iconUri, imgA, imgB), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const s2Raw = await page.screenshot({ type: 'png' });
    const s2Rgb = ensureRgb24Png(s2Raw);
    writeFileSync(join(dir, '02-feature-1280x800.png'), s2Rgb.buf);
    count++;

    // 3) Small Promo Tile 440x280
    await page.setViewportSize({ width: 440, height: 280 });
    await page.setContent(buildPromoHtml(item, iconUri), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const promoRaw = await page.screenshot({ type: 'png' });
    const promoRgb = ensureRgb24Png(promoRaw);
    writeFileSync(join(dir, 'promo-440x280.png'), promoRgb.buf);
    count++;

    // 4) Marquee Promo Tile 1400x560
    await page.setViewportSize({ width: 1400, height: 560 });
    await page.setContent(buildMarqueeHtml(item, iconUri, dataUriPng(join(SHOTS_DIR, item.heroShot))), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const mqRaw = await page.screenshot({ type: 'png' });
    const mqRgb = ensureRgb24Png(mqRaw);
    writeFileSync(join(dir, 'marquee-1400x560.png'), mqRgb.buf);
    count++;

    // 5) Chrome Web Store Icon 128x128 (copied right alongside all store graphics!)
    copyFileSync(join(ROOT, 'extensions', item.slug, 'icons', 'icon128.png'), join(dir, 'store-icon-128x128.png'));
    count++;

    console.log(`[OK] ${item.slug.padEnd(22)} | icon=128x128 | hero=${heroRgb.width}x${heroRgb.height}(ct=${heroRgb.colorType}) | promo=${promoRgb.width}x${promoRgb.height}(ct=${promoRgb.colorType}) | marquee=${mqRgb.width}x${mqRgb.height}(ct=${mqRgb.colorType})`);
  }

  await browser.close();
  console.log(`\nGenerated ${count} Chrome Web Store 24-bit RGB PNG assets (zero alpha) in dist/store-assets/`);
}

run().catch((err) => { console.error(err); process.exit(1); });
