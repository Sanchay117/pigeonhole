// This drives one existing local session. Public writes require explicit --live.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const url = process.argv[2]
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f\d-]+\/$/)
const restart = process.argv.includes('--restart')
const live = process.argv.includes('--live')
const browser = await chromium.launch()
try {
  const capture = process.env.PH_CAPTURE === '1'
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: capture ? 3 : 1,
  })
  let frame = 0
  const shot = async () => {
    if (capture)
      await page.screenshot({ path: '.local/checkout-' + ++frame + '.png', fullPage: true })
  }
  page.setDefaultTimeout(live ? 300000 : 30000)
  page.on('pageerror', (error) => console.error(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 180))
  })
  await page.goto(url)
  const click = async (text: string) => {
    const button = page.getByRole('button', { name: text, exact: true })
    await button.waitFor()
    console.log(text)
    await shot()
    await button.click()
  }
  await page
    .getByText(live ? 'Two seats for print night' : 'Offline wallet rehearsal', { exact: true })
    .waitFor()
  await click('Reserve two seats · Start testnet checkout')
  await click('Approve test USDC trustline')
  const atomic = process.argv.includes('--atomic')
  if (atomic) {
    await click('Review both seats')
    await click('Sign 24 USDC for both seats')
  } else {
    await click('Review seat A')
    await click('Sign 12 USDC for seat A')
    const next = page.getByRole('button', { name: 'Review seat B', exact: true })
    await next.waitFor()
    const before = await page.locator('#rows').innerText()
    const address = await page.locator('#wallet').innerText()
    assert.match(before, /Confirmed/)
    assert.match(before, /Remaining/)
    console.log('Interrupt after A. Discard page and reopen in the same browser profile.')
    if (restart) {
      await shot()
      console.log('CHECKPOINT_A')
      const command = await new Promise<string>((resolve) =>
        process.stdin.once('data', (data) => resolve(String(data).trim())),
      )
      if (command !== 'resume') throw Error('Expected restart signal')
      process.stdin.pause()
    }
    await page.reload()
    await next.waitFor()
    assert.equal(await page.locator('#rows').innerText(), before)
    assert.equal(await page.locator('#wallet').innerText(), address)
    assert.equal(await page.getByRole('button', { name: /seat A/ }).count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (!live && process.argv.includes('--finish')) await click('Stop with A and request review')
    else {
      await click('Review seat B')
      await click('Sign 12 USDC for seat B')
    }
  }
  await page
    .getByText(
      live
        ? restart
          ? 'Seat A kept. Seat B refunded.'
          : 'Both seats paid once'
        : 'Wallet rehearsal complete',
      { exact: true },
    )
    .waitFor()
  await shot()
  const note = await page.locator('#note').innerText()
  if (!live) {
    const count = process.argv.includes('--finish') ? 1 : 2
    assert.equal((await page.locator('#rows').innerText()).match(/Confirmed/g)?.length, count)
    if (atomic) assert.match(note, /1 signed cart/)
    else if (!restart) assert.match(note, /1 reload after A/)
    assert.match(note, /No broadcast/)
    assert.equal(await page.getByRole('button').count(), 0)
  }
  console.log(note, await page.locator('#receipt').innerText())
  console.log('CHECKOUT_OK')
} catch (error) {
  console.error(
    (await browser.contexts()[0]?.pages()[0]?.locator('body').innerText()).slice(0, 580),
  )
  throw error
} finally {
  await browser.close()
}
