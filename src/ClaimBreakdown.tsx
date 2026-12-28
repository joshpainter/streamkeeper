import { paymentTotals, type Claim } from './claims'
import { date, Detail, Fact } from './components'
import { short } from './model'
import type { TokenDisplay } from './tokens'

export function ClaimBreakdown({
  claims,
  display,
  review = false,
}: {
  claims: Claim[]
  display: TokenDisplay
  review?: boolean
}) {
  return (
    <>
      <div className="box claim-totals">
        <h3>
          {claims.length} payment{claims.length === 1 ? '' : 's'} · One transaction
        </h3>
        {paymentTotals(claims).map(({ id, data, amount }) => (
          <div className="fact" key={id}>
            <span>
              {data.assetId ? display.catTitle(id) : display.token(data)}
              {data.assetId && <small>{short(id, 8)}</small>}
            </span>
            <strong>{display.balance(data, amount)}</strong>
          </div>
        ))}
      </div>
      {review ? (
        <div className="claim-items">
          {claims.map((c) => (
            <details key={c.id}>
              <summary>
                <span>
                  {c.label ||
                    (c.data.assetId ? display.catTitle(c.data.assetId) : display.token(c.data))}
                  <small>{short(c.id)}</small>
                </span>
                <strong>{display.balance(c.data, c.payout)}</strong>
              </summary>
              <div className="stack">
                <Fact label="Paid through">{date(c.time, true)}</Fact>
                <Detail title="Recipient" value={c.data.recipient} />
                {c.data.assetId && <Detail title="CAT asset ID" value={c.data.assetId} />}
                <Detail title="Stream ID" value={c.id} />
              </div>
            </details>
          ))}
        </div>
      ) : (
        <p className="note">
          Claim all includes every payable stream, even when you filter the list or select one asset.
          Review the amounts and the single network fee before signing in Sage.
        </p>
      )}
    </>
  )
}
