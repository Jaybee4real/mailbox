import assert from 'node:assert/strict'
import { readableCustom } from './accent-ramp.ts'

const sand = { surface: '#FDFBF6', sidebar: '#F5EFE2', panel: '#FFFDF8', raised: '#EFE6D3', border: '#E2D6BE' }
const aubergine = { surface: '#1A1023', sidebar: '#3F0E40', panel: '#241430', raised: '#32203F', border: '#4A2A54', muted: '#D6C7E0' }
const forest = { surface: '#0C1512', sidebar: '#122019', panel: '#16281F', raised: '#1D3529', border: '#25412F' }
const partial = { sidebar: '#EBF7F7', raised: '#D7EEEE', border: '#CCE3E3' }

assert.equal(readableCustom('light', sand), sand)
assert.equal(readableCustom('light', partial), partial)
assert.equal(readableCustom('dark', aubergine), aubergine)
assert.equal(readableCustom('dark', forest), forest)
assert.equal(readableCustom('dim', forest), forest)

assert.deepEqual(readableCustom('dark', sand), {}, 'light surfaces are left out of a dark theme')
assert.deepEqual(readableCustom('dim', sand), {})
assert.deepEqual(readableCustom('dark', partial), {}, 'one light surface is enough to make text unreadable')
assert.deepEqual(readableCustom('light', aubergine), {}, 'dark surfaces are left out of the light theme')

const ownText = { ...forest, text: '#F4F4F7', muted: '#C6C4D0' }
assert.equal(readableCustom('light', ownText), ownText, 'a full dark set with its own light text still works on the light theme')
