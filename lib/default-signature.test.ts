import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultSignature, type SignatureBrand } from './default-signature'

const brand: SignatureBrand = {
  name: 'Novacraft',
  legalName: 'Novacraft',
  website: 'novacraft.africa',
  websiteUrl: 'https://novacraft.africa',
  markUrl: 'https://novacraft.africa/mark.png',
  address: '',
  tel: '',
  regulatory: '',
  disclaimer: '',
  colors: { accent: '#5418C2', link: '#5418C2', muted: '#6B6480' },
  signatureMark: { border: 'none', radius: '0' },
}

test('a mailbox named after the firm signs once, not "Novacraft | Novacraft"', () => {
  assert.match(defaultSignature('Novacraft', 'hello@novacraft.africa', undefined, brand), /<strong>Novacraft<\/strong>/)
  assert.match(defaultSignature('Ada Obi', 'ada@novacraft.africa', undefined, brand), /<strong>Ada Obi \| Novacraft<\/strong>/)
})
