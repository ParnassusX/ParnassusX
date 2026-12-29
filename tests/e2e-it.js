// Italian run in real Chrome (--lang=it): the pages must show Italian, and no
// static English string that has a translation may be left on screen.
//   node tests/e2e-it.js    (headless: needs no display; SCREENSHOT_DIR saves shots)
const fs = require('fs');
const path = require('path');
const { SHOTS, check, wait, until, start, pages, main } = require('./harness.js');

// Every text node and label on the page, excluding scripts.
const visibleStrings = () => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue.trim();
    const tag = walker.currentNode.parentNode.nodeName;
    if (text && tag !== 'SCRIPT' && tag !== 'STYLE') out.push(text);
  }
  for (const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) {
    for (const attr of ['placeholder', 'title', 'aria-label']) if (el.getAttribute(attr)) out.push(el.getAttribute(attr));
  }
  return out;
};

main('Italian', async () => {
  const browser = await start({
    locale: 'it-IT', args: ['--lang=it'],
    // On Linux Chrome takes its UI language from LANGUAGE; this makes the service worker Italian too.
    env: { ...process.env, LANGUAGE: 'it', LC_ALL: 'it_IT.UTF-8', LANG: 'it_IT.UTF-8' },
  });
  const { ctx, openPage, send, errors } = browser;
  try {
    const sw = browser.worker();
    const lang = await sw.evaluate(() => chrome.i18n.getUILanguage());
    check('the browser reports an Italian UI language', lang.startsWith('it'), lang);

    const popup = await openPage('popup.html', 380, 640);
    const panel = await openPage('sidepanel.html', 400, 780);
    await browser.forgetAll();
    const web = await pages();
    await sw.evaluate(url => chrome.windows.create({ url }).then(() => {}), web.base + '/a');
    await until(() => sw.evaluate(url => chrome.tabs.query({ status: 'complete' }).then(ts => ts.some(t => t.url === url)), web.base + '/a'), Boolean);
    await wait(300);

    // ---- Static text and the messages the background produces ----
    const saved = await send(popup, { action: 'saveCurrentLayout', presetName: 'Lavoro' });
    check('the background answers in Italian', /salvato/.test(saved.message), saved.message);
    const dup = await send(popup, { action: 'saveCurrentLayout', presetName: 'Lavoro' });
    check('errors are Italian too', /esiste già/.test(dup.message), dup.message);
    await popup.reload(); await panel.reload(); await wait(900);

    const popupText = await popup.evaluate(visibleStrings);
    check('popup: save button and card titles are Italian', popupText.includes('Salva') && popupText.includes('Salva questo layout') && popupText.includes('Layout'), popupText);
    check('popup: counts are inflected', popupText.some(s => /1 finestra · 1 scheda/.test(s)), popupText);

    // Text that must not stay in English: any static string that has a different Italian translation.
    const leftovers = async (page) => page.evaluate((fn) => {
      const dict = I18N.dictionaries.it;
      const strings = (new Function('return ' + fn))()();
      return strings.filter(s => dict[s] && dict[s] !== s);
    }, visibleStrings.toString());
    const leftPopup = await leftovers(popup);
    check('popup: no translatable English text is left', leftPopup.length === 0, leftPopup);

    for (const tab of ['presets', 'library', 'screens', 'settings']) {
      await panel.click(`#tab-${tab}`); await wait(500);
      const left = await leftovers(panel);
      check(`side panel (${tab}): no translatable English text is left`, left.length === 0, left);
    }
    const which = await openPage('open.html');
    await until(() => which.locator('#names button').count(), Boolean);
    const leftOpen = await leftovers(which);
    check('the page that opens a layout is Italian too', leftOpen.length === 0 && /Quale layout/.test(await which.locator('#said').textContent()), leftOpen);
    await which.close();
    const fit = await panel.evaluate(() => {
      const tabs = document.querySelector('.tabs');
      document.body.style.width = '340px';
      const sizes = ['', 'Verdana, "DejaVu Sans", sans-serif'].map((font) => { // the second is about as wide as they come
        document.documentElement.style.setProperty('--font', font);
        return [tabs.scrollWidth, tabs.clientWidth];
      });
      document.body.style.width = '';
      document.documentElement.style.removeProperty('--font');
      return sizes;
    });
    check('the tabs fit in a narrow panel, whatever the font', fit.every(([needed, there]) => needed <= there), fit);
    const tabNames = await panel.locator('.tab').allTextContents();
    check('side panel tabs are Italian', JSON.stringify(tabNames) === JSON.stringify(['Layout', 'Libreria', 'Schermi', 'Impostazioni']), tabNames);

    // ---- The library uses the Italian names and can be installed under them ----
    await panel.click('#tab-library'); await wait(500);
    const libraryNames = await panel.locator('.library-card h3').allTextContents();
    check('library entries are translated', libraryNames.includes('Metà e metà') && libraryNames.includes('Inizio giornata'), libraryNames);
    await panel.locator('.library-card[data-id="daily-planning"] summary').click();
    await panel.locator('.library-card[data-id="daily-planning"] button:has-text("Aggiungi")').click(); await wait(800);
    await panel.click('#tab-presets'); await wait(400);
    const names = await panel.locator('#preset-list .preset-name').allTextContents();
    check('a library layout is installed under its Italian name', names.includes('Metà e metà'), names);
    const toastText = await panel.locator('#toast').textContent();
    check('the confirmation names the Italian layout', /Metà e metà/.test(toastText), toastText);

    // ---- Delete and undo banner ----
    await panel.locator('.preset[data-name="Lavoro"] details.menu summary').click(); await wait(200);
    await panel.locator('.preset[data-name="Lavoro"] .menu-panel [role=menuitem]:has-text("Elimina")').click(); await wait(600);
    const banner = await panel.locator('#change-banner p').textContent();
    check('the undo banner is Italian', /Eliminato "Lavoro"/.test(banner), banner);

    // ---- Welcome page, first as someone sees it who has not answered yet ----
    await sw.evaluate(() => chrome.storage.local.remove('consent'));
    const welcome = await ctx.newPage();
    await welcome.goto(`chrome-extension://${browser.id}/welcome.html`); await wait(700);
    const question = await welcome.locator('.notice').innerText();
    check('the question before it starts is Italian', question.includes('cosa ricorda Sash') && question.includes('Accetto, inizia') && !/[{}]/.test(question), question);
    const leftQuestion = await leftovers(welcome);
    check('the question: no translatable English text is left', leftQuestion.length === 0, leftQuestion);
    check('its link opens the Italian privacy policy', /\/it\/privacy\.html$/.test(await welcome.locator('.notice a').getAttribute('href')));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await welcome.screenshot({ path: path.join(SHOTS, 'it-question.png') }); }
    await welcome.click('#agree'); await until(() => welcome.locator('#automatic').isVisible(), Boolean);
    const welcomeText = await welcome.evaluate(visibleStrings);
    check('welcome page headline is Italian', welcomeText.includes("Le finestre tornano dov'erano."), welcomeText.slice(0, 5));
    check('who has one screen is told where to start', await until(() => welcome.locator('#one-screen').isVisible(), Boolean) && /un solo schermo/.test(await welcome.locator('#one-screen').innerText()));
    const leftWelcome = await leftovers(welcome);
    check('welcome page: no translatable English text is left', leftWelcome.length === 0, leftWelcome);
    check('the document language is set', (await welcome.evaluate(() => document.documentElement.lang)) === 'it');

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await popup.screenshot({ path: path.join(SHOTS, 'it-popup.png') });
      await panel.screenshot({ path: path.join(SHOTS, 'it-panel.png') });
      await welcome.setViewportSize({ width: 1000, height: 1000 });
      await welcome.screenshot({ path: path.join(SHOTS, 'it-welcome.png') });
      // Every string on screen, for a manual read for anything left in English.
      fs.writeFileSync(path.join(SHOTS, 'it-strings.txt'), [...new Set([...popupText, ...welcomeText, ...await panel.evaluate(visibleStrings)])].join('\n'));
    }
    check('extension pages raised no uncaught errors', errors.length === 0, errors);
  } finally {
    await ctx.close();
  }
});
