<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Gmail and Outlook conventions

For every feature Vela shares with Gmail and Outlook (reply, reply all, forward, conversations, recipients, drafts, undo send, labels, search), Vela behaves the way Gmail and Outlook do today. Before building or changing anything that would work differently, ask the owner first in a dialog box: name the convention, say what Vela would do instead and why, and offer the conventional behaviour as one of the choices. Do not ship a difference the owner has not chosen.

Decisions the owner has made (2026-11-05):
- **Reply** goes to the sender of the message being answered (its Reply-To if set). Replying to a message we sent ourselves goes to the people it was sent to.
- **Reply all** goes to that one message's sender, To and Cc, minus only the mailbox replying and the address you send as. Colleagues on the message stay on the reply. It never adds people from other messages in the conversation, and never anyone from Bcc.
- **Forward** starts with no recipients and carries the original's attachments.
- **Conversations**: a message joins the conversation it replies to (In-Reply-To and References, including replies to our own sent mail) and only while the subject stays the same. Mail received before 5 November 2026, including the imported Google Workspace history (which kept no reply headers), keeps its earlier grouping: same subject and a shared company or person. (The 5 November "same subject alone never joins" rule was replaced on 10 December 2026, see below.)
- **Send delay** stays at 20 seconds by default (longer than Gmail's 5, within its 5 to 30 range), so Undo works.
- **No recipient warnings**: whoever is typed into To, Cc or Bcc gets the mail, as in Gmail and Outlook.

Decisions the owner has made (2026-11-09):
- **Large attachments**: a file over 20MB goes out as a download link, as before. Once the files riding along on a message come to more than 25MB together, every one of them goes out as a download link, not only the files past the limit as Gmail does. Vela refuses more than 28MB of attachments, so this keeps a send from failing after the files have uploaded.
- **Filter rules**: the filter menu has a Show choice (All, Unread, Has attachments) that narrows the Inbox on the server, as Gmail's `is:unread` and `has:attachment` do. Rules can be Advanced; the DMARC report rule is one. Mail an advanced rule holds out never counts as unread in the Inbox (neither the badge nor the Filtered chip), but stays unread inside Filtered and is never marked read.

Decisions the owner has made (2026-12-08):
- **Forward** is on every message in a conversation, in Inbox and Sent. It forwards that one message and carries the earlier messages under it, folded behind "Show earlier messages". **Forward all** is a separate action that forwards every message in the conversation, each as its own forwarded block, oldest first, with all their files.
- **A forward stays in its conversation**: it is sent with In-Reply-To pointing into the conversation it came from, so it shows as a new entry in that conversation, never as a standalone message.
- **Old forwards rejoin their conversations** (owner's choice, 2026-12-08): forwards sent before forwards carried In-Reply-To, including the imported Google Workspace history, were given the earlier message whose text they carry, under the same subject and in the same mailbox. The same is done for old replies (owner's choice, 2026-12-08): each reply is joined to the message it quotes. These are the two exceptions to the 5 November rule that imported history keeps its earlier grouping.
- **Sent lists conversations** (owner's choice, 2026-12-08): as in Gmail, Sent shows one row per conversation, its newest message we sent, with the number of messages in the conversation. Archive, Delete, Snooze and Mark unread on that row or in its reader act on every message we sent in it.
- **Actions**: each message's header line carries its own actions. Wherever more than five actions apply, the rest go behind a ⋮ menu, for one message and for the whole conversation.
- **Compose panels**: compose has Minimise, Full width, Discard and Close icons. Pressing Compose reopens the last minimised draft; pressing it again opens a new blank one, and the one in progress steps aside as a minimised card. One panel is open at a time (superseded 2026-12-09, see below).
- **Mini reply while composing**: superseded 2026-12-09; the inline reply tray is gone on computers (see below).
- **Clicking elsewhere while composing**: on a screen at least twice the docked panel's width, the docked panel stays open as it is. A full-width compose animates down to the docked panel. On a narrower screen, compose collapses to its title bar.
- **Subject prefixes** (owner's choice, 2026-12-08): a reply or forward keeps the subject as it was, with no "Re:" or "Fwd:" added. Gmail and Outlook add them; Settings → Mail has a switch that turns them back on. Conversations still join, since the prefixes never counted when matching subjects.
- **Filter in every folder** (owner's choice, 2026-12-08): every folder's list has the filter menu's Show choice (All, Unread, Has attachments), kept per folder. Only the Inbox has the filter rules and the Filtered view.

Decisions the owner has made (2026-12-09):
- **Keyboard shortcuts** follow Gmail's keys and, as in Gmail, start switched off; Settings → Writing & reading turns them on. U goes back to the list, Shift+U marks unread and Shift+I marks read. Esc, the arrow keys, ⌘/Ctrl+Enter, ⌘/Ctrl+Z (undo the last action or a send in its undo window) and ⌘/Ctrl+A (select every conversation in the folder) work with the switch off. ? shows every shortcut.
- **List width**: with no message open, the list can be dragged out to 70% of the space beside the menu; opening a message still folds it back to its reading width.
- **Minimised compose panels** show their subject, To and the start of the message, not only a title bar, and a click anywhere on one continues it, growing from where it sat. When the minimised panels do not fit, their row scrolls sideways.
- **Compose row**: every compose sits in one row along the bottom, in the order it was opened, and every minimised one is the same size. Clicking a minimised one opens it in its own place in the row and the one that was open shrinks to a card in its place, so the open panel is not fixed to the bottom-right corner. A new compose joins at the right end. Full width and the phone layout are unchanged.
- **Nothing open**: the empty reader shows the mailbox's logo, a short line and a "Did you know?" card that changes tip every 5 seconds, pauses while the pointer is over it, and shows its time left as a bar.
- **Replies open the compose panel** (owner's choice, 2026-12-09): on a computer, Reply, Reply all and Forward always open the docked compose panel, with its From menu, Minimise and the rest. The inline reply tray under the conversation and its "mini reply" setting are removed. Gmail replies inline; the owner chose the panel. Phones keep their reply sheet at the foot of the reader.
- **Send now** (owner's choice, 2026-12-09): hovering "Sending in …" on a queued send turns it into Send now, which sends it at once. Gmail only offers Undo during the delay.
- **Collapse all**: a conversation of more than one message has Collapse all at the top, which becomes Expand all once every message is folded, as in Gmail.
- **Forward all** leaves out a message's own forwarded copy of another message in the same conversation, so each message appears once.
- **Reader buttons** (owner's choice, 2026-12-09): the buttons at the top of an open email are Reply, Reply all, Forward and, when it is a conversation of more than one message, Forward all, in Inbox and Sent. Forward all left the ⋮ menu for its button.

Decisions the owner has made (2026-12-10):
- **Fresh mail joins as in Gmail** (owner's choice, 2026-12-10; replaces the 5 November rule that the same subject alone never joins): a message with no reply headers joins the latest conversation with the same subject from the same sender address, when that message is at most 7 days older. This covers our own sends: the four "2027 RENEWAL OF FIRE/EXTRANEOUS PERILS" sends from info@ on 8 December, each to a different company, are one conversation. Another sender, another subject, or a gap of more than 7 days starts a new conversation.
- **Past 7 days, ask**: when a conversation that began with no reply headers has an earlier one with the same subject and sender more than 7 days before it, the reader offers "Add to conversation" or "Keep separate". Gmail never offers this.
- **Reply and Forward recipients stay as they are**: Reply, Reply all and Forward fill in recipients exactly as the 5 November decisions say, in joined conversations too.

Decisions the owner has made (2026-12-22):
- **Send anyway**: the note about a blocked recipient has Send anyway beside Remove. It sends that one message to that address despite the block, through Vela's list and the sending provider's own list too. The address stays blocked for every other message, and a new bounce is recorded as usual. An address an admin blocked by hand can be overridden only by an admin.
