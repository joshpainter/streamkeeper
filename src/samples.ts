import { addressPrefix, encode, now, streamId, type Network, type Role, type Row } from './model'
export function examples(network: Network): Row[] {
  const t = now(),
    day = 86400
  const hash = (seed: number) =>
    Uint8Array.from({ length: 32 }, (_, i) => (seed * 97 + i * 53 + i * i) % 256)
  const p = addressPrefix(network)
  function demo(
    i: number,
    label: string,
    role: Role,
    total: bigint,
    start: number,
    end: number,
    claimed: number,
    cat = false,
  ): Row {
    const id = streamId(network, hash(i))
    const paid = claimed > start ? (total * BigInt(claimed - start)) / BigInt(end - start) : 0n
    return {
      id,
      label,
      data: {
        role,
        recipient: encode(p, hash(i + 10)),
        clawback: encode(p, hash(i + 20)),
        start: t + start * day,
        end: t + end * day,
        last: t + claimed * day,
        checked: t,
        total,
        remaining: total - paid,
        returned: 0n,
        assetId: cat ? 'a628c1c2c6fcb74d53746157e438e108eab5c0bb3e5c80ff9b1910b3e4832913' : undefined,
        history: paid ? [{ kind: 'claim', time: t + claimed * day, amount: paid, coin: id }] : [],
      },
    }
  }
  return [
    demo(1, 'Orchard grant', 'incoming', 36000000000000n, -78, 42, -30),
    demo(2, 'Design retainer', 'outgoing', 12500000000000n, -12, 18, -12),
    demo(3, 'Community rewards', 'incoming', 24600000n, -105, 75, -35, true),
    demo(4, 'Research stipend', 'incoming', 8000000000000n, 7, 67, 7),
    demo(5, 'Contributor bonus', 'incoming', 4000000000000n, -120, -30, -30),
  ]
}
