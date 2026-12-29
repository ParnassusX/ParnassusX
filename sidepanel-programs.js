// Other programs in a layout, on Windows: the dialog where the user chooses them, and
// before that the steps to turn this on. See background/programs.js.
const ProgramsBox = (() => {
  const { send, h, icon, toast } = UI;

  // The box around both. close(result) ends it.
  function open(title, fill) {
    return new Promise((resolve) => {
      const body = h('div', { class: 'stack' });
      const box = h('dialog', { class: 'dialog', 'aria-labelledby': 'programs-title' }, h('h2', { class: 'dialog-title', id: 'programs-title', text: title }), body);
      const close = (result) => { box.remove(); resolve(result); };
      box.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
      document.body.append(box);
      box.showModal();
      fill(body, close, () => box.isConnected);
    });
  }

  const cancel = close => h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => close(false), text: t('Cancel') });

  // What it does and what it sees, said before anything is asked. Then two steps. After
  // the first the extension starts again and comes back here (background/programs.js);
  // the second ends by itself when the program answers.
  const PATIENCE_MS = 60000;
  function turnOn(name) {
    return open(t('Other programs in a layout'), async (body, close, isOpen) => {
      const allow = h('button', { class: 'btn btn-primary', type: 'button', id: 'programs-allow', text: t('Allow Chrome to talk to it') });
      const download = h('a', { class: 'btn', id: 'programs-download', href: WLM_CONFIG.programsUrl, target: '_blank', rel: 'noreferrer' }, icon('download'), t('Download Sash Programs'));
      const waiting = h('p', { class: 'muted small', role: 'status' });
      body.append(
        h('p', { text: t('WhatsApp, Slack, a folder, another browser: a layout can open them and put them in place next to your pages.') }),
        h('p', { text: t('It takes a small free program for Windows. It sees which programs have a window and its title, only when you choose them here or apply and update a layout. Titles are not kept, and nothing leaves this computer.') }),
        h('div', { class: 'row' }, allow), h('div', { class: 'row' }, download),
        h('p', { class: 'muted small', text: t('Then open the file. Windows may say that it does not know it: More info, then Run anyway.') }),
        waiting,
        h('div', { class: 'dialog-actions' }, cancel(close)));
      const since = Date.now();
      const show = async () => {
        const { state } = await send({ action: 'getProgramsState' });
        if (state === 'ready') return close(true);
        allow.disabled = state !== 'ask';
        allow.textContent = state === 'ask' ? t('Allow Chrome to talk to it') : t('Allowed');
        waiting.textContent = state !== 'missing' ? ''
          : Date.now() - since < PATIENCE_MS ? t('Waiting for Sash Programs…')
            : t('Still nothing. If Windows did not let you open the file, Smart App Control is on: it blocks programs it does not know, and there is no exception for one.');
      };
      allow.addEventListener('click', async () => {
        if (await chrome.permissions.request({ permissions: ['nativeMessaging'] }).catch(() => false)) send({ action: 'programsAllowed', presetName: name });
      });
      while (isOpen()) { await show(); await new Promise(resolve => setTimeout(resolve, 1500)); }
    });
  }

  // The programs with a window now, and those of the layout that have none.
  function list(name, entry) {
    return open(t('Programs of "{name}"', { name }), async (body, close) => {
      body.append(h('p', { class: 'muted', role: 'status', text: t('Looking at the open programs…') }));
      const { status, message, windows = [] } = await send({ action: 'listPrograms' });
      const mine = (entry.programs || []).map(program => ({ ...program }));
      const rows = windows.map((win) => {
        const known = mine.findIndex(program => program.id === win.id);
        if (known !== -1) mine.splice(known, 1);
        return { win, checked: known !== -1, detail: win.title };
      });
      for (const win of mine) rows.push({ win, checked: true, detail: t('not open now') });
      const boxes = rows.map(({ win, checked, detail }) => {
        const box = h('input', { type: 'checkbox', checked: checked && !win.refused, disabled: win.refused, value: win.window || win.id });
        return { win, box, row: h('label', { class: 'choice' }, box, h('span', {}, h('strong', { text: win.name }), h('small', { text: win.refused ? t('runs as administrator, so it cannot be moved') : detail }))) };
      });
      const save = h('button', { class: 'btn btn-primary', type: 'button', id: 'programs-save', text: t('Save') });
      save.addEventListener('click', async () => {
        save.disabled = true;
        const picked = boxes.filter(({ box }) => box.checked).map(({ win }) => win);
        const response = await send({ action: 'choosePrograms', presetName: name, windows: picked.flatMap(win => (win.window ? [win.window] : [])), keep: picked.flatMap(win => (win.window ? [] : [win.id])) });
        toast(response.message, response.success ? 'success' : 'error');
        close(response.success);
      });
      body.replaceChildren(
        h('p', { text: status === 'error' ? message : rows.length ? t('They open where they are now. Arrange them first, then choose.') : t('No other program has a window open. Open them, arrange them, then come back.') }),
        h('div', { class: 'program-list' }, ...boxes.map(({ row }) => row)),
        h('div', { class: 'dialog-actions' }, cancel(close), rows.length ? save : null));
      (boxes[0] ? boxes[0].box : body.querySelector('button')).focus();
    });
  }

  // Returns whether something has changed.
  async function choose(name, entry) {
    const { state } = await send({ action: 'getProgramsState' });
    if (state !== 'ready' && !await turnOn(name)) return false;
    return list(name, entry);
  }

  const isOffered = async () => (await send({ action: 'getProgramsState' })).state !== 'off';

  return { choose, isOffered };
})();
