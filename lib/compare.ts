import { stroops, type Credit, type Invoice } from './book.ts'

// Bounded teaching example. A payment is indivisible and every invoice must
// be filled exactly. Ignore routing information and the order of deposits.
export function amountOnly(invoices: Invoice[], transfers: Credit[]) {
  if (invoices.length > 5 || transfers.length > 7) throw Error('Demo search limit exceeded')
  const remaining = invoices.map((i) => stroops(i.due))
  const choices = invoices.map((): Credit[] => [])
  const solutions: Credit[][][] = []
  function visit(i: number) {
    if (i === transfers.length) {
      if (remaining.every((value) => value === 0n))
        solutions.push(choices.map((group) => group.slice()))
      return
    }
    const credit = transfers[i]
    for (let row = 0; row < remaining.length; row++) {
      if (remaining[row] < credit.amount) continue
      remaining[row] -= credit.amount
      choices[row].push(credit)
      visit(i + 1)
      choices[row].pop()
      remaining[row] += credit.amount
    }
  }
  visit(0)
  return solutions
}
