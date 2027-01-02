// Sites as they really are: slow, sending the browser on to another address, moving
// on by themselves while people work. A layout must not open them twice, Undo must
// close them, and a tab left for later must not lose its page.
//   node tests/e2e-sites.js    (headless: needs no display)
const http = require('http');
const { DESK, check, wait, until, film, desk, withClosedList, main } = require('./harness.js');
const { historyOf } = require('./session-file.js');

// With HEADED=1 there is only the screen of the computer, and it may be small.
const MONITORS = process.env.HEADED !== '1';

// Chrome sends every *.localhost name to this computer.
async function sites() {
  let port;
  const at = (site, path = '/') => `http://${site}.localhost:${port}${path}`;
  const server = http.createServer((req, res) => {
    const site = req.headers.host.replace(/\.localhost:\d+$/, '');
    const page = (script = '') => { res.setHeader('content-type', 'text/html'); res.end(`<!doctype html><title>${site} ${req.url}</title><p>${site}${script && `<script>${script}</script>`}`); };
    const send = (to) => { res.statusCode = 302; res.setHeader('location', to); res.end(); };
    if (site === 'mail' && req.url === '/') return setTimeout(send, 300, '/mail/u/0/'); // as Gmail does
    if (site === 'todo') return send(at('app.todo', '/app/today')); // another site altogether
    if (site === 'chat' && req.url === '/client') return page("setTimeout(() => history.replaceState({}, '', '/client/T1/general'), 400)"); // as Slack does
    if (site === 'slow') return setTimeout(page, 1500);
    // As Teams does: it looks ready, and seconds later sends to its login page, never twice the same.
    if (site === 'late') return page(`setTimeout(() => { location = '${at('login', '/authorize?state=')}' + Math.random(); }, 6000)`);
    // As Outlook does: straight to the login page, which loads itself again when it seemed to be done.
    if (site === 'office') return send(at('login', '/oauth2/authorize?nonce=' + Math.random()));
    if (site === 'login' && req.url.startsWith('/oauth2/') && !req.url.includes('reload')) return page("setTimeout(() => { location = '/oauth2/authorize?reload=true&nonce=' + Math.random(); }, 22500)");
    // On a computer that is busy with the other pages, one that is complete moves on much later.
    if (site === 'busy') return setTimeout(page, 9000);
    if (site === 'terms') return page("setTimeout(() => history.replaceState({}, '', '/home'), 22500)");
    if (site === 'never') return undefined;
    return page();
  });
  await new Promise(resolve => server.listen(0, resolve));
  port = server.address().port;
  return { at, close: () => { server.closeAllConnections(); server.close(); } };
}

main('Real sites', async () => {
  const web = await sites();
  const { at } = web;
  const extension = withClosedList();
  let d = await desk({ extension });
  const open = () => d.page.evaluate(() => chrome.tabs.query({ windowType: 'normal' }).then(ts => ts.map(t => t.url || t.pendingUrl).filter(url => url.includes('.localhost')).sort()));
  const show = urls => urls.map(url => url.replace(/^http:\/\/|\.localhost:\d+/g, ''));
  const windowOf = async url => (await d.page.evaluate(u => chrome.tabs.query({ url: u }).then(ts => ts.map(t => ({ tab: t.id, window: t.windowId }))), `${url}*`))[0];
  const settled = async (urls) => { await until(async () => show(await open()), list => urls.every(url => list.includes(url)), 10000); await wait(1200); };
  const LANDED = ['app.todo/app/today', 'chat/client/T1/general', 'docs/document/d/A/edit', 'mail/mail/u/0/'];
  const win = (url, column, row) => ({
    ...(MONITORS ? { left: DESK.left + 20 + column * 980, top: 20 + row * 680, width: 900, height: 600 } : { left: 10 + column * 60, top: 10 + row * 60, width: 700, height: 500 }),
    tabs: [{ url, title: '', active: true }],
  });
  const layout = { displays: [], windows: [win(at('mail'), 0, 0), win(at('chat', '/client'), 1, 0), win(at('todo', '/app'), 0, 1), win(at('docs', '/document/d/A/edit'), 1, 1)] };
  try {
    await d.ask({ action: 'savePreset', presetName: 'Day', layoutData: layout });

    // ---- Applied twice, then undone ----
    await d.ask({ action: 'applyPreset', presetName: 'Day' });
    await settled(LANDED);
    check('every site has gone on to its own address', JSON.stringify(show(await open())) === JSON.stringify(LANDED), show(await open()));
    const again = await d.ask({ action: 'applyPreset', presetName: 'Day' });
    await wait(800);
    check('applied again, nothing opens twice', (await open()).length === 4 && /already in place/.test(again.message), { message: again.message, open: show(await open()) });
    const undone = await d.ask({ action: 'undoLastApply' });
    await wait(500);
    check('Undo closes all of it, wherever the sites went', (await open()).length === 0, { message: undone.message, open: show(await open()) });

    // ---- A site that moves on when it seemed to have settled ----
    await d.ask({ action: 'savePreset', presetName: 'Late', layoutData: { displays: [], windows: [win(at('late'), 0, 0), win(at('docs'), 1, 0)] } });
    await d.ask({ action: 'applyPreset', presetName: 'Late' });
    await until(open, urls => urls.some(url => url.includes('/authorize')), 15000);
    await wait(500);
    const late = await d.ask({ action: 'applyPreset', presetName: 'Late' });
    await wait(600);
    check('one that moves on late is not opened twice either', (await open()).length === 2, { message: late.message, open: show(await open()) });
    await d.ask({ action: 'undoLastApply' });
    await wait(500);
    check('and Undo closes it', (await open()).length === 0, show(await open()));

    await d.ask({ action: 'savePreset', presetName: 'Later', layoutData: { displays: [], windows: [win(at('office'), 0, 0), win(at('terms'), 1, 0), win(at('busy'), 0, 1)] } });
    await d.ask({ action: 'applyPreset', presetName: 'Later' });
    await until(async () => show(await open()), urls => urls.includes('terms/home') && urls.some(url => url.includes('reload=')), 35000);
    await wait(1000);
    const later = await d.ask({ action: 'applyPreset', presetName: 'Later' });
    await wait(600);
    check('a login page that loads itself again is still the page asked for', (await open()).length === 3, { message: later.message, open: show(await open()) });
    const goneBack = await d.ask({ action: 'undoLastApply' });
    await wait(500);
    check('and one that moves on much later, on a busy computer, is not the user', (await open()).length === 0, { message: goneBack.message, open: show(await open()) });

    // ---- It opens by itself on these screens. The user works, then docks again ----
    const deskKey = (await d.settled(MONITORS ? 2 : 1)).current;
    await d.ask({ action: 'setSetupAction', key: deskKey, then: 'layout', layout: 'Day' });
    await d.ask({ action: 'applyPreset', presetName: 'Day' });
    await settled(LANDED);
    // In the window in front, as people do. Straight away: it must not look like the
    // site's doing. On a real screen other browsers may be taking the front: later there.
    if (!MONITORS) await wait(21000);
    const go = async (from, to) => { const { tab, window } = await windowOf(from); await d.page.evaluate(([id, win, url]) => chrome.windows.update(win, { focused: true }).then(() => chrome.tabs.update(id, { url })), [tab, window, to]); await until(async () => (await open()).includes(to), Boolean); await wait(500); };
    await go(at('chat', '/client'), at('chat', '/client/T1/lunch'));
    await go(at('docs', '/document/d/A/edit'), at('docs', '/document/d/C/edit'));
    await wait(1500);
    const working = show(await open());
    // Unplugged, the system brings one of the windows onto the laptop. at work: the user
    // does something there, so it was not just the monitor going to sleep.
    const redock = async ({ atWork = false } = {}) => {
      await d.monitors.unplug(DESK.left);
      await d.move((await windowOf(at('mail'))).window, { left: 60, top: 60, width: 900, height: 600 });
      await d.settled(1); await wait(1300);
      if (atWork) { await wait(4000); await d.page.evaluate(() => chrome.tabs.create({ url: 'about:blank' }).then(tab => chrome.tabs.remove(tab.id))); await wait(1500); }
      await d.monitors.plug(DESK);
      await d.settled(2, s => s.done); await wait(2500);
    };
    if (MONITORS) {
      await redock();
      check('docked again, no second mail, chat or document', JSON.stringify(show(await open())) === JSON.stringify(working), { before: working, after: show(await open()) });
      const { done } = await d.screens();
      await d.ask({ action: 'undoPutBack' }); await wait(800);
      check('undoing that leaves alone what the layout had opened before', done && done.count === 1 && !done.layout && (await open()).length === 4, { done, open: show(await open()) });
    }

    // ---- Chrome is closed and started again, with the windows it had ----
    const { userData } = d;
    await wait(1200);
    const evening = show(await open());
    // On a slow computer Chrome itself forgets a window now and then, when it writes down
    // what to open again: thirteen times out of ninety-six. Sash opens that one.
    await d.ask({ action: 'setReopen', always: true });
    await d.ctx.close();
    const written = historyOf(userData, '//chat.');
    d = await desk({ extension, profile: userData, args: ['--restore-last-session'] });
    const stop = film(() => d.page.evaluate(() => chrome.tabs.query({ windowType: 'normal' }).then(ts => ts.map(t => `${t.windowId}/${t.id} ${t.url || '-'} ${t.pendingUrl || ''} ${t.status}`))));
    await until(async () => (await open()).length, n => n >= 4, 12000);
    await wait(8000); // Chrome is opening its windows, then the layout has its turn
    const morning = show(await open());
    const seen = await stop();
    if (!seen[0].includes('//chat.')) console.log(`NOTE Chrome had forgotten the window of the chat; afterwards: ${morning.find(url => url.startsWith('chat/'))}`);
    check('the next morning, no second one either', JSON.stringify(morning) === JSON.stringify(working), { working, evening, morning, film: show(seen), written: show(written) });

    // ---- What was closed does come back ----
    const chat = await windowOf(at('chat', '/client/T1/lunch'));
    if (MONITORS) {
      await d.page.evaluate(id => chrome.windows.remove(id), chat.window);
      await wait(1300);
      await redock({ atWork: true });
      await settled(['chat/client/T1/general']);
      check('a window that was closed opens again', show(await open()).filter(url => url.startsWith('chat/')).length === 1, show(await open()));
    }

    // ---- By hand: the page that was saved comes back, beside what is there ----
    const before = (await d.windows()).size;
    await d.ask({ action: 'applyPreset', presetName: 'Day' });
    await wait(1200);
    const now = show(await open());
    check('applied by hand, the saved document opens again next to the new one', now.includes('docs/document/d/A/edit') && now.includes('docs/document/d/C/edit') && (await d.windows()).size === before, { now, windows: [before, (await d.windows()).size] });

    // ---- Many slow pages at once ----
    await d.closeAll();
    const slow = Array.from({ length: 14 }, (_, i) => at('slow', `/${i}`));
    await d.ask({ action: 'savePreset', presetName: 'Many', layoutData: { displays: [], windows: [{ left: 20, top: 20, width: 900, height: 600, tabs: [...slow, at('never')].map((url, i) => ({ url, title: '', active: i === 0 })) }] } });
    await d.ask({ action: 'applyPreset', presetName: 'Many' });
    const tabs = () => d.page.evaluate(() => chrome.tabs.query({ windowType: 'normal' }).then(ts => ts.map(({ id, url, pendingUrl, title, discarded, active }) => ({ id, url, pendingUrl, title, discarded, active })).filter(t => t.url || t.pendingUrl ? /\/\/(slow|never)\./.test(t.url || t.pendingUrl) : t.discarded)));
    const rested = await until(tabs, list => list.filter(t => t.discarded && t.url).length === 13, 12000);
    check('the pages out of sight are unloaded with their address and title', rested.length === 15 && rested.filter(t => t.discarded && t.url.includes('slow.') && t.title.startsWith('slow ')).length === 13, rested);
    check('a page that has not answered yet is left alone', rested.some(t => !t.discarded && (t.pendingUrl || t.url).includes('never.')), rested.at(-1));
    const last = rested.filter(t => t.discarded).at(-1);
    await d.page.evaluate(id => chrome.tabs.update(id, { active: true }), last.id);
    const opened = await until(async () => (await tabs()).find(t => t.active && t.title), t => t && !t.discarded && t.url === last.url, 8000);
    check('and it loads when the user opens it', Boolean(opened) && opened.url === slow[13], { last, opened });
    check('no page reported an error', d.errors.length === 0, d.errors);
  } finally { await d.close(); web.close(); }
});
