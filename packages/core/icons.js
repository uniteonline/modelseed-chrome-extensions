/**
 * Crisp zero-innerHTML inline SVG icon factory (Lucide-grade 1.6px stroke + official brand marks).
 * Strict MV3 CSP safe: uses createElementNS only.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  for (const child of children) node.appendChild(child);
  return node;
}

const STROKE_ICONS = {
  settings: [
    ['circle', { cx: 12, cy: 12, r: 3 }],
    ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }],
  ],
  refresh: [
    ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
    ['polyline', { points: '21 3 21 9 15 9' }],
  ],
  plus: [
    ['line', { x1: 12, y1: 5, x2: 12, y2: 19 }],
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
  ],
  chevronDown: [
    ['polyline', { points: '6 9 12 15 18 9' }],
  ],
  check: [
    ['polyline', { points: '20 6 9 17 4 12' }],
  ],
  x: [
    ['line', { x1: 18, y1: 6, x2: 6, y2: 18 }],
    ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }],
  ],
  copy: [
    ['rect', { x: 9, y: 9, width: 13, height: 13, rx: 2 }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  ],
  send: [
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
    ['polyline', { points: '12 5 19 12 12 19' }],
  ],
  arrowUpRight: [
    ['line', { x1: 7, y1: 17, x2: 17, y2: 7 }],
    ['polyline', { points: '7 7 17 7 17 17' }],
  ],
  stop: [
    ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2, fill: 'currentColor', stroke: 'none' }],
  ],
  trash: [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }],
    ['path', { d: 'M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }],
  ],
  shield: [
    ['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }],
  ],
  sparkles: [
    ['path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }],
    ['path', { d: 'M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z' }],
  ],
  sun: [
    ['circle', { cx: 12, cy: 12, r: 4 }],
    ['path', { d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41' }],
  ],
  moon: [
    ['path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }],
  ],
  download: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '7 10 12 15 17 10' }],
    ['line', { x1: 12, y1: 15, x2: 12, y2: 3 }],
  ],
  camera: [
    ['path', { d: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z' }],
    ['circle', { cx: 12, cy: 13, r: 4 }],
  ],
  globe: [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18' }],
  ],
  play: [
    ['polygon', { points: '6 4 20 12 6 20 6 4' }],
  ],
  pen: [
    ['path', { d: 'M12 20h9' }],
    ['path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z' }],
  ],
  message: [
    ['path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }],
  ],
  bot: [
    ['rect', { x: 4, y: 7, width: 16, height: 12, rx: 3 }],
    ['path', { d: 'M12 3v4M9 13h.01M15 13h.01M9 16h6' }],
  ],
  table: [
    ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }],
    ['line', { x1: 3, y1: 10, x2: 21, y2: 10 }],
    ['line', { x1: 9, y1: 10, x2: 9, y2: 20 }],
  ],
  book: [
    ['path', { d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' }],
    ['path', { d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' }],
  ],
  wallet: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2.5 }],
    ['path', { d: 'M16 12h4' }],
  ],
  logout: [
    ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
    ['polyline', { points: '16 17 21 12 16 7' }],
    ['line', { x1: 21, y1: 12, x2: 9, y2: 12 }],
  ],
  eyeOff: [
    ['path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' }],
    ['path', { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' }],
    ['line', { x1: 1, y1: 1, x2: 23, y2: 23 }],
  ],
};

export function svgIcon(name, size = 15, className = '') {
  if (name === 'modelseed') {
    const svg = el('svg', { viewBox: '0 0 64 64', width: size, height: size, fill: 'none', class: className });
    svg.append(
      el('rect', { x: 2, y: 2, width: 60, height: 60, rx: 16, fill: '#171a13', stroke: '#b4e348', 'stroke-opacity': '0.45', 'stroke-width': 2.5 }),
      el('path', { d: 'M32 11L49 27.5L32 53L15 27.5L32 11Z', fill: '#b4e348' }),
      el('path', { d: 'M32 23.5L40 31.2L32 42.5L24 31.2L32 23.5Z', fill: '#11130e' }),
      el('circle', { cx: 32, cy: 31.5, r: 3.4, fill: '#e0ff80' })
    );
    return svg;
  }

  if (name === 'google') {
    const svg = el('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', class: className });
    svg.append(
      el('path', { d: 'M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.51z', fill: '#4285F4' }),
      el('path', { d: 'M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.22 10.22 0 0 0 12 22z', fill: '#34A853' }),
      el('path', { d: 'M6.28 13.74A6.13 6.13 0 0 1 5.96 12c0-.61.11-1.2.32-1.74V7.62H2.87A10.22 10.22 0 0 0 1.78 12c0 1.65.4 3.21 1.09 4.38l3.41-2.64z', fill: '#FBBC05' }),
      el('path', { d: 'M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.75 2 12 2A10.22 10.22 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05z', fill: '#EA4335' })
    );
    return svg;
  }

  if (name === 'yandex') {
    const svg = el('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', class: className });
    svg.append(
      el('circle', { cx: 12, cy: 12, r: 10.5, fill: '#FC3F1D' }),
      el('path', { d: 'M13.5 17.5h1.9V6.5h-2.9c-2.6 0-4.2 1.35-4.2 3.55 0 1.6.75 2.65 2.15 3.3L8 17.5h2.15l2.2-3.85h1.15v3.85zm0-5.4h-1.1c-1.35 0-2.15-.7-2.15-2.05 0-1.35.8-2 2.15-2h1.1v4.05z', fill: '#FFFFFF' })
    );
    return svg;
  }

  const shapes = STROKE_ICONS[name] || STROKE_ICONS.sparkles;
  const svg = el('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.75,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: className,
    'aria-hidden': 'true',
  });
  for (const [tag, attrs] of shapes) svg.appendChild(el(tag, attrs));
  return svg;
}

/**
 * Hydrates any `<i data-icon="name" data-size="15"></i>` placeholders in static HTML safely.
 */
export function hydrateIcons(root = document) {
  for (const node of root.querySelectorAll('i[data-icon]')) {
    const name = node.getAttribute('data-icon');
    const size = Number(node.getAttribute('data-size') || 15);
    const svg = svgIcon(name, size, node.className);
    node.replaceWith(svg);
  }
}
