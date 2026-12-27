import assert from 'node:assert/strict'
import test from 'node:test'
import nextConfig from '../next.config.ts'

test('the unused image optimiser is off, and no page may be indexed', async () => {
  assert.equal(nextConfig.images?.unoptimized, true)
  const [everywhere] = await nextConfig.headers!()
  assert.equal(everywhere.source, '/:path*')
  assert.match(everywhere.headers.find(header => header.key === 'X-Robots-Tag')?.value ?? '', /noindex/)
})
