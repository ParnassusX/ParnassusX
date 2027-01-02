// Shared helpers for the popup and the side panel. Classic script, no modules,
// so it can be loaded with a plain <script> tag next to lib/preview.js.
const UI = (() => {
  const ICON_PATHS = {
    save: '<path d="M3 2.5h8.5L14 5v8.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5z"/><path d="M5 2.5v4h5v-4M5 13.5v-4h6v4"/>',
    apply: '<path d="M4 3l9 5-9 5z"/>',
    update: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.5v3h-3"/>',
    more: '<circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/>',
    rename: '<path d="M10.5 2.5l3 3-7.5 7.5H3v-3z"/>',
    copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5"/>',
    undo: '<path d="M6 4L2.5 7.5 6 11"/><path d="M3 7.5h7a4 4 0 0 1 0 8H8"/>',
    history: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5"/>',
    search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
    library: '<rect x="2.5" y="2.5" width="4.5" height="11" rx="1"/><rect x="9" y="2.5" width="4.5" height="5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    check: '<path d="M3 8.5l3 3 7-7"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8"/>',
    warning: '<path d="M8 2.5l6 11H2z"/><path d="M8 6.5v3M8 11.5v.2"/>',
    download: '<path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"/>',
    upload: '<path d="M8 10.5v-8M4.5 6L8 2.5 11.5 6M3 13.5h10"/>',
    settings: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.5 3.5l1.2 1.2M11.3 11.3l1.2 1.2M3.5 12.5l1.2-1.2M11.3 4.7l1.2-1.2"/>',
    layers: '<path d="M8 2.5l6 3-6 3-6-3z"/><path d="M2 8.5l6 3 6-3M2 11.5l6 3 6-3"/>',
    keyboard: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 7h.5M7 7h.5M10 7h.5M5 10h6"/>',
    screens: '<rect x="1.5" y="3" width="9" height="6.5" rx="1"/><path d="M4.5 12h3M6 9.5V12"/><rect x="11.5" y="7" width="3" height="5" rx=".8"/>',
    compact: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><rect x="7.5" y="7" width="4.5" height="4" rx=".8" fill="currentColor" stroke="none"/>',
    key: '<circle cx="5.5" cy="10.5" r="3"/><path d="M7.7 8.3L13.5 2.5M11 5l2 2"/>',
    external: '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M11 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
  };

  function icon(name) {
    const t = document.createElement('template');
    t.innerHTML = `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg>`;
    return t.content.firstChild;
  }

  // Three panes snapping into a layout: the same shapes as the app icon.
  function emptyArt() {
    const t = document.createElement('template');
    t.innerHTML = '<svg class="empty-art" viewBox="0 0 120 76" aria-hidden="true"><rect class="a" x="8" y="6" width="62" height="64" rx="8"/><rect class="b" x="76" y="6" width="36" height="30" rx="7"/><rect class="c" x="76" y="42" width="36" height="28" rx="7"/></svg>';
    return t.content.firstChild;
  }

  // Sends a message to the background. Always resolves with a response object.
  function send(message) {
    return new Promise(resolve => {
      chrome.runtime.sendMessage(message, response => {
        if (chrome.runtime.lastError) {
          resolve({ status: 'error', message: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { status: 'error', message: t('No response from the extension background.') });
      });
    });
  }

  // h('button', { class: 'btn', onclick: fn }, 'Label', icon('save'))
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function drawn(svg) {
    const holder = document.createElement('template');
    holder.innerHTML = svg;
    return holder.content.firstChild;
  }
  const preview = (layout, options) => drawn(WLM_PREVIEW.renderPreviewSvg(layout, options));

  // Draws a part of the page again without taking the keyboard away from whoever is using
  // it: the focus goes to the same button, or to the first one near where it was.
  function redraw(container, draw) {
    const focused = container.contains(document.activeElement) ? document.activeElement : null;
    const label = el => el.getAttribute('aria-label') || el.textContent;
    const wanted = focused && label(focused);
    const card = focused && focused.closest('[data-name], [data-key]');
    draw();
    if (!focused || focused.isConnected) return;
    const controls = [...container.querySelectorAll('button, summary, select, input')].filter(el => !el.disabled && el.getClientRects().length);
    const sameCard = card && (card.dataset.name ? `[data-name="${CSS.escape(card.dataset.name)}"]` : `[data-key="${CSS.escape(card.dataset.key)}"]`);
    const next = controls.find(el => label(el) === wanted) || (sameCard && controls.find(el => el.closest(sameCard))) || controls[0];
    if (next) next.focus({ preventScroll: true });
  }

  function plural(n, word) {
    return I18N.count(n, word);
  }

  function summaryLine(entry) {
    const s = WLM.summarize(entry);
    return [plural(s.windows, 'window'), plural(s.tabs, 'tab'), s.programs && plural(s.programs, 'program'), plural(s.screens, 'screen')].filter(Boolean).join(' · ');
  }

  function formatDate(ms) {
    if (!ms) return '';
    return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatTime(ms) {
    return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  // What "Undo" would take back after a layout was applied.
  function applySummary({ name, savedAt, windows }) {
    const what = name ? t('Applied "{name}" at {time}.', { name, time: formatTime(savedAt) }) : t('Applied a layout at {time}.', { time: formatTime(savedAt) });
    return windows ? `${what} ${t('Closed: {windows}.', { windows: plural(windows, 'window') })}` : what;
  }

  // Short status message at the bottom of the page. The optional action is a
  // button, for example "Undo", that stays visible a little longer.
  function toast(message, kind = 'info', action = null) {
    const region = document.getElementById('toast');
    if (!region) return;
    region.replaceChildren();
    region.className = `toast toast-${kind}`;
    region.append(h('span', { text: message }));
    if (action) {
      region.append(h('button', { class: 'btn toast-action', type: 'button', onclick: () => { action.onClick(); hide(); } }, action.label));
    }
    clearTimeout(toast.timer);
    const delay = action ? 8000 : kind === 'error' ? 5000 : 3000;
    toast.timer = setTimeout(hide, delay);
    function hide() { region.className = 'toast hidden'; region.replaceChildren(); }
  }

  // A dialog. fill(body, close, isOpen) puts things into it; close(result) ends it, and the
  // result is what the promise resolves to: null when the user has pressed Escape.
  function dialogBox(title, fill) {
    return new Promise((resolve) => {
      const body = h('div', { class: 'stack' });
      const box = h('dialog', { class: 'dialog', 'aria-labelledby': 'dialog-title' }, h('h2', { class: 'dialog-title', id: 'dialog-title', text: title }), body);
      const close = (result) => { box.remove(); resolve(result); };
      box.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
      document.body.append(box);
      box.showModal();
      fill(body, close, () => box.isConnected);
    });
  }
  const cancelButton = close => h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => close(null), text: t('Cancel') });

  // Asks for one line of text and resolves to it, or to null when cancelled.
  // validate(value) may return a message, also asynchronously: it is shown in the
  // dialog, which stays open, so nothing the user typed is lost. extra: more to choose.
  function promptDialog({ title, body, label, value = '', placeholder = '', confirmLabel = t('OK'), validate, extra = null }) {
    return dialogBox(title, (box, close) => {
      const input = h('input', { type: 'text', value, placeholder, maxlength: 100, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
      const error = h('p', { class: 'field-error', role: 'alert' });
      const ok = h('button', { class: 'btn btn-primary', type: 'button', onclick: confirm, text: confirmLabel });
      box.append(...[
        body ? h('p', { class: 'dialog-body', text: body }) : null,
        h('label', { class: 'field' }, h('span', { text: label }), input, error),
        extra,
        h('div', { class: 'dialog-actions' }, cancelButton(close), ok)].filter(Boolean));

      async function confirm() {
        if (ok.disabled) return;
        const typed = input.value.trim();
        ok.disabled = true;
        error.textContent = (validate && await validate(typed)) || '';
        ok.disabled = false;
        if (error.textContent) input.focus();
        else close(typed);
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); confirm(); }
      });
      input.focus();
      input.select();
    });
  }

  // The open windows with a box each, to say which belong to a layout. windows: from the
  // captureLayout action. Returns the list and what is chosen in it.
  function windowList(windows, isChosen) {
    const boxes = windows.map(win => h('input', { type: 'checkbox', value: win.id, checked: isChosen(win) }));
    const node = h('div', { class: 'pick-list', role: 'group', 'aria-label': t('Windows of the layout') }, ...windows.map((win, i) => h('label', { class: 'choice' }, boxes[i],
      h('span', {}, h('strong', { text: win.title }), h('small', { text: [plural(win.tabs, 'tab'), win.minimized && t('minimized')].filter(Boolean).join(' · ') })))));
    return { node, chosen: () => boxes.filter(box => box.checked).map(box => Number(box.value)) };
  }

  // Takes the windows open now into a layout that exists. Its own are known, also one that
  // is minimized now. If there are others, the user says which belong to it: nobody wants a
  // window with forty tabs in the layout that opens every morning.
  // Returns the answer to show, or null when the user has thought better of it.
  async function updateLayout(name) {
    const { status, message, windows = [] } = await send({ action: 'captureLayout', of: name });
    if (status !== 'success') return { success: false, message };
    const others = windows.filter(win => !win.mine && !win.minimized);
    let chosen = windows.filter(win => win.mine || !win.minimized).map(win => win.id);
    if (others.length && others.length < chosen.length) {
      chosen = await dialogBox(t('Update "{name}"', { name }), (box, close) => {
        const list = windowList(windows, win => win.mine);
        const update = h('button', { class: 'btn btn-primary', type: 'button', id: 'update-chosen', text: t('Update'), onclick: () => list.chosen().length && close(list.chosen()) });
        box.append(h('p', { text: t('Other windows are open too. Which ones belong to this layout?') }), list.node, h('div', { class: 'dialog-actions' }, cancelButton(close), update));
        update.focus();
      });
      if (!chosen) return null;
    }
    return send({ action: 'updateCurrentLayout', presetName: name, windows: chosen });
  }

  // The keys the user has given to the three shortcuts in Chrome, '' for none. The
  // extension suggests no keys: a web page would lose the same ones, and Google Sheets
  // or Docs use most of the free combinations.
  async function shortcutKeys() {
    const commands = await chrome.commands.getAll();
    return [1, 2, 3].map(n => (commands.find(({ name }) => name === `apply-preset-${n}`) || {}).shortcut || '');
  }
  const openShortcutSettings = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

  // A page of the website, in the user's language.
  function siteLink(label, file) {
    const site = WLM_CONFIG.siteUrl.replace(/\/$/, '');
    return site && h('a', { href: `${site}/${I18N.language() === 'it' ? 'it/' : ''}${file}`, target: '_blank', rel: 'noreferrer', text: label });
  }

  // What the extension keeps, and the click that lets it start. Whatever this
  // says has to be true of background/screens.js and of the saved layouts, and
  // agree with the privacy policy. A new kind of data needs a new notice: see
  // NOTICE in background/consent.js.
  function notice() {
    const brand = WLM_CONFIG.brand;
    const item = (iconName, what, detail) => h('li', {}, icon(iconName), h('div', {}, h('strong', { text: what }), h('p', { text: detail })));
    const start = h('button', { id: 'agree', class: 'btn btn-primary btn-large', type: 'button', text: t('Agree and start'), onclick: () => { start.disabled = true; send({ action: 'agree' }); } });
    return h('section', { class: 'card notice', 'aria-labelledby': 'notice-title' },
      h('h2', { id: 'notice-title', text: t('Before you start: what {brand} remembers', { brand }) }),
      h('ul', {},
        item('screens', t('Where your browser windows are'), t('Their position and size, on each set of screens.')),
        item('search', t('Which pages they show'), t('As short codes, never as addresses. They only serve to recognise a window when it comes back.')),
        item('save', t('The layouts you save'), t('The addresses and titles of their tabs, to open them again. The same for windows you can still get back with Undo.'))),
      h('p', { text: t('All of it stays on this computer: nothing is sent to us or to anyone else. Remove {brand} and it is gone.', { brand }) }),
      h('div', { class: 'row' }, start, siteLink(t('Privacy policy'), 'privacy.html')),
      h('p', { class: 'muted small', text: t('Until you agree, {brand} remembers nothing and moves nothing.', { brand }) }));
  }

  // Every page waits for this before it does anything. Until the user has agreed
  // it shows the notice and nothing else; an answer given on another page counts.
  async function ready() {
    const { agreed, browser } = await send({ action: 'getConsent' });
    if (browser && browser !== I18N.browser()) { I18N.call(browser); localize(); }
    if (!agreed) {
      const question = notice();
      document.body.classList.add('asking');
      document.querySelector('main > header').after(question);
      await new Promise(resolve => chrome.storage.local.onChanged.addListener(function answered({ consent }) {
        if (!consent || !consent.newValue) return;
        chrome.storage.local.onChanged.removeListener(answered);
        resolve();
      }));
      question.remove();
    }
    document.body.classList.remove('asking'); // the welcome page starts with it
  }

  // Disclosure menus (<details class="menu">): Escape and an outside click close
  // them, the arrow keys move between items, and focus goes back to the trigger.
  function initMenus() {
    document.addEventListener('click', (e) => {
      document.querySelectorAll('details.menu[open]').forEach(menu => {
        if (!menu.contains(e.target)) menu.open = false;
      });
      const item = e.target.closest('details.menu .menu-panel button');
      if (item) { // a hidden button loses the focus: whoever uses the keyboard starts again from the menu
        const menu = item.closest('details');
        menu.open = false;
        if (menu.isConnected && !document.querySelector('dialog[open]')) menu.querySelector('summary').focus();
      }
    });
    document.addEventListener('toggle', (e) => {
      const menu = e.target;
      if (menu.matches && menu.matches('details.menu') && menu.open) {
        const first = menu.querySelector('.menu-panel button:not([disabled])');
        if (first) first.focus();
      }
    }, true);
    document.addEventListener('keydown', (e) => {
      const menu = e.target.closest && e.target.closest('details.menu');
      if (!menu || !menu.open) return;
      const items = [...menu.querySelectorAll('.menu-panel button:not([disabled])')];
      const index = items.indexOf(document.activeElement);
      if (e.key === 'Escape') {
        menu.open = false;
        menu.querySelector('summary').focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = (index + (e.key === 'ArrowDown' ? 1 : items.length - 1) + items.length) % items.length;
        items[next] && items[next].focus();
      }
    });
  }

  // Every page that loads this script is translated and gets the product's name.
  // choice: what the browser calls it when it opens again what was open, as read in its
  // settings by tools/check-browser.js.
  const localize = () => I18N.localizeDocument(document.documentElement, {
    brand: WLM_CONFIG.brand,
    choice: { Edge: t('Open tabs from the previous session'), Opera: t('Retain tabs from previous session') }[I18N.browser()] || t('Continue where you left off'),
  });
  document.addEventListener('DOMContentLoaded', () => {
    localize();
    for (const el of document.querySelectorAll('[data-brand]')) el.textContent = WLM_CONFIG.brand;
  });

  // Chrome only reopens the windows of the last time if the user has asked for it here.
  const openStartupSetting = () => chrome.tabs.create({ url: `chrome://settings/${{ Brave: 'getStarted' }[I18N.browser()] || 'onStartup'}` });

  // The side panel, at one of its tabs, or a small window where the browser has none. A panel
  // opens only in the same click, so windowId has to be known already.
  async function openPanel(tab, windowId) {
    chrome.storage.session.set({ openTab: tab });
    const inWindow = () => chrome.windows.create({ url: 'sidepanel.html', type: 'popup', width: 440, height: 720 });
    return chrome.sidePanel && chrome.sidePanel.open ? chrome.sidePanel.open({ windowId }).catch(inWindow) : inWindow();
  }

  // Opens the windows that Chrome has not reopened, with { always } also at every start from
  // now on. allowed: as getScreens() says. Chrome asks its question at once, in the same
  // click; the answer closes the popup, so after a yes it is background/reopen.js that goes on.
  async function reopenWindows({ allowed, always = false }) {
    if (!allowed) {
      chrome.storage.session.set({ reopenAsked: { at: Date.now(), always } });
      const yes = await chrome.permissions.request({ permissions: ['sessions'] }).catch(() => false);
      return { success: yes, message: yes || always ? '' : t('Without it, press {keys} once for each window.', { keys: navigator.platform.startsWith('Mac') ? '⌘⇧T' : 'Ctrl+Shift+T' }) };
    }
    return send(always ? { action: 'setReopen', always } : { action: 'reopen' });
  }

  return {
    reopenWindows, icon, emptyArt, send, h, drawn, preview, plural, summaryLine, applySummary, formatDate, formatTime, toast, siteLink, shortcutKeys, openShortcutSettings, openStartupSetting, openPanel,
    redraw, ready, dialogBox, cancelButton, promptDialog, windowList, updateLayout, initMenus,
  };
})();
