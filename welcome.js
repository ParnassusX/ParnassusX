document.addEventListener('DOMContentLoaded', async () => {
  const { send, plural } = UI;
  const automatic = document.getElementById('automatic');

  const { theme } = await chrome.storage.sync.get({ theme: 'system' });
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

  const { mode, pro } = await send({ action: 'getScreens' });
  automatic.checked = mode === 'auto';
  // Said here, before the trial starts, not after it has ended.
  if (pro && pro.tier === 'trial') {
    document.getElementById('trial-note').textContent = t('Free for {days}, starting the first time it happens. Then it takes one click, or Pro: {price}, once.', { days: plural(pro.daysLeft, 'day'), price: WLM_CONFIG.priceLabel });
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
