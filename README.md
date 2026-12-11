# Aftercurve

**Lock the promise before the token exists.**

Aftercurve is a launchpad for GIWA Sepolia (chain 91342), built with the
Ammora SDK 0.4.2. The creator locks a Graduation Covenant into an immutable
Ammora Config before the token is born: how graduated LP is permanently
locked, vested or left unlocked, how the team allocation unlocks after
graduation, who receives creator and partner fees, and where leftover goes.
Buyers read that promise on the curve, then watch migration execute it.

Live: https://leira-ai.github.io/aftercurve/

## Why this exists

Most launchpad tokens die within days, and the moment that decides whether a
token lives is graduation and the weeks after it. Before launch a creator
wants to look committed. After graduation the incentives flip: pull
liquidity, sell the allocation, stop showing up. Buyers know this and
discount every launch. The covenant moves the important decisions to the
only moment the creator is still willing to bind themselves, before the
token exists, and writes them into contracts.

## The flow

1. **Write the covenant.** In the studio the creator sets supply, curve sale
   share, team vesting escrow, LP distribution (permanent lock, vesting,
   unlocked, split between creator and treasury), fee split and migration
   fee. The SDK portable builder derives curve reserves, graduation
   threshold and destination liquidity so they reconcile exactly, and the
   SDK validator checks the whole Config before anything is signed.
2. **Launch.** Registering the Config and creating the token and curve is
   one transaction. The covenant is immutable from that block. The same
   Config can be reused for a later launch.
3. **Trade the curve.** Anyone buys and sells with fresh quotes, exact
   approvals, a 1 percent slippage floor and fill classification. The
   covenant facts are read back from the Config and shown next to the trade
   buttons, with explorer links.
4. **Close the curve.** The final buy is classified before signing. Only a
   graduation-boundary fill may partially fill: the curve consumes what it
   needs and refunds the rest.
5. **Migrate.** A separate permissionless transaction executes the covenant:
   the canonical pool is created, LP positions are distributed and locked or
   vested as promised, and the team vesting escrow is created for the
   creator.
6. **Claim what the covenant assigned.** Creator and partner fees are
   claimed separately from the FeeVault. Vesting is read and claimed in the
   vesting center, for both the graduation escrow and separate team locks
   funded from a wallet balance.

## Development beyond the MVP (v0.2.0)

- **Covenant Score** (`src/score.ts`): a transparent, reproducible reading
  of Config facts only, weights disclosed in the UI (LP permanent lock 40,
  LP vesting 20, team escrow 20, fee restraint 20), plus explicit risk
  flags for high unlocked LP, low lock, missing team escrow, and heavy
  fees. It is never presented as a safety claim. Unit tests in
  `scripts/test-score.mjs` (`npm test`) pin the ACURVE proof covenant at
  55/100 (its demo vesting runs about 10 hours, and vesting points scale
  with duration since v0.12.0) and a no-covenant config at 0. Without any
  permanent LP lock the score is capped at 54, below Solid.
- **Discovery search and sort**: name, symbol, token, curve, creator, or
  Config search, sorted by newest, graduation progress, or Covenant Score.
- **Shareable covenant card**: one click copies a plain-text summary of
  the promise, score, and flags for posting anywhere.
- Open Graph and Twitter card metadata for link previews.

## Development beyond the MVP (v0.3.0)

The covenant becomes a public, checkable record instead of a screen only
the buyer who was there can see. Judges and buyers try it directly on
GIWA Sepolia testnet, there is no demo mode.

- **Public Covenant page per token**: a stable hash-query URL carrying
  token and curve that opens without a wallet and shows token, curve,
  Config, creator, partner, Covenant Score, risk flags, graduation
  status, pool and explorer links, with a copy-link button. Every number
  is read from chain, signed out or not.
- **Promise status engine**: each covenant promise carries a status read
  from chain state only: promised, waiting for graduation, active,
  fulfilled, unlocked on schedule, or not supported by the SDK. Covered
  promises: immutable fee recipients, LP lock, LP vesting, team escrow,
  fee claims, and pool swapping. The last one honestly reads not
  supported by the SDK, see the limits below.
- **Unlock board**: from the locks actually read plus Config facts:
  total, claimed, claimable, cliff, next unlock, end, and percent of
  supply locked. The schedule is computed by a pure, unit-tested
  function. Holder concentration is not claimed, there is no holder data
  behind it.
- **Unlock notifications without a backend**: download an ICS calendar
  file for the next unlock, or copy a plain-text reminder. The ICS
  carries time, token, amount and the Covenant page link. No account, no
  server.
- **Creator analytics**: launches, migrated, with covenant, average
  Covenant Score and stage distribution, counted from the same discovery
  window and labelled as that window. Not volume, not active users.
- **Written security audit and swap re-probe**: the frontend surface
  (immutable Config, exact approvals, recipient addresses, token
  metadata XSS, external links, private keys, SDK unsupported paths) is
  audited in writing with severities and statuses, and the
  post-graduation swap was re-probed against SDK 0.4.2 on 11 Dec 2026.
  Pool state reads fine at block 43609260, the quote still fails with the
  unsupported concentrated factory message, so pool swapping stays
  read-only and unimplemented rather than routed around the SDK.
- **Judge guide and community kit**: a 3-minute testnet walkthrough with
  an evidence table and honest limits, plus ready-to-post drafts whose
  claims match the proof. Nothing is posted or submitted without final
  approval.

## Honest limits

- Testnet only. No real funds.
- Post-graduation pool state is readable in the app, but swapping in the
  graduated pool is not offered. SDK 0.4.2 refuses the auto-route
  concentrated factory `0x9eBD78f3839996014238728b4c9C2f2A4e6759Cb` as
  unsupported on chain 91342, verified against our own graduated pool.
  Aftercurve stops honestly at graduation rather than routing around its
  own SDK. When Ammora publishes a reviewed catalog entry for that factory,
  the pool room opens.
- Compounding fee is fixed at 0 in concentrated graduation. The SDK
  validator rejects any other value, so no compounding loop is promised.
  Treasury compounding today means claiming partner fees to the treasury.
- The covenant binds what contracts can bind: Config, LP lock and vesting,
  team escrow, fee recipients. It cannot promise a price or a creator who
  stays active. Badges show on-chain facts, not a trust score.
- Demo vesting schedules run in minutes so they can be witnessed. A mainnet
  creator would choose days to months in the same fields, and buyers would
  see exactly that.
- Small curves fill fast. Our proof token was filled to 99 percent of its
  threshold by third parties before our own proof buy landed, so the proof
  closed the curve with the final buy instead. That is recorded in
  `scripts/proof.json`, not hidden.
- The public GIWA RPC is rate limited and sometimes lags. Reads are
  chunked, retried with delay, and only successful results are cached. The
  Ammora Data API timed out in our probes and is not used.

## Contracts (GIWA Sepolia, auto-route V4 generation)

| Component | Address |
| --- | --- |
| LaunchFactory V4 | `0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA` |
| ConfigRegistry | `0x6d043014972b87406C4757a5f2d655A24e0b0aF9` |
| FeePolicy | `0x17B44C14F640fD429740FA3220f47a567c62725C` |
| FeeVault | `0x414Be4a093fDFd7292dCa95C4D6fdD3905Ee6800` |
| Graduation adapter | `0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263` |
| Concentrated factory (graduated pools) | `0x9eBD78f3839996014238728b4c9C2f2A4e6759Cb` |
| Concentrated position manager | `0x089163706d9956d7baeCeDF4eAb4aD6CcE7Ca2D6` |
| TokenLock factory | `0x191E814b1f4a6A66377775477671E7890c9Da799` |
| WETH | `0x4200000000000000000000000000000000000006` |

Config 6 in the registry is quarantined by the official guide and is never
used. Covenant Configs are authored through `buildPortableAmmoraV4Config`
plus `planAmmoraLaunchVesting`, because locked base vesting only reconciles
when the migration base threshold is derived with the destination liquidity.

## Verified end-to-end run (11 Dec 2026, burner wallets, testnet)

Full machine-readable proof: [`scripts/proof.json`](scripts/proof.json).
Explorer: https://sepolia-explorer.giwa.io

- Covenant preview: graduation threshold 0.02 WETH, migration base reserve
  1,250,000 tokens, team vesting escrow 1,000,000 tokens (5 percent of
  20,000,000 supply), LP 60 percent permanent lock, 35 percent vesting,
  5 percent unlocked to treasury.
- Launch ACURVE token `0xdFD5CD0ED1C30FD81768863de2dDeB1CccD63AEc`, curve
  `0x7dDDFD949Bf97DE4f06d92ac363e99b1Fe188e35`, Config 186,
  tx `0xcc6be9e3b55ebdf2135258695c3e4c4e4d0f00cc13611ea80e7bc7a3dc0db929`
- Third parties filled the curve to 0.0198 of 0.02 WETH before the proof
  buy. Final buy classified `graduation-boundary`: consumed
  202020202020204 raw WETH, refundable 24797979797979796 raw,
  tx `0x2174ab8b142d18a03ca94e8dbe05dade94d7623a5257bcc4082242369f49f5a2`
- Migration executed the covenant, canonical pool
  `0x88F80A61F0663d89E776ef565Ea3709695f57352`, reserves 1,247,500 ACURVE
  and 0.00499 WETH, pool fee 100 bps,
  tx `0xc7f57c6e9281b5a974b3c27ad90f0c729a9946dfd653dea0bbe7ca631209abb1`
- ARL quote on that pool fails in SDK 0.4.2 with the unsupported factory
  message above. Recorded in proof as `arlQuoteVerifiedError`.
- Team vesting escrow `0x4f61B4c08caf37B69B11db9522Afca632823f09d`,
  1,000,000 tokens. Cliff claim of 100,000 tokens by the creator,
  tx `0x211a823600ebbeb4adc05ae9a3e38e01b213d5692c25998c40e8accb3b6c6fb0`
- Creator fee claim 180808080808081 raw WETH,
  tx `0x6c0e3f6136b1d170ee09b3a3e79c22a525ebd7adcf0b3a066ac2b06033b94b79`
- Treasury partner fee claim 80808080808082 raw WETH,
  tx `0x88f7e37bac9f756e862d3549733142d1e543e2e3e43c2b932dd60835d0e50850`
- Separate team lock `0x42819B81fcc64189ED00F3E0509c9F9cc3Ddd7b9`, 1,000
  tokens funded by the creator, cliff claim of 100 tokens by the treasury,
  tx `0x71c8f5276d928b76241270f73f07d7ef7b7b6be66a93741c028d4bb7501ca334`

## Run it

```bash
npm ci          # exact locked dependencies, Node 24
npm test        # unit tests, no network, no wallet
npm run dev     # local development
npm run build   # typecheck plus production build into dist/
```

Node 24, React, Vite, TypeScript, `viem`, and `@ammora-protocol/sdk` pinned
to exactly `0.4.2`. No backend, no keys in the frontend: the visitor wallet
signs everything.

Reproduce the proof with your own burner wallets (keys are generated into a
mode-600 file outside the repo and never printed):

```bash
node scripts/e2e.mjs init   # prints burner addresses to fund with testnet ETH
node scripts/e2e.mjs run    # covenant launch, final buy, migrate, vesting, fees
```

## Architecture

- `src/chain.ts`: chain, deployment addresses from the SDK catalog, public
  client with RPC discipline, wallet connect, simulate-then-send.
- `src/covenant.ts`: covenant input, presets, portable Config builder and
  covenant facts read back from an on-chain Config.
- `src/App.tsx`: discovery with covenant badges, studio, token room,
  graduation cockpit, vesting center, fee center, portfolio and receipts,
  plus the v0.3.0 public Covenant page, promise status engine, unlock
  board, ICS unlock download and window-labelled creator analytics.
- `scripts/e2e.mjs`: the burner-wallet end-to-end proof above.

## v0.4.0 interface

The app is split into five views instead of one stacked page: Discover
(search, featured covenant, filters including Watching, side-by-side
covenant comparison of up to two tokens), Create (three-step wizard:
Token, Covenant, Review and launch), Token (covenant page, promise
status, creator track record in the discovery window, curve trading,
graduation cockpit), Unlocks (vesting center and unlock board), and
Portfolio (fee center, balances, receipts). Dark mode follows the
operating system by default, can be toggled in the header, and the
choice is stored locally. Comparison and creator track record are built
only from Config facts and launches already read from chain; neither is
a safety claim.

## v0.5.0 visual identity

The sealed curve: an animated hero curve rises from launch and settles
into the amber seal point of the promise at graduation. The same motif
carries the Covenant Score ring with count-up, graduation and unlock
progress bars, the three-step timeline, wizard progress, skeleton
loading, illustrated empty states, page transitions, and button and
theme microinteractions. Pure CSS and inline SVG, no animation library.
All motion respects prefers-reduced-motion, and every decoration reads
in light and dark mode.

## v0.7.0 styling system

A full website styling inventory (56 categories, from typography and
tokens to carousel, scroll, page transitions, modal, toast, tooltip,
favicon and OG, 404, print, and reduced motion) was researched first,
then the relevant layer applied: a manual featured-covenant carousel
with buttons, dots, keyboard arrows and touch swipe and no autoplay,
themed scrollbar with scroll progress, reveal on scroll, back to top,
direction-aware View Transitions between the five views with Discover
scroll restore, score modal, toast feedback, tooltips, FAQ accordion,
LP sliders in the covenant studio, breadcrumb, skip link, search clear
and slash shortcut, richer footer, favicon, web manifest, OG image,
styled 404, and print styles. Pure CSS and inline SVG, no animation
library. All motion respects prefers-reduced-motion.

## v0.8.0 progressive disclosure and code splitting

The Token page opens as a summary: Covenant Score ring, grade, lock
shares, one-line promise statuses, and copy actions at the top, with the
trade controls kept visible as the primary action. Covenant detail, the
promise evidence table, and the graduation cockpit open in accordion
sections (52px touch targets, open by default on wide screens). When a
single covenant qualifies as featured, the carousel says so and explains
that controls appear with a second qualifying covenant instead of hiding
them silently. Labels moved from 12px to 13px or larger and every footer
link has a 44px touch target. JavaScript is split: the entry chunk plus
React total about 304 kB (was a single 997 kB bundle), while viem, the
Ammora SDK, and the covenant builder load lazily on first chain use or
when the Create studio opens. Deployment constants in the entry chunk are
verified against the SDK catalog by scripts/test-constants.mjs, which
also checks the pure unit formatters against viem. A supply-chain audit
(Trail of Bits supply-chain-risk-auditor) found no known advisory in the
9 direct or 125 transitive locked packages.

## v0.11.0 plain language and honesty fixes

Round 3 audit fixes, Prisma Malam look unchanged. The hero now says
token launchpad in plain words with a visible testnet, no real money
label, Create a token and See a graduated example actions, and an
example chart titled Example: how graduation works. Scores carry
their meaning where they appear: out of 100, higher means more is
locked, not a safety guarantee. Statuses read Selling on launch
curve, Ready to open pool, and Pool open. Discover rows that have
not been read yet say so instead of claiming no covenant facts, and
unread symbols are labelled instead of showing a raw address. The
token curve uses real progress and the token's own allocation split,
derived state is cleared when the token changes, and fee claims are
blocked when the vault on screen belongs to another token. Numbers
are human formatted everywhere with raw units in exact-number
details. Create validates per step with messages under fields,
presets show locked and free percents, step 3 shows the summary
before the verdict, trade preview clears when inputs change, dead
Connect buttons now connect, Unlocks reads the saved lock
automatically with reserved board height, and wallet account or
chain changes clear balances and quotes.

## v0.12.0 score honesty, operator folding, developer pass

Feature audit fixes. The Covenant Score can no longer be gamed: vesting
points scale with duration on a log scale (1 hour earns a quarter, 90
days earns full), short vesting is flagged, and without any permanent LP
lock the score is capped at 54, below the Solid grade. ACURVE reads
55/100 under the honest formula because its demo vesting is about 10
hours. The single featured launch is one card, not a carousel with dead
arrows, and creator analytics left Discover. Operator actions (pool
housekeeping, fee delegate, separate team lock, reusing an existing
Config) live in folded Advanced sections, and reusing a Config requires
reading its rules preview before launch unlocks. Watchlist cards show a
status-changed badge, receipts list only confirmed transactions with
explorer links, and the token page shows the full token address with a
copy button and a plain impersonation warning: names can be copied,
addresses cannot. Theme toggle is icon only. Allocation band segment
widths are exactly their percentages, with a legend and patterns.
Chain reads enrich all 24 launches with immutable-fact caching.

Developer notes: pure logic lives in small modules (`score.ts`,
`status.ts`, `unlock.ts`, `compare.ts`, `link.ts`, `address.ts`,
`covenantFacts.ts`) each covered by `npm test` without network. Chain
and SDK code is isolated in `chain.ts` and the lazy `heavy.ts` chunk.
RPC reads batch, retry with delay, and only cache successes. CI runs
`npm ci`, `npm test`, and `npm run build` on every push. Deploy is the
`dist/` build pushed to the `gh-pages` branch.

## v0.13.0 journey chart, perfect-circle icon, faster honest reads

The covenant chart was redesigned from scratch as one road: three
labelled zones (selling, almost there, pool opens), milestone dots with
direct labels (launch, halfway, almost there, pool opens, each with
progress and price multiple), the travelled part of the road drawn
thicker, a big readout number, and a "Chart numbers as text" table as
the text alternative. The theme toggle icon is now true circles only:
sun centre r=5 with eight equal rays, moon from two circles subtracted
by mask, 44px target, no text. Discover reads log windows in parallel,
reads each shared Config once, retries each job once with backoff, and
enriches six launches at a time; `scripts/measure-discover.mjs`
measures full reads against the public RPC. Chart, allocation band,
score ring, and progress moved to `src/chart.tsx`, theme icon to
`src/icons.tsx`, so `App.tsx` shrinks and each piece is reviewable
alone. Swap in the opened pool remains not offered: SDK 0.4.2 refuses
the concentrated auto-route, the UI states that and links the pool on
the explorer.

## v0.14.0 Lucide theme icon, donut and milestone rail, RPC failover

The theme toggle now uses vendored Lucide sun and moon path data
(ISC and MIT, see THIRD_PARTY_NOTICES.md) at exactly 24x24 px. The
real cause of the not-round look was the button itself: the Prisma
button rule set min-height 48px, so the toggle rendered 44x48, an
oval. It now measures 44x44 at every width, and the sun circle
measures 8x8 px. The "Chart numbers as text" table and the allocation
bar are replaced: milestones are stops on one rail with a now pin,
and the split is a donut with exact arc lengths plus one card per
share with its number big. Screen readers get one sentence per
figure. Reads fail over between the two official GIWA RPC endpoints
(primary and Flashblocks) and enrich two launches at a time, visible
cards first: measured 7 of 24 fully read in 9,8 s, versus 0 of 24 at
concurrency 6. Immutable facts stay cached in localStorage and are
saved after each stage. Helpers moved to `src/ui-util.ts`.

## v0.14.1 milestone labels, Dependabot

Milestone rail labels shortened (near, pool open) so they never
collide at 390 px. Dependabot watches npm and GitHub Actions weekly.
Current live version: v0.14.1. ACURVE proof covenant scores 55/100
under the honest formula. Not yet posted or submitted, waiting for
final approval.

## v0.15.0 strong proof covenant, SEALED Config 189

The first proof token ACURVE scored 55/100 because its demo vesting ran
about 10 hours. Instead of accepting that, a second proof token was
launched with a genuinely strong covenant, designed before launch and
read back from chain: LP 50 percent permanently locked, 50 percent
vesting over 390 days, 0 percent free, team escrow 10 percent of supply
with a 90 day cliff then 12 monthly periods (450 days total), creator
fee share 50 percent, trading fee 1 percent, migration fee 1 percent.
Covenant Score 80/100, Strong covenant, no flags, pinned in
`scripts/test-score.mjs`. Machine-readable proof:
[`scripts/proof-strong.json`](scripts/proof-strong.json), script
`scripts/proof-strong.mjs`.

- Launch SEALED token `0xD575Cb3Eb02764011f1E969e6Da99F3530b5E265`,
  curve `0x710f4280B32a48dEE1B4c027d882B9793F49fD04`, Config 189,
  tx `0x90cb142047a9de526062d7e18c6c166713d756c85e83d17638902b2af98729e1`
- Third parties filled the curve to 0.0198 of 0.02 WETH. Final buy
  closed it at reserve 0.02 WETH, status ready to migrate,
  tx `0x2866f85c469475765883b9f1a9a44b849d212ab95f3cdbb89469edef51f5b743`
- Migration executed the covenant, canonical pool
  `0x3fbA2E987A9c0A4CAfE97f99d2F2F500B0A0bdd4`, reserves 1,247,500
  SEALED and 0.00499 WETH, status migrated,
  tx `0x6ed48b5846fb0e18c2136ae54ee207af103fc0b532bac093f75eac0922551745`
- Team vesting escrow `0x66462927dBB91f306C15a0BA8eBb2695D1fE0788`,
  2,000,000 tokens. First unlock 200,000 tokens after the 90 day cliff,
  so no vesting claim is possible yet, by design.
- Creator and treasury fees claimed separately before migration, and
  the creator migration fee claimed after. Tx hashes in the proof file.

Current live version: v0.15.0, featured launch SEALED Config 189,
score 80/100. Not yet posted or submitted, waiting for final approval.
