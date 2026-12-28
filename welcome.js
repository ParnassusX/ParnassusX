document.addEventListener('DOMContentLoaded', async () => {
  const { send, plural } = UI;
  const automatic = document.getElementById('automatic');

  const { theme } = await chrome.storage.sync.get({ theme: 'system' });
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  await UI.ready();
  document.querySelector('.welcome-ready').focus(); // where the question was, for who cannot see it change

  const { mode, pro } = await send({ action: 'getScreens' });
  automatic.checked = mode === 'auto';
  // Said here, before the trial starts, not after it has ended.
  const cost = document.getElementById('cost-note');
  if (pro && pro.tier === 'trial') {
    cost.textContent = t('Free for {days}, starting the first time it happens. Then it takes one click, or Pro: {price}, once.', { days: plural(pro.daysLeft, 'day'), price: WLM_CONFIG.priceLabel });
  } else if (pro && pro.tier === 'early') {
    cost.textContent = t('Everything is unlocked, and it stays free for you even if it gets a price later.');
  }
  automatic.addEventListener('change', () => send({ action: 'setScreenMode', mode: automatic.checked ? 'auto' : 'ask' }));

  document.getElementById('startup').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://settings/onStartup' }));

  document.getElementById('finish').addEventListener('click', () => window.close());

  // Opening the side panel needs a user gesture, which this click provides.
  document.getElementById('library').addEventListener('click', async () => {
    chrome.storage.session.set({ openTab: 'library' });
    const win = await chrome.windows.getCurrent();
    chrome.sidePanel.open({ windowId: win.id });
  });
});
