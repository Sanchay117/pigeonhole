import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { compareWorkflows, comparisonCsv, methods, summarize } from '../lib/comparison.ts'

const rows = compareWorkflows()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const server = await preview({ base: './', preview: { host: '127.0.0.1', port: 0, open: false } })
  try {
    const url = server.resolvedUrls!.local[0]
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url())
      if (u.origin === new URL(url).origin) return r.continue()
      errors.push('External request ' + u.origin)
      return r.abort()
    })
    await page.goto(url)
    await page.locator('nav a[href="#compare"]').click()
    const select = page.locator('#batchChoice')
    await select.waitFor()
    const download = async (selector: string) => {
      const wait = page.waitForEvent('download')
      await page.locator(selector).click()
      const file = await wait
      return readFile(await file.path())
    }
    assert.deepEqual(await download('a[download]'), await readFile('public/comparison.xlsx'))
    const buttons = page.locator('.batchGroups button')
    const groups = ['', ...new Set(rows.map((b) => b.group))]
    assert.equal(await buttons.count(), groups.length)
    for (const [index, group] of groups.entries()) {
      const subset = group ? rows.filter((b) => b.group === group) : rows
      await buttons.nth(index).click()
      assert.equal(await select.locator('option').count(), subset.length)
      assert.equal((await download('#decisions')).toString(), comparisonCsv(subset))
      for (const [i, m] of methods.entries()) {
        const t = summarize(subset, m)
        const values = await page.locator('tbody tr').nth(i).locator('td').allTextContents()
        assert.deepEqual(values, [
          t.correct + ' / ' + (t.correct + t.missed),
          String(t.wrong),
          String(t.missed),
          t.followUp + ' / ' + subset.length,
          '$' + t.returned,
          '$' + t.pending,
        ])
      }
      for (const b of subset) {
        await select.selectOption(b.id)
        assert.equal(
          await page.locator('.caseFacts h3').textContent(),
          b.expected.join(' + ') || 'None',
        )
        assert.deepEqual(
          await page.locator('.methodDecision .badge').allTextContents(),
          methods.map((m) => 'Paid · ' + (b.results[m].paid.join(' + ') || 'None')),
        )
      }
      await page.locator('#nextBatch').click()
      assert.equal(await select.inputValue(), subset[0].id)
      await page.locator('#previousBatch').click()
      assert.equal(await select.inputValue(), subset.at(-1)!.id)
    }
    await buttons.first().click()
    const toggle = page.locator('#includeTickets')
    await toggle.check()
    assert.deepEqual(await page.locator('tbody tr td:nth-child(5)').allTextContents(), [
      '12 / 20',
      '11 / 20',
      '11 / 20',
    ])
    await page.locator('#pairedCase').click()
    assert.equal(await select.inputValue(), 'wrong-route')
    await page.locator('#pairedCase').click()
    assert.equal(await select.inputValue(), 'wrong-text')
    await page.getByRole('button', { name: /Reference errors/ }).click()
    await page.locator('#pairedCase').click()
    assert.equal(await select.inputValue(), 'missing-route')
    assert.deepEqual(await page.locator('tbody tr td:nth-child(5)').allTextContents(), [
      '0 / 3',
      '0 / 3',
      '3 / 3',
    ])
    await buttons.first().click()
    await toggle.uncheck()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [
      320, 360, 375, 390, 430, 490, 491, 540, 720, 760, 761, 820, 860, 861, 940, 941, 1024, 1121,
      1280,
    ]) {
      await page.setViewportSize({ width, height: 920 })
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'html, header, nav, .paper, .outcomes td, .methodDecision, .grid.row',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className || el.tagName),
      )
      assert.deepEqual(overflow, [], 'Clipping at ' + width + 'px in ' + overflow.join(', '))
      if (process.argv.includes('--screenshots') && [375, 1280].includes(width)) {
        await mkdir('.local', { recursive: true })
        await page.screenshot({ path: '.local/comparison-' + width + '.png', fullPage: true })
      }
    }
    await page.locator('nav a[href="#challenge"]').click()
    await page.locator('.runStats a[href="#compare"]').click()
    await select.waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'Passed all groups, ticket decisions, CSV and workbook downloads, 19 widths and offline navigation.',
    )
  } finally {
    await server.close()
  }
} finally {
  await browser.close()
}
