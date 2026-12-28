import { accrued, claimTime, hasRecipient, type Entry, type Row, type Stream } from './model'

export class StreamChanged extends Error {
  constructor() {
    super('Stream changed. Refresh before continuing.')
  }
}

export interface Claim extends Entry {
  data: Stream
  time: number
  payout: bigint
}

// The dropdown and Claim all must use the same streams and the same cutoff.
// Browser preview can show estimates for watched recipients, but never sign.
export function availablePayments(
  rows: Row[],
  blockTime: number | undefined,
  clock: number,
  preview = false,
) {
  const payments: Claim[] = []
  if (blockTime === undefined) return payments
  for (const { id, label, data, pending, loading, error } of rows) {
    if (!data || pending || loading || error || (!preview && !hasRecipient(data.role))) continue
    const time = claimTime(data, blockTime, clock)
    const payout = accrued(data, time)
    if (payout > 0n) payments.push({ id, label, data, time, payout })
  }
  return payments
}

export function paymentTotals(payments: Claim[]) {
  const totals = new Map<string, { id: string; data: Stream; count: number; amount: bigint }>()
  for (const { data, payout } of payments) {
    const id = data.assetId ?? 'base'
    const total = totals.get(id) ?? { id, data, count: 0, amount: 0n }
    total.count++
    total.amount += payout
    totals.set(id, total)
  }
  return [...totals.values()]
}
