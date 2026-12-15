// The settings open on top of X, so from another site the toolbar button goes to X first.
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, 'open-settings');
  } catch {
    await chrome.tabs.create({ url: 'https://x.com/' });
  }
});

// X's public preview service, made for showing posts on other sites. It gets no cookies, so it does not know your account.
async function fetchPreview(id) {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const response = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`, { credentials: 'omit' });
  return response.ok ? response.json() : null;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!/^\d+$/.test(message?.preview)) return;
  (async () => {
    try {
      respond(await fetchPreview(message.preview));
    } catch {
      respond(null);
    }
  })();
  return true; // The answer comes later.
});
