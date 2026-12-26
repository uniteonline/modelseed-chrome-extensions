/**
 * Pure Node.js PNG icon generator (zero dependencies) for all 6 Modelseed Chrome MV3 extensions.
 * Generates unified Smoked Obsidian Squircle icons with optical Modelseed Lime (#b4e348) rim
 * and crisp minimal geometric emblems at 16x16, 32x32, 48x48, and 128x128 with 4x supersampling.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = [16, 32, 48, 128];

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
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rOff = y * (1 + width * 4);
    rows[rOff] = 0;
    rgba.copy(rows, rOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(rows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

const LIME = [180, 227, 72];
const LIME_BRIGHT = [222, 255, 134];
const IVORY = [243, 243, 240];
const DARK_CORE = [16, 18, 14];

function sampleBase(u, v) {
  const px = u - 0.5;
  const py = v - 0.5;
  const d = sdRoundedBox(px, py, 0.46, 0.46, 0.13);
  if (d > 0) return [0, 0, 0, 0];

  // Smoked obsidian diagonal gradient (#1e2219 -> #0f110d)
  const g = Math.max(0, Math.min(1, (u * 0.45 + v * 0.55)));
  let r = 31 * (1 - g) + 14 * g;
  let gr = 35 * (1 - g) + 16 * g;
  let b = 26 * (1 - g) + 13 * g;

  // Subtle top-right lime ambient sheen
  const glow = Math.max(0, 1 - Math.hypot(u - 0.78, v - 0.18) * 1.45);
  r += glow * 26;
  gr += glow * 34;
  b += glow * 9;

  // Optical hairline lime rim
  if (d > -0.028) {
    const rimT = 0.48;
    r = r * (1 - rimT) + LIME[0] * rimT;
    gr = gr * (1 - rimT) + LIME[1] * rimT;
    b = b * (1 - rimT) + LIME[2] * rimT;
  }
  return [r, gr, b, 255];
}

// 6 Minimal Geometric Glyphs matching Modelseed's Obsidian-Lime language
const GLYPHS = {
  // 1) Official Modelseed Faceted Diamond (logo-mark.svg)
  'modelseed-ai-browser'(u, v) {
    const x = (u - 0.5) * 2;
    const y = (v - 0.5) * 2;
    const outer = (y < -0.1 ? Math.abs(x) * 1.05 + (-y - 0.1) * 1.02 : Math.abs(x) * 1.08 + (y + 0.1) * 0.68) < 0.68;
    if (!outer) return null;
    const inner = (y < 0.0 ? Math.abs(x) * 1.1 + (-y) * 1.0 : Math.abs(x) * 1.15 + y * 0.75) < 0.30;
    if (inner) {
      if (Math.hypot(x, y - 0.02) < 0.12) return LIME_BRIGHT;
      return DARK_CORE;
    }
    return x > 0 && y < 0.08 ? LIME_BRIGHT : LIME;
  },

  // 2) hh-letter-ai: Crisp minimalist envelope + lime accent flap
  'hh-letter-ai'(u, v) {
    const boxD = sdRoundedBox(u - 0.5, v - 0.52, 0.29, 0.21, 0.045);
    const frame = Math.abs(boxD) < 0.032;
    const flap1 = distToSeg(u, v, 0.23, 0.34, 0.5, 0.54) < 0.033;
    const flap2 = distToSeg(u, v, 0.77, 0.34, 0.5, 0.54) < 0.033;
    if (flap1 || flap2) return LIME;
    if (frame) return IVORY;
    // Small lime spark dot top-right
    if (Math.hypot(u - 0.75, v - 0.25) < 0.05) return LIME_BRIGHT;
    return null;
  },

  // 3) wb-ozon-reviews-ai: Clean 4-point verdict star + horizontal bar
  'wb-ozon-reviews-ai'(u, v) {
    const dx = Math.abs(u - 0.5);
    const dy = Math.abs(v - 0.45);
    const star = Math.pow(dx, 0.62) + Math.pow(dy, 0.62) < 0.44;
    if (star) return LIME;
    // Rating bar below
    const bar = Math.abs(v - 0.76) < 0.032 && u > 0.24 && u < 0.76;
    if (bar) return u < 0.6 ? IVORY : [90, 94, 86];
    return null;
  },

  // 4) ru-leads-csv: Crisp 2x2 data grid + lime export arrow
  'ru-leads-csv'(u, v) {
    const frame = Math.abs(sdRoundedBox(u - 0.46, v - 0.48, 0.24, 0.22, 0.04)) < 0.028;
    const hLine = Math.abs(v - 0.43) < 0.022 && u > 0.24 && u < 0.68;
    const vLine = Math.abs(u - 0.44) < 0.022 && v > 0.43 && v < 0.68;
    const arrow =
      distToSeg(u, v, 0.62, 0.72, 0.80, 0.72) < 0.032 ||
      distToSeg(u, v, 0.72, 0.64, 0.80, 0.72) < 0.032 ||
      distToSeg(u, v, 0.72, 0.80, 0.80, 0.72) < 0.032;
    if (arrow) return LIME;
    if (frame || hLine || vLine) return IVORY;
    return null;
  },

  // 5) ru-study-ai: Crisp academic lens / checkmark circle
  'ru-study-ai'(u, v) {
    const ring = Math.abs(Math.hypot(u - 0.48, v - 0.48) - 0.25) < 0.034;
    const check =
      distToSeg(u, v, 0.37, 0.49, 0.46, 0.58) < 0.036 ||
      distToSeg(u, v, 0.46, 0.58, 0.62, 0.39) < 0.036;
    const handle = distToSeg(u, v, 0.67, 0.67, 0.78, 0.78) < 0.038;
    if (check) return LIME;
    if (ring || handle) return IVORY;
    return null;
  },

  // 6) ru-translate-ai: Dual-language parallel bars + globe ring
  'ru-translate-ai'(u, v) {
    const ring = Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.27) < 0.030;
    const merid = Math.abs(Math.hypot((u - 0.5) * 1.95, v - 0.5) - 0.27) < 0.026;
    const eq1 = Math.abs(v - 0.41) < 0.024 && Math.hypot(u - 0.5, v - 0.5) < 0.27;
    const eq2 = Math.abs(v - 0.59) < 0.024 && Math.hypot(u - 0.5, v - 0.5) < 0.27;
    if (eq1 || eq2) return LIME;
    if (ring || merid) return IVORY;
    return null;
  },
};

function renderIcon(slug, size) {
  const rgba = Buffer.alloc(size * size * 4);
  const glyph = GLYPHS[slug];
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const base = sampleBase(u, v);
          if (base[3] === 0) continue;
          const fg = glyph(u, v);
          if (fg) {
            r += fg[0];
            g += fg[1];
            b += fg[2];
          } else {
            r += base[0];
            g += base[1];
            b += base[2];
          }
          a += 255;
        }
      }
      const n = ss * ss;
      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(r / n);
      rgba[idx + 1] = Math.round(g / n);
      rgba[idx + 2] = Math.round(b / n);
      rgba[idx + 3] = Math.round(a / n);
    }
  }
  return encodePng(size, size, rgba);
}

for (const slug of Object.keys(GLYPHS)) {
  const dir = join(ROOT, 'extensions', slug, 'icons');
  mkdirSync(dir, { recursive: true });
  for (const size of SIZES) {
    writeFileSync(join(dir, `icon${size}.png`), renderIcon(slug, size));
  }
  const storeAssetDir = join(ROOT, 'dist', 'store-assets', slug);
  mkdirSync(storeAssetDir, { recursive: true });
  writeFileSync(join(storeAssetDir, 'logo-300x300.png'), renderIcon(slug, 300));
  console.log(`Generated unified Obsidian-Lime icons (+ 300x300 Edge logo) for ${slug}`);
}
