// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
require('./parse.js');

const user = { core: { screen_name: 'mina', name: 'Mina' }, avatar: { image_url: 'https://pbs.twimg.com/a.jpg' } };
const post = (id, details, extra) => ({
  rest_id: id,
  core: { user_results: { rest_id: '9', result: user } },
  counts: { favorite_count: 5, quote_count: 2, reply_count: 1 },
  details: { full_text: 'hi', created_at_ms: 1700000000000, ...details },
  ...extra,
});
const quoting = (id, result) => ({ quoted_tweet_results: { rest_id: id, result } });

test('finds nested posts in X order, including wrapped ones', () => {
  const found = parsePosts({ entries: [
    { result: post('2', {}, quoting('1', post('1'))) },
    { result: { __typename: 'TweetWithVisibilityResults', tweet: post('3', {}, quoting('1')) } },
  ] });
  assert.deepEqual(found.map((p) => [p.id, p.quotedId]), [['2', '1'], ['1', undefined], ['3', '1']]);
  const { handle, likes, quotes, replies, created } = found[0];
  assert.deepEqual([handle, likes, quotes, replies, created], ['mina', 5, 2, 1, 1700000000000]);
});

test('expands links, drops media and quoted-post links, and decodes entities', () => {
  const [found] = parsePosts(post('2', {
    full_text: 'a &amp;lt; b https://t.co/link https://t.co/quoted https://t.co/photo',
  }, {
    ...quoting('1'),
    url_entities: [
      { url: 'https://t.co/link', expanded_url: 'https://example.com/', display_url: 'example.com' },
      { url: 'https://t.co/quoted', expanded_url: 'https://x.com/a/status/1' },
    ],
    media_entities2: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/p.jpg' }],
  }));
  assert.deepEqual(found.text, ['a &lt; b ', { href: 'https://example.com/', label: 'example.com' }]);
});

test('keeps what a reply answers and hides the leading @names', () => {
  const [found] = parsePosts(post('2', {
    full_text: '@mina @lee I agree', display_text_range: [11, 18],
  }, { reply_to_results: { rest_id: '1' } }));
  assert.equal(found.replyToId, '1');
  assert.deepEqual(found.text, ['I agree']);
});

test('never turns an unsafe link into a link', () => {
  const [found] = parsePosts(post('2', { full_text: 'https://t.co/bad' }, {
    url_entities: [{ url: 'https://t.co/bad', expanded_url: 'javascript:alert(1)' }],
  }));
  assert.deepEqual(found.text, ['https://t.co/bad']);
});

test('uses the full text of long posts and the best mp4', () => {
  const [found] = parsePosts(post('2', {}, {
    note_tweet: { note_tweet_results: { result: { text: 'the long text' } } },
    media_entities2: [{ type: 'video', media_url_https: 'p', video_info: { variants: [
      { content_type: 'application/x-mpegURL', url: 'm3u8' },
      { content_type: 'video/mp4', bitrate: 1, url: 'low' },
      { content_type: 'video/mp4', bitrate: 9, url: 'high' },
    ] } }],
  }));
  assert.deepEqual(found.text, ['the long text']);
  assert.equal(found.media[0].video, 'high');
});

test('tells a finished list from one with more', () => {
  const list = (...instructions) => ({ data: { search: { timeline: { instructions } } } });
  const cursor = { __typename: 'TimelineAddEntries', entries: [{ content: { cursor_type: 'Bottom', value: 'x' } }] };
  assert.deepEqual(readTimeline(list(cursor)), { root: 'search', more: true });
  assert.equal(readTimeline(list({ __typename: 'TimelineAddEntries', entries: [] })).more, false);
  assert.equal(readTimeline(list(cursor, { __typename: 'TimelineTerminateTimeline', direction: 'Bottom' })).more, false);
  assert.equal(readTimeline(list(cursor, { __typename: 'TimelineTerminateTimeline', direction: 'Top' })).more, true);
  assert.equal(readTimeline({ data: { user: {} } }), null);
});

test('a less complete copy never erases what is known', () => {
  const [full] = parsePosts(post('2', { full_text: 'the whole text' }, { ...quoting('1'), reply_to_results: { rest_id: '7' } }));
  const [partial] = parsePosts({ rest_id: '2', details: { full_text: 'the whole' } });
  const merged = mergePost(full, partial);
  assert.deepEqual([merged.quotedId, merged.replyToId, merged.likes, merged.handle], ['1', '7', 5, 'mina']);
  assert.deepEqual(merged.text, ['the whole text']);
  const [first] = parsePosts({ rest_id: '2', details: { full_text: 'the whole' } });
  assert.equal(mergePost(first, parsePosts(post('2', {}, quoting('1')))[0]).quotedId, '1');
});

test('reads account marks, and an incomplete copy does not erase them', () => {
  const withUser = (extra) => parsePosts(post('2', {}, { core: { user_results: { result: { ...user, ...extra } } } }))[0];
  const known = withUser({
    profile_image_shape: 'Square',
    verification: { is_blue_verified: true, verified_type: 'Business' },
    privacy: { protected: false },
    parody_commentary_fan_label: 'None',
    identity_profile_labels_highlighted_label: { label: {
      description: 'Acme', badge: { url: 'https://pbs.twimg.com/acme.jpg' }, user_label_type: 'BusinessLabel', user_label_display_type: 'Badge',
    } },
  });
  const marks = ({ isSquare, isBlue, verifiedType, isPrivate, parody, label }) => ({ isSquare, isBlue, verifiedType, isPrivate, parody, label });
  const expected = {
    isSquare: true, isBlue: true, verifiedType: 'Business', isPrivate: false, parody: 'None',
    label: { text: 'Acme', image: 'https://pbs.twimg.com/acme.jpg', isAffiliate: true, isAutomated: false },
  };
  assert.deepEqual(marks(known), expected);
  assert.deepEqual(marks(mergePost(known, withUser({ verification: { is_blue_verified: true } }))), expected);
  assert.equal(withUser({ profile_image_shape: 'Circle' }).isSquare, false);
});

test('credits reused media, and a copy without the video file does not erase it', () => {
  const withMedia = (extra) => parsePosts(post('2', {}, { media_entities2: [{ type: 'video', media_url_https: 'p', ...extra }] }))[0];
  const known = withMedia({
    video_info: { variants: [{ content_type: 'video/mp4', url: 'v.mp4' }] },
    source_status_id_str: '7',
    source_user_results: { result: { core: { screen_name: 'lee' } } },
  });
  mergePost(known, withMedia({}));
  const [{ video, sourceId, sourceHandle }] = known.media;
  assert.deepEqual([video, sourceId, sourceHandle], ['v.mp4', '7', 'lee']);
});

test('links @names to their profiles, but not email addresses', () => {
  const preview = (text) => parsePreview({ id_str: '1', user: { screen_name: 'a' }, text }).text;
  assert.deepEqual(preview('ขอบคุณ@lee_1, and (@Mina)! mail me@x.com'), [
    'ขอบคุณ', { href: 'https://x.com/lee_1', label: '@lee_1' }, ', and (', { href: 'https://x.com/Mina', label: '@Mina' }, ')! mail me@x.com',
  ]);
  assert.deepEqual(preview('@lee'), [{ href: 'https://x.com/lee', label: '@lee' }]);
});

test('reads a public preview, and returns null for a deleted post', () => {
  const found = parsePreview({
    id_str: '7',
    created_at: '2026-12-14T01:00:56.000Z',
    favorite_count: 9,
    conversation_count: 3,
    text: '@mina look https://t.co/link https://t.co/photo',
    display_text_range: [6, 47],
    note_tweet: { id: 'x' },
    user: { screen_name: 'lee', name: 'Lee', is_blue_verified: true, profile_image_shape: 'Square' },
    entities: { urls: [{ url: 'https://t.co/link', expanded_url: 'https://example.com/', display_url: 'example.com' }] },
    mediaDetails: [{ type: 'photo', media_url_https: 'p.jpg' }],
  });
  const { id, handle, likes, replies, isSquare, isBlue, created, media } = found;
  assert.deepEqual([id, handle, likes, replies, isSquare, isBlue, created, media.length], ['7', 'lee', 9, 3, true, true, Date.UTC(2026, 11, 14, 1, 0, 56), 1]);
  assert.deepEqual(found.text, ['look ', { href: 'https://example.com/', label: 'example.com' }, '…']);
  assert.equal(parsePreview({ __typename: 'TweetTombstone' }), null);
  assert.equal(parsePreview(null), null);
});
