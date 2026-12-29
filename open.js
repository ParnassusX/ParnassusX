// open.html#code opens the layout with that code, or name, and goes away. It is for
// whatever can open an address: a bookmark, a shortcut on the desktop, a scheduled task, an
// AI assistant that runs commands. Web pages cannot, because it is not in
// web_accessible_resources.
document.addEventListener('DOMContentLoaded', async () => {
  const { send, h } = UI;
  const said = document.getElementById('said');
  const { theme } = await chrome.storage.sync.get({ theme: 'system' });
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  await UI.ready();

  async function open(name) {
    const { success, message } = await send({ action: 'openByLink', name });
    if (!success) return list(message);
    const tab = await chrome.tabs.getCurrent();
    chrome.tabs.remove(tab.id);
  }

  async function list(message) {
    said.textContent = message;
    const { presets = {} } = await send({ action: 'getPresets' });
    document.getElementById('names').replaceChildren(...WLM.sortPresetNames(presets).map(name => h('button', { class: 'btn', type: 'button', text: name, onclick: () => open(name) })));
  }

  let name = location.hash.slice(1);
  try { name = decodeURIComponent(name); } catch (error) { /* written by hand, with a % in it */ }
  if (name) open(name);
  else list(t('Which layout?'));
});
