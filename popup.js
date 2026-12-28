document.addEventListener('DOMContentLoaded', async () => {
  const { send, h, icon, preview, toast, plural } = UI;
  const form = document.getElementById('save-form');
  const nameInput = document.getElementById('name');
  const nameError = document.getElementById('name-error');
  const quick = document.getElementById('quick');
  const count = document.getElementById('count');
  const undoCard = document.getElementById('undo-card');
  const undoText = document.getElementById('undo-text');
  const undoButton = document.getElementById('undo');
  const changeCard = document.getElementById('change-card');
  const changeText = document.getElementById('change-text');
  const changeUndo = document.getElementById('change-undo');
  const openManager = document.getElementById('open-manager');
  const suggest = document.getElementById('suggest');
  const matchCard = document.getElementById('match-card');
  const matchText = document.getElementById('match-text');
  const matchUpdate = document.getElementById('match-update');
  const screensCard = document.getElementById('screens-card');
  const screensTitle = document.getElementById('screens-title');
  const screensText = document.getElementById('screens-text');
  const screensActions = document.getElementById('screens-actions');
  const screensNote = document.getElementById('screens-note');
  const screensStatus = document.getElementById('screens-status');
  // How long the popup keeps offering to undo a put-back.
  const RECENT_MS = 30 * 60 * 1000;
  let matchedName = null;

  openManager.replaceChildren(icon('external'), t('Manage'));
  undoButton.replaceChildren(icon('undo'), t('Undo'));
  changeUndo.replaceChildren(icon('undo'), t('Undo'));

  chrome.storage.sync.get({ theme: 'system' }, ({ theme }) => {
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  });
  await UI.ready();

  // The window the user is working in. The popup itself is not a normal window.
  function lastFocusedWindowId() {
    return new Promise(resolve => chrome.windows.getLastFocused({ windowTypes: ['normal'] }, win => resolve(win && win.id)));
  }

  // ---- Screens ------------------------------------------------------------
  // On top of everything when windows are waiting to go back, or just did.
  async function renderScreens() {
    const { status, mode, pro, current, setups, offer, done } = await send({ action: 'getScreens' });
    if (status !== 'success') return;
    const here = setups.find(setup => setup.key === current);
    const title = here ? here.title : '';
    const button = (label, action, primary) => h('button', { class: primary ? 'btn btn-primary' : 'btn', type: 'button', onclick: () => answer(action) }, label);
    const show = (heading, text, buttons, note) => {
      screensCard.classList.remove('hidden');
      screensTitle.textContent = heading;
      screensText.textContent = text;
      screensActions.replaceChildren(...buttons);
      screensNote.textContent = note;
    };

    if (offer) {
      const text = offer.count === 0
        ? t('"{layout}" can open on {title}.', { layout: offer.layout, title })
        : t('{windows} can go back in place on {title}.', { windows: plural(offer.count, 'window'), title });
      show(t('Your screens changed'), text,
        [button(t('Put back'), 'putBack', true), button(t('Keep as is'), 'keepAsIs')],
        mode === 'auto' && pro.tier === 'free' ? t('Pro does this for you, every time: {price}, once.', { price: WLM_CONFIG.priceLabel }) : '');
    } else if (done && Date.now() - done.at < RECENT_MS && (done.count || done.layout)) {
      const time = UI.formatTime(done.at);
      const text = done.count === 0
        ? t('"{layout}" opened at {time}.', { layout: done.layout, time })
        : t('{windows} on {title}, at {time}.', { windows: plural(done.count, 'window'), title, time });
      show(t('Back in place'), text, [button([icon('undo'), t('Undo')], 'undoPutBack')],
        pro.tier === 'trial' ? t('Free trial: {days} left.', { days: plural(pro.daysLeft, 'day') }) : '');
    } else {
      screensCard.classList.add('hidden');
    }

    screensStatus.classList.toggle('off', mode === 'off');
    screensStatus.replaceChildren(icon('screens'), h('span', { text: mode === 'off'
      ? t('Window places are not being remembered.')
      : title ? t('Remembering your windows on {title}.', { title }) : t('Remembering your windows.') }));
  }

  async function answer(action) {
    for (const button of screensActions.children) button.disabled = true;
    const response = await send({ action });
    toast(response.message, response.success ? 'success' : 'error');
    renderScreens();
    renderUndo();
  }

  async function renderQuick() {
    const [response, slotResponse] = await Promise.all([send({ action: 'getPresets' }), send({ action: 'getShortcutSlots' })]);
    quick.replaceChildren();
    if (response.status !== 'success') {
      quick.append(h('p', { class: 'muted', text: response.message || t('Could not load layouts.') }));
      return;
    }
    const names = WLM.sortPresetNames(response.presets);
    count.textContent = names.length ? plural(names.length, 'layout') : '';
    if (names.length === 0) {
      quick.append(h('div', { class: 'empty' },
        UI.emptyArt(),
        h('h2', { text: t('Nothing saved yet') }),
        h('p', { text: t('Arrange your windows, then save the layout above.') })));
      return;
    }
    const targets = WLM.shortcutTargets(response.presets, slotResponse.slots || {});
    for (const name of names) {
      const entry = response.presets[name];
      const slot = targets.indexOf(name);
      quick.append(h('div', { class: 'quick-item' },
        preview(entry),
        h('div', { class: 'quick-body' },
          h('div', { class: 'preset-name-row' },
            h('span', { class: 'preset-name', title: name, text: name }),
            slot !== -1 ? h('span', { class: 'badge badge-key', title: t('Ctrl+Shift+{n} (Command+Shift+{n} on Mac)', { n: slot + 1 }) }, icon('keyboard'), String(slot + 1)) : null),
          h('div', { class: 'preset-meta', text: WLM.compactSummary(entry) })),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => apply(name), 'aria-label': t('Apply {name}', { name }) }, icon('apply'), t('Apply')),
      ));
    }
  }

  async function renderUndo() {
    const [applyResponse, changeResponse] = await Promise.all([send({ action: 'getLastSession' }), send({ action: 'getUndoInfo' })]);
    const session = applyResponse.session;
    undoCard.classList.toggle('hidden', !session);
    if (session) undoText.textContent = UI.applySummary(session);
    const change = changeResponse.undo;
    changeCard.classList.toggle('hidden', !change);
    if (change) changeText.textContent = change.label;
  }

  // What the current windows look like: the preset they are closest to, and a
  // name for a new one. Only addresses are compared, so nothing is stored.
  async function renderSmart() {
    const [captured, saved] = await Promise.all([send({ action: 'captureLayout' }), send({ action: 'getPresets' })]);
    suggest.classList.add('hidden');
    matchCard.classList.add('hidden');
    if (captured.status !== 'success' || saved.status !== 'success') return;
    const layout = WLM.sanitizeLayout(captured.layout);
    if (!layout) return;

    const taken = WLM.uniqueName(saved.presets, WLM.suggestName(layout));
    if (taken && !nameInput.value.trim()) {
      suggest.replaceChildren(icon('plus'), t('Name it "{name}"', { name: taken }));
      suggest.onclick = () => { nameInput.value = taken; nameInput.focus(); suggest.classList.add('hidden'); };
      suggest.classList.remove('hidden');
    }

    const match = WLM.matchPreset(layout, saved.presets, WLM_PAGES.leadsFrom(saved.leads));
    matchedName = null;
    if (!match || match.score < 0.5) return;
    matchCard.classList.remove('hidden');
    if (match.score === 1) {
      matchText.textContent = t('Your windows match "{name}".', { name: match.name });
      matchUpdate.classList.add('hidden');
      return;
    }
    matchedName = match.name;
    matchText.textContent = t('Looks like "{name}": {added} new and {removed} closed since you saved it.', { name: match.name, added: match.added, removed: match.removed });
    matchUpdate.replaceChildren(icon('update'), t('Update'));
    matchUpdate.setAttribute('aria-label', t('Update {name} with the current windows', { name: match.name }));
    matchUpdate.classList.remove('hidden');
  }

  matchUpdate.addEventListener('click', async () => {
    if (!matchedName) return;
    const response = await send({ action: 'updateCurrentLayout', presetName: matchedName });
    toast(response.message, response.success ? 'success' : 'error');
    renderQuick(); renderUndo(); renderSmart();
  });

  async function apply(name) {
    const response = await send({ action: 'applyPreset', presetName: name, keepWindowId: await lastFocusedWindowId() });
    if (response.success) {
      toast(response.message, 'success');
      setTimeout(() => window.close(), 1200);
    } else {
      toast(response.message || t('Could not apply the layout.'), 'error');
    }
    renderUndo();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    nameError.textContent = '';
    if (!name) {
      nameError.textContent = t('Enter a name for the layout.');
      nameInput.focus();
      return;
    }
    const response = await send({ action: 'saveCurrentLayout', presetName: name });
    if (response.success) {
      toast(response.message, 'success');
      nameInput.value = '';
      renderQuick();
      renderUndo();
      renderSmart();
    } else {
      // Keep the typed name so it can be changed, and say why.
      nameError.textContent = response.message || t('Could not save the layout.');
      nameInput.select();
    }
  });
  nameInput.addEventListener('input', () => { nameError.textContent = ''; });

  undoButton.addEventListener('click', async () => {
    const response = await send({ action: 'undoLastApply' });
    toast(response.message, response.success ? 'success' : 'error');
    renderUndo();
  });

  changeUndo.addEventListener('click', async () => {
    const response = await send({ action: 'undoPresetChange' });
    toast(response.message, response.success ? 'success' : 'error');
    renderQuick();
    renderUndo();
  });

  // The side panel reads the tab to open from the session storage.
  async function openPanel(tab) {
    const windowId = await lastFocusedWindowId();
    chrome.storage.session.set({ openTab: tab });
    chrome.sidePanel.open({ windowId }).catch(error => toast(t('Could not open the side panel: {error}', { error: error.message }), 'error'));
  }
  openManager.addEventListener('click', () => openPanel('presets'));
  screensStatus.addEventListener('click', () => openPanel('screens'));

  renderScreens();
  renderQuick();
  renderUndo();
  renderSmart();
  nameInput.focus();
});
