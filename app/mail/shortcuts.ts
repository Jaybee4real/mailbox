export type ShortcutAction =
  | 'compose'
  | 'search'
  | 'next'
  | 'previous'
  | 'open'
  | 'backToList'
  | 'nextMessage'
  | 'previousMessage'
  | 'reply'
  | 'replyAll'
  | 'forward'
  | 'star'
  | 'archive'
  | 'delete'
  | 'spam'
  | 'snooze'
  | 'label'
  | 'markRead'
  | 'markUnread'
  | 'toggleSelect'
  | 'selectAll'
  | 'selectNone'
  | 'selectRead'
  | 'selectUnread'
  | 'selectStarred'
  | 'selectUnstarred'
  | 'undo'
  | 'help'
  | 'goInbox'
  | 'goStarred'
  | 'goSnoozed'
  | 'goSent'
  | 'goScheduled'
  | 'goDrafts'
  | 'goArchive'
  | 'addCc'
  | 'addBcc'
  | 'changeFrom'
  | 'discard'

export type Chord = 'g' | '*'

export type ShortcutKey = {
  key: string
  shift: boolean
  mod: boolean
  alt: boolean
}

export type ShortcutContext = {
  enabled: boolean
  typing: boolean
  inCompose: boolean
  chord: Chord | null
}

export type ShortcutResult = { action: ShortcutAction } | { chord: Chord } | null

const GO_KEYS: Record<string, ShortcutAction> = {
  i: 'goInbox',
  s: 'goStarred',
  b: 'goSnoozed',
  t: 'goSent',
  c: 'goScheduled',
  d: 'goDrafts',
  a: 'goArchive',
}

const SELECT_KEYS: Record<string, ShortcutAction> = {
  a: 'selectAll',
  n: 'selectNone',
  r: 'selectRead',
  u: 'selectUnread',
  s: 'selectStarred',
  t: 'selectUnstarred',
}

const LETTER_KEYS: Record<string, ShortcutAction> = {
  c: 'compose',
  '/': 'search',
  j: 'next',
  k: 'previous',
  o: 'open',
  Enter: 'open',
  u: 'backToList',
  n: 'nextMessage',
  p: 'previousMessage',
  r: 'reply',
  a: 'replyAll',
  f: 'forward',
  s: 'star',
  e: 'archive',
  '#': 'delete',
  '!': 'spam',
  b: 'snooze',
  l: 'label',
  x: 'toggleSelect',
  z: 'undo',
  '?': 'help',
}

const SHIFTED_KEYS: Record<string, ShortcutAction> = {
  u: 'markUnread',
  i: 'markRead',
}

const COMPOSE_KEYS: Record<string, ShortcutAction> = {
  c: 'addCc',
  b: 'addBcc',
  f: 'changeFrom',
  d: 'discard',
}

const SYMBOLS = new Set(['#', '!', '?', '*', '/'])

// Browser autofill fires keydown events that carry no key.
export const pressedLetter = ({ key }: { key?: string }): string => (key?.length === 1 ? key.toLowerCase() : (key ?? ''))

export const resolveShortcut = (press: ShortcutKey, context: ShortcutContext): ShortcutResult => {
  const letter = pressedLetter(press)
  if (!letter || press.alt) return null

  if (press.mod) {
    if (press.shift && context.inCompose && context.enabled) {
      const action = COMPOSE_KEYS[letter]
      return action ? { action } : null
    }
    if (press.shift || context.typing || context.inCompose) return null
    if (letter === 'z') return { action: 'undo' }
    if (letter === 'a') return { action: 'selectAll' }
    return null
  }

  if (context.typing || context.inCompose) return null

  if (press.key === 'ArrowDown') return { action: 'next' }
  if (press.key === 'ArrowUp') return { action: 'previous' }
  if (!context.enabled) return null

  if (context.chord === 'g') {
    const action = GO_KEYS[letter]
    return action ? { action } : null
  }
  if (context.chord === '*') {
    const action = SELECT_KEYS[letter]
    return action ? { action } : null
  }

  if (press.shift && !SYMBOLS.has(press.key)) {
    const action = SHIFTED_KEYS[letter]
    return action ? { action } : null
  }
  if (letter === 'g') return { chord: 'g' }
  if (letter === '*') return { chord: '*' }
  const action = LETTER_KEYS[letter]
  return action ? { action } : null
}

export type ShortcutRow = { keys: string[]; label: string }

export const SHORTCUT_SHEET: Array<{ title: string; rows: ShortcutRow[] }> = [
  {
    title: 'Folders',
    rows: [
      { keys: ['c'], label: 'Compose' },
      { keys: ['/'], label: 'Search' },
      { keys: ['j', '↓'], label: 'Older conversation' },
      { keys: ['k', '↑'], label: 'Newer conversation' },
      { keys: ['o', 'Enter'], label: 'Open conversation' },
      { keys: ['u'], label: 'Back to the list' },
      { keys: ['x'], label: 'Select conversation' },
      { keys: ['⌘ A'], label: 'Select every conversation' },
      { keys: ['* a'], label: 'Select all' },
      { keys: ['* n'], label: 'Select none' },
      { keys: ['* r'], label: 'Select read' },
      { keys: ['* u'], label: 'Select unread' },
      { keys: ['* s'], label: 'Select starred' },
      { keys: ['* t'], label: 'Select unstarred' },
      { keys: ['g i'], label: 'Go to Inbox' },
      { keys: ['g s'], label: 'Go to Starred' },
      { keys: ['g b'], label: 'Go to Snoozed' },
      { keys: ['g t'], label: 'Go to Sent' },
      { keys: ['g c'], label: 'Go to Scheduled' },
      { keys: ['g d'], label: 'Go to Drafts' },
      { keys: ['g a'], label: 'Go to Archive' },
    ],
  },
  {
    title: 'Conversation',
    rows: [
      { keys: ['n'], label: 'Next message' },
      { keys: ['p'], label: 'Previous message' },
      { keys: ['r'], label: 'Reply' },
      { keys: ['a'], label: 'Reply all' },
      { keys: ['f'], label: 'Forward' },
      { keys: ['s'], label: 'Star or unstar' },
      { keys: ['e'], label: 'Archive' },
      { keys: ['#'], label: 'Delete' },
      { keys: ['!'], label: 'Report spam' },
      { keys: ['b'], label: 'Snooze' },
      { keys: ['l'], label: 'Label' },
      { keys: ['⇧ I'], label: 'Mark as read' },
      { keys: ['⇧ U'], label: 'Mark as unread' },
      { keys: ['z', '⌘ Z'], label: 'Undo the last action' },
    ],
  },
  {
    title: 'Compose',
    rows: [
      { keys: ['⌘ Enter'], label: 'Send' },
      { keys: ['⌘ ⇧ C'], label: 'Add Cc' },
      { keys: ['⌘ ⇧ B'], label: 'Add Bcc' },
      { keys: ['⌘ ⇧ F'], label: 'Change From' },
      { keys: ['⌘ ⇧ D'], label: 'Discard draft' },
      { keys: ['Esc'], label: 'Close' },
    ],
  },
  {
    title: 'Help',
    rows: [{ keys: ['?'], label: 'Show these shortcuts' }],
  },
]
