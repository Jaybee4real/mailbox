import { OUTGOING_KEY } from './attachments'

export const RELEASE_LIMIT = 100

export type ReleaseDeps = {
  inUse: (keys: string[]) => Promise<Set<string>>
  remove: (key: string) => Promise<boolean>
}

export function outgoingKeysIn(value: unknown): string[] {
  const found = new Set<string>()
  const walk = (node: unknown) => {
    if (typeof node === 'string') {
      if (OUTGOING_KEY.test(node)) found.add(node)
    } else if (Array.isArray(node)) {
      node.forEach(walk)
    } else if (node && typeof node === 'object') {
      Object.values(node).forEach(walk)
    }
  }
  walk(value)
  return [...found]
}

export async function releaseOutgoing(keys: unknown, deps: ReleaseDeps): Promise<string[]> {
  if (!Array.isArray(keys)) return []
  const wanted = [...new Set(keys.filter((key): key is string => typeof key === 'string' && OUTGOING_KEY.test(key)))].slice(0, RELEASE_LIMIT)
  if (!wanted.length) return []
  const held = await deps.inUse(wanted)
  const removed = await Promise.all(
    wanted.filter(key => !held.has(key)).map(async key => ((await deps.remove(key).catch(() => false)) ? key : null)),
  )
  return removed.filter((key): key is string => key !== null)
}
