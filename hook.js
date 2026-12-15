// Runs inside X's own page. Passes a copy of the post data X has already loaded to content.js.
(() => {
  const share = (body, status = 200) => {
    const useful = body.includes('"full_text"') || body.includes('"instructions"');
    if (!useful && status !== 429) return;
    window.top.postMessage({ type: 'quote-viewer', path: location.pathname, status, body: useful ? body : '' }, location.origin);
  };

  // X requests later posts with fetch.
  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);
    if (response.url.includes('/graphql/')) {
      response.clone().text().then((body) => {
        share(body, response.status);
        // Tells the thread view that you pressed Like in the window it opened.
        if (response.url.includes('/intentModalFavoriteMutation') && /"favorite_tweet":\s*"Done"/.test(body)) {
          const id = /\/status\/(\d+)/.exec(location.pathname)?.[1];
          window.opener?.postMessage({ type: 'quote-viewer-liked', id }, location.origin);
        }
      }, () => {});
    }
    return response;
  };

  // X puts the first posts in the page's HTML, in scripts that delete themselves after running.
  const scripts = [];
  const observer = new MutationObserver((records) => {
    for (const { addedNodes } of records) scripts.push(...[...addedNodes].filter((node) => node.nodeName === 'SCRIPT'));
  });
  observer.observe(document, { childList: true, subtree: true });
  addEventListener('DOMContentLoaded', () => {
    observer.disconnect();
    for (const { textContent } of scripts) {
      for (const [, literal] of textContent.matchAll(/value:("\{(?:[^"\\]|\\.)*")/g)) {
        try {
          share(JSON.parse(literal.replaceAll('\\x3C', '\\u003C')));
        } catch (error) {
          console.warn('Quote Viewer could not read data in the page', error);
        }
      }
    }
  });
})();
