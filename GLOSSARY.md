# Quote Viewer

Shows the quotes and replies of an X post as a Reddit-style thread.

## Language

**Post**:
A single message published on X.
_Avoid_: Tweet, submission

**Quote**:
A post that embeds another post and adds its own text or media.
_Avoid_: Quote tweet, repost, comment, reply

**Root post**:
The post at the top of the thread. For a reply, it is the start of its conversation. For a quote, it is the post being quoted.
_Avoid_: Original, parent tweet, OP

**Opened post**:
The post whose "View as thread" button was pressed. It is highlighted where it sits under the root post.
_Avoid_: Focused tweet, target

**Linked post**:
A post that another post quotes or links to in its text, shown as a card inside it. Its own thread opens in the next column.
_Avoid_: Embed, reference, mentioned post

**Preview**:
What a card shows of a linked post before its thread is opened.
_Avoid_: Embed, snippet

**Column**:
One thread on screen. The first column is the main thread, and each next one was opened from a post in the column before it, or from a card inside one.
_Avoid_: Panel, tab, pane

**Trail**:
The list of columns you went through, from the main thread to the last one opened.
_Avoid_: Breadcrumbs, history

**Sticky post**:
A one-line copy of a post that stays at the top of a column after you scroll past the post itself. A column shows one at most. Settings call this pinning.
_Avoid_: Header

**Conversation**:
A post that is not a reply, with all the replies below it. Quoting a post starts a new conversation.
_Avoid_: Chain

**Earlier conversation**:
The conversation holding the post that the root post quotes, or the rest of the root post's own conversation when it is a reply.
_Avoid_: Parent thread, history

**Thread**:
The root post with its quotes and replies beneath it, and their own quotes and replies below them. Indentation marks a split: quotes always, replies only when more than one is shown.
_Avoid_: Feed, conversation

**Branch**:
Either the quotes or the replies of one post, opened and closed as a group. A post has at most one of each.
_Avoid_: Subthread, children

**Straight run**:
Replies that each are the only one shown under the post above. They continue straight down without an indent.
_Avoid_: Chain, flat thread

**Reply**:
A post answering another post directly. A post that both answers and embeds the same post belongs to both branches.
_Avoid_: Comment

**Score**:
The number of likes a post has on X.
_Avoid_: Votes, upvotes, karma

**Batch**:
One round of loading more posts into a single branch: as many as X sends at once, or the number chosen in settings.
_Avoid_: Page

**End of a branch**:
X has said there is nothing more to load. Different from X stopping or refusing to answer, when more may exist.
_Avoid_: Loaded all, finished

**X order**:
The order in which X itself lists the posts in a branch. This is the default sort.
_Avoid_: Default, relevance
