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
  const matchAutomatic = document.getElementById('match-automatic');
  const what = document.getElementById('what');
  const choose = document.getElementById('choose');
  const choices = document.getElementById('choices');
  const screensCard = document.getElementById('screens-card');
  const screensTitle = document.getElementById('screens-title');
  const screensText = document.getElementById('screens-text');
  const screensActions = document.getElementById('screens-actions');
  const screensNote = document.getElementById('screens-note');
  const screensStatus = document.getElementById('screens-status');
  // How long the popup keeps offering to undo a put-back.
  const RECENT_MS = 30 * 60 * 1000;
  let matchedName = null;
  let picked = null; // the windows to save, once the user has asked to choose them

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
    const { status, mode, pro, current, setups, offer, done, missing, reopened, reopen, checked } = await send({ action: 'getScreens' });
    if (status !== 'success') return;
    const here = setups.find(setup => setup.key === current);
    const title = here ? here.title : '';
    const isRecent = ({ at }) => Date.now() - at < RECENT_MS;
    const button = (label, action, primary) => h('button', { class: primary ? 'btn btn-primary' : 'btn', type: 'button', onclick: () => answer(action) }, label);
    const show = (heading, text, buttons, note = '') => {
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
      screensActions.firstChild.focus(); // more pressing than a name for a new layout
    } else if (missing) {
      show(t('Chrome did not reopen {windows}', { windows: plural(missing.count, 'window') }),
        t('Sash can open them again, with their pages, where they were.'),
        [h('button', { class: 'btn btn-primary', type: 'button', onclick: () => again(reopen) }, t('Reopen them')),
          ...(missing.some ? [] : [h('button', { class: 'btn', type: 'button', onclick: UI.openStartupSetting }, t('Open the setting'))]), button(t('Leave it so'), 'startsEmpty')],
        reopen.allowed ? '' : t('Chrome asks for a permission that it calls “Read your browsing history on all your signed-in devices”. Sash looks only at the list of windows closed on this computer.'));
    } else if (reopened && isRecent(reopened)) {
      show(t('Open again'), t('{windows}, at {time}.', { windows: plural(reopened.count, 'window'), time: UI.formatTime(reopened.at) }),
        reopen.always ? [] : [h('button', { class: 'btn', type: 'button', onclick: () => again({ ...reopen, always: true }) }, t('Do it every time'))]);
    } else if (done && done.kept && isRecent(done)) {
      show(t('Kept as they are'), t('On {title}, at {time}.', { title, time: UI.formatTime(done.at) }), [button([icon('undo'), t('Undo')], 'undoPutBack')]);
    } else if (done && isRecent(done) && (done.count || done.layout)) {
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
      : checked && isRecent(checked) ? t('{windows} already in place when Chrome started, at {time}.', { windows: plural(checked.count, 'window'), time: UI.formatTime(checked.at) })
        : title ? t('Remembering your windows: {title}.', { title }) : t('Remembering your windows.') }));
  }

  async function again(how) {
    for (const button of screensActions.children) button.disabled = true;
    const response = await UI.reopenWindows({ allowed: how.allowed, always: how.always });
    if (response.message) toast(response.message, response.success ? 'success' : 'error');
    renderScreens();
  }

  async function answer(action) {
    for (const button of screensActions.children) button.disabled = true;
    const response = await send({ action });
    if (response.message) toast(response.message, response.success ? 'success' : 'error');
    renderScreens();
    renderUndo();
  }

  async function renderQuick() {
    const [response, slotResponse, keys] = await Promise.all([send({ action: 'getPresets' }), send({ action: 'getShortcutSlots' }), UI.shortcutKeys()]);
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
      const shortcut = keys[targets.indexOf(name)];
      quick.append(h('div', { class: 'quick-item' },
        preview(entry),
        h('div', { class: 'quick-body' },
          h('div', { class: 'preset-name-row' },
            h('span', { class: 'preset-name', title: name, text: name }),
            shortcut ? h('span', { class: 'badge' }, shortcut) : null),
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

  // ---- Side by side, without a layout --------------------------------------

  const DIVISIONS = {
    halves: t('Two halves'), 'large-and-narrow': t('One large, one narrow'), thirds: t('Three equal parts'), 'one-and-two': t('One and two'),
    'centre-and-sides': t('One in the middle, two at the sides'), quarters: t('Four quarters'),
  };
  async function renderDivisions() {
    const [{ displays = [] }, id] = await Promise.all([send({ action: 'getDisplays' }), lastFocusedWindowId()]);
    const win = id && await chrome.windows.get(id).catch(() => null);
    const display = displays.find(one => one.id === WLM.getDisplayForWindow(win, displays));
    const divisions = display ? WLM_SHAPES.divisions(display) : [];
    document.getElementById('divide-card').classList.toggle('hidden', !divisions.length);
    document.getElementById('divide').replaceChildren(...divisions.map(({ id: shape, windows }) => h('button', {
      class: 'btn btn-ghost btn-division', type: 'button', 'data-shape': shape, title: DIVISIONS[shape], 'aria-label': DIVISIONS[shape],
      onclick: async () => {
        const response = await send({ action: 'divide', shape, keepWindowId: id });
        toast(response.message, response.success ? 'success' : 'error');
        renderUndo();
      },
    }, UI.drawn(WLM_PREVIEW.renderDivision(windows)))));
  }

  // What the current windows look like: the preset they are closest to, and a
  // name for a new one. Only addresses are compared, so nothing is stored.
  async function renderSmart() {
    const [captured, saved, screens] = await Promise.all([send({ action: 'captureLayout' }), send({ action: 'getPresets' }), send({ action: 'getScreens' })]);
    suggest.classList.add('hidden');
    matchCard.classList.add('hidden');
    if (captured.status !== 'success' || saved.status !== 'success') return;
    renderWhat(captured.windows);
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
    matchAutomatic.classList.add('hidden');
    if (match.score === 1) {
      const here = screens.status === 'success' && screens.mode !== 'off' && screens.setups.find(setup => setup.key === screens.current);
      const automatic = here && here.then === 'layout' && here.layout === match.name;
      matchText.textContent = `${t('Your windows match "{name}".', { name: match.name })}${automatic ? ' ' + t('It opens automatically on these screens.') : ''}`;
      matchUpdate.classList.add('hidden');
      matchAutomatic.classList.toggle('hidden', !here || automatic);
      matchAutomatic.onclick = async () => {
        const response = await send({ action: 'setSetupAction', key: here.key, then: 'layout', layout: match.name });
        toast(response.message, response.success ? 'success' : 'error');
        renderSmart();
      };
      return;
    }
    matchedName = match.name;
    matchText.textContent = t('Looks like "{name}": {added} new and {removed} closed since you saved it.', { name: match.name, added: match.added, removed: match.removed });
    matchUpdate.replaceChildren(icon('update'), t('Update'));
    matchUpdate.setAttribute('aria-label', t('Update {name} with the current windows', { name: match.name }));
    matchUpdate.classList.remove('hidden');
  }

  // What Save takes, and the list to take less or more: all the windows in view, unless
  // the user says otherwise.
  function renderWhat(windows) {
    const visible = windows.filter(win => !win.minimized);
    document.getElementById('what-row').classList.toggle('hidden', windows.length === 0);
    const minimized = windows.length - visible.length;
    what.textContent = `${plural(visible.length, 'window')}, ${plural(visible.reduce((n, win) => n + win.tabs, 0), 'tab')}.${minimized ? ' ' + t('Left out: {what}.', { what: plural(minimized, 'minimized window') }) : ''}`;
    choose.onclick = () => {
      picked = picked ? null : UI.windowList(windows, win => !win.minimized);
      choices.replaceChildren(...(picked ? [picked.node] : []));
      choices.classList.toggle('hidden', !picked);
      choose.setAttribute('aria-expanded', String(Boolean(picked)));
      choose.textContent = picked ? t('Take all those in view') : t('Choose');
    };
  }

  matchUpdate.addEventListener('click', async () => {
    if (!matchedName) return;
    const response = await UI.updateLayout(matchedName);
    if (!response) return;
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
    const windows = picked ? picked.chosen() : undefined;
    if (windows && !windows.length) {
      nameError.textContent = t('Choose at least one window.');
      return;
    }
    const response = await send({ action: 'saveCurrentLayout', presetName: name, windows });
    if (response.success) {
      toast(response.message, 'success');
      nameInput.value = '';
      if (picked) choose.click();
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

  nameInput.focus();
  renderScreens();
  renderQuick();
  renderUndo();
  renderSmart();
  renderDivisions();
  const { say } = await chrome.storage.session.get('say');
  if (say) {
    chrome.storage.session.remove('say');
    if (Date.now() - say.at < 60000) toast(say.message, 'error');
  }
});
