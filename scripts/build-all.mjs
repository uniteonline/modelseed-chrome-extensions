/**
 * Self-contained build & ZIP packager for all 4 Modelseed MV3 browser extensions.
 * Uses a pure Node.js ZIP writer with POSIX forward-slash entry paths so every archive
 * passes Chrome Web Store, Microsoft Edge Add-ons, Opera Add-ons, macOS, and Windows unpackers.
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIR = join(ROOT, 'packages', 'core');
const EXT_ROOT = join(ROOT, 'extensions');
const DIST_DIR = join(ROOT, 'dist');
const UNPACKED_DIR = join(DIST_DIR, 'unpacked');
const STORE_DIR = join(DIST_DIR, 'store');
const OFFLINE_DIR = join(DIST_DIR, 'offline');

const EXTENSIONS = [
  { slug: 'hh-letter-ai', titleRu: 'Отклик ИИ для hh.ru', shortcut: 'Alt+H' },
  { slug: 'wb-ozon-reviews-ai', titleRu: 'WB & Ozon · ИИ-разбор отзывов и карточек', shortcut: 'Alt+W' },
  { slug: 'ru-leads-csv', titleRu: 'Лиды и ИИ-анализ (Авито / 2ГИС / Карты → CSV)', shortcut: 'Alt+L' },
  { slug: 'modelseed-ai-browser', titleRu: 'Modelseed AI — ИИ-ассистент и агент в браузере', shortcut: 'Alt+M' },
  { slug: 'ru-study-ai', titleRu: 'ИИ-репетитор — разбор тестов, задач и скриншотов', shortcut: 'Alt+S' },
  { slug: 'ru-translate-ai', titleRu: 'ИИ-переводчик страниц и пересказ YouTube', shortcut: 'Alt+T' },
];

// --- Pure Node POSIX ZIP builder ---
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

function createZipBuffer(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const namePosix = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(namePosix, 'utf8');
    const raw = entry.data;
    const compressed = deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    // Local file header (30 bytes + name + payload)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0x599a, 12); // fixed deterministic DOS date
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localChunks.push(lfh, nameBuf, payload);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x599a, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    centralChunks.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralBuf, eocd]);
}

function collectFiles(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (st.isDirectory()) {
      out.push(...collectFiles(full, rel));
    } else {
      out.push({ name: rel, data: readFileSync(full) });
    }
  }
  return out;
}

function makeOfflineGuide(ext, version) {
  return `====================================================================
${ext.titleRu} (v${version}) — Офлайн-установка (Chrome / Яндекс Браузер / Edge)
====================================================================

УСТАНОВКА ЗА 30 СЕКУНД (RU):
1. Распакуйте этот ZIP-архив в любую постоянную папку (например, C:\\Tools\\${ext.slug}\\).
2. Откройте в браузере страницу расширений:
   - Google Chrome:     chrome://extensions
   - Яндекс Браузер:    browser://extensions
   - Microsoft Edge:    edge://extensions
3. Включите переключатель «Режим разработчика» (Developer mode) в правом верхнем углу.
4. Нажмите «Загрузить распакованное расширение» (Load unpacked) и выберите папку «${ext.slug}» внутри распакованного архива (ту, где лежит manifest.json).
5. Закрепите иконку на панели или нажмите ${ext.shortcut} для открытия боковой панели.

API БЕЗ VPN В РФ:
- Бесплатные 200+ тест-кредитов (СБП / USDT, без зарубежной карты):
  https://console.modelseed.dev/sign-up?tool=${ext.slug}&utm_source=github_release&utm_medium=offline_zip
- Также поддерживается локальный Ollama (http://localhost:11434/v1) и любой OpenAI-совместимый API.

--------------------------------------------------------------------
QUICK OFFLINE INSTALL (EN):
1. Extract this ZIP into a permanent folder.
2. Open chrome://extensions (or edge://extensions / browser://extensions).
3. Enable "Developer mode" -> Click "Load unpacked" -> select the "${ext.slug}" folder.
4. Click the toolbar icon or press ${ext.shortcut}.
====================================================================
`;
}

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(UNPACKED_DIR, { recursive: true });
mkdirSync(STORE_DIR, { recursive: true });
mkdirSync(OFFLINE_DIR, { recursive: true });

const checksums = [];

for (const ext of EXTENSIONS) {
  const srcDir = join(EXT_ROOT, ext.slug);
  const outDir = join(UNPACKED_DIR, ext.slug);
  if (!existsSync(join(srcDir, 'manifest.json'))) {
    throw new Error(`Missing manifest.json in ${srcDir}`);
  }

  cpSync(srcDir, outDir, { recursive: true });
  cpSync(CORE_DIR, join(outDir, 'core'), { recursive: true });

  const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
  const version = manifest.version;

  // Hard MV3 store sanity validation
  if (manifest.manifest_version !== 3) throw new Error(`${ext.slug}: must be MV3`);
  for (const iconPath of Object.values(manifest.icons || {})) {
    if (!existsSync(join(outDir, iconPath))) throw new Error(`${ext.slug}: missing icon ${iconPath}`);
  }
  if ((manifest.host_permissions || []).includes('<all_urls>')) {
    throw new Error(`${ext.slug}: <all_urls> forbidden in host_permissions`);
  }

  // 1) Chrome Web Store / Edge Add-ons ZIP (manifest.json at archive root)
  const storeEntries = collectFiles(outDir);
  const storeZipName = `${ext.slug}-v${version}-store.zip`;
  const storeZipBuf = createZipBuffer(storeEntries);
  const storeZipPath = join(STORE_DIR, storeZipName);
  writeFileSync(storeZipPath, storeZipBuf);
  const storeSha = createHash('sha256').update(storeZipBuf).digest('hex');
  checksums.push(`${storeSha}  store/${storeZipName}`);

  // 2) GitHub Release Offline ZIP (<slug>/ folder + INSTALL_RU_EN.txt)
  const offlineEntries = [
    { name: 'INSTALL_RU_EN.txt', data: Buffer.from(makeOfflineGuide(ext, version), 'utf8') },
    ...collectFiles(outDir, ext.slug),
  ];
  const offlineZipName = `${ext.slug}-v${version}-offline.zip`;
  const offlineZipBuf = createZipBuffer(offlineEntries);
  const offlineZipPath = join(OFFLINE_DIR, offlineZipName);
  writeFileSync(offlineZipPath, offlineZipBuf);
  const offlineSha = createHash('sha256').update(offlineZipBuf).digest('hex');
  checksums.push(`${offlineSha}  offline/${offlineZipName}`);

  console.log(
    `[OK] ${ext.slug.padEnd(22)} v${version} | store=${(storeZipBuf.length / 1024).toFixed(1)} KB | offline=${(offlineZipBuf.length / 1024).toFixed(1)} KB`
  );
}

writeFileSync(join(DIST_DIR, 'SHA256SUMS.txt'), `${checksums.join('\n')}\n`, 'utf8');
console.log(`\nBuilt ${EXTENSIONS.length} extensions -> ${EXTENSIONS.length * 2} release ZIPs + SHA256SUMS.txt in ${relative(ROOT, DIST_DIR) || 'dist'}/`);
