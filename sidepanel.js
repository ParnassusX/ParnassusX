document.addEventListener('DOMContentLoaded', async () => {
  const { send, h, icon, preview, toast, summaryLine, applySummary, formatDate, promptDialog, plural, siteLink } = UI;
  await UI.ready();

  const tabs = [...document.querySelectorAll('.tab')];
  const panels = { presets: 'panel-presets', library: 'panel-library', screens: 'panel-screens', settings: 'panel-settings' };
  const presetList = document.getElementById('preset-list');
  const searchInput = document.getElementById('search');
  const changeBanner = document.getElementById('change-banner');
  const undoBanner = document.getElementById('undo-banner');
  const screensBanner = document.getElementById('screens-banner');
  const fitToggle = document.getElementById('fit');
  const lazyToggle = document.getElementById('lazy');
  const themeSelect = document.getElementById('theme');
  const slotList = document.getElementById('slot-list');

  let presets = {};
  let slots = {};
  let shortcutNames = [];
  let shortcutKeys = ['', '', '']; // as chosen in Chrome
  let currentSignature = null;
  let screensNow = null; // the set of screens connected now, as the Screens tab knows it
  let programsOffered = false; // other programs can be part of a layout: only on Windows
  let screensDismissed = false;
  let highlightName = null;
  const expanded = new Set(); // layouts whose tabs are listed
  const PAGE_SIZE = 50;
  let visibleCount = PAGE_SIZE;

  // ---- Tabs ---------------------------------------------------------------
  function selectTab(name) {
    for (const tab of tabs) {
      const active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(panels[tab.dataset.tab]).hidden = !active;
    }
    if (name === 'presets') renderPresets();
    if (name === 'library') LibraryTab.render();
    if (name === 'screens') ScreensTab.render();
    if (name === 'settings') renderSlots();
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(index + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      selectTab(next.dataset.tab);
    });
  });

  // ---- Banners ------------------------------------------------------------
  function banner(el, { iconName, text, actionLabel, onAction, onDismiss }) {
    el.classList.remove('hidden');
    // replaceChildren() would print null as text, so build the list without gaps.
    el.replaceChildren(...[
      icon(iconName),
      h('p', { text }),
      actionLabel ? h('button', { class: 'btn', type: 'button', onclick: onAction }, actionLabel) : null,
      onDismiss ? h('button', { class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': t('Dismiss'), onclick: onDismiss }, icon('close')) : null,
    ].filter(Boolean));
  }
  function hideBanner(el) {
    el.classList.add('hidden');
    el.replaceChildren();
  }

  // Undo for preset edits (delete, update, rename, import, ...).
  async function refreshChangeBanner() {
    const { undo } = await send({ action: 'getUndoInfo' });
    if (!undo) return hideBanner(changeBanner);
    banner(changeBanner, {
      iconName: 'undo',
      text: undo.label,
      actionLabel: t('Undo'),
      onAction: async () => {
        const response = await send({ action: 'undoPresetChange' });
        toast(response.message, response.success ? 'success' : 'error');
        loadPresets();
      },
    });
  }

  // Undo for the last time a layout was applied.
  async function refreshApplyBanner() {
    const { session } = await send({ action: 'getLastSession' });
    if (!session) return hideBanner(undoBanner);
    banner(undoBanner, { iconName: 'undo', text: applySummary(session), actionLabel: t('Undo'), onAction: undoLastApply });
  }

  function renderScreensBanner() {
    const changed = currentSignature && Object.values(presets).some(p => !p.reference && WLM.displaySignature(p.displays) !== currentSignature);
    if (!changed || screensDismissed) return hideBanner(screensBanner);
    banner(screensBanner, {
      iconName: 'warning',
      text: t('Your screens differ from when some layouts were saved. Those layouts are scaled to fit.'),
      onDismiss: () => { screensDismissed = true; renderScreensBanner(); },
    });
  }

  // ---- Presets ------------------------------------------------------------
  async function loadPresets() {
    const [presetResponse, displayResponse, slotResponse, screensResponse, offered, keys] = await Promise.all([
      send({ action: 'getPresets' }), send({ action: 'getDisplays' }), send({ action: 'getShortcutSlots' }), send({ action: 'getScreens' }), typeof ProgramsBox !== 'undefined' && ProgramsBox.isOffered(), UI.shortcutKeys(),
    ]);
    shortcutKeys = keys;
    programsOffered = offered;
    if (presetResponse.status === 'success') presets = presetResponse.presets;
    if (displayResponse.status === 'success') currentSignature = displayResponse.signature;
    if (slotResponse.status === 'success') slots = slotResponse.slots;
    screensNow = screensResponse.status === 'success' && screensResponse.mode !== 'off' ? screensResponse.setups.find(setup => setup.key === screensResponse.current) : null;
    shortcutNames = WLM.shortcutTargets(presets, slots);
    renderPresets();
    if (!document.getElementById('panel-settings').hidden) renderSlots();
    refreshChangeBanner();
  }

  function slotOf(name) {
    const index = shortcutNames.indexOf(name);
    return index === -1 ? null : index + 1;
  }

  function tabList(name, entry) {
    const lines = entry.windows.flatMap((win, w) => [
      h('li', { class: 'tab-window' },
        h('span', { text: win.state !== 'normal' ? t('Window {n} ({state})', { n: w + 1, state: t(win.state) }) : t('Window {n}', { n: w + 1 }) }),
        win.tabs.length === 1
          ? h('button', { class: 'chip', type: 'button', 'aria-pressed': String(win.compact === true), title: t('No tabs and no address bar: the page gets the whole window, however small.'),
              'aria-label': t('Window {n}: compact', { n: w + 1 }), onclick: () => setCompact(name, w, !win.compact) }, t('compact'))
          : null,
        entry.windows.length > 1
          ? h('button', { class: 'btn btn-ghost btn-icon window-remove', type: 'button', title: t('Remove this window from the layout'), 'aria-label': t('Remove window {n} from {name}', { n: w + 1, name }),
              onclick: () => report(send({ action: 'removeWindow', presetName: name, windowIndex: w })) }, icon('trash'))
          : null),
      ...win.tabs.map((tab, ti) => h('li', { class: 'tab-line' + (tab.pinned ? ' pinned' : ''), title: tab.url },
        h('span', { class: 'tab-text' }, tab.pinned ? h('span', { class: 'pin-mark', 'aria-label': t('pinned') }, '● ') : null, h('span', { text: tab.title || tab.url })),
        entry.windows.reduce((n, x) => n + x.tabs.length, 0) > 1
          ? h('button', { class: 'btn btn-ghost btn-icon tab-remove', type: 'button', title: t('Remove this tab from the layout'), 'aria-label': t('Remove {tab} from {name}', { tab: tab.title || tab.url, name }),
              onclick: () => removeTab(name, w, ti) }, icon('close'))
          : null)),
    ]);
    if (entry.programs) {
      lines.push(h('li', { class: 'tab-window' }, h('span', { text: t('Other programs') })),
        ...entry.programs.map(program => h('li', { class: 'tab-line' }, h('span', { class: 'tab-text', text: program.name }))));
    }
    return h('details', { class: 'tab-details', open: expanded.has(name), ontoggle: event => (event.target.open ? expanded.add(name) : expanded.delete(name)) },
      h('summary', { text: t('Show {tabs}', { tabs: plural(entry.windows.reduce((n, w) => n + w.tabs.length, 0), 'tab') }) }),
      h('ul', { class: 'tab-tree' }, ...lines));
  }

  function presetCard(name) {
    const entry = presets[name];
    const changed = !entry.reference && currentSignature && WLM.displaySignature(entry.displays) !== currentSignature;
    const slot = slotOf(name);
    const keys = slot && shortcutKeys[slot - 1];
    const menuItem = (iconName, label, onclick, { disabled = false, danger = false } = {}) => h('button', { type: 'button', role: 'menuitem', class: danger ? 'danger' : '', disabled, onclick }, icon(iconName), label);

    const single = entry.windows.filter(win => win.tabs.length === 1);
    const allCompact = single.length > 0 && single.every(win => win.compact);
    const linked = Boolean(screensNow) && screensNow.then === 'layout' && screensNow.layout === name;

    const menu = h('details', { class: 'menu' },
      h('summary', { class: 'btn btn-ghost btn-icon', title: t('More actions'), 'aria-label': t('More actions for {name}', { name }), 'aria-haspopup': 'menu' }, icon('more')),
      h('div', { class: 'menu-panel', role: 'menu' },
        menuItem('apply', t('Apply and close the others'), () => applyPreset(name, 'close_all')),
        menuItem('external', t('Open a new copy'), () => applyPreset(name, 'merge')),
        screensNow ? menuItem('screens', linked ? t('Stop opening automatically here') : t('Open automatically on these screens'), () => openByItself(name, !linked)) : null,
        menuItem('history', entry.when ? t('Opens at {time}…', { time: WLM.timeOf(entry.when) }) : t('Open at a set time…'), () => chooseTime(name)),
        menuItem('external', t('Open it from elsewhere…'), () => showLink(name)),
        single.length ? menuItem('compact', allCompact ? t('Windows with tabs and address bar') : t('Compact windows'), () => setCompact(name, null, !allCompact)) : null,
        h('div', { class: 'menu-sep', role: 'separator' }),
        programsOffered ? menuItem('layers', t('Other programs…'), () => choosePrograms(name)) : null,
        menuItem('rename', t('Rename'), () => renamePreset(name)),
        menuItem('copy', t('Duplicate'), () => duplicatePreset(name)),
        menuItem('undo', t('Previous version'), () => revertPreset(name), { disabled: entry.history.length === 0 }),
        menuItem('keyboard', t('Keyboard shortcut…'), () => { selectTab('settings'); document.getElementById('slot-list').scrollIntoView({ block: 'center' }); slotList.querySelector('select').focus(); }),
        h('div', { class: 'menu-sep', role: 'separator' }),
        menuItem('trash', t('Delete'), () => deletePreset(name), { danger: true }),
      ),
    );

    const card = h('article', { class: 'preset' + (highlightName === name ? ' highlight' : ''), 'data-name': name },
      preview(entry, { width: 96, height: 60 }),
      h('div', { class: 'preset-body' },
        h('div', { class: 'preset-name-row' },
          h('span', { class: 'preset-name', title: name, text: name }),
          linked ? h('span', { class: 'badge', title: t('It opens when these screens connect or Chrome starts.'), text: t('Automatic') }) : null,
          entry.when ? h('span', { class: 'badge', title: t('It opens at this time, if Chrome is running.'), text: WLM.timeOf(entry.when) }) : null,
          keys ? h('span', { class: 'badge', text: keys }) : null,
          menu),
        h('div', { class: 'preset-meta', text: summaryLine(entry) }),
        h('div', { class: 'preset-meta', text: t('Saved {date}', { date: formatDate(entry.savedAt) }) + (entry.updatedAt !== entry.savedAt ? ' · ' + t('updated {date}', { date: formatDate(entry.updatedAt) }) : '') }),
        changed ? h('div', { class: 'flag', text: t('Screens differ: will be scaled') }) : null,
        entry.reference ? h('div', { class: 'preset-meta', text: t('Library layout, scaled to this screen') }) : null,
        h('div', { class: 'preset-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => applyPreset(name), 'aria-label': t('Apply {name}', { name }) }, icon('apply'), t('Apply')),
          h('button', { class: 'btn', type: 'button', onclick: () => updatePreset(name), 'aria-label': t('Update {name} with the current layout', { name }) }, icon('update'), t('Update')),
        ),
      ),
      tabList(name, entry),
    );
    return card;
  }

  const renderPresets = () => UI.redraw(presetList, drawPresets);
  function drawPresets() {
    renderScreensBanner();
    const names = WLM.searchPresets(presets, searchInput.value);
    presetList.replaceChildren();
    if (Object.keys(presets).length === 0) {
      presetList.append(h('div', { class: 'empty' },
        UI.emptyArt(),
        h('h2', { text: t('Nothing saved yet') }),
        h('p', { text: t('Arrange your windows the way you like them, then press Save. Or start from the Library.') })));
      return;
    }
    if (names.length === 0) {
      presetList.append(h('p', { class: 'muted', text: t('Nothing matches "{query}".', { query: searchInput.value.trim() }) }));
      return;
    }
    if (highlightName && names.indexOf(highlightName) >= visibleCount) visibleCount = names.indexOf(highlightName) + 1;
    names.slice(0, visibleCount).forEach(name => presetList.append(presetCard(name)));
    if (names.length > visibleCount) {
      const remaining = names.length - visibleCount;
      presetList.append(h('button', { class: 'btn btn-block', type: 'button', onclick: () => { visibleCount += PAGE_SIZE; renderPresets(); } },
        t('Show {n} more ({remaining} not shown)', { n: Math.min(remaining, PAGE_SIZE), remaining })));
    }
    if (highlightName) {
      const node = presetList.querySelector(`[data-name="${CSS.escape(highlightName)}"]`);
      if (node) node.scrollIntoView({ block: 'nearest' });
      highlightName = null;
    }
  }

  // Name validation shared by Save and Rename. Returns an error message or null.
  function nameError(value, ignore = null) {
    if (!value) return t('Enter a name.');
    if (value !== ignore && Object.prototype.hasOwnProperty.call(presets, value)) return t('That name is already used. Pick another.');
    return null;
  }

  function suggestName() {
    for (let i = 1; i < 1000; i++) {
      const candidate = i === 1 ? t('Layout') : `${t('Layout')} ${i}`;
      if (!presets[candidate]) return candidate;
    }
    return '';
  }

  async function captureNew() {
    const { status, message, windows = [] } = await send({ action: 'captureLayout' });
    if (status !== 'success') return toast(message, 'error');
    const list = UI.windowList(windows, win => !win.minimized);
    const name = await promptDialog({
      title: t('Save current layout'), label: t('Name'), value: suggestName(), confirmLabel: t('Save'), extra: windows.length > 1 ? list.node : null,
      validate: value => nameError(value) || (windows.length && !list.chosen().length ? t('Choose at least one window.') : null),
    });
    if (!name) return;
    const response = await send({ action: 'saveCurrentLayout', presetName: name, windows: list.chosen() });
    const offer = response.success && screensNow && !(screensNow.then === 'layout' && screensNow.layout === name);
    toast(response.message, response.success ? 'success' : 'error', offer ? { label: t('Open automatically here'), onClick: () => openByItself(name, true) } : null);
    if (response.success) loadPresets();
  }

  // behavior is only given when the menu asks for something else than the default.
  async function applyPreset(name, behavior) {
    const response = await send({ action: 'applyPreset', presetName: name, behavior, keepWindowId: await currentWindowId() });
    toast(response.message, response.success ? 'success' : 'error');
    refreshApplyBanner();
    loadPresets();
    if (!response.programs) return;
    const programs = await send({ action: 'programsDone' }); // slow ones take many seconds
    toast(programs.message, programs.success ? 'success' : 'error');
    refreshApplyBanner();
  }

  async function choosePrograms(name) {
    if (presets[name] && await ProgramsBox.choose(name, presets[name])) loadPresets();
  }

  async function undoLastApply() {
    const response = await send({ action: 'undoLastApply' });
    toast(response.message, response.success ? 'success' : 'error');
    refreshApplyBanner();
  }

  async function currentWindowId() {
    return new Promise(resolve => chrome.windows.getCurrent(win => resolve(win && win.id)));
  }

  async function report(promise) {
    const response = await promise;
    toast(response.message, response.success ? 'success' : 'error');
    if (response.success) loadPresets();
    return response;
  }

  async function updatePreset(name) {
    const response = await UI.updateLayout(name);
    return response && report(response);
  }

  async function renamePreset(name) {
    const newName = await promptDialog({
      title: t('Rename layout'), label: t('Name'), value: name, confirmLabel: t('Rename'),
      validate: value => nameError(value, name),
    });
    if (!newName || newName === name) return;
    return report(send({ action: 'renamePreset', presetName: name, newName }));
  }

  function duplicatePreset(name) {
    return report(send({ action: 'duplicatePreset', presetName: name }));
  }

  function revertPreset(name) {
    return report(send({ action: 'revertPreset', presetName: name }));
  }

  // Deleting is immediate and reversible: the change banner offers Undo.
  function deletePreset(name) {
    return report(send({ action: 'deletePreset', presetName: name }));
  }

  function removeTab(name, windowIndex, tabIndex) {
    return report(send({ action: 'removeTab', presetName: name, windowIndex, tabIndex }));
  }

  const setCompact = (name, windowIndex, compact) => report(send({ action: 'setCompact', presetName: name, windowIndex, compact }));

  async function openByItself(name, on) {
    const response = await send({ action: 'setSetupAction', key: screensNow.key, then: on ? 'layout' : 'restore', layout: on ? name : null });
    toast(response.message || t('It no longer opens automatically.'), response.success ? 'success' : 'error');
    loadPresets();
  }

  // ---- At a time, and from elsewhere --------------------------------------

  // Monday first. 4 January 2026 was a Sunday.
  const DAYS = [1, 2, 3, 4, 5, 6, 0].map(day => ({ day, name: new Date(2026, 0, 4 + day).toLocaleDateString(I18N.language(), { weekday: 'short' }) }));

  async function chooseTime(name) {
    const now = presets[name].when;
    const when = await UI.dialogBox(t('Open "{name}" at a set time', { name }), (box, close) => {
      const time = h('input', { type: 'time', required: true, value: now ? WLM.timeOf(now) : '09:00', 'aria-label': t('Time') });
      const days = DAYS.map(({ day, name: label }) => ({ day, box: h('input', { type: 'checkbox', checked: now ? now.days.includes(day) : day > 0 && day < 6 }), label }));
      const error = h('p', { class: 'field-error', role: 'alert' });
      const save = h('button', { class: 'btn btn-primary', type: 'button', text: t('Save'), onclick: () => {
        const [hours, minutes] = time.value.split(':').map(Number);
        const chosen = days.filter(({ box: ticked }) => ticked.checked).map(({ day }) => day);
        if (!time.value || !chosen.length) error.textContent = t('Choose a time and at least one day.');
        else close({ days: chosen, minutes: hours * 60 + minutes });
      } });
      box.append(...[
        h('p', { text: t('It opens on these days, if Chrome is running. Nothing is closed, and a full-screen window stays in front.') }), time,
        h('div', { class: 'days' }, ...days.map(({ box: ticked, label }) => h('label', { class: 'day' }, ticked, label))), error,
        h('div', { class: 'dialog-actions' }, now ? h('button', { class: 'btn', type: 'button', text: t('Remove the time'), onclick: () => close(false) }) : null, UI.cancelButton(close), save)]);
      time.focus();
    });
    if (when !== null) report(send({ action: 'setWhen', presetName: name, when: when || null }));
  }

  // The address of a layout: see open.js. The command is for Windows, where a shortcut or
  // a scheduled task needs one.
  async function showLink(name) {
    const { links = [] } = await send({ action: 'getLinks' });
    const address = ({ code }) => chrome.runtime.getURL(`open.html#${code}`);
    const { platform, brands = [] } = navigator.userAgentData || {};
    const [, browser] = [['Microsoft Edge', 'msedge'], ['Brave', 'brave']].find(([brand]) => brands.some(known => known.brand === brand)) || ['', 'chrome'];
    const command = link => `cmd /c start ${browser} "${address(link)}"`;
    const onWindows = platform === 'Windows';
    const link = links.find(one => one.name === name);
    // What an assistant has to know, for all the layouts at once.
    const briefing = [
      onWindows ? t('These commands open my browser windows, arranged as I like them. They move what is open, open what is missing and close nothing:') : t('These addresses, opened in my browser, open my windows arranged as I like them. They move what is open, open what is missing and close nothing:'),
      ...links.map(one => `- ${one.name}: ${onWindows ? command(one) : address(one)}`)].join('\n');
    return UI.dialogBox(t('Open "{name}" from elsewhere', { name }), (box, close) => {
      const copy = (label, text) => h('button', { class: 'btn', type: 'button', onclick: ({ currentTarget: button }) => navigator.clipboard.writeText(text).then(() => button.replaceChildren(icon('check'), t('Copied')), () => {}) }, icon('copy'), label);
      const line = (label, text) => {
        const field = h('input', { type: 'text', readonly: true, value: text, 'aria-label': label, onfocus: () => field.select() });
        return h('label', { class: 'field' }, h('span', { text: label }), h('div', { class: 'row' }, field, copy(t('Copy'), text)));
      };
      box.append(...[
        h('p', { text: t('Its address opens it from a bookmark, a script or a scheduled task. Nothing is closed, and no website can use it.') }),
        line(t('Address'), address(link)),
        onWindows ? line(t('Command, for a shortcut or a scheduled task'), command(link)) : null,
        h('p', { class: 'muted small', text: t('With more than one Chrome profile, it opens in the one used last.') }),
        h('p', { text: t('Do you use an AI assistant that can run commands on this computer? Give it the list of your layouts.') }),
        h('div', { class: 'row' }, copy(t('Copy for the assistant'), briefing)),
        h('p', { class: 'muted small', text: t('In the address bar: write sash, press Tab or Space, then the name.') }),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn btn-primary', type: 'button', text: t('Done'), onclick: () => close(null) }))].filter(Boolean));
      box.querySelector('input').focus();
    });
  }

  async function setSlot(index, name) {
    const response = await send({ action: 'setShortcutSlot', index, presetName: name });
    const noKeys = response.success && name && !shortcutKeys[index - 1];
    toast(response.message, response.success ? 'success' : 'error', noKeys ? { label: t('Choose its keys'), onClick: UI.openShortcutSettings } : null);
    loadPresets();
  }

  searchInput.addEventListener('input', () => { visibleCount = PAGE_SIZE; renderPresets(); });
  const captureButton = document.getElementById('capture');
  captureButton.replaceChildren(icon('plus'), t('Save'));
  captureButton.addEventListener('click', captureNew);

  // ---- Settings -----------------------------------------------------------
  function applyTheme(value) {
    if (value === 'light' || value === 'dark') document.documentElement.dataset.theme = value;
    else delete document.documentElement.dataset.theme;
  }

  async function loadSettings() {
    const items = await chrome.storage.sync.get({ presetBehavior: 'arrange', fitToScreens: true, lazyTabs: true, theme: 'system' });
    const radio = document.querySelector(`input[name="behavior"][value="${CSS.escape(items.presetBehavior)}"]`) || document.querySelector('input[name="behavior"][value="arrange"]');
    radio.checked = true;
    fitToggle.checked = items.fitToScreens !== false;
    lazyToggle.checked = items.lazyTabs !== false;
    themeSelect.value = items.theme;
    applyTheme(items.theme);
  }

  // Settings apply at once; the control itself shows the new state, so no toast.
  document.querySelectorAll('input[name="behavior"]').forEach(radio => radio.addEventListener('change', () => {
    chrome.storage.sync.set({ presetBehavior: radio.value });
  }));
  lazyToggle.addEventListener('change', () => chrome.storage.sync.set({ lazyTabs: lazyToggle.checked }));
  fitToggle.addEventListener('change', () => chrome.storage.sync.set({ fitToScreens: fitToggle.checked }));
  themeSelect.addEventListener('change', () => {
    chrome.storage.sync.set({ theme: themeSelect.value });
    applyTheme(themeSelect.value);
  });
  document.getElementById('shortcuts').addEventListener('click', UI.openShortcutSettings);

  // Version, and how to reach whoever makes it. Links appear once lib/config.js
  // has an address to point to.
  function renderAbout() {
    const { brand, contactEmail, checkoutUrl } = WLM_CONFIG;
    const { version } = chrome.runtime.getManifest();
    document.getElementById('about').replaceChildren(...[
      h('span', { text: `${brand} ${version}` }),
      siteLink(t('Privacy policy'), 'privacy.html'),
      checkoutUrl && siteLink(t('Terms of sale'), 'terms.html'),
      contactEmail && h('a', { href: `mailto:${contactEmail}?subject=${encodeURIComponent(`${brand} ${version}`)}`, target: '_blank', rel: 'noreferrer', text: t('Write to us') }),
    ].filter(Boolean));
  }

  // The keys are chosen in Chrome, what they apply here or in the menu of a layout.
  function renderSlots() {
    slotList.replaceChildren(...[1, 2, 3].map((index, i) => h('li', {},
      h('kbd', { text: shortcutKeys[i] || t('no keys') }),
      h('select', { class: 'grow', 'aria-label': t('Shortcut {n}', { n: index }), onchange: event => setSlot(index, event.target.value || null) },
        h('option', { value: '', text: t('no layout yet') }),
        ...WLM.sortPresetNames(presets).map(name => h('option', { value: name, text: name, selected: shortcutNames[i] === name }))))));
  }

  // ---- Data ---------------------------------------------------------------
  const exportButton = document.getElementById('export');
  const importButton = document.getElementById('import');
  exportButton.replaceChildren(icon('download'), t('Export all layouts'));
  importButton.replaceChildren(icon('upload'), t('Import layouts'));

  exportButton.addEventListener('click', async () => {
    const response = await send({ action: 'getPresets' });
    if (response.status !== 'success') return toast(response.message, 'error');
    const count = Object.keys(response.presets).length;
    if (count === 0) return toast(t('No layouts to export yet.'), 'info');
    const blob = new Blob([JSON.stringify(response.presets, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10);
    const a = h('a', { href: url, download: `window-presets-${stamp}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(t('Exported {layouts}.', { layouts: plural(count, 'layout') }), 'success');
  });

  importButton.addEventListener('click', () => {
    const input = document.getElementById('import-file');
    const file = input.files[0];
    if (!file) return toast(t('Choose a backup file first.'), 'error');
    const reader = new FileReader();
    reader.onerror = () => toast(t('Could not read that file.'), 'error');
    reader.onload = async () => {
      let data;
      try {
        data = JSON.parse(reader.result);
      } catch (error) {
        return toast(t('That file is not a backup of layouts.'), 'error');
      }
      input.value = '';
      await report(send({ action: 'importPresets', data }));
    };
    reader.readAsText(file);
  });

  // Plugging or unplugging a screen changes the scaling, so refresh.
  chrome.system.display.onDisplayChanged.addListener(() => loadPresets());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes.presets || changes.shortcutSlots || changes.undoLog) loadPresets();
      if (changes.lastSession) refreshApplyBanner();
    }
    const screensMoved = (area === 'local' && changes.screenMemory) || (area === 'session' && changes.screenState) || (area === 'sync' && (changes.screenMode || changes.license));
    if (screensMoved && !document.getElementById('panel-screens').hidden && !document.querySelector('#panel-screens details[open], dialog[open], #panel-screens select:focus')) ScreensTab.render();
    if (area === 'session' && changes.openTab && changes.openTab.newValue) openRequestedTab();
  });

  // The popup can ask for a tab before opening the panel.
  async function openRequestedTab() {
    const { openTab } = await chrome.storage.session.get('openTab');
    if (!openTab || !panels[openTab]) return;
    await chrome.storage.session.remove('openTab');
    selectTab(openTab);
  }

  UI.initMenus();
  ScreensTab.init({ layoutNames: () => WLM.sortPresetNames(presets) });
  LibraryTab.init({
    undo: undoLastApply,
    moved: refreshApplyBanner,
    added: async (name, more) => {
      await loadPresets();
      toast(more || t('Added "{name}".', { name }), 'success', { label: t('View'), onClick: () => { highlightName = name; selectTab('presets'); } });
    },
  });
  loadSettings();
  renderAbout();
  refreshApplyBanner();
  await loadPresets();
  openRequestedTab();
  // Back from the restart that follows Chrome's permission: see background/programs.js.
  const goOnWith = new URLSearchParams(location.search).get('programs');
  if (goOnWith) choosePrograms(goOnWith);
});
