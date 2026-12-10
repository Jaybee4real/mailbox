/**
 * HTML pasted from Word, Outlook or Excel, without the styling that came with it: Office
 * namespaces, conditional comments, class names and fonts go; bold, lists, links and tables
 * stay.
 */
export function cleanPastedHtml(html: string): string {
  let cleaned = html
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|xml|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(meta|link)\b[^>]*>/gi, '')
    .replace(/<\/?o:p[^>]*>/gi, '')
    .replace(/\s(class|lang|face|size)="[^"]*"/gi, '')
    .replace(/\sstyle="([^"]*)"/gi, (_whole, css: string) => {
      const kept = css
        .split(';')
        .map(rule => rule.trim())
        .filter(rule => /^(font-weight|font-style|text-decoration(-line)?|color|background(-color)?|text-align|list-style-type|margin-left|padding-left|text-indent|vertical-align)\s*:/i.test(rule))
        .filter(rule => !/mso-|windowtext/i.test(rule))
        .join(';')
      return kept ? ` style="${kept}"` : ''
    })
  for (let previous = ''; previous !== cleaned; ) {
    previous = cleaned
    cleaned = cleaned
      .replace(/<span>((?:(?!<\/?span\b)[\s\S])*)<\/span>/gi, '$1')
      .replace(/<font\b[^>]*>((?:(?!<\/?font\b)[\s\S])*)<\/font>/gi, '$1')
  }
  return cleaned
}

export type StyleRule = { selector: string; declarations: string }

export function parseStylesheet(css: string): StyleRule[] {
  const rules: StyleRule[] = []
  const pattern = /([^{}@]+)\{([^{}]*)\}/g
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(pattern)) {
    const declarations = match[2].trim().replace(/;?\s*$/, '')
    if (!declarations) continue
    for (const selector of match[1].split(',')) {
      const trimmed = selector.trim()
      if (/^[a-z0-9]*(\.[\w-]+)*$/i.test(trimmed) && trimmed) rules.push({ selector: trimmed, declarations })
    }
  }
  return rules
}

export const nextTabStop = (position: number, stop: number) => (Math.floor(position / stop) + 1) * stop

const breakableSpaces = (count: number) => Array.from({ length: count }, (_, index) => (index % 2 ? ' ' : '\u00a0')).join('')

type Measure = (text: string, font?: string) => number

const SOURCE_TAB_STOP_PX = 36
const EDITOR_TAB_STOP_EM = 3.6

export const cssPixels = (value: string) => {
  const amount = parseFloat(value)
  if (!Number.isFinite(amount)) return null
  const pixels = /pt$/.test(value) ? amount * (4 / 3) : /(in)$/.test(value) ? amount * 96 : /(cm)$/.test(value) ? amount * 37.8 : amount
  return Math.round(pixels)
}

const BLOCKS = 'p, div, li, td, th, h1, h2, h3'

function blockGeometry(block: HTMLElement, fontPx: number) {
  const sized = block.style.fontSize ? block : (block.querySelector('[style*="font-size"]') as HTMLElement | null)
  const sourcePx = cssPixels(sized?.style.fontSize ?? '') ?? 0
  const indent = (cssPixels(block.style.marginLeft) ?? 0) + (cssPixels(block.style.paddingLeft) ?? 0)
  const firstLine = cssPixels(block.style.textIndent) ?? 0
  if (!sourcePx) return { font: undefined, scale: 1, stop: EDITOR_TAB_STOP_EM * fontPx, indent, firstLine }
  const family = sized?.style.fontFamily || block.style.fontFamily || 'serif'
  return { font: `${sourcePx}px ${family}`, scale: fontPx / sourcePx, stop: SOURCE_TAB_STOP_PX, indent, firstLine }
}

const gapWidth = (element: HTMLElement) => {
  if (element.tagName !== 'SPAN' || /[^\s\u200b]/.test(element.textContent ?? '')) return 0
  return (cssPixels(element.style.paddingLeft) ?? 0) + (cssPixels(element.style.width) ?? 0)
}

function underlineWordsOnly(block: HTMLElement, gaps: HTMLElement[]) {
  const declarations = (block.getAttribute('style') ?? '').split(';').filter(rule => !/^\s*text-decoration/i.test(rule))
  block.setAttribute('style', declarations.join(';'))
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  const words: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue?.trim() && !gaps.some(gap => gap.contains(node))) words.push(node as Text)
  }
  for (const word of words) {
    const underline = block.ownerDocument.createElement('u')
    word.replaceWith(underline)
    underline.append(word)
  }
}

function expandTabs(doc: Document, measure: Measure, fontPx: number) {
  const space = measure(' ') || fontPx / 4
  for (const block of Array.from(doc.body.querySelectorAll(BLOCKS)) as HTMLElement[]) {
    if (block.querySelector(BLOCKS)) continue
    const gaps = (Array.from(block.querySelectorAll('span')) as HTMLElement[]).filter(span => gapWidth(span) > 0)
    if (!gaps.length && !block.textContent?.includes('\t')) continue
    const geometry = blockGeometry(block, fontPx)
    let lineStart = geometry.indent + geometry.firstLine
    let sourceStart = lineStart
    let sourceRun = ''
    let editorLine = ''
    const padTo = (sourceTarget: number) => {
      sourceStart = sourceTarget
      sourceRun = ''
      const editorX = lineStart + measure(editorLine)
      const padding = breakableSpaces(Math.max(1, Math.round((sourceTarget * geometry.scale - editorX) / space)))
      editorLine += padding
      return padding
    }
    const replacements: [Node, string][] = []
    const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as HTMLElement
        if (gaps.includes(element)) {
          const target = sourceStart + measure(sourceRun, geometry.font) + gapWidth(element)
          replacements.push([element, padTo(target)])
          continue
        }
        if (element.tagName !== 'BR') continue
        lineStart = geometry.indent
        sourceStart = lineStart
        sourceRun = ''
        editorLine = ''
        continue
      }
      if (gaps.some(gap => gap.contains(node))) continue
      const text = node.nodeValue ?? ''
      if (!text.includes('\t')) {
        sourceRun += text.replace(/\s+/g, ' ')
        editorLine += text.replace(/\s+/g, ' ')
        continue
      }
      let expanded = ''
      for (const part of text.split(/(\t)/)) {
        if (part !== '\t') {
          expanded += part
          sourceRun += part
          editorLine += part
          continue
        }
        expanded += padTo(nextTabStop(sourceStart + measure(sourceRun, geometry.font), geometry.stop))
      }
      replacements.push([node, expanded])
    }
    if (gaps.length && /underline/.test(block.style.textDecoration)) underlineWordsOnly(block, gaps)
    for (const [node, text] of replacements) {
      if (node.nodeType === Node.TEXT_NODE) node.nodeValue = text
      else (node as Element).replaceWith(doc.createTextNode(text))
    }
  }
}

function leafDivsToParagraphs(doc: Document) {
  for (const div of Array.from(doc.body.querySelectorAll('div')).reverse()) {
    if (div.querySelector(BLOCKS)) continue
    const paragraph = doc.createElement('p')
    for (const attribute of Array.from(div.attributes)) paragraph.setAttribute(attribute.name, attribute.value)
    paragraph.append(...Array.from(div.childNodes))
    div.replaceWith(paragraph)
  }
}

/**
 * What a document copied from TextEdit, Word or Pages needs before the editor reads it: the
 * formatting its stylesheet applied by class moved onto each element, and tabs turned into
 * spaces that line up, since mail has no tab stops.
 */
export function preparePastedHtml(html: string, measure: Measure, fontPx: number): string {
  if (typeof DOMParser === 'undefined' || !/<style|\t|class=|<div|\u200b/i.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const css = Array.from(doc.querySelectorAll('style')).map(style => style.textContent ?? '').join('\n')
  for (const rule of parseStylesheet(css)) {
    let targets: Element[]
    try {
      targets = Array.from(doc.body.querySelectorAll(rule.selector))
    } catch {
      continue
    }
    for (const element of targets) {
      const own = element.getAttribute('style')
      element.setAttribute('style', own ? `${rule.declarations};${own}` : rule.declarations)
    }
  }
  for (const element of Array.from(doc.body.querySelectorAll('[style]')) as HTMLElement[]) {
    const longhands = Array.from(element.style)
      .filter(name => !/^text-decoration-(?!line)/.test(name))
      .map(name => `${name === 'text-decoration-line' ? 'text-decoration' : name}:${element.style.getPropertyValue(name)}`)
    if (longhands.length) element.setAttribute('style', longhands.join(';'))
  }
  expandTabs(doc, measure, fontPx)
  leafDivsToParagraphs(doc)
  return doc.body.innerHTML
}
