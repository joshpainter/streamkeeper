# Streamkeeper

Streamkeeper is a [Sage Wallet](https://github.com/xch-dev/sage) app for [CHIP-0041 payment streams](https://github.com/Chia-Network/chips/blob/main/CHIPs/chip-0041.md) on Chia. Follow existing streams, back up IDs, create XCH or CAT streams, claim accrued payments, and stop streams that allow clawback.

## Install

In Sage 0.14.0 or newer, open Apps, choose the URL installation option, and enter the following address. Keeping the URL installation lets Sage check for updated snapshots.

```text
https://joshpainter.github.io/streamkeeper/
```

[Open the browser preview](https://joshpainter.github.io/streamkeeper/) to try the demo, track real stream IDs, or preview a payment schedule. Signing and submission require a Sage signing wallet. Browser and Sage watchlists are separate.

This is an early build. Transaction tests use the Chia SDK simulator and a simulated Sage bridge. Start on Testnet11 and verify every detail in Sage before approving. No independent audit has been performed.

## Move an existing watchlist

1. Save your stream IDs from the previous dashboard. Copy the IDs or links before losing access to its browser storage.
2. In Streamkeeper, choose the same network. Paste IDs or links one per line, or import the previous dashboard's savedStreams JSON array. Links from streaming.fireacademy.io and streaming.kuhi.to are parsed locally. A backup can also be merged into an existing list.
3. Open any row to name it, see the schedule and payments, or copy the stream ID. Use **Backups** to download or copy the IDs and labels. Store that plain-text file privately. Removing an entry from the watchlist leaves its on-chain stream alone.

A stream ID identifies the original streaming coin. Streamkeeper follows its confirmed spends through partial claims until it finds the live coin, a final payout, or a clawback. It checks puzzle reveals, launch memos and payment outputs with the [Chia Wallet SDK](https://github.com/xch-dev/chia-wallet-sdk). The dashboard calculates accrual from the remaining coin with integer arithmetic. A lookup failure keeps the ID available for backup and retry.

**Active** opens first. It includes streams that are accruing and **Matured** streams with an unclaimed balance. They stay there through partial claims and move to **Closed** when the final payout or stop confirms. New imports and lookup errors stay visible while their status is unknown. Choose **All** to include scheduled and closed streams.

While visible, Streamkeeper checks for confirmed claims and stops about once a minute, including changes made elsewhere. It checks again when you return. After you submit a creation, claim or stop, the app checks the pending stream every 15 seconds for up to ten minutes in that session, then resumes the regular schedule. You can also refresh manually. These checks never sign or resubmit a transaction.

## Send or receive

- **New stream** accepts a recipient address for the selected network, an amount, a start and end time, and a fee in base-currency mojos. Choose an asset from the wallet picker or supply a 64-digit hex asset ID for a standard CAT. **Start now** uses the time the review is prepared. Choose an end time at least one minute from now and after any scheduled start. XCH has 12 decimal places, CATs have 3. The full amount locks on confirmation. A future start delays accrual.
- **Allow clawback** uses the first funding coin's wallet address. If disabled, the sender cannot stop the stream. Review the exact addresses and terms, then approve signing in Sage. The ID is saved locally before broadcast. Share it with the recipient. Check Sage for confirmation before retrying an uncertain submission.
- **Claim payment** requests the amount earned through the latest transaction block, capped at the scheduled end and the device time. A claim needs a spendable base coin to authorize the recipient, even with a zero fee. Each transaction requires Sage signing approval.
- **Claim all** collects every eligible payment across XCH and CATs in one transaction with one network fee and one Sage signing request. The summary asset and list filters only change the view. The review groups totals by asset. Expand a payment to check its exact cutoff, recipient, stream ID and any CAT asset ID. Sage may ask for missing permissions on first use. If a selected stream changes or the combined transaction is [too large for the default mempool limit](https://github.com/Chia-Network/chia-blockchain/blob/main/chia/full_node/mempool_manager.py), Streamkeeper stops before signing. Refresh or claim individual payments. Streamkeeper never splits a claim into multiple submissions.
- **Stop stream** sends the earned portion to the recipient and returns the rest to the clawback address. The cutoff allows ten minutes for confirmation, or uses the scheduled start if later. Review the exact split before approval.

## Claim timing and network fees

[Chia checks time locks](https://docs.chia.net/chia-blockchain/architecture/mempool/time-locks/) against the last transaction block. In a signing wallet, the list, details and claim summary use the same verified cutoff for incoming and self streams. The cutoff is the earliest of the transaction block time, the device time and the scheduled end. If the device reaches the end first, the stream stays **Active** until the block catches up.

Streamkeeper checks the synced block time every 30 seconds while visible with incoming streams and again before preparing the review. If it cannot verify the timestamp, the list and details show device-clock estimates and claiming stays disabled. Browser previews, watched streams and outgoing-only streams also use the device clock.

**Available to claim** shows assets with at least one payable mojo at that cutoff, including any unclaimed balance after a stream ends. The selector appears only when multiple assets qualify. Outgoing-only, watched, pending, loading and failed lookups are excluded. The review shows the exact cutoff and payout. Anything earned later remains in the stream.

If a peer reports `ASSERT_SECONDS_ABSOLUTE_FAILED`, check Sage for a pending transaction before trying again. Wait for the next transaction block, refresh the stream and review a new claim. Raising the network fee cannot satisfy a time lock. Streamkeeper never retries a submission automatically.

For creation, claims and stops, **Use suggested fee** starts checked. Clear it to enter a fee in base-currency mojos. Streamkeeper uses [Sage’s Standard fee calculation](https://github.com/xch-dev/sage/blob/main/crates/sage/src/utils/fees.rs) with Coinset’s five-minute target. It sends only a fixed sample cost and target times for the estimate. The Chia Wallet SDK measures your actual transaction cost locally, including extra inputs needed to cover the fee. If estimates are unavailable, the review identifies the SDK minimum rate as the fallback. Check the exact fee before signing. Confirmation times vary.

## Updates and bug reports

The footer shows the installed version and a **View code on GitHub** link. On launch and about once an hour while visible, Streamkeeper checks the [public manifest](https://joshpainter.github.io/streamkeeper/sage-manifest.json) for a newer stable version. This requires access to `https://joshpainter.github.io`. The request omits cookies, referrer, wallet data and stream details. Offline checks are skipped quietly.

If **Update is available** appears for a URL installation, open Apps in Sage, right-click Streamkeeper, and choose **Check for update** or review the available update. Sage handles installation. In browser preview, reload the page.

Choose **Report a bug** in the header or next to an error. The [GitHub issue editor](https://github.com/joshpainter/streamkeeper/issues/new) opens with the Streamkeeper version, Sage or browser preview, the current screen and, where applicable, a predefined error category. Raw error text and wallet data stay local. Sign in to GitHub, describe what happened and review the draft before submitting. Issues are public. Keep recovery words, addresses, wallet details and stream IDs private.

Sage may ask for permission to open external links when you select either GitHub action. If the link cannot open, you can copy it into your browser.

## Wallet CATs in New stream

In a Sage signing wallet, **Show wallet CATs** starts checked if Sage has already granted both **Read transactions** and **Read wallet asset balance**. If either permission is missing, the picker stays off until you turn it on and approve access. Unchecking the option keeps it off for that wallet and network.

Streamkeeper lists visible, spendable standard CATs by name, ticker and shortened asset ID. Selecting a CAT shows its full ID and spendable balance. Check the ID again in review, especially if two tokens share a name. Choose **CAT · Enter asset ID** for manual entry at any time.

The [Sage 0.14 app API](https://github.com/xch-dev/sage/blob/main/docs/generated/user-bridge-methods.md) requires a known asset ID to check a CAT balance. While this option is on, opening New stream scans the selected wallet’s full transaction history locally, then checks each eligible CAT’s current spendable balance. Very large wallets can take longer. Hidden, sensitive, revocable and zero-spendable assets are omitted. The picker can miss assets absent from transaction history. Streamkeeper saves only the preference per wallet and network. It discards the list on close, opt-out or permission revocation. The **Use Sage token names** setting is independent.

## Token names

Streamkeeper shows a CAT's name and ticker alongside its asset ID. The default is a [Dexie mainnet directory](https://api.dexie.space/v1/assets?page_size=100&page=1&type=cat) included with the app. New listings appear when you install a release with a refreshed directory. Existing streams pick up the new labels automatically. No wallet or stream information is sent to Dexie. Maintainers can update the snapshot with `node scripts/sync-tokens.mjs` before a release.

To use your own names, open a CAT in Sage and choose **More options → Edit**. In Streamkeeper, select the wallet icon, turn on **Use Sage token names** and approve **Read transactions**. This preference starts off for each wallet and network. Sage grants access to the wallet's entire transaction history. For this setting, Streamkeeper requests one transaction filtered by the full asset ID for each distinct CAT in your streams or entered manually in the creation form. It uses only the matching token's name and ticker and keeps those labels in memory. Refresh streams or reopen the app after changing a name. Turning the setting off stops lookups and clears those names. To revoke access, remove the permission in Sage.

If there is no matching transaction or permission, the app uses the bundled directory. CATs without a known name, including Testnet11 tokens without a Sage label, appear as **Unlisted CAT**. Names and tickers are display hints. Check the full asset ID before signing.

## Data and limitations

IDs and labels are kept in local webview storage by network and wallet fingerprint. Only the selected network's Coinset API receives coin IDs and block heights for lookups. Automatic checks group up to 50 coin IDs per request, so Coinset can see which IDs are checked together. Coinset is trusted for chain inclusion, ordering, and freshness. Streamkeeper runs no account server, requests no secret key and has no analytics. Back up IDs before clearing storage, changing installations or switching devices.

The watchlist is ID-based. Streamkeeper does not discover streams by scanning the wallet. Sage checks the recipient and clawback addresses locally. An irrevocable outgoing stream can appear under Watching. The app supports standard BLS wallet coins and non-revocable CATs. The list holds 500 IDs and follows up to 512 spends per ID. Funding considers up to 5,000 coins per asset and 100 total inputs. A zero fee may be insufficient for confirmation.

## Development

Use Node 22.16 or later in the 22.x line and npm. The tests use Node's WebAssembly modules flag.

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run package
```

The build writes a static site and a finalized Sage manifest to dist. The package step uses the zip command and creates an installable archive under artifacts. Run npm run check:example for an optional read-only check against the public Testnet11 sample from CHIP-0041. No personal IDs are required.

The Pages workflow tests pull requests and deploys the built snapshot on pushes to main. To release a new version, update package.json, package-lock.json and sage-manifest.json together. Verify the [published manifest](https://joshpainter.github.io/streamkeeper/sage-manifest.json) after a deployment.
