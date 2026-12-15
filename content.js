const POST_PATH = /^\/[^/]+\/status\/(\d+)(\/quotes)?\/?$/;
const SCROLL_PAUSE = 1500;
const MAX_INDENT = 8;
const MIN_COLUMN = 420; // the narrowest a column may get, in pixels
const STICKY_HEIGHT = 32; // one sticky post, as set in content.css
const X_POST = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/web|(\w+))\/status\/(\d+)/;

const posts = new Map(); // post id -> post
const previews = new Map(); // post id -> what X's preview service says about a post X did not send
const asked = new Map(); // post id -> the request for that preview
const loaded = new Map(); // "quotes/<post id>" or "replies/<post id>" -> Map(id -> post), in X order
const lists = new Map(); // same key -> { hits, more }, what X last said about that list
// X's own name for each kind of list, learned from lists that hold posts.
const listNames = { quotes: 'search_by_raw_query', replies: 'threaded_conversation_with_injections_v2' };
let limitedAt = 0; // when X last refused a request for being one too many
let batch = null; // posts to load at a time, or null to take as many as X sends at once
let highlight = true; // whether the opened post stands out
let playGifs = true; // whether GIFs play without being asked
let earlierCount = 1; // earlier conversations to show without being asked
let columnCount = 2; // the most threads to show side by side
let stickyPost = 'auto'; // the post that stays at the top while scrolling: 'auto', 'opened', 'parent', 'first' or 'off'
let postWidth = 'normal'; // how wide posts may get in a column: 'narrow', 'normal' or 'wide'
let view = null;

const NOUN = { quotes: ['quote', 'quotes'], replies: ['reply', 'replies'] };

// X's count for a branch, or undefined. X sometimes counts 0 for posts that do have quotes.
const totalFor = ({ id, kind }) => posts.get(id)?.[kind] || undefined;

// A pinned post is the one that was opened, or one on the way to it. It comes first even before X lists it.
function loadedFor({ key, pinned }) {
  const listed = [...(loaded.get(key)?.values() ?? [])];
  return pinned ? [pinned, ...listed.filter((post) => post.id !== pinned.id)] : listed;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const compact = new Intl.NumberFormat('en', { notation: 'compact' });
const plainText = (post) => post.text.map((part) => part.label ?? part).join('');
const count = (n, [one, many]) => `${compact.format(n)} ${n === 1 ? one : many}`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
}

const ICONS = {
  thread: 'M2 3h12M3 6v7M7 8h7M7 12h5',
  like: 'M8 13.5S2 10 2 6a3.2 3.2 0 0 1 6-1.5A3.2 3.2 0 0 1 14 6c0 4-6 7.5-6 7.5z',
  replies: 'M8 2.5a5.5 5.5 0 1 1-2.6 10.4L2.5 13.5l.7-2.8A5.5 5.5 0 0 1 8 2.5z',
  quotes: 'M6.5 4C4 4.6 2.5 6.4 2.5 9v3h4V8.5h-2M13.5 4C11 4.6 9.5 6.4 9.5 9v3h4V8.5h-2',
  earlier: 'M8 13.5v-11M3.5 7 8 2.5 12.5 7',
  return: 'M8 2.5v11M3.5 9 8 13.5 12.5 9',
  more: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2zM8 5.5v5M5.5 8h5',
  end: 'M3 8.5l3.5 3.5L13 5',
  problem: 'M8 2 1.5 13.5h13zM8 6.5v3M8 11.5v.1',
  previous: 'M10 3 5 8l5 5',
  next: 'M6 3l5 5-5 5',
  lock: 'M3.5 7.5h9v6h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5',
};

// X's own tick shapes.
const TICKS = {
  Premium: {
    title: 'Verified account',
    d: 'M12 1.75c1.4 0 2.62.87 3.34 2.19 1.44-.43 2.92-.17 3.91.81s1.24 2.47.81 3.91c1.32.72 2.2 1.94 2.2 3.34s-.88 2.62-2.2 3.34c.43 1.44.18 2.92-.81 3.9-.99 1-2.47 1.25-3.91.82-.72 1.32-1.94 2.19-3.34 2.19s-2.62-.87-3.34-2.2c-1.44.44-2.92.18-3.9-.8-1-.99-1.24-2.47-.82-3.91-1.32-.72-2.19-1.95-2.19-3.34 0-1.4.87-2.62 2.2-3.34-.43-1.44-.18-2.92.8-3.9.99-1 2.47-1.25 3.91-.82.72-1.32 1.95-2.19 3.34-2.19M10.45 13.3l-2.23-2.25-1.42 1.4 3.7 3.75 6.24-6.77-1.47-1.36z',
  },
  Business: {
    title: 'Verified organization',
    d: 'M14.54 4.2 12 1.75 9.47 4.2l-3.5-.5-.6 3.48-3.12 1.65L3.8 12l-1.55 3.17 3.11 1.65.61 3.48 3.5-.5L12 22.25l2.54-2.45 3.49.5.6-3.48 3.12-1.65L20.2 12l1.55-3.17-3.11-1.65-.61-3.48zM6.8 12.46l3.74 3.74 6.2-6.77-1.47-1.36-4.8 5.23-2.26-2.26z',
  },
  Government: {
    title: 'Verified government or multilateral account',
    d: 'M11.38 2.1a2 2 0 0 1 1.24 0c.46.15.85.54 1.64 1.33l.91.91h1.29c1.12 0 1.68 0 2.1.22q.58.3.88.88c.22.42.22.98.22 2.1v1.29l.9.9c.8.8 1.2 1.2 1.34 1.65a2 2 0 0 1 0 1.24c-.15.45-.54.85-1.33 1.64l-.91.91v1.28c0 1.12 0 1.69-.22 2.11a2 2 0 0 1-.88.88c-.42.21-.98.21-2.1.21h-1.29l-.9.91c-.8.8-1.2 1.2-1.65 1.34a2 2 0 0 1-1.24 0c-.45-.15-.85-.54-1.64-1.34l-.91-.9H7.55c-1.12 0-1.69 0-2.11-.22a2 2 0 0 1-.88-.88c-.22-.42-.22-.99-.22-2.1v-1.29l-.9-.9c-.8-.8-1.2-1.2-1.34-1.65a2 2 0 0 1 0-1.24c.15-.46.54-.85 1.34-1.64l.9-.91V7.54c0-1.12 0-1.68.22-2.1a2 2 0 0 1 .88-.88c.42-.22.99-.22 2.1-.22h1.29l.9-.9c.8-.8 1.2-1.2 1.65-1.34m-.87 11.17-2.2-2.2-1.38 1.38 3.65 3.65 6.04-6.6-1.43-1.33z',
  },
};

function svg(d, attributes) {
  const create = (tag, values) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(values)) node.setAttribute(key, value);
    return node;
  };
  const node = create('svg', { width: 16, height: 16, 'aria-hidden': 'true', ...attributes });
  node.append(create('path', { d }));
  return node;
}

const icon = (name) => svg(ICONS[name], {
  viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
});

function age(time) {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return new Date(time).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
}

// ---------- Data from hook.js ----------

addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.data?.type !== 'quote-viewer') return;
  if (event.data.status === 429) limitedAt = Date.now();
  if (!event.data.body) return;
  const [, pageId, isQuotes] = POST_PATH.exec(event.data.path) ?? [];
  const kind = isQuotes ? 'quotes' : 'replies';
  const key = `${kind}/${pageId}`;
  let found;
  let timeline;
  try {
    const json = JSON.parse(event.data.body);
    found = parsePosts(json);
    timeline = readTimeline(json);
  } catch (error) {
    console.warn('Quote Viewer could not read a response from X', error);
    return;
  }
  // Only trust a post's own page, so posts seen elsewhere cannot disturb X order.
  const matches = found.filter((post) => (isQuotes ? post.quotedId : post.replyToId) === pageId);
  for (const post of found) {
    posts.set(post.id, posts.has(post.id) ? mergePost(posts.get(post.id), post)
      // X accepts /i/ in place of a name it did not send.
      : { ...post, handle: post.handle ?? 'i' });
  }
  if (!pageId) return;
  if (!lists.has(key)) lists.set(key, { hits: 0 });
  const list = lists.get(key);
  if (matches.length) {
    if (!loaded.has(key)) loaded.set(key, new Map());
    for (const { id } of matches) loaded.get(key).set(id, posts.get(id));
    if (timeline) listNames[kind] = timeline.root;
    list.hits += 1;
  }
  // An empty page counts only when it is the same kind of list, not a sidebar.
  if (timeline && timeline.root === listNames[kind]) list.more = timeline.more && found.length > 0;
});

// ---------- Loading ----------

// A branch is the quotes or the replies of one post, with the button that shows them.
// parent is the branch holding that post. The root post has none.
function createBranch(id, kind, column, parent) {
  const branch = {
    column,
    id,
    kind,
    key: `${kind}/${id}`,
    parent,
    limit: 0,
    rows: new Map(),
    list: el('div'),
    footer: el('div', { className: 'qv-footer' }),
    toggle: el('button', { type: 'button', className: `qv-toggle qv-${kind}` }),
    rest: el('button', { type: 'button', className: 'qv-rest', hidden: true }),
  };
  branch.box = el('div', { className: `qv-branch qv-${kind}`, hidden: true }, lineLabel(() => branch), branch.list, branch.footer);
  branch.toggle.onclick = () => setOpen(branch, branch.box.hidden);
  branch.rest.onclick = () => {
    branch.toggle.focus(); // This button hides while loading.
    load(branch);
  };
  column.branches.add(branch);
  indent(branch);
  drawToggle(branch);
  return branch;
}

// One reply continues the conversation straight down. More than one splits it, so they are indented.
// Loading and problems need the indented layout, because it has the footer that reports them.
const isStraight = ({ kind, rows, loading, outcome }) => (
  kind === 'replies' && rows.size === 1 && !loading && (!outcome || outcome === 'end'));

function indent(branch) {
  branch.straight = isStraight(branch);
  branch.level = (branch.parent?.level ?? -1) + (branch.straight ? 0 : 1);
  branch.box.classList.toggle('qv-straight', branch.straight);
  branch.box.classList.toggle('qv-flat', !branch.straight && branch.level > MAX_INDENT);
  for (const child of branch.column.branches) if (child.parent === branch) indent(child);
}

function setOpen(branch, opening) {
  branch.box.hidden = !opening;
  drawToggle(branch);
  if (!opening) stop(branch);
  else if (!branch.rows.size) load(branch);
}

function createFrame(src) {
  const frame = el('iframe', { className: 'qv-frame', src, tabIndex: -1, title: 'Loader' });
  frame.setAttribute('aria-hidden', 'true');
  document.documentElement.append(frame);
  return frame;
}

// On a quotes page, that post's quotes use the open page. Everything else uses a hidden copy of its own X page.
// So does a retry, because the open page stays stuck after an error.
function pageFor(branch) {
  const [, pageId, isQuotes] = POST_PATH.exec(location.pathname) ?? [];
  if (isQuotes && pageId === branch.id && branch.kind === 'quotes' && !branch.retried) return window;
  const handle = posts.get(branch.id)?.handle ?? location.pathname.split('/')[1];
  branch.frame ??= createFrame(`/${handle}/status/${branch.id}${branch.kind === 'quotes' ? '/quotes' : ''}`);
  return branch.frame.contentWindow;
}

function stop(branch) {
  branch.stopped = true;
  branch.frame?.remove();
  branch.frame = null;
}

async function load(branch) {
  if (branch.loading) return;
  const started = Date.now();
  if (branch.outcome) {
    branch.retried = true;
    if (lists.has(branch.key)) lists.get(branch.key).more = undefined;
  }
  Object.assign(branch, { loading: true, stopped: false, outcome: null, limit: batch ? branch.rows.size + batch : Infinity });
  const shownBefore = branch.rows.size;
  const isFull = () => loadedFor(branch).length >= (batch ? branch.limit : shownBefore + 1);
  const hits = () => lists.get(branch.key)?.hits ?? 0;
  const atEnd = () => lists.get(branch.key)?.more === false || loadedFor(branch).length >= totalFor(branch);
  let idle = 0;
  draw(branch);
  while (!branch.stopped && !isFull() && !atEnd()) {
    const before = hits();
    // Wait longer for the first response, because X itself still has to start.
    if (idle >= (before ? 5 : 12)) {
      branch.outcome = limitedAt > started ? 'limited' : 'stalled';
      break;
    }
    try {
      const page = pageFor(branch);
      // X sends the first posts without scrolling.
      if (before) {
        const bottom = page.document.documentElement.scrollHeight;
        // X only asks for more when its list end comes into view, so move away from it first.
        page.scrollTo(0, bottom - 4 * page.innerHeight);
        await sleep(200);
        page.scrollTo(0, bottom);
      }
    } catch {
      branch.outcome = 'stalled'; // The hidden page left x.com or failed to load.
      break;
    }
    await sleep(SCROLL_PAUSE);
    if (document.hidden) continue; // Chrome pauses X in background tabs.
    idle = hits() > before ? 0 : idle + 1;
    draw(branch);
  }
  branch.loading = false;
  branch.limit = Math.min(branch.limit, loadedFor(branch).length);
  if (atEnd() && loadedFor(branch).length <= branch.limit) branch.outcome = 'end';
  if (branch.outcome) stop(branch);
  draw(branch);
}

// ---------- Finding the original post ----------

// Opens a post's page out of sight until X has sent what isReady looks for.
async function fetchPost(handle, id, isReady) {
  if (isReady()) return;
  const frame = createFrame(`/${handle}/status/${id}`);
  for (let waited = 0; waited < 15000 && !isReady(); waited += 300) await sleep(300);
  frame.remove();
}

async function findParent(post, parentId) {
  // X's page for a post also holds the posts above it and the one it quotes.
  if (!posts.has(parentId)) await fetchPost(post.handle, post.id, () => posts.has(parentId));
  return posts.get(parentId);
}

// Follows replies up to the post that started the conversation, noting in path the way back down.
async function findStart(post, path) {
  while (post.replyToId) {
    const parent = await findParent(post, post.replyToId);
    if (!parent) break;
    path.set(parent.id, { kind: 'replies', post });
    post = parent;
  }
  return post;
}

// Finds the top of the conversation before this one, or null when there is none to show.
async function findEarlier(post, path) {
  let next = post;
  if (!post.replyToId) {
    next = post.quotedId && await findParent(post, post.quotedId);
    if (!next) return null;
    path.set(next.id, { kind: 'quotes', post });
  }
  next = await findStart(next, path);
  return next === post ? null : next;
}

// Returns the post to show at the top. Replies belong to one conversation, so they are followed to its start.
// A quote starts a new one, so it is followed once, then as many times more as the settings say.
async function findRoot(handle, id) {
  if (!posts.has(id)) await fetchPost(handle, id, () => posts.has(id));
  const path = new Map();
  let root = posts.get(id);
  if (!root) return { rootId: id, path };
  const quoted = posts.get(root.quotedId);
  if (root.replyToId) {
    root = await findStart(root, path);
  } else if (quoted) {
    path.set(quoted.id, { kind: 'quotes', post: root });
    root = quoted;
  }
  for (let i = 0; i < earlierCount; i += 1) {
    const earlier = await findEarlier(root, path);
    if (!earlier) break;
    root = earlier;
  }
  return { rootId: root.id, path };
}

// Puts the conversation before this one on top, and keeps everything that is open.
async function openEarlier(column) {
  const { earlier } = column;
  const path = new Map(column.path);
  earlier.disabled = true;
  earlier.lastChild.textContent = 'Finding the earlier conversation…';
  const root = await findEarlier(posts.get(column.id), path);
  if (!isOpen(column)) return;
  if (!root) {
    earlier.lastChild.textContent = 'The earlier post could not be loaded. It may be private or deleted.';
    return;
  }
  const kept = new Map([...column.branches]
    .filter((branch) => !branch.box.hidden)
    .map((branch) => [branch.key, { limit: branch.rows.size, outcome: branch.outcome }]));
  const longer = createColumn({ id: root.id, path, focusId: column.focusId, from: column.from, kept, sort: column.sort });
  view.columns[view.columns.indexOf(column)] = longer;
  column.branches.forEach(stop);
  column.scroller.replaceWith(longer.scroller);
  place(view.start); // Sets the width first, so the opened post ends up in the middle.
  fill(longer);
  place(view.start);
}

// Opens a branch that was open before, or that leads to the opened post. Loads nothing.
function openKnown(branch) {
  const { column } = branch;
  const step = column.path.get(branch.id);
  const kept = column.kept.get(branch.key);
  const leads = step?.kind === branch.kind;
  if (!leads && !kept) return;
  Object.assign(branch, {
    pinned: leads ? step.post : undefined,
    limit: Math.max(kept?.limit ?? 0, leads ? 1 : 0),
    outcome: kept ? kept.outcome : totalFor(branch) === 1 ? 'end' : null,
  });
  branch.box.hidden = false;
  draw(branch);
  if (leads && step.post.id === column.focusId) branch.rows.get(column.focusId).classList.add('qv-opened');
}

// ---------- Liking ----------

// Opens X's official like window, where you press Like yourself. Resolves to true once X confirms.
// Pressing X's button from here would look like a bot, and X checks for that.
async function confirmLike(id) {
  const popup = window.open(`/intent/like?tweet_id=${id}`, 'quote-viewer-like', 'popup,width=600,height=720');
  if (!popup) return false;
  let liked = false;
  const listen = ({ origin, data }) => {
    if (origin === location.origin && data?.type === 'quote-viewer-liked' && data.id === id) liked = true;
  };
  addEventListener('message', listen);
  while (!liked && !popup.closed) await sleep(300);
  removeEventListener('message', listen);
  if (liked) popup.close();
  return liked;
}

function drawLike(post) {
  const button = el('button', { type: 'button', className: 'qv-like' });
  const show = () => {
    button.ariaPressed = String(post.liked === true);
    button.ariaLabel = `${post.liked ? 'Liked' : 'Like'}, ${count(post.likes ?? 0, ['like', 'likes'])}`;
    button.title = post.liked ? 'Open on X to unlike' : 'Like on X';
    button.replaceChildren(icon('like'), compact.format(post.likes ?? 0));
  };
  button.onclick = async () => {
    if (post.liked) return window.open(`/${post.handle}/status/${post.id}`, '_blank', 'noopener');
    if (!await confirmLike(post.id) || post.liked) return;
    post.liked = true;
    post.likes = (post.likes ?? 0) + 1;
    show();
  };
  show();
  return button;
}

// ---------- Drawing ----------

function draw(branch) {
  if (!isOpen(branch.column)) return;
  const shown = loadedFor(branch).slice(0, branch.limit);
  for (const post of shown) {
    if (branch.rows.has(post.id)) continue;
    const row = drawPost(post, branch);
    branch.rows.set(post.id, row);
    branch.list.append(row);
  }
  // Sort only between batches, so the list does not jump while loading.
  if (!branch.loading) {
    const { sort } = branch.column;
    if (sort === 'likes') shown.sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
    if (sort === 'quotes') shown.sort((a, b) => (b.quotes ?? 0) - (a.quotes ?? 0));
    if (sort === 'new') shown.sort((a, b) => b.created - a.created);
    const rows = shown.map((post) => branch.rows.get(post.id));
    if (rows.some((row, i) => row !== branch.list.children[i])) branch.list.append(...rows);
  }
  if (branch.straight !== isStraight(branch)) indent(branch);
  if (branch.parent) drawToggle(branch);
  else drawRoot(branch.column);
  drawFooter(branch);
}

function drawToggle(branch) {
  const open = !branch.box.hidden;
  const total = totalFor(branch);
  branch.toggle.replaceChildren(icon(branch.kind), total == null ? branch.kind : count(total, NOUN[branch.kind]));
  branch.toggle.ariaExpanded = String(open);

  // A straight branch has no footer, so the replies it does not show are offered here.
  const { rest, outcome } = branch;
  const missing = Math.max(0, (total ?? 0) - branch.rows.size);
  const amount = missing ? compact.format(missing) : '';
  rest.hidden = !open || !branch.straight || (outcome === 'end' && !missing);
  rest.textContent = outcome === 'end' ? `${amount} not shown` : missing ? `+${amount} more` : 'Load more';
  rest.title = outcome === 'end' ? 'They may be private, deleted or hidden by X. Click to check again.' : 'Load more replies';
}

const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollBehavior = () => (isCalm() ? 'instant' : 'smooth');

function goTo(body, block = 'center') {
  const column = view.columns.find(({ scroller }) => scroller.contains(body));
  aim(column, () => distanceTo(column, body, block), scrollBehavior());
  body.animate({ outline: ['3px solid var(--link)', '3px solid transparent'], outlineOffset: ['6px', '6px'], borderRadius: ['8px', '8px'] }, { duration: 1800, easing: 'ease-in' });
}

// An invisible strip over a thread line. It names the line while the pointer is on it, and a click goes to the post it starts from.
function lineLabel(getBranch) {
  const strip = el('div', { className: 'qv-strip' });
  strip.onmousemove = ({ clientX, clientY }) => {
    const branch = getBranch();
    if (!branch) return;
    const { handle } = posts.get(branch.id) ?? {};
    view.tip.className = `qv-tip qv-${branch.kind}`;
    view.tip.textContent = `${branch.kind === 'quotes' ? 'Quotes of' : 'Replies to'} ${handle ?? 'this post'} · Click to go there`;
    view.tip.style.translate = `${clientX + 14}px ${clientY - 12}px`;
    view.tip.hidden = false;
  };
  strip.onmouseleave = () => {
    view.tip.hidden = true;
  };
  strip.onclick = () => {
    view.tip.hidden = true;
    goTo(bodyOf(strip.closest('article')));
  };
  return strip;
}

function drawFooter(branch) {
  const { kind, outcome } = branch;
  const size = branch.rows.size;
  const total = totalFor(branch);
  const missing = total > size;
  const number = (n) => n.toLocaleString('en');
  const button = (onclick, ...label) => el('button', { type: 'button', onclick }, ...label);
  const retry = (label) => button(() => load(branch), label);
  branch.footer.className = `qv-footer qv-is-${branch.loading ? 'loading' : outcome ?? 'more'}`;
  if (branch.loading) {
    branch.footer.replaceChildren(
      el('span', { className: 'qv-spinner' }),
      `Loading ${kind}… ${number(size)}${missing ? ` of ${number(total)}` : ''}`,
      button(() => {
        branch.stopped = true;
      }, 'Stop'),
    );
  } else if (!outcome) {
    branch.footer.replaceChildren(
      button(() => load(branch), icon('more'), `Load ${batch ? `${batch} ` : ''}more ${kind}`),
      `${number(size)}${missing ? ` of ${number(total)}` : ''} shown`,
    );
  } else if (outcome === 'end') {
    // A short nested list that is complete speaks for itself.
    if (branch.parent && !missing && size) return branch.footer.replaceChildren();
    branch.footer.replaceChildren(
      icon('end'),
      !size && !missing ? `No ${kind}.` : `End of ${kind}: ${number(size)} shown.${missing ? ` X counts ${number(total)}, but the rest may be private, deleted or hidden by X.` : ''}`,
      ...(missing ? [retry('Check again')] : []),
    );
  } else {
    branch.footer.replaceChildren(
      icon('problem'),
      outcome === 'limited'
        ? `X is limiting your requests. There may be more ${kind}. Wait a few minutes first.`
        : `X stopped answering. There may be more ${kind}.`,
      retry('Try again'),
    );
  }
}

// Follows X's own background, light or dark.
function isDark() {
  const [r, g, b] = getComputedStyle(document.body ?? document.documentElement).backgroundColor.match(/\d+/g);
  return document.body != null && +r + +g + +b < 200;
}

function drawRoot({ id, focusId, root, rootBranches, earlier }) {
  view.overlay.classList.toggle('qv-dark', isDark());
  rootBranches.forEach(drawToggle);
  const post = posts.get(id);
  root.classList.toggle('qv-opened', focusId === id);
  earlier.hidden = !post?.replyToId && !post?.quotedId;
  if (post && !root.querySelector(':scope > .qv-body')) root.prepend(...drawContent(post, rootBranches));
}

// parentId is the post this one sits under, and kind says whether it quotes or answers it.
function drawContent(post, branches, kind, parentId) {
  const { column } = branches[0];
  const spoken = kind && el('span', { className: 'qv-spoken' }, kind === 'quotes' ? 'Quote' : 'Reply');
  const content = [...drawTextAndMedia(post), ...[...findLinked(post, parentId)].map(([id, handle]) => drawLinked(id, handle, post, column))].filter(Boolean);
  // The post at the top is the thread you are in.
  const focus = kind && el('button', {
    type: 'button', className: 'qv-focus', title: 'View this post’s thread in a new column', onclick: () => openPost(column, post),
  }, icon('thread'), 'thread');
  if (focus) focus.dataset.target = post.id;
  const body = el('div', { className: 'qv-body' },
    lineLabel(() => branches.find((branch) => !branch.box.hidden)),
    el('header', {}, ...drawAuthor(post), spoken, drawTime(post),
      post.id === column.from ? el('span', { className: 'qv-note qv-here' }, 'You came from here') : null),
    ...(content.length ? content : [drawBlank(post, kind, column)]),
    el('div', { className: 'qv-actions' },
      drawLike(post),
      ...branches.flatMap((branch) => [branch.toggle, branch.rest]),
      focus));
  body.dataset.id = post.id;
  return [drawAvatar(post), body];
}

// Stands in for the text of a post that only passes on the post above it.
// When that was done in a reply, the post it answers is what gives it meaning.
function drawBlank(post, kind, column) {
  const answered = kind === 'quotes' && post.replyToId;
  const { handle } = posts.get(answered) ?? {};
  return el('p', { className: 'qv-blank' }, kind === 'quotes' ? 'Quoted without a comment' : 'No text',
    answered ? ', in reply to ' : null,
    answered ? el('button', {
      type: 'button', className: 'qv-open', title: 'View that thread in a new column', onclick: () => openLinked(column, answered, post.id),
    }, handle && handle !== 'i' ? handle : 'another post') : null);
}

// The posts this one quotes or links to, as post id -> name when known, without the one it sits under.
function findLinked(post, parentId) {
  const linked = new Map();
  if (post.quotedId) linked.set(post.quotedId, undefined);
  for (const part of post.text) {
    const [, handle, id] = X_POST.exec(part.href) ?? [];
    if (id && !linked.has(id)) linked.set(id, handle);
  }
  linked.delete(parentId);
  linked.delete(post.id);
  return linked;
}

async function fetchPreview(id) {
  if (!asked.has(id)) asked.set(id, chrome.runtime.sendMessage({ preview: id }));
  const preview = parsePreview(await asked.get(id));
  if (preview) previews.set(id, preview);
  return preview;
}

// A card for a post that another one quotes or links to. Its own thread opens in the next column.
function drawLinked(id, handle, from, column) {
  const box = el('div', { className: 'qv-quoted' });
  Object.assign(box.dataset, { target: id, from: from.id });
  const open = el('button', { type: 'button', className: 'qv-open', onclick: () => openLinked(column, id, from.id) },
    icon('thread'), 'View this post’s thread');
  const show = (post) => {
    // X sometimes counts 0 quotes for posts that do have them, so that 0 is left out.
    const counts = [['likes', ['like', 'likes']], ['replies', NOUN.replies], ['quotes', NOUN.quotes]]
      .filter(([field]) => (field === 'quotes' ? post.quotes : post[field] != null))
      .map(([field, noun]) => count(post[field], noun));
    const content = drawTextAndMedia(post).filter(Boolean);
    box.replaceChildren(
      el('header', {}, drawAvatar(post), ...drawAuthor(post).filter(Boolean), drawTime(post)),
      ...(content.length ? content : [el('p', { className: 'qv-blank' }, post.quotedId ? 'Quotes another post without a comment' : 'No text')]),
      el('div', { className: 'qv-linked' }, open, counts.join(' · ')),
    );
  };
  const known = posts.get(id) ?? previews.get(id);
  if (known) {
    show(known);
    return box;
  }
  const whose = handle && handle !== 'i' ? ` by ${handle}` : '';
  box.append(`Loading a post${whose}…`);
  // Only asks for what you scroll to.
  new IntersectionObserver(async ([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    const preview = await fetchPreview(id).catch(() => null);
    const post = posts.get(id) ?? preview;
    if (post) return show(post);
    box.replaceChildren(`No preview for this post${whose}. It may be private or deleted.`,
      el('div', { className: 'qv-linked' }, open, el('a', { href: `/${handle ?? 'i'}/status/${id}`, target: '_blank', rel: 'noopener' }, 'Open on X')));
  }).observe(box);
  return box;
}

// Leads to the author's page on X. X did not name the author when the handle is "i".
const profileLink = (handle, props, child) => (handle === 'i' ? el('span', props, child)
  : el('a', { ...props, href: `/${handle}`, target: '_blank', rel: 'noopener', title: `Open @${handle} on X` }, child));

// The name beside it is the same link, so this one is skipped by the keyboard and screen readers.
function drawAvatar({ handle, avatar, isSquare }) {
  const link = profileLink(handle, { className: `qv-avatar${isSquare ? ' qv-square' : ''}`, tabIndex: -1 }, avatar ? el('img', { src: avatar, alt: '' }) : null);
  link.setAttribute('aria-hidden', 'true');
  return link;
}

// The name with the marks X shows beside it, then the label X shows under it.
function drawAuthor({ handle, name, verifiedType, isBlue, isPrivate, parody, label }) {
  const type = TICKS[verifiedType] ? verifiedType : isBlue ? 'Premium' : null;
  const badge = (title, className, image) => el('span', { className: `qv-badge ${className}`, role: 'img', title, ariaLabel: title }, image);
  const logo = label?.image && el('img', { src: label.image, alt: '' });
  const note = parody && parody !== 'None' ? `${parody} account`
    : label && !label.isAffiliate ? label.text || (label.isAutomated ? 'Automated account' : '') : '';
  return [
    el('span', { className: 'qv-author' },
      profileLink(handle, { className: 'qv-name' }, el('b', { title: name }, handle)),
      type && badge(TICKS[type].title, `qv-${type.toLowerCase()}`, svg(TICKS[type].d, { viewBox: '0 0 24 24', fill: 'currentColor', 'fill-rule': 'evenodd' })),
      label?.isAffiliate && logo ? badge(`Affiliated with ${label.text}`, 'qv-logo', logo) : null,
      isPrivate ? badge('Private account', 'qv-private', icon('lock')) : null),
    note ? el('span', { className: 'qv-note' }, note) : null,
  ];
}

function drawTime(post) {
  return el('a', {
    className: 'qv-time', href: `/${post.handle}/status/${post.id}`, target: '_blank', rel: 'noopener', title: 'Open on X',
  }, age(post.created));
}

function drawTextAndMedia(post) {
  const text = el('p', { className: 'qv-text' }, ...post.text.map((part) => (
    typeof part === 'string' ? part : el('a', { href: part.href, target: '_blank', rel: 'noopener noreferrer' }, part.label)
  )));
  const length = text.textContent.length;
  const more = length > 600 ? el('button', { type: 'button', className: 'qv-more', textContent: 'Show more' }) : null;
  if (more) {
    text.classList.add('qv-clamped');
    more.onclick = () => {
      more.textContent = text.classList.toggle('qv-clamped') ? 'Show more' : 'Show less';
    };
  }
  return [
    length ? text : null,
    more,
    post.media.length ? drawGallery(post.media.map(drawMedia)) : null,
    ...drawSources(post),
  ];
}

// Credits the posts that the photos and videos were reused from.
function drawSources({ id, media }) {
  const sources = new Map(media.filter((item) => item.sourceId && item.sourceId !== id).map((item) => [item.sourceId, item.sourceHandle]));
  return [...sources].map(([sourceId, handle]) => el('a', {
    className: 'qv-source', href: `/${handle ?? 'i'}/status/${sourceId}`, target: '_blank', rel: 'noopener', title: 'Open the original on X',
  }, handle ? `From @${handle}` : 'From another post'));
}

// One photo or video as it is, or several side by side with buttons to go through them.
function drawGallery(items) {
  if (items.length === 1) return el('div', { className: 'qv-media' }, ...items);
  const slides = el('div', { className: 'qv-slides', tabIndex: 0, role: 'group', ariaLabel: `${items.length} photos or videos` }, ...items);
  const position = el('span', { className: 'qv-position' });
  const arrow = (name, label, step) => el('button', {
    type: 'button', className: `qv-arrow qv-${name}`, title: label, ariaLabel: label, onclick: () => slides.scrollBy({ left: step * slides.clientWidth }),
  }, icon(name));
  const previous = arrow('previous', 'Previous', -1);
  const next = arrow('next', 'Next', 1);
  let current;
  const show = () => {
    const index = slides.clientWidth ? Math.round(slides.scrollLeft / slides.clientWidth) : 0;
    if (index === current) return;
    current = index;
    position.textContent = `${index + 1} / ${items.length}`;
    // Not really disabled, because that would drop the keyboard focus.
    previous.ariaDisabled = String(index === 0);
    next.ariaDisabled = String(index === items.length - 1);
    for (const video of slides.querySelectorAll(':scope > video')) video.pause();
  };
  slides.onscroll = show;
  show();
  return el('div', { className: 'qv-media qv-carousel' }, slides, previous, next, position);
}

function drawMedia(item) {
  if (!item.video) return el('img', { src: item.image, alt: item.alt, loading: 'lazy' });
  if (item.type === 'animated_gif') return drawGif(item);
  const video = el('video', { src: item.video, poster: item.image, controls: true, preload: 'none', playsInline: true });
  if (item.alt) video.setAttribute('aria-label', item.alt);
  return video;
}

// X sends GIFs as silent videos. They look like a picture here, and a click stops or plays them.
function drawGif({ video: src, image, alt }) {
  // Chrome stops an autoplaying video while it is out of sight.
  const video = el('video', { src, poster: image, preload: 'none', loop: true, muted: true, playsInline: true, autoplay: playGifs && !isCalm() });
  const button = el('button', { type: 'button', className: 'qv-gif', onclick: () => (video.paused ? video.play().catch(() => {}) : video.pause()) }, video);
  const show = () => {
    button.classList.toggle('qv-still', video.paused);
    button.title = video.paused ? 'Play GIF' : 'Pause GIF';
    button.ariaLabel = alt ? `${button.title}: ${alt}` : button.title;
  };
  for (const type of ['play', 'pause', 'emptied']) video.addEventListener(type, show);
  show();
  return button;
}

function drawPost(post, parent) {
  const { kind, id, column } = parent;
  const branches = ['replies', 'quotes']
    .filter((each) => each === 'quotes' || post.replies !== 0 || column.path.get(post.id)?.kind === each)
    .map((each) => createBranch(post.id, each, column, parent));
  branches.forEach(openKnown);
  return el('article', { className: `qv-${kind}` },
    ...drawContent(post, branches, kind, id), ...branches.map((branch) => branch.box));
}

// ---------- Columns ----------

// Each column is one thread. The first is the main thread, and each next one was opened from a post in the one before it.
// They all stay in one row, so a column keeps its place and everything open in it while it is off screen.

const isOpen = (column) => view?.columns.includes(column) === true;
const room = () => Math.max(1, Math.min(columnCount, Math.floor(innerWidth / MIN_COLUMN)));
const bodyOf = (article) => article?.querySelector(':scope > .qv-body');
const focusColumn = (position) => view.columns[position].scroller.focus({ preventScroll: true });

// id is the post at the top, focusId the one that was opened, and from the post whose card led here.
function createColumn({ id, path = new Map(), focusId = id, from, kept = new Map(), sort = 'x' }) {
  const column = { id, path, focusId, from, kept, sort, stuck: null, returnTo: null, aim: null, isAiming: false, branches: new Set(), root: el('article', { className: 'qv-root' }) };
  column.earlier = el('button', { type: 'button', className: 'qv-earlier', hidden: true, onclick: () => openEarlier(column) },
    icon('earlier'), 'Show earlier conversation');
  column.thread = el('div', { className: 'qv-thread' }, column.earlier, column.root);
  column.scroller = el('section', { className: 'qv-column', tabIndex: -1 }, drawBar(column), column.thread);
  column.scroller.addEventListener('scroll', () => drawSticky(column), { passive: true });
  column.scroller.addEventListener('scrollend', () => {
    // Photos and replies that loaded on the way can have moved the target, so check once that it is in the right spot.
    if (column.isAiming) aim(column, column.aim, 'instant');
    column.isAiming = false;
    column.anchor = findAnchor(column);
  });
  // Photos and replies that load later would push the post you went to away, so it stays in its spot until you take over.
  new ResizeObserver(() => {
    if (column.aim && !column.isAiming) aim(column, column.aim, 'instant');
    drawSticky(column);
  }).observe(column.thread);
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    column.scroller.addEventListener(type, () => {
      column.aim = null;
      column.isAiming = false;
    }, { passive: true });
  }
  return column;
}

// The sort menu and the close button, with the sticky post hanging below them.
function drawBar(column) {
  const select = el('select', { ariaLabel: 'Sort quotes and replies in this thread' },
    el('option', { value: 'x' }, 'X order'),
    el('option', { value: 'likes' }, 'Likes'),
    el('option', { value: 'quotes' }, 'Quotes'),
    el('option', { value: 'new' }, 'New'));
  select.value = column.sort;
  select.onchange = () => {
    column.sort = select.value;
    column.branches.forEach(draw);
    drawSticky(column);
  };
  column.stickyBox = el('div', { className: 'qv-stuck' });
  column.bar = el('div', { className: 'qv-bar' }, el('label', {}, 'Sort by: ', select),
    el('button', {
      type: 'button', className: 'qv-close', title: 'Close this thread and the ones after it', ariaLabel: 'Close this thread', onclick: () => closeColumn(column),
    }, '×'), column.stickyBox);
  return column.bar;
}

// Where the part of a column that nothing covers starts: below the bar and the line of a sticky post, shown or not.
const topEdge = ({ bar }) => bar.getBoundingClientRect().bottom + STICKY_HEIGHT;

// How far to scroll to put a post in the middle or at the start of that part. One too tall for the middle goes to the start.
function distanceTo(column, body, block) {
  const { scroller, root } = column;
  if (!body.getClientRects().length) return 0; // In a closed branch, or the whole view is hidden.
  if (block === 'start' && body === bodyOf(root)) return -scroller.scrollTop; // The first post goes all the way to the top.
  const { top, height } = body.getBoundingClientRect();
  const start = topEdge(column) + 10; // Leaves room for the outline around the post.
  const spare = scroller.getBoundingClientRect().bottom - start - height;
  return top - start - (block === 'center' ? Math.max(0, spare / 2) : 0);
}

// Scrolls by a distance that is measured again when the scrolling ends and when something loads.
function aim(column, measure, behavior) {
  const { scroller } = column;
  const from = scroller.scrollTop;
  const to = Math.max(0, Math.min(from + measure(), scroller.scrollHeight - scroller.clientHeight));
  column.aim = measure;
  column.isAiming = behavior === 'smooth' && Math.abs(to - from) > 1; // Without a move there is no end to wait for.
  scroller.scrollTo({ top: to, behavior });
}

// Keeps a one-line copy of the chosen post at the top once you have scrolled past it.
// After a click on it, the line leads back to where you were, until you scroll past the post or that place again.
function drawSticky(column) {
  const { scroller, stickyBox, root } = column;
  const top = topEdge(column);
  const isPast = (body) => {
    const { height, bottom } = body?.getBoundingClientRect() ?? {};
    return height > 0 && bottom <= top; // A post in a closed branch has no height.
  };
  // You are reading the highest post that the sticky one leaves in sight.
  let reading = null;
  let nearest = Infinity;
  for (const body of scroller.querySelectorAll('.qv-body')) {
    const { bottom } = body.getBoundingClientRect();
    if (bottom > top && bottom < nearest) [reading, nearest] = [body, bottom];
  }
  const opened = scroller.querySelector('.qv-opened > .qv-body');
  const found = {
    opened,
    parent: bodyOf(reading?.parentElement.parentElement.closest('article')), // what that post quotes or answers
    first: bodyOf(root),
  };
  const { returnTo } = column;
  if (returnTo) {
    const { node, post } = returnTo;
    const wasAtPost = returnTo.hasArrived;
    returnTo.hasArrived ||= !isPast(post);
    const isBack = node.getBoundingClientRect().top < returnTo.top - 1;
    if (!node.getClientRects().length || isBack || (wasAtPost && isPast(post))) column.returnTo = null;
  }
  let stuck = column.returnTo;
  // The opened post comes first only among its own quotes and replies.
  const automatic = opened?.parentElement.contains(reading) ? ['opened', 'parent', 'first'] : ['parent', 'first'];
  for (const name of stuck ? [] : stickyPost === 'auto' ? automatic : [stickyPost]) {
    const body = found[name];
    if (!isPast(body)) continue;
    stuck = body;
    break;
  }
  if (stuck === column.stuck) return;
  column.stuck = stuck;
  const hadFocus = stickyBox.contains(document.activeElement);
  stickyBox.replaceChildren(...(!stuck ? [] : [stuck === column.returnTo ? drawReturn(column) : drawPin(column, stuck)]));
  // Replacing the line would take the keyboard focus with it.
  if (hadFocus) (stickyBox.firstChild ?? scroller).focus({ preventScroll: true });
}

function drawPin(column, body) {
  const { root } = column;
  const post = posts.get(body.dataset.id);
  const onclick = () => {
    const spot = findAnchor(column) ?? { node: root, top: root.getBoundingClientRect().top };
    column.returnTo = { ...spot, post: body, hasArrived: false };
    goTo(body, 'start');
    drawSticky(column);
  };
  return el('button', { type: 'button', className: 'qv-sticky', title: 'Go to this post', onclick },
    el('span', { className: `qv-avatar${post.isSquare ? ' qv-square' : ''}` }, post.avatar ? el('img', { src: post.avatar, alt: '' }) : null),
    el('b', {}, post.handle),
    el('span', { className: 'qv-line' }, plainText(post) || (post.media.length ? 'Photo or video' : 'No text')));
}

function drawReturn(column) {
  const onclick = () => {
    const { node, top } = column.returnTo;
    column.returnTo = null;
    aim(column, () => (node.getClientRects().length ? node.getBoundingClientRect().top - top : 0), scrollBehavior());
    drawSticky(column);
  };
  return el('button', { type: 'button', className: 'qv-sticky', onclick }, icon('return'), 'Back to where you were');
}

function fill(column) {
  column.rootBranches = ['replies', 'quotes'].map((kind) => createBranch(column.id, kind, column));
  column.root.append(...column.rootBranches.map((branch) => branch.box));
  column.rootBranches.forEach(openKnown);
  drawRoot(column);
  const opened = column.scroller.querySelector('.qv-opened > .qv-body');
  if (opened && column.focusId !== column.id) aim(column, () => distanceTo(column, opened, 'center'), 'instant');
}

// Opens the conversation of a post that another one quotes or links to, at that post.
async function openLinked(source, id, from) {
  const seen = view.columns.findIndex((column) => column.id === id || column.focusId === id);
  if (seen >= 0) {
    const body = view.columns[seen] === source && source.scroller.querySelector(`.qv-body[data-id="${id}"]`);
    look(seen);
    if (body) goTo(body); // Last, because placing the columns would cut the scrolling short.
    return;
  }
  const column = addColumn(source, { id, from });
  const note = el('p', { className: 'qv-finding', role: 'status' }, el('span', { className: 'qv-spinner' }), 'Finding this post’s thread…');
  column.thread.prepend(note);

  // The post's own page also holds what it answers and its first replies.
  const started = Date.now();
  await fetchPost((posts.get(id) ?? previews.get(id))?.handle ?? 'i', id, () => {
    const list = lists.get(`replies/${id}`);
    return list?.hits > 0 || list?.more !== undefined || (posts.has(id) && Date.now() - started > 4000);
  });
  if (!isOpen(column)) return;
  const post = posts.get(id);
  if (!post) {
    note.replaceChildren('This post could not be loaded. It may be private or deleted. ',
      el('a', { href: `/i/status/${id}`, target: '_blank', rel: 'noopener' }, 'Open on X'));
    return;
  }
  const root = await findStart(post, column.path);
  if (!isOpen(column)) return;
  column.id = root.id;
  note.remove();
  fillOpened(column, post);
}

// Opens a post of this thread on its own, with everything under it.
function openPost(source, post) {
  const seen = view.columns.findIndex((column) => column.id === post.id);
  if (seen >= 0) return look(seen);
  fillOpened(addColumn(source, { id: post.id }), post);
}

// Fills a column and shows the replies and quotes of the post it was opened for.
function fillOpened(column, { id, replies, quotes }) {
  fill(column);
  for (const branch of [...column.branches]) {
    if (branch.id === id && branch.box.hidden && (branch.kind === 'quotes' ? quotes : replies !== 0)) setOpen(branch, true);
  }
  place(view.start);
}

// Puts a new column after this one, in place of any that were there.
function addColumn(source, options) {
  cut(view.columns.indexOf(source) + 1);
  const column = createColumn(options);
  view.columns.push(column);
  view.row.append(column.scroller);
  place(view.columns.length - room());
  focusColumn(view.columns.length - 1);
  return column;
}

// Closes the columns from this position on.
function cut(position) {
  for (const { branches, scroller } of view.columns.splice(position)) {
    branches.forEach(stop);
    scroller.remove();
  }
}

// Closes a thread and the ones opened from it. Without the main thread there is nothing left to show.
function closeColumn(column) {
  const position = view.columns.indexOf(column);
  if (position === 0) return showX();
  cut(position);
  place(view.start);
  focusColumn(view.columns.length - 1);
}

// Shows a column with the one opened from it beside it, and the one before it when there is room.
function look(position) {
  place(room() > 2 ? position - 1 : position);
  focusColumn(position);
}

function back() {
  if (view.start > 0) {
    place(view.start - 1);
  } else if (view.columns.length > 1) {
    cut(1);
    place(0);
  }
  focusColumn(view.start);
}

// What you are looking at in a column: the card or button that the next column came from, or else the first post in sight.
function findAnchor(column) {
  const { scroller } = column;
  if (!scroller.scrollTop) return null;
  const top = topEdge(column);
  const { bottom } = scroller.getBoundingClientRect();
  const card = scroller.querySelector('.qv-active');
  const cardTop = card?.getBoundingClientRect().top;
  if (cardTop >= top && cardTop < bottom) return { node: card, top: cardTop };
  let reading = null; // A post that started higher up, for when no other starts in sight.
  for (const node of scroller.querySelectorAll('.qv-body')) {
    const rect = node.getBoundingClientRect();
    if (rect.top >= bottom) break;
    if (rect.top >= top) return { node, top: rect.top };
    if (rect.bottom > top) reading = { node, top: rect.top };
  }
  return reading;
}

// Puts this column at the left edge, as far as the row allows.
// Text wraps differently at another width, so what you were looking at is held in place.
function place(next, isResized = false) {
  const { columns, row } = view;
  const shown = Math.min(room(), columns.length);
  view.start = Math.max(0, Math.min(next, columns.length - shown));
  const isShown = (i) => i >= view.start && i < view.start + shown;
  columns.forEach(({ scroller }, i) => {
    const opened = columns[i + 1];
    for (const { classList, dataset } of scroller.querySelectorAll('.qv-quoted, .qv-focus')) {
      classList.toggle('qv-active', dataset.target === opened?.focusId && dataset.from === opened?.from);
    }
  });
  // After a window resize the text has already moved, so use what was in sight before it.
  const anchors = columns.map((column) => (isResized ? column.anchor : findAnchor(column)));
  row.style.setProperty('--shown', shown);
  row.style.translate = `${(-view.start * 100) / shown}%`;
  drawTrail(isShown);
  columns.forEach((column, i) => {
    const { scroller } = column;
    scroller.inert = !isShown(i);
    scroller.classList.toggle('qv-first', i === view.start);
    if (anchors[i]?.node.isConnected) scroller.scrollTop += anchors[i].node.getBoundingClientRect().top - anchors[i].top;
    column.anchor = findAnchor(column);
  });
}

// The threads you went through, so you can see where you are and go back to any of them.
function drawTrail(isShown) {
  const { columns, trail, trailBar } = view;
  trailBar.hidden = columns.length === 1;
  trail.replaceChildren(...columns.map((column, i) => {
    const { focusId } = column;
    const post = posts.get(focusId) ?? previews.get(focusId);
    const text = post && plainText(post);
    const name = i === 0 ? 'Main thread' : post ? `${post.handle}${text ? `: ${text}` : ''}` : 'Linked post';
    return el('li', { className: isShown(i) ? 'qv-shown' : '' },
      el('button', { type: 'button', title: name, ariaCurrent: isShown(i) ? 'true' : null, onclick: () => look(i) }, name),
      i ? el('button', {
        type: 'button', className: 'qv-close', title: 'Close this thread and the ones after it', ariaLabel: `Close ${name}`, onclick: () => closeColumn(column),
      }, '×') : null);
  }));
  trail.scrollLeft = trail.children[view.start].offsetLeft - 40;
}

// ---------- Opening and closing ----------

function openView(id, path = new Map(), focusId = id) {
  if (view) closeView();
  const trail = el('ol', { ariaLabel: 'Threads you went through' });
  const trailBar = el('div', { className: 'qv-trail', hidden: true },
    el('button', { type: 'button', className: 'qv-back', title: 'Back one step (Esc)', onclick: back }, '← Back'), trail);
  const row = el('div', { className: 'qv-row' });
  const tip = el('div', { className: 'qv-tip', hidden: true });
  const overlay = el('div', { id: 'quote-viewer' },
    el('nav', {}, trailBar,
      el('button', { type: 'button', textContent: 'Settings', onclick: openSettings }),
      el('button', { type: 'button', textContent: 'Show X view', onclick: showX })),
    el('main', {}, row), tip);
  // Keep typing here from triggering X's shortcuts, such as L to like.
  for (const type of ['keydown', 'keypress', 'keyup']) overlay.addEventListener(type, (e) => e.stopPropagation());
  overlay.addEventListener('keydown', ({ key, target }) => {
    if (key === 'Escape' && !target.matches('select')) back();
  });
  const column = createColumn({ id, path, focusId });
  view = { overlay, tip, trail, trailBar, row, columns: [column], start: 0, page: location.pathname };
  row.append(column.scroller);
  overlay.classList.toggle('qv-plain', !highlight);
  overlay.dataset.width = postWidth;
  document.documentElement.append(overlay);
  placeEntries();
  fill(column);
  place(0);
  focusColumn(0);
  if (!path.size) setOpen(column.rootBranches[1], true);
}

const stopLoading = () => view.columns.forEach(({ branches }) => branches.forEach(stop));

// On a quotes page the thread stays ready behind X's view. Elsewhere it closes, and X is where you left it.
function showX() {
  if (!POST_PATH.exec(location.pathname)?.[2]) return closeView();
  view.overlay.hidden = true;
  stopLoading();
  scrollTo(0, 0);
  placeEntries();
}

function closeView() {
  stopLoading();
  view.overlay.remove();
  view = null;
}

// ---------- Settings ----------

// Every change is saved at once.
function openSettings() {
  document.querySelector('#quote-viewer-settings')?.remove();
  const status = el('p', { role: 'status' });
  const save = async (input, key, value) => {
    status.textContent = '';
    if (!input.reportValidity()) return;
    try {
      await chrome.storage.sync.set({ [key]: value });
      status.textContent = 'Saved.';
    } catch (error) {
      status.textContent = `Could not save: ${error.message}`;
    }
  };
  const number = (key, value, label, hint, limits) => {
    const input = el('input', { type: 'number', id: `qv-${key}`, step: 1, ...limits, value: value ?? '' });
    input.setAttribute('aria-describedby', `qv-${key}-hint`);
    input.onchange = () => save(input, key, input.value ? input.valueAsNumber : null);
    return el('div', {}, el('label', {}, label, input), el('p', { id: `qv-${key}-hint` }, hint));
  };
  const group = (name, ...settings) => el('fieldset', {}, el('legend', {}, name), ...settings);
  const fits = Math.max(1, Math.floor(innerWidth / MIN_COLUMN));
  const width = el('select', { id: 'qv-postWidth' },
    el('option', { value: 'narrow' }, 'Narrow'),
    el('option', { value: 'normal' }, 'Normal'),
    el('option', { value: 'wide' }, 'Wide'));
  width.value = postWidth;
  width.setAttribute('aria-describedby', 'qv-postWidth-hint');
  width.onchange = () => save(width, 'postWidth', width.value);
  const mark = el('input', { type: 'checkbox', id: 'qv-highlight', checked: highlight });
  mark.onchange = () => save(mark, 'highlight', mark.checked);
  const gifs = el('input', { type: 'checkbox', id: 'qv-playGifs', checked: playGifs });
  gifs.setAttribute('aria-describedby', 'qv-playGifs-hint');
  gifs.onchange = () => save(gifs, 'playGifs', gifs.checked);
  const pin = el('select', { id: 'qv-stickyPost' },
    el('option', { value: 'auto' }, 'Automatic'),
    el('option', { value: 'opened' }, 'Post I opened'),
    el('option', { value: 'parent' }, 'Post quoted or replied to'),
    el('option', { value: 'first' }, 'First post'),
    el('option', { value: 'off' }, 'None'));
  pin.value = stickyPost;
  pin.setAttribute('aria-describedby', 'qv-stickyPost-hint');
  pin.onchange = () => save(pin, 'stickyPost', pin.value);
  const dialog = el('dialog', { id: 'quote-viewer-settings', className: isDark() ? 'qv-dark' : '', ariaLabel: 'Quote Viewer settings' },
    el('h2', {}, 'Settings'),
    group('Layout',
      number('columnCount', columnCount, 'Most threads side by side',
        `2 is recommended for most screens, and 3 or more for wide monitors. This window has room for ${fits}. Narrower windows show fewer.`,
        { min: 1, required: true }),
      el('div', {}, el('label', {}, 'Post width', width),
        el('p', { id: 'qv-postWidth-hint' }, 'How wide posts can get in each column. In a column with less room, they fill it.'))),
    group('Reading',
      el('div', {}, el('label', {}, 'Highlight the post I opened', mark)),
      el('div', {}, el('label', {}, 'Pin a post while scrolling', pin),
        el('p', { id: 'qv-stickyPost-hint' }, 'Keeps one line of the post at the top once you scroll past it. Click the line to go to the post, and again to come back. '
          + 'Automatic pins the post you opened while you read its quotes and replies. After them, it pins the post being quoted or replied to, or else the first post.')),
      el('div', {}, el('label', {}, 'Play GIFs automatically', gifs),
        el('p', { id: 'qv-playGifs-hint' }, 'When this is off, or your system asks for less motion, GIFs stay still until you click them.'))),
    group('Loading',
      number('batch', batch, 'Quotes or replies to load at a time', 'From 1 to 100. Leave it empty to load as many as X does.',
        { min: 1, max: 100, placeholder: 'Same as X' }),
      number('earlierCount', earlierCount, 'Earlier conversations to show at first',
        'From 0 to 10. You can always go further back in the thread. Each one can load hidden X pages, so threads open more slowly and X is more likely to limit you.',
        { min: 0, max: 10, required: true })),
    el('footer', {}, status, el('button', { type: 'button', onclick: () => dialog.close() }, 'Close')));
  for (const type of ['keydown', 'keypress', 'keyup']) dialog.addEventListener(type, (e) => e.stopPropagation());
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  document.documentElement.append(dialog);
  dialog.showModal();
}

// ---------- The buttons that open the thread view ----------

const threadButton = el('button', {
  type: 'button',
  onclick: () => {
    if (!view) return openView(POST_PATH.exec(location.pathname)[1]);
    view.overlay.hidden = false;
    place(view.start);
    focusColumn(view.start);
    placeEntries();
  },
}, icon('thread'), 'Show thread view');

// The title bar button on a quotes page goes next to X's filter, or in the corner without one.
function placeTitleButton() {
  if (!POST_PATH.exec(location.pathname)?.[2]) return threadButton.remove();
  threadButton.hidden = view != null && !view.overlay.hidden;
  const filter = document.querySelector('button:has([data-icon="icon-filter"], use[href="#icon-filter"])');
  if (threadButton.parentNode === (filter ? filter.parentNode : document.documentElement)) return;
  threadButton.className = filter ? 'quote-viewer-inline' : 'quote-viewer-float';
  threadButton.style.color = filter ? getComputedStyle(filter).color : '';
  if (filter) filter.before(threadButton);
  else document.documentElement.append(threadButton);
}

// Returns the address of the post an article shows. Its links can also lead to a quoted post or to the source of its video.
// X names the post on the box around a listed article. The article without a box is the post the page is about.
function ownPath(article) {
  const paths = [...article.querySelectorAll('a[href*="/status/"]')]
    .filter((a) => /^\/[^/]+\/status\/\d+$/.test(a.pathname) && !a.closest('.embedded-tweet'))
    .map((a) => a.pathname);
  const box = article.closest('[data-href]')?.dataset.href;
  const pageId = /\/status\/(\d+)/.exec(location.pathname)?.[1];
  return paths.find((path) => (box ? path === box : path.endsWith(`/${pageId}`))) ?? paths[0];
}

const postButtons = new WeakMap(); // article -> the buttons under it

function createPostButtons(article) {
  const quotes = el('a', { className: 'quote-viewer-link', title: 'View quotes', ariaLabel: 'View quotes' }, icon('quotes'));
  const thread = el('button', { type: 'button' }, icon('thread'));
  const setBusy = (busy) => {
    thread.disabled = busy;
    thread.title = busy ? 'Opening…' : 'View as thread';
    thread.ariaLabel = thread.title;
  };
  setBusy(false);
  thread.onclick = async () => {
    const [, handle, , id] = ownPath(article).split('/');
    const page = location.pathname;
    setBusy(true);
    const { rootId, path } = await findRoot(handle, id);
    setBusy(false);
    if (location.pathname === page) openView(rootId, path, id);
  };
  const row = el('div', { className: 'quote-viewer-row', onclick: (event) => event.stopPropagation() }, quotes, thread);
  return { quotes, row };
}

function placePostButtons() {
  for (const article of document.querySelectorAll('article')) {
    if (article.closest('#quote-viewer')) continue;
    const bar = article.querySelector('[data-engagement-action="share"]')?.parentElement;
    const path = bar && ownPath(article);
    if (!path) continue;
    if (!postButtons.has(article)) postButtons.set(article, createPostButtons(article));
    const { quotes, row } = postButtons.get(article);
    // X can reuse an article for another post.
    quotes.href = `${path}/quotes`;
    // X shows its own quotes link on the post you opened, so only add the thread button there.
    const original = document.querySelector(`a[href$="${path}/quotes"]:not(.quote-viewer-link)`);
    quotes.hidden = original != null;
    const anchor = original ?? bar;
    if (anchor.nextSibling !== row) anchor.after(row);
  }
}

let placing = false;
function placeEntries() {
  if (placing) return;
  placing = true;
  requestAnimationFrame(() => {
    placing = false;
    placeTitleButton();
    placePostButtons();
  });
}

function route() {
  if (view && view.page !== location.pathname) closeView();
  placeEntries();
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.batch) batch = changes.batch.newValue ?? null;
  if (changes.highlight) highlight = changes.highlight.newValue ?? true;
  if (changes.earlierCount) earlierCount = changes.earlierCount.newValue ?? 1;
  const end = view && view.start + Math.min(room(), view.columns.length);
  if (changes.columnCount) columnCount = changes.columnCount.newValue ?? 2;
  if (changes.stickyPost) stickyPost = changes.stickyPost.newValue ?? 'auto';
  if (changes.playGifs) playGifs = changes.playGifs.newValue ?? true;
  if (changes.postWidth) postWidth = changes.postWidth.newValue ?? 'normal';
  if (!view) return;
  if (changes.playGifs) {
    for (const video of view.overlay.querySelectorAll('.qv-gif video')) {
      video.autoplay = playGifs && !isCalm();
      video.load(); // Starts over, playing or as a still picture.
    }
  }
  if (changes.columnCount && !view.overlay.hidden) place(end - room()); // Keeps the rightmost thread on screen.
  if (changes.postWidth) {
    view.overlay.dataset.width = postWidth;
    if (!view.overlay.hidden) place(view.start, true); // The text has moved, as after a window resize.
  }
  view.overlay.classList.toggle('qv-plain', !highlight);
  view.columns.forEach((column) => {
    column.branches.forEach(draw);
    drawSticky(column);
  });
});

chrome.runtime.onMessage.addListener((message) => {
  if (message === 'open-settings') openSettings();
});

addEventListener('resize', () => {
  if (view && !view.overlay.hidden) place(view.start, true);
});

(async () => {
  ({ batch, highlight, playGifs, earlierCount, columnCount, stickyPost, postWidth } = await chrome.storage.sync.get({ batch, highlight, playGifs, earlierCount, columnCount, stickyPost, postWidth }));
  navigation.addEventListener('currententrychange', route);
  // Adding buttons before X has started would disturb it.
  if (document.readyState !== 'complete') await new Promise((resolve) => addEventListener('load', resolve, { once: true }));
  placeEntries();
  // X adds and removes posts as you scroll.
  new MutationObserver(placeEntries).observe(document.documentElement, { childList: true, subtree: true });
})();
