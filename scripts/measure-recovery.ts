import { chromium } from 'playwright'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import workshop from '../proof/run-7515ed0f.json'
import { atomicClose, savedCart } from '../lib/atomic-proof.ts'
import { browserCheckout } from '../lib/recordings.ts'
import refund from '../tests/horizon-db7764f7.json'
import { recoverAny } from '../lib/verify.ts'
import { exportCsv } from '../lib/export.ts'

// Use a compiled local site for both modes. Only the optional live run accesses
// Horizon. No wallet, order database, test asset funding or signing is used.
const live = process.argv.includes('--live')
const wasm = await readFile('public/pigeonhole.wasm')
const cases = [
  { start: '#inbox', id: workshop.late.refund, records: refund, link: '#recoverLink' },
  {
    start: '#checkout',
    id: atomicClose,
    records: (await savedCart()).default,
    link: '#recoverLink',
  },
  {
    start: '#checkout',
    id: browserCheckout.proof.close,
    link: '.seatProof:has(#inspectSignatures) a.light',
    records: (await browserCheckout.archive()).default,
  },
]
const browser = await chromium.launch()
try {
  const server = await preview({ base: './', preview: { host: '127.0.0.1', port: 0, open: false } })
  try {
    const url = server.resolvedUrls!.local[0]
    const runs = []
    for (const { start, id, records, link: selector } of cases) {
      const saved: Record<string, unknown> = records
      const r = await recoverAny(id, wasm, async (hash, suffix = '') => saved[hash + suffix])
      const expected = exportCsv(r.book, { close: r.close, reserve: r.reserve, late: r.late })
      for (let i = 0; i < (live ? 1 : 10); i++) {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          acceptDownloads: true,
        })
        const reads: string[] = []
        const actions: string[] = []
        const unexpected: string[] = []
        await page.route('**/*', (route) => {
          const request = route.request()
          const link = request.url()
          if (request.method() === 'GET') {
            if (link.startsWith(url)) return route.continue()
            const prefix = 'https://horizon-testnet.stellar.org/transactions/'
            if (link.startsWith(prefix) && Object.hasOwn(saved, link.slice(prefix.length))) {
              const key = link.slice(prefix.length)
              reads.push(key)
              if (live) return route.continue()
              return route.fulfill({
                json: saved[key],
                headers: { 'Access-Control-Allow-Origin': '*' },
              })
            }
          }
          unexpected.push(link)
          return route.abort()
        })
        await page.goto(url + start)
        await page.locator(start === '#inbox' ? '.hero' : '#tryCheckout').waitFor()
        const recover = page.locator(selector)
        assert.ok((await recover.getAttribute('href'))?.endsWith('#' + id))
        await recover.click()
        actions.push(selector === '#recoverLink' ? 'Recover' : 'Check the receipt')
        const time = page.locator('#receiptTime')
        await time.waitFor({ timeout: 60000 })
        const ms = Number(await time.getAttribute('data-ms'))
        assert.ok(Number.isFinite(ms) && ms >= 0)
        assert.equal(reads.length, Number(await time.getAttribute('data-reads')))
        assert.deepEqual(new Set(reads), new Set(Object.keys(saved)))
        assert.deepEqual(unexpected, [])
        const file = page.waitForEvent('download')
        await page.locator('a[download]').click()
        actions.push('Save CSV')
        assert.equal(await readFile(await (await file).path(), 'utf8'), expected)
        runs.push({
          start,
          receipt: id,
          actions,
          hashEntries: 0,
          reads: reads.length,
          ms,
          bytes: Buffer.byteLength(expected),
        })
        await page.close()
      }
    }
    console.log(
      JSON.stringify(
        {
          source: live
            ? 'live Stellar testnet Horizon'
            : 'recorded Horizon responses served locally',
          browser: browser.version(),
          width: 390,
          runs,
        },
        null,
        2,
      ),
    )
  } finally {
    await server.close()
  }
} finally {
  await browser.close()
}
