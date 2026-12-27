const TARGET = /\btarget\s*=/i

/**
 * A sender's own link targets are dropped, so the base target sends every link to a new tab. Only a resend
 * link back into this mailbox may replace the page it sits in, and only while no other target is left:
 * markup built to hide one from the match (a ">" inside an attribute) would otherwise get the same right.
 */
export function ownLinkTargets(html: string, location: { origin: string; href: string }): { html: string; opensHere: boolean } {
  const stripped = html.replace(/<(a|area)\b[^>]*>/gi, tag => tag.replace(/\starget\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, ''))
  if (TARGET.test(stripped)) return { html: stripped, opensHere: false }
  let opensHere = false
  const linked = stripped.replace(/<(a|area)\b[^>]*>/gi, tag => {
    const href = tag.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    try {
      const url = new URL((href?.[1] ?? href?.[2] ?? '').replace(/&amp;/g, '&'), location.href)
      if (url.origin === location.origin && url.pathname === '/mail' && url.searchParams.has('resend')) {
        opensHere = true
        return tag.replace(/\s*\/?>$/, ' target="_top">')
      }
    } catch {}
    return tag
  })
  return { html: linked, opensHere }
}

/** Takes every link element out: stylesheets are returned to load last, the rest (preconnect, dns-prefetch, preload) only tell the sender the mail was opened. */
export function takeLinkElements(html: string): { html: string; stylesheets: string[] } {
  const stylesheets: string[] = []
  const rest = html.replace(/<link\b[^>]*>/gi, tag => {
    if (/\brel\s*=\s*["']?stylesheet["']?/i.test(tag)) stylesheets.push(tag)
    return ''
  })
  return { html: rest, stylesheets }
}

export const frameSandbox = ({ sameOrigin, opensHere }: { sameOrigin: boolean; opensHere: boolean }): string =>
  [
    ...(sameOrigin ? ['allow-same-origin'] : []),
    'allow-popups',
    'allow-popups-to-escape-sandbox',
    ...(opensHere ? ['allow-top-navigation-by-user-activation'] : []),
  ].join(' ')
