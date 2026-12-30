# Blood pilot: the same-game table's measuring step

A trial of Blood (anomalyco/blood, pre-alpha, v0.0.28) on one piece of nhl-hub's number work, on a side branch. Nothing here
is read by the job, the page or the gates; `tools/corr.js` is unchanged and still the source of `data/corr.json`.

**What was ported.** `measure()` in `tools/corr.js` (its `contrib()`, the tetrachoric series, `solveSeries`, `solveSelf` and
the cluster-robust standard errors) and the parts of `tools/sgp.js` it calls (`Phi`, `phi`, `invNorm`, Genz's `bvnu`), in
`main.blood`, in the same arithmetic order. Building the legs (players.js's replay, props.js's walk) stays in JavaScript: the
harness builds them as `corr.js --check` does (the finished seasons in a scratch folder) and writes them out exactly (every
chance as its 64-bit pattern).

**Result (30 December 2026, 4-core container, Node 22.24).** On 5,592 games (2022-23 to 2025-26), all 242 entries the
JavaScript measures (raw rho, standard error, shrunk rho, pairs, games, bound) came out identical, 1,452 fields, 0 differing;
the table they make is `data/corr.json` exactly. Time for the measuring step: JavaScript 18.6 and 19.5 s, Blood 5.4, 5.4 and
6.9 s (about 3.5x). The whole `--check` takes about 26 s in JavaScript, of which 6 s is the leg building that stays in it.

**Caveats.** The port keeps the sums in flat arrays where the JavaScript uses Maps and objects, so part of the gain may be
layout a JavaScript rewrite could also get. `corr.js` is not a step of the scheduled job (it runs by hand after a refit), so
this does not shorten the job's ~22 minutes, which are mostly `simulate.js` and `smoke.js` driving the page in jsdom.

**Run it.**

```
(cd tools && npm ci)
mkdir -p /tmp/pilot && node pilot/blood-corr/harness.js "$PWD" /tmp/pilot      # JS timings; writes legs.json, js_entries.json
node pilot/blood-corr/totext.js /tmp/pilot/legs.json /tmp/pilot/legs.txt
(cd pilot/blood-corr && blood build -o /tmp/pilot/corrpilot)                   # needs Blood 0.0.28 and Clang 16+
/tmp/pilot/corrpilot /tmp/pilot/legs.txt > /tmp/pilot/blood_entries.txt
node pilot/blood-corr/compare.js /tmp/pilot/js_entries.json /tmp/pilot/blood_entries.txt
```
