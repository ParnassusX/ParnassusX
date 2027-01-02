document.addEventListener('DOMContentLoaded', async () => {
  const { send, plural } = UI;
  const automatic = document.getElementById('automatic');

  const { theme } = await chrome.storage.sync.get({ theme: 'system' });
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  await UI.ready();
  document.querySelector('.welcome-ready').focus(); // where the question was, for who cannot see it change

  // Putting windows back has nothing to do yet for who has one screen.
  const [{ mode, pro, missing, reopen }, { displays = [] }, { os }] = await Promise.all([send({ action: 'getScreens' }), send({ action: 'getDisplays' }), chrome.runtime.getPlatformInfo()]);
  const allowed = Boolean(reopen && reopen.allowed);
  const missed = document.getElementById('missing');
  missed.classList.toggle('hidden', !missing);
  document.getElementById('one-by-one').classList.toggle('hidden', Boolean(missing)); // the same question
  if (missing) document.getElementById('missing-title').textContent = t('Chrome did not reopen {windows}', { windows: plural(missing.count, 'window') });
  document.getElementById('reopen').addEventListener('click', async () => missed.classList.toggle('hidden', (await UI.reopenWindows({ allowed })).success));
  const always = document.getElementById('always');
  const agreed = () => { always.disabled = true; always.textContent = t('Done'); };
  if (reopen && reopen.always) agreed();
  always.addEventListener('click', async () => { if ((await UI.reopenWindows({ allowed, always: true })).success) agreed(); });
  document.getElementById('linux-note').classList.toggle('hidden', os !== 'linux');
  document.getElementById('one-screen').classList.toggle('hidden', displays.length !== 1);
  automatic.checked = mode === 'auto';
  // Said here, before the trial starts, not after it has ended.
  const cost = document.getElementById('cost-note');
  if (pro && pro.tier === 'trial') {
    cost.textContent = t('Free for {days}, starting the first time it happens. Then it takes one click, or Pro: {price}, once.', { days: plural(pro.daysLeft, 'day'), price: WLM_CONFIG.priceLabel });
  } else if (pro && pro.tier === 'early') {
    cost.textContent = t('Everything is unlocked, and it stays free for you even if it gets a price later.');
  }
  automatic.addEventListener('change', () => send({ action: 'setScreenMode', mode: automatic.checked ? 'auto' : 'ask' }));

  document.getElementById('startup').addEventListener('click', UI.openStartupSetting);

  document.getElementById('finish').addEventListener('click', () => window.close());

  // Opening the side panel needs a user gesture, which this click provides.
  for (const id of ['library', 'split']) {
    document.getElementById(id).addEventListener('click', async () => {
      chrome.storage.session.set({ openTab: 'library' });
      const win = await chrome.windows.getCurrent();
      chrome.sidePanel.open({ windowId: win.id });
    });
  }
});
