// The Screens tab of the side panel: what is remembered for each set of screens,
// what happens when one is connected, and the Pro card.
const ScreensTab = (() => {
  const { send, h, icon, preview, toast, plural, promptDialog, formatDate, formatTime } = UI;
  const byId = id => document.getElementById(id);
  // Set by sidepanel.js: the names of the saved layouts, for the menus.
  let layoutNames = () => [];
  // What is on the page. The memory is refreshed all the time while people work;
  // drawing it again when nothing moved would only restart the animations.
  let shown = null;
  let allowed = false; // to read Chrome's list of closed windows

  async function report(message) {
    const response = await send(message);
    if (response.message) toast(response.message, response.success ? 'success' : 'error');
    if (!response.success) shown = null; // put the controls back as they were
    await render();
    return response;
  }

  const drawing = (setup, size) => preview({ displays: setup.screens.map(bounds => ({ bounds })), windows: setup.places }, size);

  // When the screens connect, or Chrome starts on them: put windows back, also open
  // a layout, or nothing.
  function actionMenu(setup) {
    const names = layoutNames();
    const missing = setup.layout && !names.includes(setup.layout) ? [setup.layout] : [];
    const option = (value, label, selected) => h('option', { value, selected, text: label });
    return h('select', {
      'aria-label': t('When {title} connects', { title: setup.title }),
      onchange: (e) => {
        const [then, ...rest] = e.target.value.split(':');
        report({ action: 'setSetupAction', key: setup.key, then, layout: rest.join(':') || null });
      },
    },
    option('restore', t('Put windows back'), setup.then === 'restore'),
    names.length + missing.length
      ? h('optgroup', { label: t('Put windows back, then apply') }, [...names, ...missing].map(name => option(`layout:${name}`, name, setup.then === 'layout' && setup.layout === name)))
      : null,
    option('nothing', t('Do nothing'), setup.then === 'nothing'));
  }

  async function rename(setup) {
    const name = await promptDialog({ title: t('Name these screens'), label: t('Name'), value: setup.name || setup.title, confirmLabel: t('Save') });
    if (name !== null) report({ action: 'renameSetup', key: setup.key, name });
  }

  // It can be taken back until Chrome closes: see renderNews().
  const forget = setup => report({ action: 'forgetSetup', key: setup.key });

  function renderCurrent(setup) {
    const card = byId('setup-now');
    card.replaceChildren(h('h2', { class: 'card-title', text: t('Connected now') }));
    if (!setup) {
      card.append(h('p', { class: 'muted', text: t('Nothing is remembered yet. Move a window and it will show up here.') }));
      return;
    }
    // Chrome measures a screen after the zoom of the system: a Full HD laptop at
    // 125% is 1536 pixels wide to it, which looks wrong to whoever knows the screen.
    const zoom = Math.round(devicePixelRatio * 100);
    const zoomed = zoom > 100 && navigator.userAgentData && navigator.userAgentData.platform === 'Windows';
    card.append(
      drawing(setup, { width: 340, height: 130 }),
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'preset-name', text: setup.title }), h('div', { class: 'preset-meta', text: `${setup.detail} · ${t('{windows} remembered', { windows: plural(setup.places.length, 'window') })}` })),
        h('button', { class: 'btn btn-ghost btn-icon', type: 'button', title: t('Rename'), 'aria-label': t('Rename {name}', { name: setup.title }), onclick: () => rename(setup) }, icon('rename'))),
      ...(zoomed ? [h('p', { class: 'muted small', id: 'zoom-note', text: t('The sizes are the ones Chrome sees, after the {zoom}% zoom set in Windows.', { zoom }) })] : []),
      h('label', { class: 'toggle' }, h('span', { text: t('When these screens connect or Chrome starts') }), actionMenu(setup)));
  }

  function setupCard(setup) {
    const item = (iconName, label, onclick, danger) => h('button', { type: 'button', role: 'menuitem', class: danger ? 'danger' : '', onclick }, icon(iconName), label);
    return h('article', { class: 'preset setup', 'data-key': setup.key },
      drawing(setup, { width: 96, height: 60 }),
      h('div', { class: 'preset-body' },
        h('div', { class: 'preset-name', title: setup.title, text: setup.title }),
        h('div', { class: 'preset-meta', text: setup.detail }),
        h('div', { class: 'preset-meta', text: t('{windows} remembered, last used {date}', { windows: plural(setup.places.length, 'window'), date: formatDate(setup.lastSeen) }) }),
        h('div', { class: 'preset-actions' },
          actionMenu(setup),
          h('details', { class: 'menu' },
            h('summary', { class: 'btn btn-ghost btn-icon', title: t('More actions'), 'aria-label': t('More actions for {name}', { name: setup.title }), 'aria-haspopup': 'menu' }, icon('more')),
            h('div', { class: 'menu-panel', role: 'menu' },
              item('rename', t('Rename'), () => rename(setup)),
              item('trash', t('Forget'), () => forget(setup), true))))));
  }

  // ---- Pro ----------------------------------------------------------------

  const openCheckout = () => chrome.tabs.create({ url: WLM_CONFIG.checkoutUrl });

  // The key is checked once, with Gumroad. Chrome asks the user for access to
  // that address first, and the access is given back afterwards.
  async function enterKey() {
    let response = null;
    const key = await promptDialog({
      title: t('Activate Pro'), label: t('License key'), placeholder: 'XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX', confirmLabel: t('Activate'),
      body: t('The key is in the email you got from Gumroad. It is sent to Gumroad once, to check it. Nothing else is.'),
      validate: async (value) => {
        const origins = [`${new URL(WLM_CONFIG.verifyUrl).origin}/*`];
        const allowed = await chrome.permissions.request({ origins }).catch(() => false);
        if (!allowed) return t('Chrome needs your permission to reach Gumroad, once, to check the key.');
        response = await send({ action: 'activateLicense', key: value });
        return response.success ? null : response.message;
      },
    });
    if (key === null) return;
    toast(response.message, 'success');
    render();
  }

  function renderPro(pro) {
    const card = byId('pro-card');
    const price = WLM_CONFIG.priceLabel;
    const buy = h('button', { class: 'btn btn-primary', type: 'button', id: 'buy', onclick: openCheckout }, t('Get Pro, {price}', { price }));
    const haveKey = h('button', { class: 'btn', type: 'button', id: 'enter-key', onclick: enterKey }, icon('key'), t('I have a key'));
    const terms = h('p', { class: 'muted small', text: t('One payment, no subscription. Full refund within {n} days. Sold through Gumroad, not by Google.', { n: WLM_CONFIG.refundDays }) });
    const show = (title, text, ...rest) => card.replaceChildren(h('h2', { class: 'card-title', text: title }), h('p', { text }), ...rest);

    if (pro.tier === 'pro') {
      show(t('Pro'), t('Pro is active. Thank you!'), h('button', { class: 'btn btn-ghost', type: 'button', id: 'remove-key', onclick: () => report({ action: 'removeLicense' }) }, t('Remove the key from this browser')));
    } else if (pro.tier === 'early') {
      show(t('Early access'), t('Everything is unlocked, and it stays free for you even if it gets a price later.'));
    } else if (pro.tier === 'gift') {
      show(t('Pro'), t('You have had {brand} since early access, so everything stays unlocked for you, for free.', { brand: WLM_CONFIG.brand }));
    } else if (pro.tier === 'trial') {
      show(pro.started ? t('Free trial: {days} left', { days: plural(pro.daysLeft, 'day') }) : t('Pro, free to try'),
        pro.started
          ? t('After that, windows go back with one click instead of by themselves. Everything else stays free.')
          : t('Windows go back by themselves for {days}, starting the first time it happens. After that it takes one click, or Pro.', { days: plural(pro.daysLeft, 'day') }),
        h('div', { class: 'row' }, buy, haveKey), terms);
    } else {
      show(t('The trial is over'), t('Windows still go back with one click. With Pro they do it by themselves again, every time.'),
        h('div', { class: 'row' }, buy, haveKey), terms);
    }
    byId('auto-hint').textContent = pro.tier === 'free'
      ? t('Part of Pro. Without it the icon asks you first.')
      : t('When a set of screens returns, so do its windows, even after Chrome was closed. You can undo it.');
  }

  // ---- What has just happened, and how to take it back --------------------

  async function again(how) {
    const response = await UI.reopenWindows(how);
    if (response.message) toast(response.message, response.success ? 'success' : 'error');
    shown = null;
    await render();
  }

  function renderNews({ offer, missing, reopened, reopen, done, forgotten }) {
    const banner = byId('screen-offer');
    const button = (label, action, ghost) => h('button', { class: ghost ? 'btn btn-ghost' : 'btn', type: 'button', onclick: () => report({ action }) }, label);
    const undo = action => button(t('Undo'), action);
    const news = offer ? [icon('screens'),
      h('p', { text: offer.count ? t('{windows} can go back in place.', { windows: plural(offer.count, 'window') }) : t('"{layout}" can open on these screens.', { layout: offer.layout }) }),
      button(t('Put back'), 'putBack'), button(t('Keep as is'), 'keepAsIs', true)]
      : missing ? [icon('warning'),
        h('p', { text: `${t('Chrome did not reopen {windows}', { windows: plural(missing.count, 'window') })}.` }),
        h('button', { class: 'btn', type: 'button', onclick: () => again({ allowed: reopen.allowed }) }, t('Reopen them')), button(t('Leave it so'), 'startsEmpty', true)]
        : forgotten ? [icon('trash'), h('p', { text: t('Forgot "{name}".', { name: forgotten }) }), undo('undoForgetSetup')]
          : reopened && (!done || reopened.at > done.at) ? [icon('check'), h('p', { text: t('Reopened: {windows}.', { windows: plural(reopened.count, 'window') }) })]
          : done ? [icon('undo'), h('p', { text: `${done.kept ? t('Kept as they are') : done.count ? t('Back in place: {windows}.', { windows: plural(done.count, 'window') }) : t('Applied "{name}".', { name: done.layout })} ${formatTime(done.at)}` }), undo('undoPutBack')]
            : null;
    banner.classList.toggle('hidden', !news);
    banner.replaceChildren(...(news || []));
  }

  // ---- Everything together ------------------------------------------------

  async function render() {
    const { status, mode, pro, current, setups, offer, missing, reopened, reopen, done, forgotten, pinned } = await send({ action: 'getScreens' });
    if (status !== 'success') return;
    byId('pin-note').classList.toggle('hidden', mode !== 'ask' || pinned);
    const signature = JSON.stringify([mode, pro, current, offer, missing, reopened, reopen, done, forgotten, setups.map(setup => ({ ...setup, lastSeen: formatDate(setup.lastSeen) })), layoutNames()]);
    if (signature === shown) return;
    shown = signature;
    UI.redraw(byId('panel-screens'), () => draw({ mode, pro, current, setups, offer, missing, reopened, reopen, done, forgotten }));
  }

  function draw({ mode, pro, current, setups, offer, missing, reopened, reopen, done, forgotten }) {
    const here = setups.find(setup => setup.key === current);
    renderCurrent(mode === 'off' ? null : here);
    renderNews({ offer, missing, reopened, reopen, done, forgotten });
    byId('reopen').checked = reopen.always;
    byId('reopen').disabled = mode === 'off';
    allowed = reopen.allowed;

    for (const radio of document.querySelectorAll('input[name="screen-mode"]')) radio.checked = radio.value === mode;
    const others = setups.filter(setup => setup !== here);
    byId('setup-others').replaceChildren(...(others.length ? [h('h2', { class: 'card-title', text: t('Other screens') }), ...others.map(setupCard)] : []));
    renderPro(pro);
  }

  function init(options) {
    layoutNames = options.layoutNames;
    byId('reopen').addEventListener('change', ({ target }) => (target.checked ? again({ allowed, always: true }) : report({ action: 'setReopen', always: false })));
    for (const radio of document.querySelectorAll('input[name="screen-mode"]')) {
      radio.addEventListener('change', () => report({ action: 'setScreenMode', mode: radio.value }));
    }
  }

  return { init, render };
})();
