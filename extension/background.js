// Toolbar click opens the full app in one extension tab.
// No popup, no content scripts, and no network.

const ext = globalThis.browser || globalThis.chrome;

let appTabId = null;

ext.action.onClicked.addListener(async () => {
  const url = ext.runtime.getURL("index.html");
  if (appTabId != null) {
    try {
      const tab = await ext.tabs.get(appTabId);
      await ext.tabs.update(appTabId, { active: true });
      if (tab && tab.windowId != null) {
        await ext.windows.update(tab.windowId, { focused: true });
      }
      return;
    } catch {
      appTabId = null;
    }
  }
  const created = await ext.tabs.create({ url });
  appTabId = created && created.id != null ? created.id : null;
});

ext.tabs.onRemoved.addListener((tabId) => {
  if (tabId === appTabId) appTabId = null;
});
