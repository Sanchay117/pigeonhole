import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'
import { compareWorkflows, comparisonCsv, methods, summarize } from '../lib/comparison.ts'
import { atomicClose, purchase } from '../lib/atomic-proof.ts'
import ledger from '../tests/horizon-db7764f7.json'
import { trialCsv, trialRows } from '../lib/trial.ts'
import report from '../proof/settlement-atomic.json'
import { browserCheckout, varialCheckout } from '../lib/recordings.ts'
const checkout = browserCheckout.proof

const widths = [
  320, 360, 375, 390, 430, 490, 491, 540, 600, 601, 720, 735, 736, 760, 761, 820, 860, 861, 930,
  931, 940, 941, 1000, 1001, 1024, 1120, 1121, 1280,
]
async function checkLayout(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  for (const width of widths) {
    await page.setViewportSize({ width, height: 920 })
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('html, header, nav, .hero, .paper, .routeCheck, .routes dd')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    )
    assert.deepEqual(clipped, [], name + ' clipping at ' + width + 'px in ' + clipped)
    if (process.argv.includes('--screenshots') && [375, 1280].includes(width)) {
      await mkdir('.local', { recursive: true })
      await page.screenshot({ path: '.local/' + name + '-' + width + '.png', fullPage: true })
    }
  }
}

async function checkRouting(page: Page) {
  await checkLayout(page, 'inbox')
  const more = page.locator('#more summary')
  await more.click()
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#more a').first().isHidden())
  await page.locator('.hero a[href="#compare"]').click()
  const outcomes = page.locator('.routes .badge')
  await outcomes.first().waitFor()
  assert.deepEqual(await outcomes.allInnerTexts(), [
    'Needs review',
    'Seat A matched',
    'Seat A matched',
  ])
  await checkLayout(page, 'routing')
  await page.getByText('Remove the W route').click()
  assert.deepEqual(await outcomes.allInnerTexts(), [
    'Seat A matched',
    'Seat A matched',
    'Return 12 at close',
  ])
  await page.getByText('All point to B').click()
  assert.deepEqual(await outcomes.allInnerTexts(), [
    'B overpaid by 12',
    'B overpaid by 12',
    'Keep B, return 12',
  ])
  assert.match(await page.locator('#guard').innerText(), /blocks/)
  await page.locator('#route').selectOption('unknown')
  await page.locator('#routeResult summary').click()
  const xdr = await page.locator('#routeResult code').allInnerTexts()
  assert.equal(xdr.length, 2)
  assert.ok(xdr.every((value) => value.length > 100))
  await page.getByText('Strip all IDs').click()
  assert.deepEqual(await outcomes.allInnerTexts(), [
    'Needs review',
    'Needs review',
    'Return 12 at close',
  ])
  await page.getByText('All correct').click()
  assert.deepEqual(await outcomes.allInnerTexts(), [
    'Seat A matched',
    'Seat A matched',
    'Seat A matched',
  ])
  await page.locator('#routing a[href="#workflows"]').click()
}

async function checkCart(page: Page) {
  await page.locator('.comparisonNotes a[href="#checkout"]').click()
  const notice = page.locator('#cartNotice')
  const trial = page.locator('#tryCheckout')
  const live = page.locator('#liveCheckout')
  const first = page.locator('#dest0')
  const second = page.locator('#dest1')
  await trial.click()
  await page.getByText(/2 seats matched, 24 USDC allocated, 0 returned/).waitFor()
  await page.locator('#originalBundle').click()
  await page.locator('#tryBundle').waitFor()
  assert.equal(await page.locator('#batchChoice').inputValue(), 'bundle')
  assert.match(await page.locator('.methodDecision').last().innerText(), /\$24 returned/)
  await page.locator('#tryBundle a').click()
  const original = await first.inputValue()
  assert.notEqual(original, await second.inputValue())
  await page.locator('#swapSeats').click()
  assert.equal(await second.inputValue(), original)
  assert.equal(await page.locator('.seatLine.mistake').count(), 2)
  assert.match(await page.locator('#issue0').innerText(), /route #4102/)
  assert.ok((await trial.isDisabled()) && (await live.isDisabled()))
  for (const width of widths) {
    await page.setViewportSize({ width, height: 920 })
    const overflow = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'html, nav, .paper, .seatLine, .seatChoices label, .seatAddress textarea',
        ),
      )
        .filter(
          (el) =>
            el.scrollWidth > el.clientWidth + 1 ||
            (el.tagName === 'TEXTAREA' && el.scrollHeight > el.clientHeight + 1),
        )
        .map((el) => el.id || el.className || el.tagName),
    )
    assert.deepEqual(overflow, [], 'Checkout clipping at ' + width + 'px ' + overflow.join(', '))
    if (process.argv.includes('--screenshots') && [375, 1280].includes(width)) {
      await page.screenshot({ path: '.local/checkout-' + width + '.png', fullPage: true })
    }
  }
  await page.locator('#bundleSeats').click()
  assert.equal(await page.locator('#due0').inputValue(), '24')
  assert.ok((await trial.isDisabled()) && (await live.isDisabled()))
  await page.locator('#resetSeats').click()
  await second.fill('')
  assert.ok(await trial.isDisabled())
  await page.locator('#resetSeats').click()
  await page.locator('#due1').fill('12.0000001')
  assert.ok(await live.isDisabled())
  const boxes = page.locator('.seatChoices input')
  await boxes.nth(1).uncheck()
  assert.ok(await trial.isDisabled())
  await boxes.nth(2).check()
  await page.selectOption('#cartCurrency', 'XLM')
  assert.ok(await page.locator('#originalBundle').isHidden())
  await trial.click()
  await page.getByText(/2 seats matched, 30 XLM/).waitFor()
  await boxes.nth(1).check()
  await boxes.nth(3).check()
  await trial.click()
  await page.getByText(/4 seats matched, 54 XLM/).waitFor()
  await live.click()
  await page.locator('#createTill').waitFor()
  assert.match(await page.locator('dialog p').first().innerText(), /54 XLM/)
  await page.locator('#exit').click()
  assert.match(await notice.innerText(), /4 payments ready/)
}

async function checkWalkthrough(page: Page) {
  await page.locator('nav a[href="#inbox"]').click()
  await page.getByText('Hide route IDs').click()
  await page.getByText('24 ways to balance').waitFor()
  await page.getByText('Reveal actual routes').click()
  await page.getByText('Only 42 USDC matched').waitFor()
  await page.locator('#exit').click()

  await page.locator('#more summary').click()
  await page.locator('nav a[href="#tickets"]').click()
  await page.getByText('2 for review, 2 on hold').waitFor()
  await page.locator('#original').click()
  await page.getByText('3 for review, 1 on hold').waitFor()
  await page.locator('#latest').click()
  await page.getByText('2 for review, 2 on hold').waitFor()

  await page.locator('#more summary').click()
  await page.locator('nav a[href="#challenge"]').click()
  await page.locator('#change').fill('12')
  await page.locator('#try').click()
  await page.locator('.outcome.allowed').waitFor()
  await page.locator('#reset').click()
  for (let i = 0; i < 6; i++) {
    await page.locator('#try').click()
    await page.locator('.outcome.caught').waitFor()
    if (i < 5) await page.locator('#next').click()
  }
  assert.equal(await page.locator('#score').textContent(), '6 / 6 caught')
  assert.equal(
    await page.locator('.runStats a[href*="recover.html"]').getAttribute('href'),
    await page.locator('#recoverLink').getAttribute('href'),
  )
  await checkLayout(page, 'challenge')
}

async function checkRecovery(page: Page, download: (selector: string) => Promise<Buffer>) {
  const records: Record<string, unknown> = ledger
  const seen = new Set<string>()
  let outage = false
  await page.route('https://horizon-testnet.stellar.org/transactions/**', (route) => {
    const id = route.request().url().split('/transactions/')[1]
    if (!Object.hasOwn(records, id)) return route.fallback()
    const headers = { 'access-control-allow-origin': '*' }
    if (outage) return route.fulfill({ status: 503, headers })
    seen.add(id)
    return route.fulfill({ headers, json: records[id] })
  })
  await page.setViewportSize({ width: 375, height: 820 })
  await page.locator('nav a[href="#inbox"]').click()
  assert.equal(
    await page.locator('.after a').getAttribute('href'),
    await page.locator('#recoverLink').getAttribute('href'),
  )
  await page.locator('#recoverLink').click()
  await page.getByText('After closing · Verified separately').waitFor()
  assert.deepEqual(seen, new Set(Object.keys(records)))
  const csv = await download('a[download]')
  assert.match(csv.toString(), /,Late return,[^\r\n]+,2\r\n/)
  outage = true
  await page.reload()
  await page.getByText('Replay saved responses offline').click()
  await page.getByText('Recorded example only.').waitFor()
  await page.getByText('After closing · Recorded return').waitFor()
  assert.deepEqual(await download('a[download]'), csv)
}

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
      if (
        m.location().url.startsWith('https://horizon-testnet.stellar.org/transactions/') &&
        m.text().includes('503')
      )
        return
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url())
      if (u.origin === new URL(url).origin) return r.continue()
      errors.push('External request ' + u.origin)
      return r.abort()
    })
    await page.goto(url)
    await page.locator('#jWrong').waitFor()
    assert.equal(await page.locator('nav [aria-current="page"]').getAttribute('href'), '#judge')
    const numbers = page.locator('#jNumbers tbody tr')
    for (const [i, row] of [
      ['24 of 31', '9', '$96'],
      ['28 of 31', '4', '$48'],
      ['28 of 31', '5', '$12'],
    ].entries())
      assert.deepEqual(await numbers.nth(i).locator('td').allTextContents(), row)
    await page.locator('#jDrop').check()
    assert.deepEqual(
      await numbers.locator('td:first-of-type').allTextContents(),
      Array(3).fill('24 of 31'),
    )
    await checkLayout(page, 'tour')
    await page.locator('#jDrop').uncheck()
    const checkStepLink = async () =>
      assert.equal(
        await page.locator('#recoverLink').getAttribute('href'),
        await page.locator('.jbottom a').first().getAttribute('href'),
      )
    await checkStepLink()
    await page.locator('#jSaved').click()
    await page.getByText(/Saved receipts verified.*One signature paid for two seats/).waitFor()
    await page.locator('#jWrong').click()
    assert.match(await page.locator('#janswer').innerText(), /Refused before/)
    await checkLayout(page, 'judge')
    await page.locator('#jRight').click()
    assert.match(await page.locator('#janswer').innerText(), /Correct seat/)
    await page.locator('#jNext').click()
    await checkStepLink()
    await page.locator('#jResume').click()
    await page.locator('#jNext').click()
    await checkStepLink()
    await page.locator('#jRefund').click()
    assert.match(await page.locator('#janswer').innerText(), /already refunded/)
    await page.locator('#jNext').click()
    await checkStepLink()
    await page.locator('#role0').check()
    await page.locator('#role1').uncheck()
    assert.match(await page.locator('#janswer').innerText(), /Classic can act/)
    await checkLayout(page, 'availability')
    await page.locator('#judge a[href="#sandbox"]').first().click()
    const exercise = (action: string) => page.locator('[data-do="' + action + '"]').click()
    const sign = () => page.locator('#orderDesk button[type="submit"]').click()
    await exercise('swap')
    assert.match(await page.locator('#deskNotice').innerText(), /Wrong seat/)
    await sign()
    await page.locator('[data-do="cancel B"]').waitFor()
    await checkLayout(page, 'practice')
    await exercise('lose response')
    await exercise('recover')
    await exercise('cancel B')
    await exercise('wrong')
    assert.match(await page.locator('#deskNotice').innerText(), /Refused/)
    await exercise('settle')
    await exercise('import')
    await exercise('import')
    assert.match(await page.locator('#deskNotice').innerText(), /added 0/)
    await exercise('reset')
    await page.locator('#priceA').fill('14.25')
    await sign()
    await exercise('settle')
    await exercise('import')
    await exercise('cancel A')
    await exercise('refund')
    await exercise('refund')
    await page.reload()
    await page
      .getByText(/Duplicate refund refused/)
      .last()
      .waitFor()
    assert.deepEqual(await page.locator('#balances b').allTextContents(), ['0', '12', '14.25', '0'])
    await checkLayout(page, 'refunded')
    await page.locator('nav a[href="#inbox"]').click()
    await checkRouting(page)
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
    assert.match(await page.locator('.comparisonFinding').innerText(), /Why the tie/)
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
    for (const width of widths) {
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
    await page.locator('main a[href="#trial"]').click()
    const range = page.locator('#corrected')
    await range.waitFor()
    await checkLayout(page, 'trial')
    assert.match(await page.locator('#trialSummary').innerText(), /4 more tickets/)
    assert.equal(
      (await download('#trialDownload')).toString(),
      trialCsv(trialRows(false, undefined, true, true)),
    )
    await page.locator('#currentTrial').uncheck()
    assert.match(await page.locator('#trialSummary').innerText(), /2 more tickets/)
    assert.equal((await download('#trialDownload')).toString(), trialCsv(trialRows()))
    await page.locator('#resolveTrial').uncheck()
    assert.match(await page.locator('#trialSummary').innerText(), /23 \/ 31/)
    assert.equal(
      (await download('#trialDownload')).toString(),
      trialCsv(trialRows(false, undefined, false)),
    )
    await page.locator('#resolveTrial').check()
    await range.press('ArrowLeft')
    await page.getByText('Both confirm 24 tickets.').waitFor()
    await range.press('Home')
    assert.match(await page.locator('#trialSummary').innerText(), /12 fewer tickets/)
    assert.equal((await download('#trialDownload')).toString(), trialCsv(trialRows(true)))
    await page.selectOption('#trialCase', 'swapped')
    assert.equal(
      await page
        .locator('#trialDecisions')
        .getByText(/Buyer left/)
        .count(),
      2,
    )
    await checkCart(page)
    await checkWalkthrough(page)
    await checkRecovery(page, download)
    await page.route('https://horizon-testnet.stellar.org/transactions/' + atomicClose, (r) =>
      r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } }),
    )
    await page.route('https://horizon-testnet.stellar.org/transactions/' + checkout.close, (r) =>
      r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } }),
    )
    await page.goto(url + '#checkout')
    await page.locator('a[href="#resume"]').click()
    await page.locator('#complete').waitFor()
    const seats = page.locator('#checkout .auditGrid > div')
    async function checkSeatLinks(second: string) {
      const state = ['Confirmed', second]
      for (const [i, invoice] of checkout.journal.invoices.entries()) {
        const seat = seats.nth(i)
        assert.equal(
          await seat.locator('b').innerText(),
          'Seat ' + 'AB'[i] + ' · Route #' + invoice.id,
        )
        assert.equal(await seat.locator('strong').innerText(), state[i])
        const link = seat.locator('a')
        if (state[i] === 'Confirmed')
          assert.equal(
            await link.getAttribute('href'),
            'https://horizon-testnet.stellar.org/transactions/' + checkout.journal.receipts[i].tx,
          )
        else assert.equal(await link.count(), 0)
      }
    }
    await checkSeatLinks('Remaining')
    await checkLayout(page, 'resume')
    await page.reload()
    await page.locator('#end').click()
    await page.getByText('One seat sent for review').waitFor()
    await checkSeatLinks('Unpaid')
    await page.locator('#reset').click()
    await page.locator('#lost').click()
    await page.reload()
    await page.locator('#find').waitFor()
    await checkSeatLinks('Unknown')
    assert.equal(await page.locator('#complete').count(), 0)
    await page.locator('#find').click()
    await page.getByText('Two seats paid once').waitFor()
    await checkSeatLinks('Confirmed')
    await page.locator('#reset').click()
    await page.locator('#complete').click()
    await page.getByText('Two seats paid once').waitFor()
    await checkSeatLinks('Confirmed')
    await page.goto(url + '#checkout')
    await page.locator('#checkoutTiming summary').click()
    assert.match(
      await page.locator('#checkoutTiming').innerText(),
      /85 seconds from test shop funding/,
    )
    await page.locator('#atomicCheck').click()
    await page.getByText(/One buyer signature, two 12 USDC transfers/).waitFor()
    await page.locator('#inspectSignatures').click()
    await page.getByText(/2 buyer signatures verified/).waitFor()
    assert.equal(
      await page.locator('#recoverLink').getAttribute('href'),
      await page.locator('.seatProof:has(#atomicCheck) a.light').getAttribute('href'),
    )
    await page.locator('#recoverLink').click()
    assert.equal(new URL(page.url()).hash, '#' + atomicClose)
    await page.getByText('Replay saved responses offline').click()
    await page
      .locator('#walletReceipt')
      .getByText('One buyer signature verified for both seats')
      .waitFor()
    assert.deepEqual(await page.locator('#walletReceipt .badge').allTextContents(), [
      '1 confirmation',
      '1 confirmation',
    ])
    const cartRows = (await download('a[download]')).toString().trim().split('\r\n').slice(1)
    assert.deepEqual(
      cartRows.map((row) => row.split(',')[1]),
      ['19', '20'],
    )
    assert.ok(cartRows.every((row) => row.includes(',12,12,Matched,' + purchase)))
    const labels = page.locator('.seatInvoice summary')
    assert.deepEqual(await labels.allTextContents(), ['Seat A · Route #19', 'Seat B · Route #20'])
    await labels.first().click()
    assert.equal(
      await page.locator('.seatInvoice code').first().innerText(),
      cartRows[0].split(',')[0],
    )
    await checkLayout(page, 'atomic-receipt')
    await page.goto(url + '#checkout')
    await page.locator('.seatProof:has(#inspectSignatures) a.light').click()
    assert.equal(new URL(page.url()).hash, '#' + checkout.close)
    await page.getByText('Replay saved responses offline').click()
    await page.getByText('24 USDC paid').waitFor()
    await page.locator('#walletReceipt').getByText('2 buyer signatures verified').waitFor()
    assert.equal(await page.locator('#walletReceipt .badge').count(), 2)
    assert.match(await page.locator('#receiptTime').innerText(), /CSV ready/)
    const recovered = (await download('a[download]')).toString()
    assert.equal(recovered.trim().split('\r\n').length, 3)
    for (const { tx } of checkout.journal.receipts)
      assert.ok(recovered.includes(',12,12,Matched,' + tx))
    await page.goto(url + '#disaster')
    await page.locator('#rebuild').click()
    await page.locator('#joinOrders').click()
    await page.getByText('Canceled · hold for review').waitFor()
    await page.locator('#repeatRestore').click()
    await page.getByText(/Repeat import · 0 new transactions/).waitFor()
    await checkLayout(page, 'disaster')
    const financial = (await download('#exportRestore')).toString()
    assert.match(financial, /Late return/)
    assert.doesNotMatch(financial, /secret|canceled|@/i)
    await page.locator('#resetRestore').click()
    await page.getByText('Empty database · 0 transactions').waitFor()
    await page.goto(url + '#settlement')
    const effort = page.locator('.effortResult')
    await page.locator('#costs').getByRole('button', { name: 'Quiet week' }).click()
    assert.match(await page.locator('#costVerdict').innerText(), /Classic/)
    await page.locator('#costs').getByRole('button', { name: 'Shop outage' }).click()
    assert.match(await page.locator('#costVerdict').innerText(), /Pigeonhole/)
    await page.getByText('Explore staff effort in review units').click()
    await effort.waitFor()
    assert.match(await effort.innerText(), /Classic saves 1 staff unit/)
    await page.locator('#costOutage').click()
    assert.match(await effort.innerText(), /Pigeonhole saves 2 staff units/)
    await page.locator('#costReset').click()
    const picker = page.locator('#settleCase')
    await picker.waitFor()
    assert.equal(await picker.inputValue(), 'late-offline')
    assert.equal(
      await page.locator('#scenario').evaluate((el) => getComputedStyle(el).color),
      'rgb(240, 245, 255)',
    )
    assert.equal(await page.locator('#saveRefund').count(), 0)
    const unpaid = page.locator('#outcomes .balance b')
    assert.deepEqual(await unpaid.allTextContents(), ['2', '0'])
    await page.locator('#shopToggle').click()
    assert.deepEqual(await unpaid.allTextContents(), ['0', '0'])
    await page.locator('#shopToggle').click()
    for (const [caseId, pair] of Object.entries(report.cases)) {
      await picker.selectOption(caseId)
      assert.deepEqual(
        await unpaid.allTextContents(),
        [pair.M, pair.W].map((c) => String(c.unresolved)),
      )
    }
    await picker.selectOption('extra')
    await page.locator('.oldResult summary').click()
    assert.match(await page.locator('.oldResult').innerText(), /1 → 0/)
    await picker.selectOption('cancel-before')
    await page.locator('.oldResult summary').click()
    assert.match(await page.locator('.oldResult').innerText(), /24 → 0/)
    await picker.selectOption('late-offline')
    await page.locator('#verifySaved').click()
    await page.getByText(/Saved receipts verified/).waitFor()
    const lateNote = (await download('#saveRefund')).toString()
    assert.match(lateNote, /2 test USDC returned/)
    assert.match(lateNote, /recover.html#8406efed/)
    assert.doesNotMatch(lateNote, /PH-|secret|@/i)
    await page.locator('#outcomes .M summary').click()
    await page.locator('#outcomes .W summary').click()
    await checkLayout(page, 'settlement')
    const all = JSON.parse((await download('#saveSettlement')).toString())
    assert.deepEqual(all.cases, report.cases)
    assert.equal(all.warmCleanRepeats.length, 6)
    await page.route('https://horizon-testnet.stellar.org/transactions/**', (r) =>
      r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } }),
    )
    await page.locator('#verifyNetwork').click()
    await page.getByText(/Live verification failed/).waitFor()
    assert.equal(await page.locator('#saveRefund').count(), 0)
    await page.locator('#verifySaved').click()
    await page.getByText(/Saved receipts verified/).waitFor()
    await page.locator('#adjustedLink').click()
    await page.getByText('Replay saved responses offline').click()
    await page.locator('#adjustedReceipt').getByText('0 confirmations').waitFor()
    await page.getByText('12 paid · 2 returned').waitFor()
    await page.getByText('Canceled · 12 returned').waitFor()
    await checkLayout(page, 'adjusted receipt')
    const adjustedCsv = (await download('a[download]')).toString()
    assert.match(adjustedCsv, /14,Matched,[a-f0-9]{64},2/)
    assert.match(adjustedCsv, /12,Canceled,[a-f0-9]{64},12/)
    await page.goto(url + '#judge')
    await page.locator('#jWrong').waitFor()
    assert.equal(await page.locator('nav .current').getAttribute('href'), '#judge')
    await page.goto(url + '#settlement')
    await page.locator('#varialReceipt').click()
    assert.equal(new URL(page.url()).hash, '#' + varialCheckout.proof.close)
    await page.getByText('Replay saved responses offline').click()
    await page.locator('#walletReceipt').getByText('2 buyer signatures verified').waitFor()
    assert.match(await page.locator('#walletReceipt').innerText(), /varial/i)
    assert.deepEqual(errors, [])
    console.log(
      'Passed settlement, Varial, routing, checkout, workflow comparison, downloads, ' +
        widths.length +
        ' widths, six challenges and recovery with recorded responses and a simulated outage.',
    )
  } finally {
    await server.close()
  }
} finally {
  await browser.close()
}
