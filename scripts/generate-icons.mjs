/**
 * Pure Node.js PNG icon generator for all 4 distinct Modelseed Chrome MV3 extensions.
 * Zero external dependencies — generates 16, 32, 48, 128px PNGs per extension.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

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
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSpark(px, py, cx, cy, r) {
  const x = Math.abs(px - cx) / r;
  const y = Math.abs(py - cy) / r;
  return (Math.pow(x, 0.55) + Math.pow(y, 0.55) - 1) * r * 0.45;
}
function sdSeed(px, py, scale = 1) {
  const x = px / scale, y = py / scale, a = -0.55;
  const rx = x * Math.cos(a) - y * Math.sin(a);
  const ry = x * Math.sin(a) + y * Math.cos(a);
  return Math.max(Math.hypot(rx - 0.18, ry) - 0.56, Math.hypot(rx + 0.18, ry) - 0.56) * scale;
}

// 4 distinct product palettes & symbols
const THEMES = {
  'hh-letter-ai': {
    bg0: [36, 14, 22], bg1: [18, 9, 14],
    fg0: [244, 63, 94], fg1: [251, 146, 60],
    shape: (nx, ny) => {
      // Stylized envelope/document card
      const doc = sdRoundedBox(nx + 0.05, ny - 0.05, 0.42, 0.50, 0.10);
      const cut1 = sdRoundedBox(nx + 0.05, ny + 0.05, 0.25, 0.04, 0.02);
      const cut2 = sdRoundedBox(nx + 0.00, ny - 0.12, 0.20, 0.04, 0.02);
      return Math.max(doc, -Math.min(cut1, cut2));
    },
  },
  'wb-ozon-reviews-ai': {
    bg0: [31, 14, 46], bg1: [14, 9, 24],
    fg0: [192, 38, 211], fg1: [56, 189, 248],
    shape: (nx, ny) => {
      // Bold 4-point star / rating diamond badge
      const outer = sdSpark(nx + 0.06, ny - 0.04, 0, 0, 0.68);
      const ring = Math.abs(Math.hypot(nx + 0.06, ny - 0.04) - 0.46) - 0.09;
      return Math.min(outer, ring);
    },
  },
  'ru-leads-csv': {
    bg0: [14, 27, 42], bg1: [9, 15, 24],
    fg0: [245, 158, 11], fg1: [56, 189, 248],
    shape: (nx, ny) => {
      // Clean 2x2 data table grid
      const c1 = sdRoundedBox(nx + 0.23, ny + 0.18, 0.19, 0.16, 0.05);
      const c2 = sdRoundedBox(nx - 0.23, ny + 0.18, 0.19, 0.16, 0.05);
      const c3 = sdRoundedBox(nx + 0.23, ny - 0.22, 0.19, 0.16, 0.05);
      const c4 = sdRoundedBox(nx - 0.23, ny - 0.22, 0.19, 0.16, 0.05);
      return Math.min(c1, c2, c3, c4);
    },
  },
  'modelseed-ai-browser': {
    bg0: [14, 34, 30], bg1: [7, 15, 24],
    fg0: [16, 185, 129], fg1: [94, 242, 212],
    shape: (nx, ny) => sdSeed(nx + 0.05, ny - 0.04, 0.96),
  },
};

function renderIcon(theme, size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.6 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = ((px + 0.5) / size) * 2 - 1;
      const ny = ((py + 0.5) / size) * 2 - 1;
      const dBox = sdRoundedBox(nx, ny, 0.92, 0.92, 0.42);
      const boxAlpha = 1 - smoothstep(-aa, aa, dBox);
      if (boxAlpha <= 0.001) continue;

      const bgT = clamp(Math.hypot(nx + 0.25, ny + 0.3) / 1.7);
      let r = mix(theme.bg0[0], theme.bg1[0], bgT);
      let g = mix(theme.bg0[1], theme.bg1[1], bgT);
      let b = mix(theme.bg0[2], theme.bg1[2], bgT);

      const borderBand = smoothstep(0.06, 0.015, Math.abs(dBox + 0.045));
      r = mix(r, theme.fg1[0], borderBand * 0.42);
      g = mix(g, theme.fg1[1], borderBand * 0.42);
      b = mix(b, theme.fg1[2], borderBand * 0.42);

      const dShape = theme.shape(nx, ny);
      const cov = 1 - smoothstep(-aa * 1.1, aa * 1.1, dShape);
      if (cov > 0) {
        const gt = clamp((nx + 0.6 - ny) * 0.55 + 0.4);
        r = mix(r, mix(theme.fg0[0], theme.fg1[0], gt), cov);
        g = mix(g, mix(theme.fg0[1], theme.fg1[1], gt), cov);
        b = mix(b, mix(theme.fg0[2], theme.fg1[2], gt), cov);
      }

      const dSpark = sdSpark(nx, ny, 0.46, -0.46, 0.24);
      const sparkCov = 1 - smoothstep(-aa * 1.2, aa * 1.2, dSpark);
      if (sparkCov > 0) {
        r = mix(r, 248, sparkCov);
        g = mix(g, 252, sparkCov);
        b = mix(b, 255, sparkCov);
      }

      const off = (py * size + px) * 4;
      rgba[off] = Math.round(clamp(r / 255) * 255);
      rgba[off + 1] = Math.round(clamp(g / 255) * 255);
      rgba[off + 2] = Math.round(clamp(b / 255) * 255);
      rgba[off + 3] = Math.round(boxAlpha * 255);
    }
  }
  return encodePng(size, size, rgba);
}

for (const [slug, theme] of Object.entries(THEMES)) {
  const dir = join(ROOT, 'extensions', slug, 'icons');
  mkdirSync(dir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    writeFileSync(join(dir, `icon${size}.png`), renderIcon(theme, size));
  }
  console.log(`[icons] ${slug}: generated 16/32/48/128 PNGs`);
}
