# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/cqxfighting/song-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/cqxfighting/song-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A dashboard that answers one question about a DefiLlama snapshot: **of the protocols that record no token
yet, which one is worth the most, and what would a reader do about it today?**

Built for [make.fun's "Build the best token launch radar" bounty](https://make.fun/bounty/token-radar-01).
Node 22+, standard library only, no network at any point. Ranked against the other entries on the
[bounty's leaderboard](https://make.fun/bounty/token-radar-01/leaderboard).

```
node main.ts --input ../input/snapshot.json     # MAKEFUN_OUTPUT_DIR=out for a local run
```

## What it does

1. Reads the sealed snapshot (`as_of`, `floor_usd`, `protocols`, `watchlist`).
2. Keeps the protocols whose record carries no token, no CoinGecko id and no ticker — a claim about the
   record, never about the world — and drops the wrappers, staked receipts, bridged products, versioned
   pools and exchange lines, so nothing on the board is somebody else's asset in a new wrapper.
3. Scores each one and ranks them; the watchlist's 40 slugs are the floor and 138 more come from under it.
4. Writes `board.json` (ranked rows, the model, the calibration, the stats), `data.js` (the page's only
   data source), copies `dashboard/` and `screenshots/`, then writes `dossier.json` with the vendored
   `vendor/makefun-board.ts`.

## The model

Every term is a column of the snapshot. No protocol name appears anywhere in `lib/model.ts`.

```
multiple  = median(market cap / TVL) of the trading protocols in the same TVL band,
            measured from this file, interpolated in log space between band centres
base      = tvl_usd × multiple
momentum  = 1 + growth_weight × tanh(clamp(change_7d, −60, 150) / growth_scale)
patience  = patience_floor + (1 − patience_floor) × min(age_days, patience_horizon) / patience_horizon
breadth   = 1 + breadth_step × min(chains − 1, breadth_cap)
trust     = product of the record's own gaps (no 7d change, no listing date, no chain)
implied   = round(base × momentum × patience × breadth × trust × pre_token_premium)
```

The multiple is **measured, not assumed**: the same snapshot's protocols whose token already trades are the
calibration set. Wrappers and exchange lines are left out of it, because their TVL is another token's supply
and their ratio measures the wrapper; a ratio past `multiple_outlier_cap` is dropped as dust TVL; a band with
fewer than `min_band_samples` records borrows the pooled median. On this snapshot that is 100 records and a
pooled median of 0.171x, band by band from 0.567x at $5–25M down to 0.018x past $1.6B.

Patience is the bounty's own subject: a protocol that has run for years without selling a supply is the
rarer find, so the multiplier rises with age and flattens at `patience_horizon` days. Momentum is damped with
`tanh`, so a +300% week is worth about twice a +60% one instead of five times.

The protocol whose token already trades are never ranked: they are shown beside the board at the market's own
numbers, band by band, so a reader can check what the model assumes against what the market pays.

## The page

`dashboard/index.html`, `app.css`, `app.js` — no framework, no web font, no image, no network address
anywhere in a file.

- Sortable on seven columns, filterable by wait window (fresh / building / overdue), category, chain, size,
  and the watchlist; search over name, category and chain; `/` focuses the search, `Esc` closes the detail view.
- A detail drawer per protocol: the arithmetic term by term, then the six-step plan with its cost and time,
  then the totals — capital, gas, hold, effort, and the yield forgone at 6%.
- A model panel with the measured bands and a **what-if** control that re-runs the same arithmetic in the
  browser, so a reader can see how much the ranking depends on each constant instead of taking it on trust.
- A "trading already" view with the calibration set the model measures itself against.

## The plan

Six steps per protocol, every number derived from the record: the chain's gas from the chain's name, the
ticket from the protocol's TVL, the hold from its age, the action from its category. Each step carries a cost
and a time; the last says what would make a reader stop.

## Files

| Path | What it is |
| --- | --- |
| `main.ts` | the entry point: read, score, write, copy, dossier |
| `lib/model.ts` | the calibration, the score, the plan, the board, the gate's own pre-check |
| `dashboard/` | `index.html`, `app.css`, `app.js` |
| `screenshots/` | four views: the board, a detail, a filtered board, the model panel |
| `vendor/makefun-board.ts` | make.fun's dossier library, byte for byte as shipped |
| `LICENSE` | MIT |

The implied value is this entry's own claim about a token that does not exist. It is not a prediction that
one will be issued and not advice.
