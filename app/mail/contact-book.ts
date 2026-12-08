export type BookContact = { email: string; name: string | null }

/** Matches the way the server search does (address or name contains what was typed), with matches at the start of a word first. */
export function matchContacts(contacts: BookContact[], query: string, limit: number): BookContact[] {
  const term = query.trim().toLowerCase()
  if (!term) return []
  const leading: BookContact[] = []
  const inner: BookContact[] = []
  for (const contact of contacts) {
    const haystack = `${contact.email} ${contact.name ?? ''}`.toLowerCase()
    if (!haystack.includes(term)) continue
    const wordStart = haystack.split(/[\s.@_<-]+/).some(word => word.startsWith(term))
    ;(wordStart ? leading : inner).push(contact)
    if (leading.length >= limit) break
  }
  return [...leading, ...inner].slice(0, limit)
}

export function mergeContacts(first: BookContact[], second: BookContact[], limit: number): BookContact[] {
  const seen = new Set(first.map(contact => contact.email.toLowerCase()))
  return [...first, ...second.filter(contact => !seen.has(contact.email.toLowerCase()))].slice(0, limit)
}
