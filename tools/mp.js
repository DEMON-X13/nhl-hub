/* MoneyPuck's team game stats for Model X (nhl v43, 31 December 2026: the owner's "set up a new model named Model X, that takes
   into account Goaltending Impact (Save % & Goals Saved Above Expected), Goal Differential (Especially Even-Strength), Expected Goals
   Share ... Net Special Teams ... Shot-Attempt / Possession Share"). ESPN's box scores have no shot locations, so expected goals and
   goals saved above expected come from MoneyPuck (moneypuck.com, free, its own xG model on every unblocked shot: location, rebounds,
   rush chances), one gzipped file of every club's every game by situation (about 32 MB over the wire), updated once a day.

   data/mp.json is the job's (generated, never by hand) and append-only: a game stored is never rewritten, so a later change to
   MoneyPuck's xG model never moves the history Model X was fitted on. One row a club a game:
     [mpId, date, team, opp, xgF, xgA, xgp5, cf5, gf5, ga5, xgaRaw, ga, sogA, ppx, pkx]
   (all situations unless said: xgF and xgA score-, venue- and flurry-adjusted; xgp5 and cf5 the 5-on-5 expected goals and shot
   attempts shares; gf5 and ga5 5-on-5 goals; xgaRaw the plain expected goals against, ga the goals against and sogA the shots on goal
   against, for goals saved above expected and save percentage; ppx and pkx expected goals for less against on the power play (5 on
   4) and the penalty kill (4 on 5)). A failed read keeps the file as it is and exits 0: Model X then stands on what it has. */
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline'), { Readable } = require('stream');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.NHL_DATA || path.join(ROOT, 'data');
const OUT = path.join(DATA, 'mp.json');
const URL = 'https://moneypuck.com/moneypuck/playerData/careers/gameByGame/all_teams.csv';
const FIRST = 2021;                                      // MoneyPuck's 2021 is 2021-22, where the box scores begin
const MAP = { LAK: 'LA', NJD: 'NJ', SJS: 'SJ', TBL: 'TB', UTA: 'UTAH', ARI: 'UTAH' };
const COLS = ['mpId', 'date', 'team', 'opp', 'xgF', 'xgA', 'xgp5', 'cf5', 'gf5', 'ga5', 'xgaRaw', 'ga', 'sogA', 'ppx', 'pkx'];
const r3 = v => Math.round(v * 1000) / 1000;

function readOld() {
  if (!fs.existsSync(OUT)) return { cols: COLS, rows: [] };
  const o = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  if (JSON.stringify(o.cols) !== JSON.stringify(COLS)) throw new Error('data/mp.json is not in this shape');
  return o;
}

async function main() {
  const log = m => console.log(new Date().toISOString().slice(11, 19), m);
  const old = readOld(), have = new Set(old.rows.map(r => r[0] + '|' + r[2]));
  let res;
  try { res = await fetch(URL, { headers: { 'accept-encoding': 'gzip' } }); if (!res.ok) throw new Error('HTTP ' + res.status); }
  catch (e) { log(`MoneyPuck unread (${e.message}): data/mp.json kept as it is (${old.rows.length} rows)`); return; }
  const games = {};                                      // mpId|team -> { situation: cells }
  let ix = null;
  const rl = readline.createInterface({ input: Readable.fromWeb(res.body), crlfDelay: Infinity });
  for await (const line of rl) {
    const c = line.split(',');
    if (!ix) { ix = Object.fromEntries(c.map((k, i) => [k, i])); continue; }
    if (c.length < 20 || +c[ix.season] < FIRST || c[ix.position] !== 'Team Level') continue;
    const k = c[ix.gameId] + '|' + (MAP[c[ix.playerTeam]] || c[ix.playerTeam]);
    if (have.has(k)) continue;
    (games[k] || (games[k] = {}))[c[ix.situation]] = c;
  }
  if (!ix || !('xGoalsPercentage' in ix)) { log('MoneyPuck answered in a shape this cannot read: data/mp.json kept as it is'); return; }
  const n = (r, k) => r ? +r[ix[k]] || 0 : 0;
  const add = [];
  for (const [k, s] of Object.entries(games)) {
    const A = s.all, F = s['5on5'], PP = s['5on4'], PK = s['4on5'];
    if (!A || !(n(A, 'iceTime') > 3000)) continue;       // a game still being played, or one MoneyPuck has not finished
    const d = A[ix.gameDate];
    add.push([A[ix.gameId], `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, k.split('|')[1], MAP[A[ix.opposingTeam]] || A[ix.opposingTeam],
      r3(n(A, 'flurryScoreVenueAdjustedxGoalsFor')), r3(n(A, 'flurryScoreVenueAdjustedxGoalsAgainst')),
      F ? r3(n(F, 'xGoalsPercentage')) : null, F ? r3(n(F, 'corsiPercentage')) : null, n(F, 'goalsFor'), n(F, 'goalsAgainst'),
      r3(n(A, 'xGoalsAgainst')), n(A, 'goalsAgainst'), n(A, 'shotsOnGoalAgainst'),
      r3(n(PP, 'xGoalsFor') - n(PP, 'xGoalsAgainst')), r3(n(PK, 'xGoalsFor') - n(PK, 'xGoalsAgainst'))]);
  }
  const rows = old.rows.concat(add).sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
  const through = rows.length ? rows[rows.length - 1][1] : null;
  fs.writeFileSync(OUT, '{"how":"MoneyPuck team game stats for Model X, written by tools/mp.js only, append-only (one row a club a game)","source":"moneypuck.com","through":' + JSON.stringify(through) + ',"cols":' + JSON.stringify(COLS) + ',"rows":[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]}\n');
  log(`MoneyPuck: ${add.length} new club-games, ${rows.length} in all, through ${through}`);
}

module.exports = { COLS, MAP };
if (require.main === module) main().catch(e => { console.log(`MoneyPuck step failed (${e.message}): data/mp.json kept as it is`); });
