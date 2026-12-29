// The Library tab of the side panel: a layout written in words, and the ready-made ones.
// Both are drawn on the screens of whoever is looking, before anything moves.
const LibraryTab = (() => {
  const { send, h, icon, preview, toast } = UI;
  const byId = id => document.getElementById(id);
  // Set by sidepanel.js: what to do after a layout was added, or windows were moved.
  let after = { added: () => {}, moved: () => {}, undo: () => {} };

  const currentWindowId = () => new Promise(resolve => chrome.windows.getCurrent(win => resolve(win && win.id)));
  const recentTabs = async () => (await chrome.tabs.query({})).filter(tab => !tab.incognito).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const isRoomy = win => win.width >= WLM_SHAPES.MIN_ORDINARY_PX;

  function moved(response) {
    toast(response.message, response.success ? 'success' : 'error', response.success ? { label: t('Undo'), onClick: after.undo } : null);
    after.moved();
  }

  // The windows open now, in this shape.
  const arrange = async (name, places) => moved(await send({ action: 'useShape', name, places, keepWindowId: await currentWindowId() }));

  // elsewhere: made for screens that are not here, so it is scaled wherever it is used.
  // screens: the key of the ones it should open on by itself.
  async function add(name, layoutData, { elsewhere = false, screens = null } = {}) {
    const response = await send({ action: 'installPreset', presetName: name, layoutData, reference: elsewhere });
    if (!response.success) return toast(response.message, 'error');
    const automatic = screens && await send({ action: 'setSetupAction', key: screens, then: 'layout', layout: response.name });
    after.added(response.name, automatic && automatic.message);
  }

  // ---- Written in words ---------------------------------------------------

  const EXAMPLES = () => [t('WhatsApp small on the right, Gmail large on the left'), t('Claude in the middle, mail and calendar on the sides'), t('Four windows')];

  async function draw() {
    const place = byId('drawn');
    const sentence = byId('sentence').value.trim();
    place.replaceChildren();
    if (!sentence) return byId('sentence').focus();
    const { windows, unknown, always } = WLM_DESCRIBE.read(sentence);
    if (!windows.length) {
      place.append(
        h('p', { class: 'field-error', text: t('I did not understand how to arrange them. Say what goes where, for example:') }),
        h('div', { class: 'row' }, ...EXAMPLES().map(text => h('button', { class: 'chip', type: 'button', text, onclick: () => { byId('sentence').value = text; draw(); } }))));
      return;
    }
    const [{ displays }, tabs, screens] = await Promise.all([send({ action: 'getDisplays' }), recentTabs(), send({ action: 'getScreens' })]);
    const { empty, noScreen, ...layout } = WLM_DESCRIBE.toLayout(windows, displays, tabs);
    const pages = { ...layout, windows: layout.windows.filter(win => win.tabs.length) };
    const name = WLM.suggestName(pages);
    const notes = [
      noScreen ? t('A screen you named is not connected: that part is drawn on another one.') : '',
      empty.length ? t('Not open, and I do not know the address: {names}. Those places stay free.', { names: empty.join(', ') }) : '',
      unknown.filter(word => !empty.some(label => label.includes(word))).length ? t('Not understood: {words}.', { words: unknown.filter(word => !empty.some(label => label.includes(word))).join(', ') }) : '',
    ].filter(Boolean);
    place.append(h('article', { class: 'library-card', id: 'drawing' },
      preview(layout, { width: 340, height: 116 }),
      notes.length ? h('p', { text: notes.join(' ') }) : null,
      h('div', { class: 'preset-actions' },
        pages.windows.length
          ? [
            always && screens.current ? h('button', { class: 'btn btn-primary', type: 'button', id: 'automatic-drawing', onclick: () => add(name, pages, { screens: screens.current }) }, icon('screens'), t('Save it and open it automatically')) : null,
            h('button', { class: always && screens.current ? 'btn' : 'btn btn-primary', type: 'button', id: 'open-drawing', onclick: async () => moved(await send({ action: 'openLayout', name, layoutData: pages, keepWindowId: await currentWindowId() })) }, icon('apply'), t('Open it')),
            h('button', { class: 'btn', type: 'button', id: 'add-drawing', onclick: () => add(name, pages) }, icon('plus'), t('Add to my layouts')),
          ]
          : h('button', { class: 'btn btn-primary', type: 'button', id: 'open-drawing', onclick: () => arrange(sentence, layout.windows) }, icon('library'), t('Arrange my windows')))));
  }

  // ---- Ready-made ---------------------------------------------------------

  let library = null;

  async function load() {
    if (library) return library;
    try {
      library = await (await fetch('library/templates.json')).json();
    } catch (error) {
      toast(t('Could not load the library: {error}', { error: error.message }), 'error');
      return { jobs: {}, templates: [] };
    }
    const inLanguage = texts => texts[I18N.language()] || texts.en;
    library.templates = library.templates.map(template => ({ ...template, ...inLanguage(template), windows: template.windows.map(win => ({ ...win, label: inLanguage(win) })) }));
    byId('jobs').replaceChildren(...Object.values(library.jobs).map(texts => h('option', { value: inLanguage(texts) })));
    for (const template of library.templates) template.found = plain([
      template.name, template.what, ...Object.values(library.jobs[template.job]), template.tv ? 'tv' : screenNames(template.screens),
      `${template.screens.length} ${COUNTED[template.screens.length] || ''} monitor screens schermi`,
      ...template.windows.flatMap(({ label, pages }) => [label, ...pages.map(({ title }) => title)])].join(' '));
    return library;
  }

  // Searching: "avvocato", "excel", "tre monitor". Every word has to be there.
  const COUNTED = { 1: 'uno one', 2: 'due two', 3: 'tre three' };
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matches = (template, query) => plain(query).split(/\s+/).filter(Boolean).every(word => template.found.includes(word));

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

  // Of those that suit the screens equally, first the ones with a place for what the
  // user has open: charts for whoever has charts.
  function byUse(tabs) {
    const open = new Set(tabs.map(({ url }) => WLM_SITES.kindOf(url)).filter(Boolean));
    return ({ windows }) => windows.filter(({ pages }) => pages.some(({ url }) => open.has(WLM_SITES.kindOf(url)))).length / windows.length;
  }

  async function render() {
    const [{ templates }, { displays }, tabs] = await Promise.all([load(), send({ action: 'getDisplays' }), recentTabs()]);
    const query = byId('job').value;
    const useful = byUse(tabs);
    const items = templates.filter(template => matches(template, query))
      .map(template => ({ template, fit: WLM_SHAPES.fit(template, displays), useful: useful(template) }))
      .sort((a, b) => (b.fit ? b.fit.score : 0) - (a.fit ? a.fit.score : 0) || b.useful - a.useful);
    const cards = list => h('div', { class: 'library-grid' }, ...list.map(item => card(item, displays)));
    // Nobody can tell a television from a monitor: those for one are apart.
    const mine = items.filter(({ fit }) => fit && fit.same);
    const close = items.filter(({ template, fit }) => fit && !fit.same && !template.tv);
    const television = items.filter(({ template, fit }) => fit && template.tv);
    const others = items.filter(({ fit }) => !fit);
    const folded = (list, title) => (list.length ? h('details', { class: 'library-others', open: Boolean(query) && !mine.length && !close.length }, h('summary', { text: title }), cards(list)) : null);
    byId('library-list').replaceChildren(...[
      items.length ? null : h('p', { class: 'muted', text: t('Nothing matches "{query}".', { query: query.trim() }) }),
      items.length ? h('h2', { class: 'card-title', text: t('For your screens: {screens}', { screens: screenNames(displays.map(({ bounds }) => bounds)) }) }) : null,
      mine.length ? cards(mine) : close.length ? h('p', { class: 'muted', text: t('Nothing made exactly for these. The ones below adapt.') }) : null,
      close.length ? h('h2', { class: 'card-title', text: t('They adapt to your screens') }) : null,
      close.length ? cards(close) : null,
      folded(television, t('For a TV ({n})', { n: television.length })),
      folded(others, t('For other screens ({n})', { n: others.length })),
    ].filter(Boolean));
  }

  // The picture and the name. A click says what is in each window and what can be done.
  function card({ template, fit }, displays) {
    const { name, what } = template;
    const layout = fit ? { ...WLM_SHAPES.place(template, fit.displays), displays } : WLM_SHAPES.asDrawn(template);
    return h('details', { class: 'library-card', name: 'template', 'data-id': template.id },
      h('summary', {}, preview(layout, { width: 170, height: 96 }), h('h3', { text: name })),
      h('span', { class: 'badge', text: template.tv ? t('TV') : screenNames(template.screens) }),
      h('p', { text: what }),
      h('ul', { class: 'legend' }, ...template.windows.map(({ label, pages }) => h('li', {}, UI.drawn(WLM_PREVIEW.renderSign(pages[0].url)), h('span', {}, h('strong', { text: label.split(' · ')[0] }), ` ${pages.map(({ title }) => title).join(', ')}`)))),
      h('div', { class: 'preset-actions' },
        fit && layout.windows.filter(isRoomy).length > 1
          ? h('button', { class: 'btn', type: 'button', title: t('Puts the windows open now into this shape. No page opens or closes.'), 'aria-label': t('Arrange my windows like {name}', { name }),
              onclick: () => arrange(name, layout.windows) }, icon('library'), t('Arrange my windows'))
          : null,
        h('button', { class: 'btn', type: 'button', title: t('With its example pages. Change them as you like.'), 'aria-label': t('Add {name} to my layouts', { name }),
          onclick: () => add(name, layout, { elsewhere: !fit }) }, icon('plus'), t('Add'))));
  }

  function init(callbacks) {
    after = callbacks;
    byId('job').addEventListener('input', render);
    byId('draw').replaceChildren(icon('library'), t('Draw it'));
    byId('describe').addEventListener('submit', (event) => { event.preventDefault(); draw(); });
  }

  return { init, render };
})();
