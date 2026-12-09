import { senderName } from './mail-format'
import { parseAddress } from './recipients'

export type OpenState = { tracked?: boolean; openCount: number; openedAt: string | null; lastOpenedAt?: string | null }

export type OpenSummary = {
  opened: boolean
  title: string
  detail: string | null
  note: string | null
  firstAt: string | null
}

export function personLabel(raw: string, names: ReadonlyMap<string, string>, preferNames: boolean): string {
  const address = parseAddress(raw)
  if (!preferNames) return address
  return senderName(raw) || names.get(address.toLowerCase()) || address
}

const timesLabel = (count: number) => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`)

export function openSummary(
  state: OpenState,
  recipients: string[],
  label: (raw: string) => string,
  formatTime: (iso: string) => string,
): OpenSummary | null {
  if (!state.openedAt) {
    if (!state.tracked) return null
    return { opened: false, title: 'Not opened yet', detail: null, note: null, firstAt: null }
  }
  const count = Math.max(state.openCount, 1)
  const last = state.lastOpenedAt && state.lastOpenedAt !== state.openedAt ? `last ${formatTime(state.lastOpenedAt)}` : null
  if (recipients.length === 1) {
    return {
      opened: true,
      title: `Opened by ${label(recipients[0])}`,
      detail: [`Opened ${timesLabel(count)}`, last].filter(Boolean).join(' · '),
      note: null,
      firstAt: state.openedAt,
    }
  }
  return {
    opened: true,
    title: 'Opened',
    detail: [`${count === 1 ? '1 open' : `${count} opens`} across ${recipients.length} people`, last].filter(Boolean).join(' · '),
    note: 'Everyone gets the same copy, so who opened it cannot be told apart.',
    firstAt: state.openedAt,
  }
}
