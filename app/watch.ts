import { money } from '../lib/book.ts'
import type { watcher } from '../lib/discovery.ts'

type Report = Awaited<ReturnType<ReturnType<typeof watcher>>>
export function follow(root: HTMLElement) {
  const button = root.querySelector('button')!
  const field = root.querySelector('input')!
  const status = root.querySelector('p')!
  const result = root.querySelector<HTMLElement>('.discovered')!
  let token = 0
  let timer: number | undefined
  const stop = () => {
    token++
    window.clearTimeout(timer)
    button.textContent = 'Watch till'
    field.disabled = false
  }
  function render({ book, closed, first, latest, outside, reserved }: Report) {
    const add = (label: string, amount: string, hint: string, tx?: string) => {
      const line = document.createElement('div')
      line.className = 'line'
      const title = document.createElement('b')
      title.textContent = label
      const value = document.createElement('span')
      value.textContent = amount + ' ' + book.code
      const state = document.createElement(tx ? 'a' : 'span')
      state.textContent = hint
      if (tx && state instanceof HTMLAnchorElement) {
        state.href = 'https://horizon-testnet.stellar.org/transactions/' + tx
        state.target = '_blank'
        state.rel = 'noopener'
      }
      line.append(title, value, state)
      result.append(line)
    }
    result.replaceChildren()
    status.textContent =
      (closed ? 'Closed book · digest checked' : 'Open till · provisional totals') +
      ' · ' +
      book.transfers.length +
      ' payments · ledgers ' +
      first +
      ' to ' +
      latest +
      ' · refreshes every 7 seconds'
    for (const row of book.rows)
      add(
        row.ref + ' / #' + row.id,
        money(row.paid),
        closed && ['Partial', 'Excess'].includes(row.state) ? 'Returned' : row.state,
      )
    for (const c of book.review)
      add('Unassigned', money(c.amount), closed ? 'Returned ↗' : 'Review ↗', c.tx)
    if (reserved > 0n) add('Reserved now', money(reserved), 'Outside sales')
    for (const c of outside) add('Outside closed book', money(c.amount), 'View transfer ↗', c.tx)
  }
  button.onclick = async () => {
    if (field.disabled) {
      stop()
      status.textContent = 'Paused. Last results retained.'
      return
    }
    result.replaceChildren()
    field.disabled = true
    const n = ++token
    button.textContent = 'Stop watching'
    status.textContent = 'Reading orders and transfers from Stellar…'
    try {
      const { watcher } = await import('../lib/discovery.ts')
      const read = watcher(field.value.trim())
      const tick = async () => {
        if (n !== token || !root.isConnected) return
        try {
          const next = await read()
          if (n !== token || !root.isConnected) return
          render(next)
          timer = window.setTimeout(tick, 7000)
        } catch (e) {
          if (n === token) {
            stop()
            status.textContent = 'Stopped. Results may be stale. ' + String(e).slice(0, 165)
          }
        }
      }
      await tick()
    } catch (e) {
      if (n === token) {
        stop()
        status.textContent = String(e)
      }
    }
  }
  return stop
}
