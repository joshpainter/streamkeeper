import { short } from './model'
import { ErrorLine } from './components'
import type { useWalletCats } from './useWalletCats'

interface Props {
  symbol: string
  value: string
  onChange: (value: string) => void
  wallet?: ReturnType<typeof useWalletCats>
}

function walletHelp(wallet: NonNullable<Props['wallet']>) {
  if (!wallet.enabled)
    return 'To list CATs, Streamkeeper reads your full transaction history and checks balances locally in Sage.'
  if (wallet.loading) return 'Checking wallet CATs in Sage…'
  const count = wallet.items.length
  if (count) return count + (count === 1 ? ' spendable CAT' : ' spendable CATs') + ' in this wallet.'
  if (!wallet.error) return 'No spendable standard CATs found. You can enter an asset ID manually.'
}

export function AssetPicker({ symbol, value, onChange, wallet }: Props) {
  return (
    <div className="asset-picker">
      <div className="buttons spaced">
        <label htmlFor="stream-asset">Asset</label>
        {wallet && (
          <label className="check">
            <input
              type="checkbox"
              checked={wallet.enabled}
              aria-describedby="wallet-cats-help"
              onChange={(e) => wallet.toggle(e.target.checked)}
            />
            Show wallet CATs
          </label>
        )}
      </div>
      <select id="stream-asset" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="base">{symbol}</option>
        {!!wallet?.items.length && (
          <optgroup label="Wallet CATs">
            {wallet.items.map(({ id, label }) => (
              <option key={id} value={id}>
                {label?.title ?? 'Unlisted CAT'} · {short(id, 6)}
              </option>
            ))}
          </optgroup>
        )}
        <option value="cat">CAT · Enter asset ID</option>
      </select>
      {wallet && (
        <>
          <small id="wallet-cats-help" aria-live="polite">
            {walletHelp(wallet)}
          </small>
          <ErrorLine area="Wallet CATs" error={wallet.error} />
        </>
      )}
    </div>
  )
}
