import { senderName } from './mail-format'
import { parseAddress } from './recipients'

export type NameDisplay = { everywhere: boolean; folders?: Partial<Record<string, boolean>> }

export const namesShownIn = (setting: NameDisplay | undefined, folder: string): boolean =>
  setting?.folders?.[folder] ?? setting?.everywhere ?? false

export function personLabel(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): string {
  const address = parseAddress(raw)
  if (!preferNames) return address
  return senderName(raw) || names.get(address.toLowerCase()) || address
}

export function personShort(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): string {
  const address = parseAddress(raw)
  if (preferNames) {
    const name = senderName(raw) || names.get(address.toLowerCase())
    if (name) return name.split(/\s+/)[0]
  }
  return address.split('@')[0] || raw
}

export const peopleLine = (people: string[], label: (raw: string) => string): string => people.map(label).join(', ')
