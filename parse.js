// Finds every post in an X response, wherever it is nested, in the order X lists them.
globalThis.parsePosts = (json) => {
  const found = [];
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    if (value.rest_id && typeof value.details?.full_text === 'string') found.push(toPost(value));
    Object.values(value).forEach(walk);
  };
  walk(json);
  return found;

  function toPost(raw) {
    const { details, counts } = raw;
    const user = raw.core?.user_results?.result;
    const note = raw.note_tweet?.note_tweet_results?.result;
    const quoted = raw.quoted_tweet_results;
    const label = user?.identity_profile_labels_highlighted_label?.label;
    const media = raw.media_entities2 ?? [];
    const quotedId = quoted?.rest_id ?? quoted?.result?.rest_id ?? quoted?.result?.tweet?.rest_id
      ?? /\/status\/(\d+)/.exec(raw.legacy?.quoted_status_permalink?.expanded)?.[1];
    // The display range skips the @names that X puts in front of a reply.
    const text = note?.text ?? [...details.full_text].slice(details.display_text_range?.[0] ?? 0).join('');
    return {
      id: raw.rest_id,
      quotedId,
      replyToId: raw.reply_to_results?.rest_id,
      handle: user?.core?.screen_name,
      name: user?.core?.name ?? '',
      avatar: user?.avatar?.image_url,
      // Each stays undefined when this copy does not say, so that merging cannot erase it.
      isSquare: user?.profile_image_shape && user.profile_image_shape === 'Square',
      isBlue: user?.verification?.is_blue_verified,
      verifiedType: user?.verification?.verified_type,
      isPrivate: user?.privacy?.protected,
      parody: user?.parody_commentary_fan_label,
      label: label && toLabel(label),
      created: details.created_at_ms,
      likes: counts?.favorite_count,
      liked: raw.perspective?.favorited,
      replies: counts?.reply_count,
      quotes: counts?.quote_count,
      text: toParts(text, [...(raw.url_entities ?? []), ...(note?.entity_set?.urls ?? [])], quotedId, media.length > 0),
      media: media.map(toMedia),
    };
  }
};

// Reads whether X has more of a list, or null when the response holds no list.
globalThis.readTimeline = (json) => {
  for (const [root, value] of Object.entries(json?.data ?? {})) {
    const instructions = findInstructions(value);
    if (!instructions) continue;
    const ended = instructions.some((each) => (
      each.__typename === 'TimelineTerminateTimeline' && each.direction !== 'Top'
    ));
    return { root, more: !ended && JSON.stringify(instructions).includes('"cursor_type":"Bottom"') };
  }
  return null;

  function findInstructions(value) {
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value.instructions)) return value.instructions;
    for (const each of Object.values(value)) {
      const found = findInstructions(each);
      if (found) return found;
    }
    return null;
  }
};

// X sends several copies of a post, and some leave out what it answers, what it quotes or its full text.
// Adds what a new copy knows to the known post, without losing anything.
globalThis.mergePost = (known, copy) => {
  const length = (parts) => parts.reduce((sum, part) => sum + (part.label ?? part).length, 0);
  for (const [field, value] of Object.entries(copy)) {
    if (value === undefined || value.length === 0) continue;
    if (field === 'text' && length(value) < length(known.text)) continue;
    // Some copies name a video without its file.
    known[field] = field === 'media'
      ? value.map((item, i) => (known.media[i]?.image === item.image ? mergePost(known.media[i], item) : item))
      : value;
  }
  return known;
};

// Reads X's public preview of one post, or returns null when there is nothing to show.
// It counts likes and replies but not quotes, and cuts long text short.
globalThis.parsePreview = (raw) => {
  if (!raw?.user || typeof raw.text !== 'string') return null;
  const { user } = raw;
  const media = raw.mediaDetails ?? [];
  const quotedId = raw.quoted_tweet?.id_str;
  const [start, end] = raw.display_text_range ?? [];
  const text = toParts([...raw.text].slice(start, end).join(''), raw.entities?.urls ?? [], quotedId, media.length > 0);
  if (raw.note_tweet) text.push('…');
  return {
    id: raw.id_str,
    quotedId,
    handle: user.screen_name,
    name: user.name ?? '',
    avatar: user.profile_image_url_https,
    isSquare: user.profile_image_shape === 'Square',
    isBlue: user.is_blue_verified,
    verifiedType: user.verified_type,
    label: user.highlighted_label && toLabel(user.highlighted_label),
    created: Date.parse(raw.created_at),
    likes: raw.favorite_count,
    replies: raw.conversation_count,
    text,
    media: media.map(toMedia),
  };
};

function toLabel(label) {
  return {
    text: label.description ?? '',
    image: label.badge?.url,
    isAffiliate: label.user_label_type === 'BusinessLabel' && label.user_label_display_type === 'Badge',
    isAutomated: label.user_label_type === 'AutomatedLabel',
  };
}

// Splits text into strings and { href, label } links, with @names leading to their profiles and without links to the media and quoted post.
function toParts(text, urls, quotedId, hasMedia) {
  const links = new Map(urls.map((u) => [u.url, u]));
  const parts = [];
  for (const piece of text.split(/(https:\/\/t\.co\/\w+|(?<![\w@/.])@\w{1,15}(?![\w@]))/)) {
    const link = links.get(piece);
    if (quotedId && link?.expanded_url?.includes(`/status/${quotedId}`)) continue;
    if (/^https?:/.test(link?.expanded_url)) {
      parts.push({ href: link.expanded_url, label: link.display_url ?? link.expanded_url });
    } else if (/^@\w+$/.test(piece)) {
      parts.push({ href: `https://x.com/${piece.slice(1)}`, label: piece });
    } else if (piece) {
      parts.push(piece.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
    }
  }
  // X ends the text with unlisted short links to the attached media and quoted post.
  const isLeftover = (part) => typeof part === 'string'
    && (!part.trim() || ((quotedId || hasMedia) && part.startsWith('https://t.co/')));
  while (parts.length && isLeftover(parts.at(-1))) parts.pop();
  if (typeof parts.at(-1) === 'string') parts.push(parts.pop().trimEnd());
  return parts;
}

function toMedia(m) {
  const [best] = (m.video_info?.variants ?? [])
    .filter((v) => v.content_type === 'video/mp4')
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  return {
    type: m.type,
    image: m.media_url_https,
    video: best?.url,
    alt: m.ext_alt_text ?? '',
    // The post this photo or video was reused from.
    sourceId: m.source_status_id_str,
    sourceHandle: m.source_user_results?.result?.core?.screen_name,
  };
}
