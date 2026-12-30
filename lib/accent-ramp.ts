export type ThemeBase = 'dark' | 'dim' | 'light'
export type ThemeCustom = Record<string, string>

// Each base's actual token values, mirroring the CSS.
export const BASE_TOKENS: Record<ThemeBase, ThemeCustom> = {
  light: { surface: '#ffffff', sidebar: '#f7f7fa', panel: '#ffffff', raised: '#f0f0f5', text: '#16121f', muted: '#45414f', faint: '#6e6a7c', border: '#e4e4ec' },
  dim: { surface: '#1b1f27', sidebar: '#222732', panel: '#2a303c', raised: '#333a48', text: '#eef1f6', muted: '#c3cad6', faint: '#97a0af', border: '#39414f' },
  dark: { surface: '#000000', sidebar: '#0a0a0a', panel: '#141414', raised: '#1f1f1f', text: '#f4f4f7', muted: '#c6c4d0', faint: '#928fa1', border: '#262626' },
}

const READABLE_CONTRAST = 3

export const ACCENT_RAMP: Record<ThemeBase, Record<string, number>> = {
  dark: { 100: 92, 200: 84, 300: 73, 400: 62, 500: 52, 600: 44, 700: 37, 800: 25, 900: 16 },
  dim: { 100: 90, 200: 82, 300: 71, 400: 60, 500: 51, 600: 43, 700: 36, 800: 27, 900: 20 },
  light: { 100: 34, 200: 40, 300: 46, 400: 46, 500: 46, 600: 55, 700: 70, 800: 93, 900: 96 },
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(char => char + char).join('') : clean
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  const red = parseInt(full.slice(0, 2), 16) / 255
  const green = parseInt(full.slice(2, 4), 16) / 255
  const blue = parseInt(full.slice(4, 6), 16) / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const lightness = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: lightness * 100 }
  const delta = max - min
  const saturation = delta / (1 - Math.abs(2 * lightness - 1))
  let hue: number
  if (max === red) hue = ((green - blue) / delta) % 6
  else if (max === green) hue = (blue - red) / delta + 2
  else hue = (red - green) / delta + 4
  return { h: (hue * 60 + 360) % 360, s: saturation * 100, l: lightness * 100 }
}

/**
 * The accent scale for one base. The 500 stop is the colour every primary control is
 * painted in, so it is the configured accent exactly rather than a shade near it; the
 * other stops slide by the same amount so the scale keeps its shape.
 */
export function accentScale(hex: string, base: ThemeBase = 'light'): Record<string, string> {
  const hsl = hexToHsl(hex)
  if (!hsl) return {}
  const saturation = Math.max(28, Math.min(92, hsl.s))
  const shift = hsl.l - ACCENT_RAMP[base][500]
  const scale: Record<string, string> = {}
  for (const [stop, lightness] of Object.entries(ACCENT_RAMP[base])) {
    const shifted = Math.max(4, Math.min(97, lightness + shift))
    scale[`--nc-violet-${stop}`] =
      stop === '500'
        ? `hsl(${hsl.h.toFixed(0)} ${hsl.s.toFixed(0)}% ${hsl.l.toFixed(0)}%)`
        : `hsl(${hsl.h.toFixed(0)} ${saturation.toFixed(0)}% ${shifted.toFixed(0)}%)`
  }
  return scale
}

export function accentRampCss(hex: string, base: ThemeBase = 'light'): string {
  return Object.entries(accentScale(hex, base))
    .map(([name, value]) => `${name}:${value}`)
    .join(';')
}

const luminance = (hex: string): number => {
  const [red, green, blue] = [1, 3, 5].map(start => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

export const contrast = (first: string, second: string): number => {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((one, two) => two - one)
  return (lighter + 0.05) / (darker + 0.05)
}

/** The saved colours, or none of them while the base's text cannot be read on them. They stay saved for a base they fit. */
export function readableCustom(base: ThemeBase, custom: ThemeCustom): ThemeCustom {
  const chosen = { ...BASE_TOKENS[base] }
  for (const [key, value] of Object.entries(custom)) if (/^#[\da-f]{6}$/i.test(value)) chosen[key] = value
  const readable = ['text', 'muted'].every(text =>
    ['surface', 'sidebar', 'panel', 'raised'].every(area => contrast(chosen[text], chosen[area]) >= READABLE_CONTRAST),
  )
  return readable ? custom : {}
}
