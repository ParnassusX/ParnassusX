// Generates the Chrome Web Store images from the real extension UI: five
// 1280x800 screenshots and the website's pictures in store/<lang>/, and, with
// LANG_CODE=en, the 440x280 tile and the 1400x560 marquee in store/. The store
// shows those two in every language, so they have no words but the name.
//   LANG_CODE=en|it  CHROME_BIN=...  node tools/store-assets.js
// Needs Playwright.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start, wait, until } = require('../tests/harness.js');
const CONFIG = require('../lib/config.js');

const root = path.resolve(__dirname, '..');
const LANG = process.env.LANG_CODE || 'en';
const OUT = path.join(root, 'store', LANG);

const COPY = {
  en: {
    tagline: 'Open your laptop at the desk.<br>Your windows are in place.',
    names: { desk: 'Desk', laptop: 'Laptop only', room: 'Meeting room' },
    shots: [
      ['Open your laptop at the desk. Your windows are in place.', 'Each one returns to where it was on those screens, even after Chrome was closed. Changed your mind? Undo.'],
      ['Every desk has its own arrangement', 'Home, office, laptop only. Each set of screens is remembered separately, and can open a layout of its own.'],
      ['Save a layout, reopen it in one click', 'Windows, tabs, positions, even Split View. From the toolbar or with a shortcut.'],
      ['Nothing reloaded, nothing lost', 'What is open moves to its place, what is missing opens. No duplicates, and Undo takes it all back.'],
      ['It stays on your computer', 'No account, no tracking. For your screens it keeps positions, never addresses.'],
    ],
  },
  it: {
    tagline: 'Apri il portatile alla scrivania.<br>Le finestre sono a posto.',
    names: { desk: 'Scrivania', laptop: 'Solo portatile', room: 'Sala riunioni' },
    shots: [
      ['Apri il portatile alla scrivania. Le finestre sono a posto.', "Ognuna torna dov'era su quegli schermi, anche dopo aver chiuso Chrome. Hai cambiato idea? Annulla."],
      ['Ogni scrivania ha la sua disposizione', 'Casa, ufficio, solo portatile. Ogni insieme di schermi è ricordato a parte e può aprire un suo layout.'],
      ['Salva un layout, riaprilo con un clic', 'Finestre, tab, posizioni, anche le schermate divise. Dalla barra o con una scorciatoia.'],
      ['Niente ricaricato, niente perso', 'Ciò che è aperto va al suo posto, ciò che manca si apre. Nessun doppione, e Annulla riporta tutto indietro.'],
      ['Resta sul tuo computer', 'Nessun account, nessun tracciamento. Degli schermi conserva le posizioni, mai gli indirizzi.'],
    ],
  },
}[LANG];

const FRAME_CSS = `
  *{box-sizing:border-box;margin:0}
  body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#fff;overflow:hidden}
  .bg{position:absolute;inset:0;background:radial-gradient(120% 140% at 10% 0%,#6366f1 0%,#4338ca 52%,#2e2a8a 100%)}
  .brand{position:absolute;display:flex;align-items:center;gap:12px;font-weight:650;font-size:22px;letter-spacing:-.01em}
  .brand img{width:40px;height:40px;border-radius:10px;box-shadow:0 6px 16px rgba(0,0,0,.3)}
  h2{font-weight:750;letter-spacing:-.025em;line-height:1.08;text-wrap:balance}
  p.sub{color:#e0e7ff;line-height:1.35;text-wrap:pretty}
  .shot{position:absolute;border-radius:14px;box-shadow:0 24px 60px rgba(8,6,50,.55),0 0 0 1px rgba(255,255,255,.12);background:#fff;overflow:hidden}
  .shot img{display:block;width:100%;height:100%}
  .demo{position:absolute}
`;
const page = (width, height, body, background = '<div class="bg"></div>') =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${FRAME_CSS}html,body{width:${width}px;height:${height}px}</style></head><body>${background}${body}</body></html>`;
const uri = (file, type = 'image/png') => `data:${type};base64,` + fs.readFileSync(file).toString('base64');
// The animation, stopped in the state where everything is in place.
const demo = 'data:image/svg+xml;base64,' + Buffer.from(fs.readFileSync(path.join(root, 'icons', 'demo.svg'), 'utf8').replace(/@media \(prefers-reduced-motion: reduce\) (\{[^}]*\} \})/, '* { animation: none !important }')).toString('base64');

// Places for the drawings of the sets of screens. Only positions, as in real use.
function memory(now, currentKey, displays) {
  const at = (left, top, width, height, state = 'normal') => ({ left, top, width, height, state, at: now });
  const screen = (left, top, width, height, primary = false) => ({ left, top, width, height, primary, internal: false, name: '' });
  const laptop = displays[0];
  const day = 24 * 60 * 60 * 1000;
  const setup = (name, screens, places, more = {}) => ({ name, origin: { left: 0, top: 0 }, screens, firstSeen: now, lastSeen: now, at: now, then: 'restore', layout: null, places, ...more });
  const w = laptop.width;
  return {
    version: 1, current: currentKey, windows: Object.fromEntries('abcdef'.split('').map(token => [token, { pages: [], sites: [], seen: now }])),
    setups: {
      [currentKey]: setup(COPY.names.desk, displays.map((d, i) => screen(d.left, d.top, d.width, d.height, i === 0)),
        { a: at(60, 60, w - 520, 800), b: at(w - 420, 160, 380, 640), c: at(w + 20, 20, 1230, 1380), d: at(w + 1270, 20, 1270, 680), e: at(w + 1270, 720, 1270, 680) }),
      laptop: setup(COPY.names.laptop, [screen(0, 0, w, laptop.height, true)], { a: at(0, 0, w / 2, laptop.height), b: at(w / 2, 0, w / 2, laptop.height) }, { lastSeen: now - day }),
      room: setup(COPY.names.room, [screen(0, 0, w, laptop.height, true), screen(0, -1080, 1920, 1080)], { a: at(80, 80, w - 160, laptop.height - 160), c: at(0, -1080, 1920, 1080) }, { lastSeen: now - 4 * day }),
    },
  };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'wlm-store-'));
  const displays = [{ left: 0, top: 0, width: 1512, height: 945 }, { left: 1512, top: 0, width: 2560, height: 1440 }];
  const browser = await start({
    // Simulated at double density, for sharp pictures: sizes are in device pixels.
    screens: displays.map(d => ({ left: d.left * 2, top: d.top * 2, width: d.width * 2, height: d.height * 2, ratio: 2 })), locale: LANG === 'it' ? 'it-IT' : 'en-US',
    env: { ...process.env, LANGUAGE: LANG, LC_ALL: LANG === 'it' ? 'it_IT.UTF-8' : 'en_US.UTF-8' },
    args: [`--lang=${LANG}`, '--hide-scrollbars'],
  });
  const { ctx, openPage, send } = browser;
  try {
    const sw = browser.worker();
    const popup = await openPage('popup.html', 380, 640);
    const panel = await openPage('sidepanel.html', 400, 800);
    const run = (fn, arg) => sw.evaluate(fn, arg);

    // ---- Realistic content, then one state per screenshot ----
    const library = JSON.parse(fs.readFileSync(path.join(root, 'library', 'presets.json'), 'utf8')).presets;
    const nameOf = (id) => { const item = library.find(x => x.id === id); return (item.translations && item.translations[LANG] && item.translations[LANG].name) || item.name; };
    for (const id of ['code-review', 'start-of-the-day', 'markets-eight-windows', 'daily-planning', 'meeting-focus']) {
      await send(panel, { action: 'installPreset', presetName: nameOf(id), layoutData: library.find(x => x.id === id).layout });
    }
    for (const [i, id] of ['code-review', 'daily-planning', 'meeting-focus'].entries()) await send(panel, { action: 'setShortcutSlot', index: i + 1, presetName: nameOf(id) });
    await until(() => send(panel, { action: 'getScreens' }), s => s.current);
    const { current } = await send(panel, { action: 'getScreens' });
    await send(panel, { action: 'setScreenMode', mode: 'auto' });
    await wait(1500);

    const now = new Date(); now.setHours(9, 2, 0, 0);
    // The clock in the pictures says 09:02, so the time must be recent for the popup.
    await popup.addInitScript(time => { const real = Date.now; const shift = time + 60000 - real(); Date.now = () => real() + shift; }, now.getTime());
    await run(() => { clearTimeout(captureTimer); captureSoon = () => {}; capture = async () => {}; }); // the drawings below stay as they are
    const store = data => run(d => chrome.storage.local.set(d), data);
    const state = data => run(d => chrome.storage.session.set({ screenState: d }), data);
    await store({ screenMemory: memory(now.getTime(), current, displays) });
    await run(([desk, room]) => chrome.storage.local.get('screenMemory').then(({ screenMemory }) => {
      Object.assign(screenMemory.setups[screenMemory.current], { then: 'layout', layout: desk });
      Object.assign(screenMemory.setups.room, { then: 'layout', layout: room });
      return chrome.storage.local.set({ screenMemory });
    }), [nameOf('start-of-the-day'), nameOf('meeting-focus')]);
    await run(() => chrome.storage.local.remove(['undoLog', 'lastSession']));
    const shot = async (target, file) => { await target.screenshot({ path: path.join(raw, file) }); return path.join(raw, file); };

    await state({ ids: {}, held: {}, changed: false, offer: null, done: { count: 5, layout: null, at: now.getTime(), before: [] } });
    await popup.reload(); await wait(1500);
    const backShot = await shot(popup, 'back.png');
    await state({ ids: {}, held: {}, changed: false, offer: null, done: null });
    await popup.reload(); await panel.reload(); await wait(1500);
    const popupShot = await shot(popup, 'popup.png');
    const layoutsShot = await shot(panel, 'layouts.png');

    await panel.click('#tab-screens'); await wait(1200);
    const screensShot = await shot(panel, 'screens.png');
    await panel.evaluate(() => document.querySelector('#setup-others').scrollIntoView({ block: 'end' })); await wait(400);
    await panel.emulateMedia({ colorScheme: 'dark' }); await panel.evaluate(() => window.scrollTo(0, 0)); await wait(500);
    const darkShot = await shot(panel, 'dark.png');
    await panel.emulateMedia({ colorScheme: 'light' });

    // A layout just applied, with its message and Undo.
    await panel.click('#tab-presets'); await wait(300);
    await store({ lastSession: { name: nameOf('code-review'), savedAt: now.getTime(), session: await run(() => browserSession()), layout: { windows: [], displays: [] }, before: [], opened: { tabs: [], splits: [] } } });
    await wait(500);
    await panel.evaluate(([name]) => UI.toast(`${t('Applied "{name}".', { name })} ${t('{n} windows moved', { n: 3 })}, ${t('{n} tabs opened', { n: 2 })}.`, 'success'), [nameOf('code-review')]);
    await wait(400);
    const appliedShot = await shot(panel, 'applied.png');

    // ---- Composing ----
    const compose = await ctx.newPage();
    const dims = (file) => { const b = fs.readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
    const widthAt = (file, height) => Math.round(height * dims(file).w / dims(file).h);
    const icon = uri(path.join(root, 'icons', 'icon.svg'), 'image/svg+xml');
    const brand = (left, top) => `<div class="brand" style="left:${left}px;top:${top}px"><img src="${icon}" alt=""><span>${CONFIG.brand}</span></div>`;
    const words = ([title, sub], left, top, width, size = 50) => `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px"><h2 style="font-size:${size}px">${title.split(/(?<=\.) /).map(part => `<span style="display:inline-block">${part}</span>`).join(' ')}</h2><p class="sub" style="font-size:22px;margin-top:20px">${sub}</p></div>`;
    const frame = (file, left, top, height) => `<div class="shot" style="left:${left}px;top:${top}px;width:${widthAt(file, height)}px;height:${height}px"><img src="${uri(file)}" alt=""></div>`;
    const render = async (file, w, h, html, { folder = OUT, ...options } = {}) => {
      await compose.setViewportSize({ width: w, height: h });
      await compose.setContent(options.bare ? page(w, h, html, '') : page(w, h, html));
      if (options.bare) await compose.addStyleTag({ content: 'html,body{background:transparent!important}' });
      await wait(300);
      await compose.screenshot({ path: path.join(folder, file), scale: 'css', ...(options.bare ? { omitBackground: true } : { type: 'jpeg', quality: 94 }) });
      console.log('wrote', path.relative(root, path.join(folder, file)));
    };

    const [c1, c2, c3, c4, c5] = COPY.shots;
    // 1: the promise, drawn and as it looks in the popup (cut below the first cards).
    // The top of a picture, enlarged: in the store it is seen at half this size.
    const cut = (file, left, top, width, height) => `<div class="shot" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px"><img style="height:auto" src="${uri(file)}" alt=""></div>`;
    await render('screenshot-1.jpg', 1280, 800, brand(64, 56) + words(c1, 64, 160, 660, 48)
      + `<img class="demo" src="${demo}" style="left:64px;top:480px;width:640px" alt="">` + cut(backShot, 772, 300, 440, 400));
    await render('screenshot-2.jpg', 1280, 800, brand(64, 56) + words(c2, 64, 250, 500) + cut(screensShot, 684, 60, 520, 800));
    const [hp, hl] = [560, 580];
    const x0 = 1280 - 40 - widthAt(layoutsShot, hl) - widthAt(popupShot, hp) + 40;
    await render('screenshot-3.jpg', 1280, 800, brand(64, 56) + words(c3, 64, 250, x0 - 64 - 40) + frame(popupShot, x0, 80, hp) + frame(layoutsShot, x0 + widthAt(popupShot, hp) - 40, 190, hl));
    await render('screenshot-4.jpg', 1280, 800, brand(64, 56) + words(c4, 64, 250, 500) + cut(appliedShot, 684, 60, 520, 800));
    await render('screenshot-5.jpg', 1280, 800, brand(64, 56) + words(c5, 64, 250, 500) + cut(darkShot, 684, 60, 520, 800));
    await render('share.jpg', 1400, 560, `<div style="position:absolute;left:72px;top:150px;width:620px"><div class="brand" style="position:static;margin-bottom:22px"><img src="${icon}" alt=""><span>${CONFIG.brand}</span></div><h2 style="font-size:42px;white-space:nowrap">${COPY.tagline}</h2></div><img class="demo" src="${demo}" style="left:690px;top:150px;width:650px" alt="">`);
    if (LANG === 'en') {
      const name = size => `<div class="brand" style="position:static;font-size:${size}px;gap:${size * 0.4}px;font-weight:750;letter-spacing:-.03em"><img src="${icon}" alt="" style="width:${size * 1.25}px;height:${size * 1.25}px;border-radius:${size * 0.29}px"><span>${CONFIG.brand}</span></div>`;
      await render('promo-small.jpg', 440, 280, `<div style="position:absolute;left:28px;top:24px">${name(38)}</div><img class="demo" src="${demo}" style="left:20px;top:92px;width:400px" alt="">`, { folder: path.dirname(OUT) });
      await render('promo-marquee.jpg', 1400, 560, `<div style="position:absolute;left:96px;top:214px">${name(104)}</div><img class="demo" src="${demo}" style="left:590px;top:130px;width:740px" alt="">`, { folder: path.dirname(OUT) });
    }
    // For the website, on a transparent background.
    for (const [file, source] of [['popup.png', backShot], ['screens.png', screensShot], ['layouts.png', appliedShot]]) {
      const height = 640; const pad = 44;
      await render(file, widthAt(source, height) + pad * 2, height + pad * 2, frame(source, pad, pad - 10, height), { bare: true });
    }
  } finally {
    await ctx.close();
  }
})().catch((error) => { console.error(error); process.exit(1); });
