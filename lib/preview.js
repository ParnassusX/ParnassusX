// Schematic thumbnail of a layout as an inline SVG string. Only finite numbers
// and escaped text from a sanitized layout reach the markup, so the string is
// safe to insert. Each window has the colour and the sign of what its page is for:
// mail, a chart, a chat. A site that is not known has its own colour and initial.
const WLM_PREVIEW = (() => {
  const i18n = typeof require === 'function' ? require('./i18n.js') : I18N;
  const sites = typeof require === 'function' ? require('./sites.js') : WLM_SITES;
  const t = i18n.t;

  // kind of page, from lib/sites.js: [hue, sign drawn in 16 by 16]
  const SIGNS = {
    mail: [340, '<path d="M2 4h12v8.5H2zM2 4.5l6 4.7 6-4.7"/>'],
    calendar: [24, '<path d="M2.5 3.5h11v10h-11zM2.5 6.8h11M5.5 2v3M10.5 2v3"/>'],
    chat: [142, '<path d="M2.5 3h11v7.7H7.2L4.3 13.6v-2.9H2.5z"/>'],
    call: [172, '<path d="M2 4.5h8v7H2zM10 7.2l4-2.4v6.4l-4-2.4z"/>'],
    docs: [221, '<path d="M4 2h5.5L12.5 5v9H4zM6.3 7.2h4M6.3 9.5h4M6.3 11.8h2.4"/>'],
    sheets: [142, '<path d="M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.6h11M6.8 3v10"/>'],
    slides: [24, '<path d="M2 3h12v8H2zM8 11v2.5M5.5 13.8h5"/>'],
    notes: [290, '<path d="M3 2.5h10V10l-3.5 3.5H3zM9.5 13.5V10H13M5.5 5.5h5M5.5 8h3"/>'],
    tasks: [262, '<path d="M2.3 4.6l1.3 1.3 2.2-2.6M8.3 4.8h5.4M2.3 10.6l1.3 1.3 2.2-2.6M8.3 10.8h5.4"/>'],
    code: [262, '<path d="M5.3 4.5L1.8 8l3.5 3.5M10.7 4.5L14.2 8l-3.5 3.5M9.2 3.5l-2.4 9"/>'],
    reference: [190, '<path d="M8 4.2C6.5 3 4.5 3 2.5 3.4v9c2-.4 4-.4 5.5.8 1.5-1.2 3.5-1.2 5.5-.8v-9c-2-.4-4-.4-5.5.8zM8 4.2v9"/>'],
    design: [290, '<path d="M3 13l.9-3.4 7-7 2.5 2.5-7 7zM9.3 4.2l2.5 2.5"/>'],
    ai: [24, '<path d="M8 1.8c.6 3.4 2.4 5.5 6.2 6.2-3.8.7-5.6 2.8-6.2 6.2-.6-3.4-2.4-5.5-6.2-6.2 3.8-.7 5.6-2.8 6.2-6.2z"/>'],
    files: [190, '<path d="M2 3.8h4.2l1.5 1.7H14V13H2z"/>'],
    charts: [172, '<path d="M2.5 2.5v11h11M5 10.5l2.6-3.6 2.2 2L13 4"/>'],
    news: [221, '<path d="M2.5 3h11v10h-11zM5 5.8h6M5 8.4h2.4M5 10.6h2.4M9 8.4h2.2v2.2H9z"/>'],
    video: [340, '<path d="M2 3.5h12v9H2zM6.7 5.8v4.4L10.3 8z"/>'],
    music: [142, '<path d="M6.2 11.6V3.7l7-1.4v8"/><circle cx="4.5" cy="11.6" r="1.7"/><circle cx="11.5" cy="10.3" r="1.7"/>'],
    social: [221, '<path d="M8 13.4C4.4 11 2.2 8.9 2.2 6.3A2.9 2.9 0 0 1 8 5.3a2.9 2.9 0 0 1 5.8 1c0 2.6-2.2 4.7-5.8 7.1z"/>'],
    customers: [262, '<circle cx="8" cy="5.2" r="2.7"/><path d="M2.8 13.7c.5-3 2.6-4.6 5.2-4.6s4.7 1.6 5.2 4.6"/>'],
    numbers: [172, '<path d="M3 13.5V9M6.4 13.5V5.5M9.8 13.5V7.5M13.2 13.5v-11"/>'],
    maps: [142, '<path d="M8 14.2c-3-3.5-4.4-5.8-4.4-7.9a4.4 4.4 0 0 1 8.8 0c0 2.1-1.4 4.4-4.4 7.9z"/><circle cx="8" cy="6.3" r="1.6"/>'],
    clock: [190, '<circle cx="8" cy="8" r="5.9"/><path d="M8 4.7V8l2.3 1.6"/>'],
  };
  // Eight hues that stay legible next to each other, picked by a hash of the site.
  const HUES = [221, 262, 172, 340, 24, 190, 142, 290];

  function hueFor(site) {
    let hash = 0;
    for (const ch of site) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return HUES[hash % HUES.length];
  }

  function escapeText(value) {
    return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function renderPreviewSvg(layout, { width = 160, height = 100 } = {}) {
    const screens = layout.displays.map(d => d.workArea || d.bounds).filter(Boolean);
    // Other programs are drawn too, in grey.
    const windows = [...layout.windows, ...(layout.programs || [])].filter(w => [w.left, w.top, w.width, w.height].every(v => typeof v === 'number'));
    if (screens.length === 0 && windows.length === 0) {
      return `<svg viewBox="0 0 ${width} ${height}" class="preview" role="img" aria-label="${escapeText(t('No preview'))}"></svg>`;
    }

    const boxes = [...screens, ...windows.map(w => ({ left: w.left, top: w.top, width: w.width, height: w.height }))];
    const minX = Math.min(...boxes.map(b => b.left));
    const minY = Math.min(...boxes.map(b => b.top));
    const maxX = Math.max(...boxes.map(b => b.left + b.width));
    const maxY = Math.max(...boxes.map(b => b.top + b.height));
    const pad = 4;
    const scale = Math.min((width - pad * 2) / (maxX - minX), (height - pad * 2) / (maxY - minY));
    const offX = pad + ((width - pad * 2) - (maxX - minX) * scale) / 2;
    const offY = pad + ((height - pad * 2) - (maxY - minY) * scale) / 2;
    const tx = b => (b.left - minX) * scale + offX;
    const ty = b => (b.top - minY) * scale + offY;

    const screenRects = screens.map(s =>
      `<rect class="screen" x="${tx(s).toFixed(1)}" y="${ty(s).toFixed(1)}" width="${(s.width * scale).toFixed(1)}" height="${(s.height * scale).toFixed(1)}" rx="3"/>`);

    const windowShapes = windows.map((w, i) => {
      const site = w.tabs ? (typeof WLM !== 'undefined' ? WLM.windowSite(w) : '') : w.name || '';
      const front = w.tabs && (w.tabs.find(tab => tab.active) || w.tabs[0]);
      const [hue, sign] = (front && SIGNS[sites.kindOf(front.url)]) || [hueFor(site || String(i))];
      const look = w.name || (w.tabs && !w.tabs.length) ? 'program' : `hue-${hue}`; // a program, or a place without a page yet
      const x = tx(w);
      const y = ty(w);
      const ww = Math.max(3, w.width * scale);
      const wh = Math.max(3, w.height * scale);
      const rect = `<rect class="win ${look}${w.focused ? ' focused' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${ww.toFixed(1)}" height="${wh.toFixed(1)}" rx="2" data-i="${i}"${w.label ? `><title>${escapeText(w.label)}</title></rect>` : '/>'}`;
      if (sign && ww >= 9 && wh >= 9) {
        const size = Math.min(20, Math.min(ww, wh) * 0.62);
        const scaled = (size / 16).toFixed(3);
        return `${rect}<g class="win-sign" transform="translate(${(x + (ww - size) / 2).toFixed(1)} ${(y + (wh - size) / 2).toFixed(1)}) scale(${scaled})">${sign}</g>`;
      }
      const showLetter = site && ww >= 16 && wh >= 14;
      const letter = showLetter
        ? `<text class="win-letter" x="${(x + ww / 2).toFixed(1)}" y="${(y + wh / 2).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${Math.min(14, Math.min(ww, wh) * 0.55).toFixed(1)}">${escapeText(site.charAt(0).toUpperCase())}</text>`
        : '';
      return rect + letter;
    });

    return `<svg viewBox="0 0 ${width} ${height}" class="preview" role="img" aria-label="${escapeText(t('Layout preview: {windows}', { windows: i18n.count(windows.length, 'window') }))}">${screenRects.join('')}${windowShapes.join('')}</svg>`;
  }

  // The same sign on its own, for the list beside the drawing.
  function renderSign(url) {
    const known = SIGNS[sites.kindOf(url)];
    return known ? `<svg viewBox="-3 -3 22 22" class="sign" aria-hidden="true"><rect class="win hue-${known[0]}" x="-3" y="-3" width="22" height="22" rx="5"/><g class="win-sign">${known[1]}</g></svg>` : '<svg viewBox="-3 -3 22 22" class="sign" aria-hidden="true"><rect class="win program" x="-3" y="-3" width="22" height="22" rx="5"/></svg>';
  }

  // One screen divided in places, for a button: x, y, w, h from 0 to 1.
  function renderDivision(windows, { width = 34, height = 24 } = {}) {
    const [w, h, gap] = [width - 2, height - 2, 1.5];
    const rects = windows.map((win, i) => `<rect class="${i ? 'part' : 'part first'}" x="${(1 + win.x * w + gap / 2).toFixed(1)}" y="${(1 + win.y * h + gap / 2).toFixed(1)}" width="${(win.w * w - gap).toFixed(1)}" height="${(win.h * h - gap).toFixed(1)}" rx="1.5"/>`);
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="division" aria-hidden="true">${rects.join('')}</svg>`;
  }

  return { renderPreviewSvg, renderSign, renderDivision, hueFor, SIGNS };
})();

if (typeof module !== 'undefined') module.exports = WLM_PREVIEW;
