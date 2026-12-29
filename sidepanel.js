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
  const libraryList = document.getElementById('library-list');
  const fitToggle = document.getElementById('fit');
  const lazyToggle = document.getElementById('lazy');
  const themeSelect = document.getElementById('theme');
  const slotList = document.getElementById('slot-list');

  let presets = {};
  let slots = {};
  let shortcutNames = [];
  let currentSignature = null;
  let screensNow = null; // the set of screens connected now, as the Screens tab knows it
  let programsOffered = false; // other programs can be part of a layout: only on Windows
  let screensDismissed = false;
  let highlightName = null;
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
    if (name === 'library') renderLibrary();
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
    const [presetResponse, displayResponse, slotResponse, screensResponse, offered] = await Promise.all([
      send({ action: 'getPresets' }), send({ action: 'getDisplays' }), send({ action: 'getShortcutSlots' }), send({ action: 'getScreens' }), ProgramsBox.isOffered(),
    ]);
    programsOffered = offered;
    if (presetResponse.status === 'success') presets = presetResponse.presets;
    if (displayResponse.status === 'success') currentSignature = displayResponse.signature;
    if (slotResponse.status === 'success') slots = slotResponse.slots;
    screensNow = screensResponse.status === 'success' && screensResponse.mode !== 'off' ? screensResponse.setups.find(setup => setup.key === screensResponse.current) : null;
    shortcutNames = WLM.shortcutTargets(presets, slots);
    renderPresets();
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
    return h('details', { class: 'tab-details' },
      h('summary', { text: t('Show {tabs}', { tabs: plural(entry.windows.reduce((n, w) => n + w.tabs.length, 0), 'tab') }) }),
      h('ul', { class: 'tab-tree' }, ...lines));
  }

  function presetCard(name) {
    const entry = presets[name];
    const changed = !entry.reference && currentSignature && WLM.displaySignature(entry.displays) !== currentSignature;
    const slot = slotOf(name);
    const menuItem = (iconName, label, onclick, { disabled = false, danger = false, current = false } = {}) => h('button', {
      type: 'button', role: 'menuitem', class: danger ? 'danger' : '', disabled,
      'aria-current': current ? 'true' : null,
      onclick,
    }, icon(iconName), label, current ? h('span', { class: 'menu-note', text: t('current') }) : null);

    const slotItems = [1, 2, 3].map(index => menuItem('keyboard', t('Shortcut {n}', { n: index }),
      () => setSlot(index, name), { current: slot === index }));
    if (slot) slotItems.push(menuItem('close', t('Remove shortcut'), () => setSlot(slot, null)));

    const single = entry.windows.filter(win => win.tabs.length === 1);
    const allCompact = single.length > 0 && single.every(win => win.compact);
    const linked = Boolean(screensNow) && screensNow.then === 'layout' && screensNow.layout === name;

    const menu = h('details', { class: 'menu' },
      h('summary', { class: 'btn btn-ghost btn-icon', title: t('More actions'), 'aria-label': t('More actions for {name}', { name }), 'aria-haspopup': 'menu' }, icon('more')),
      h('div', { class: 'menu-panel', role: 'menu' },
        menuItem('apply', t('Apply and close the others'), () => applyPreset(name, 'close_all')),
        menuItem('external', t('Open a new copy'), () => applyPreset(name, 'merge')),
        screensNow ? menuItem('screens', linked ? t('Stop opening it by itself here') : t('Open it by itself on these screens'), () => openByItself(name, !linked)) : null,
        single.length ? menuItem('compact', allCompact ? t('Windows with tabs and address bar') : t('Compact windows'), () => setCompact(name, null, !allCompact)) : null,
        h('div', { class: 'menu-sep', role: 'separator' }),
        programsOffered ? menuItem('layers', t('Other programs…'), () => choosePrograms(name)) : null,
        menuItem('rename', t('Rename'), () => renamePreset(name)),
        menuItem('copy', t('Duplicate'), () => duplicatePreset(name)),
        menuItem('history', t('Previous version'), () => revertPreset(name), { disabled: entry.history.length === 0 }),
        h('div', { class: 'menu-sep', role: 'separator' }),
        h('div', { class: 'menu-label', text: t('Keyboard shortcut') }),
        ...slotItems,
        h('div', { class: 'menu-sep', role: 'separator' }),
        menuItem('trash', t('Delete'), () => deletePreset(name), { danger: true }),
      ),
    );

    const card = h('article', { class: 'preset' + (highlightName === name ? ' highlight' : ''), 'data-name': name },
      preview(entry, { width: 96, height: 60 }),
      h('div', { class: 'preset-body' },
        h('div', { class: 'preset-name-row' },
          h('span', { class: 'preset-name', title: name, text: name }),
          linked ? h('span', { class: 'badge', title: t('It opens when these screens connect or Chrome starts.'), text: t('By itself') }) : null,
          slot ? h('span', { class: 'badge', title: t('Ctrl+Shift+{n} (Command+Shift+{n} on Mac)', { n: slot }), text: t('Shortcut {n}', { n: slot }) }) : null),
        h('div', { class: 'preset-meta', text: summaryLine(entry) }),
        h('div', { class: 'preset-meta', text: t('Saved {date}', { date: formatDate(entry.savedAt) }) + (entry.updatedAt !== entry.savedAt ? ' · ' + t('updated {date}', { date: formatDate(entry.updatedAt) }) : '') }),
        changed ? h('div', { class: 'flag', text: t('Screens differ: will be scaled') }) : null,
        entry.reference ? h('div', { class: 'preset-meta', text: t('Library layout, scaled to this screen') }) : null,
        h('div', { class: 'preset-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => applyPreset(name), 'aria-label': t('Apply {name}', { name }) }, icon('apply'), t('Apply')),
          h('button', { class: 'btn', type: 'button', onclick: () => updatePreset(name), 'aria-label': t('Update {name} with the current layout', { name }) }, icon('update'), t('Update')),
          menu,
        ),
      ),
      tabList(name, entry),
    );
    return card;
  }

  function renderPresets() {
    renderScreensBanner();
    const names = WLM.searchPresets(presets, searchInput.value);
    presetList.replaceChildren();
    if (Object.keys(presets).length === 0) {
      presetList.append(h('div', { class: 'empty' },
        UI.emptyArt(),
        h('h2', { text: t('Nothing saved yet') }),
        h('p', { text: t('Arrange your windows the way you like them, then press Capture. Or start from the Library.') })));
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

  // Name validation shared by Capture and Rename. Returns an error message or null.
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
    const name = await promptDialog({
      title: t('Save current layout'), label: t('Name'), value: suggestName(), confirmLabel: t('Save'),
      validate: value => nameError(value),
    });
    if (!name) return;
    const response = await send({ action: 'saveCurrentLayout', presetName: name });
    toast(response.message, response.success ? 'success' : 'error');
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
    if (await ProgramsBox.choose(name, presets[name])) loadPresets();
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

  function updatePreset(name) {
    return report(send({ action: 'updateCurrentLayout', presetName: name }));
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
    toast(response.message || t('It no longer opens by itself.'), response.success ? 'success' : 'error');
    loadPresets();
  }

  async function setSlot(index, name) {
    const response = await send({ action: 'setShortcutSlot', index, presetName: name });
    toast(response.message, response.success ? 'success' : 'error');
    loadPresets();
  }

  searchInput.addEventListener('input', () => { visibleCount = PAGE_SIZE; renderPresets(); });
  const captureButton = document.getElementById('capture');
  captureButton.replaceChildren(icon('plus'), t('Capture'));
  captureButton.addEventListener('click', captureNew);

  // ---- Library ------------------------------------------------------------
  // Ready-made layouts, described as parts of a screen: see lib/shapes.js. The
  // ones made for the screens connected now come first, drawn on them.
  const jobSelect = document.getElementById('job');
  let library = null;

  async function loadLibrary() {
    if (library) return library;
    try {
      library = await (await fetch('library/templates.json')).json();
    } catch (error) {
      toast(t('Could not load the library: {error}', { error: error.message }), 'error');
      return { jobs: {}, templates: [] };
    }
    const inLanguage = texts => texts[I18N.language()] || texts.en;
    library.templates = library.templates.map(template => ({ ...template, ...inLanguage(template) }));
    jobSelect.replaceChildren(h('option', { value: '', text: t('All kinds of work') }),
      ...Object.entries(library.jobs).map(([job, texts]) => h('option', { value: job, text: inLanguage(texts) })));
    return library;
  }

  function screenName(screen) {
    const form = WLM_SHAPES.formOf(screen);
    if (form === 'tall') return t('Upright monitor');
    if (form === 'wide') return t('Ultrawide');
    if (form === 'very-wide') return t('Super ultrawide');
    return [t('Laptop'), t('Monitor'), t('Large monitor')][WLM_SHAPES.sizeOf(screen)];
  }

  // "Laptop + 2 × Monitor"
  function screenNames(screens) {
    const names = screens.map(screenName);
    return [...new Set(names)].map((name) => {
      const n = names.filter(other => other === name).length;
      return n > 1 ? `${n} × ${name}` : name;
    }).join(' + ');
  }

  async function renderLibrary() {
    const [{ templates }, { displays }] = await Promise.all([loadLibrary(), send({ action: 'getDisplays' })]);
    const items = templates.filter(({ job }) => !jobSelect.value || job === jobSelect.value)
      .map(template => ({ template, fit: WLM_SHAPES.fit(template, displays) }))
      .sort((a, b) => (b.fit ? b.fit.score : 0) - (a.fit ? a.fit.score : 0));
    const cards = list => h('div', { class: 'library-grid' }, ...list.map(item => libraryCard(item, displays)));
    const mine = items.filter(({ fit }) => fit && fit.same);
    const close = items.filter(({ fit }) => fit && !fit.same);
    const others = items.filter(({ fit }) => !fit);
    libraryList.replaceChildren(...[
      h('h2', { class: 'card-title', text: t('For your screens: {screens}', { screens: screenNames(displays.map(({ bounds }) => bounds)) }) }),
      mine.length ? cards(mine) : h('p', { class: 'muted', text: t('Nothing made exactly for these. The ones below adapt.') }),
      close.length ? h('h2', { class: 'card-title', text: t('They adapt to your screens') }) : null,
      close.length ? cards(close) : null,
      others.length ? h('details', { class: 'library-others' }, h('summary', { text: t('For other screens ({n})', { n: others.length }) }), cards(others)) : null,
    ].filter(Boolean));
  }

  function libraryCard({ template, fit }, displays) {
    const { name, what } = template;
    // Drawn where the windows would go: on the screens of whoever is looking.
    const layout = fit ? { ...WLM_SHAPES.place(template, fit.displays), displays } : WLM_SHAPES.asDrawn(template);
    const roomy = layout.windows.filter(win => win.width >= WLM_SHAPES.MIN_ORDINARY_PX);
    return h('article', { class: 'library-card', 'data-id': template.id },
      preview(layout, { width: 340, height: 116 }),
      h('div', { class: 'row' }, h('h3', { class: 'grow', text: name }), h('span', { class: 'badge', text: screenNames(template.screens) })),
      h('p', { text: what }),
      h('div', { class: 'preset-actions' },
        fit && roomy.length > 1
          ? h('button', { class: 'btn', type: 'button', title: t('Puts the windows open now into this shape. No page opens or closes.'), 'aria-label': t('Arrange my windows like {name}', { name }),
              onclick: () => arrangeLike(name, layout.windows) }, icon('library'), t('Arrange my windows'))
          : null,
        h('button', { class: 'btn', type: 'button', title: t('With its example pages. Change them as you like.'), 'aria-label': t('Add {name} to my layouts', { name }),
          onclick: () => addFromLibrary(name, layout, !fit) }, icon('plus'), t('Add'))));
  }

  // The windows open now, in the shape of a ready-made layout.
  async function arrangeLike(name, places) {
    const response = await send({ action: 'useShape', name, places, keepWindowId: await currentWindowId() });
    toast(response.message, response.success ? 'success' : 'error', response.success ? { label: t('Undo'), onClick: undoLastApply } : null);
    refreshApplyBanner();
  }

  // elsewhere: made for screens that are not here, so it is scaled wherever it is used.
  async function addFromLibrary(name, layoutData, elsewhere) {
    const response = await send({ action: 'installPreset', presetName: name, layoutData, reference: elsewhere });
    if (!response.success) return toast(response.message, 'error');
    await loadPresets();
    toast(t('Added "{name}".', { name: response.name }), 'success', {
      label: t('View'),
      onClick: () => { highlightName = response.name; selectTab('presets'); },
    });
  }

  jobSelect.addEventListener('change', renderLibrary);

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
  document.getElementById('shortcuts').addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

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

  function renderSlots() {
    slotList.replaceChildren();
    [1, 2, 3].forEach((index, i) => {
      slotList.append(h('li', {},
        h('kbd', { text: t('Ctrl+Shift+{n}', { n: index }) }),
        h('span', { text: shortcutNames[i] ? ` → ${shortcutNames[i]}` : ' → ' + t('no layout yet') })));
    });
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
    if (!file) return toast(t('Choose a JSON file first.'), 'error');
    const reader = new FileReader();
    reader.onerror = () => toast(t('Could not read that file.'), 'error');
    reader.onload = async () => {
      let data;
      try {
        data = JSON.parse(reader.result);
      } catch (error) {
        return toast(t('That file is not valid JSON.'), 'error');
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
  loadSettings();
  renderAbout();
  refreshApplyBanner();
  loadPresets().then(openRequestedTab);
});
