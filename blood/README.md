# The job's number tools in Blood

The scheduled job's player model and the props model's numbers in Blood 0.0.28 (CLAUDE.md, "Blood"). The job builds
one binary, `nhl`, and `tools/blood.js` runs it in place of the JavaScript, which stays the fallback and the check:

| Tool | Blood | What stays JavaScript | Checked against the JavaScript | Time (JS → Blood) |
|---|---|---|---|---|
| `tools/players.js` (daily run) | `nhl players` | the refit (`players.js fit`) | `data/players.json` byte for byte on 30 Dec 2026's data (1,231,562 bytes) | 2.5 s → 0.7 to 1.1 s |
| `tools/props.js` (daily run) | `nhl props`, run by `tools/props.js` | ESPN's two reads (closing props, DraftKings' player lines): Blood's standard library has no HTTPS client; the refit and `--backfill` | `data/props.json` and `data/props_ledger.json` byte for byte on four days: 30 Dec 2026, 12 Nov 23:30Z (a call frozen at puck drop), 13 Nov 07:46Z before the verdict (14 calls made) and the run that graded five games and reached the verdict, whose ledger is also byte for byte the one the site published that morning (commit 8d9663a) | 1.6 to 1.9 s → 1.0 to 1.3 s |
| `tools/models.js fit` (by hand, never the job): Model X's search | `nhl mxsearch`, run by `tools/models.js fit` | the replay that makes its input, the fit on the setting chosen | the search's answer byte for byte, all 245 settings' log losses to the last digit, on 31 Dec 2026's data | 6.0 s → 3.0 s |

The same-game table's measuring step (`tools/corr.js`, not in the scheduled job) is in `pilot/blood-corr/`.

In the job these are about 4 seconds of a 21-minute run: the rest is the page's tests in jsdom (simulate.js and smoke.js),
which have to stay JavaScript.

Run: install Blood 0.0.28 (`sh install.sh --version 0.0.28`), then in this folder `blood build -o nhl`, and
`NHL_DATA=<copy of data> NHL_STATE=<copy of state.json> NHL_TODAY=<date> ./nhl players` or
`NHL_DATA=... NHL_STATE=... NHL_BLOOD=$PWD/nhl NHL_BLOOD_CHECK=1 node ../tools/props.js` (the check mode compares with the JavaScript). Never point either at the real `data/`
while comparing: they write where they read.

What the port had to copy from JavaScript to come out byte for byte: Number#toFixed and JSON.stringify's number and string
forms, Math.round, the integer-key order of objects, stable sorts with each comparator's ties, every sum in its order, and
the bootstrap's 32-bit generator.
