# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wen-xin132/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wen-xin132/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol in the sealed DefiLlama snapshot by an implied token value, and shows how to farm each one. The value is priced off the snapshot's own comparables: for each category, the median market-cap-to-TVL ratio of its live-token protocols is what the market already pays for a dollar of TVL in that kind of protocol, adjusted by the protocol's seven-day growth, how long it has run with no token, and how many chains it runs on. The board covers all 40 watchlist protocols plus every other rankable pre-token protocol in the snapshot (198 rows), each with a six-step farm plan that states its cost and time. The dashboard is a static, offline page with a sortable and filterable board, a per-protocol detail view, a comparables table, and a model sandbox that re-prices the board live.

## Dashboard

The dashboard is a static, offline page: `data.js` carries the whole dataset, and `app.js` renders the board, the detail drawer, the comparables table and the model sandbox with no network. It also has a **Strongest seven-day rises** panel (the five pre-token rows whose TVL rose fastest in seven days; select one for its model and farm plan) and an **Export CSV** button that downloads the rows on screen right now — rank, slug, name, category, chains, TVL, seven-day change, age, implied value and category ratio — as `token-radar-board.csv`. The export always carries the submitted board's numbers, never the sandbox's re-priced ones.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

Node 22 or later, standard library only, no network. The program reads the snapshot, writes `out/board.json`, `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json`. In the grader the snapshot is mounted at `/input/snapshot.json` and the output goes to `/output`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
