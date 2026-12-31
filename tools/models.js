/* The site's game model (nhl v38, 31 December 2026: the owner's "replace any current models we have ... need to overhaul current
   systems bc underperforming", after a study of new hockey variables against the closing line). It replaced the Joker, the ELO
   Model and Alpha (nhl v20 to v37) and is the site's own straight-up call: update.js makes its chance the call's `pHome`, so the
   pick, the moneyline's edge and side, the Games tab, the record and the Pick'em all stand on it. The puck line and the total stay
   on the goals layer (tools/elo.js, the player model's margin), where nothing tested beat the line.

   THE MODEL. A logistic regression on the market and six numbers the market under-weights, each known before the puck drop:
     logit P(home wins) = w0 + w1 x the market's log-odds (DraftKings' moneyline with its margin out; the team Elo's chance on a
       game with no line) + w2 x net shots on goal + w3 x net shot attempts + w4 x the PDO gap + w5 x the gap in games played in
       the last seven days + w6 x the gap in third games in four nights + w7 x a homecoming (the home club's first game home after
       a road trip of three or more).
   Net shots: each club's moving average (weight `a` on the newest game) of its shots on goal for less against, the home club's
   less the away club's. Shot attempts: shots on goal plus the shots the other side blocked (a box score's stand-in for Corsi), for
   less against, the same way. PDO: the moving average of a club's shooting percentage plus its save percentage (luck, which turns:
   its weight comes out negative). Between seasons a club's averages keep `carry` of their distance from the league's. On the
   study's walk-forward (2023-24 to 2026-27, each season by weights fitted on the seasons before it), the six together beat the
   recalibrated closing line by about 0.002 in log loss in every season; the variables were chosen on those same seasons.

   Fitted once, on the finished seasons only (2022-23 to the last; 2021-22 warms the averages): `node tools/models.js fit` writes
   data/models.json (the constants and the walk-forward table, seconds) and the job never refits. This season's finals that were
   called before the model existed are called by update.js from the replay (each on what was known before its puck drop and the
   line frozen with its call), once, and frozen from then on like any call (`xv`). */

'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const Hist = require('./hist');
const { Elo } = require('./elo');

const ROOT = path.join(__dirname, '..');
const DATA = process.env.NHL_DATA || path.join(ROOT, 'data');
const STATE_F = process.env.NHL_STATE || path.join(ROOT, 'state.json');
const OUTF = path.join(DATA, 'models.json');

const FIRST = 2023;                                   // the first season fitted on (2022-23); 2021-22 warms the averages
const P = { a: 0.12, carry: 0.3 };                    // the moving averages: the newest game's weight, and what a club keeps between seasons
const FEATS = ['mkl', 'netS', 'netA', 'pdo', 'in7', 'b3in4', 'home3'];
const LEAGUE = { shots: 30 };
/* Model X (nhl v43): the owner's stats with no market in them, on the team Elo's own chance: goals saved above expected and save
   percentage, 5-on-5 goal differential, expected goals for less against, net special teams in expected goals, and the 5-on-5 shot
   attempts share, each a club's moving average (the same `a` and `carry`) of its MoneyPuck game rows (data/mp.json, tools/mp.js) */
const MXF = ['eloL', 'x_gsax', 'x_sv', 'x_gd5', 'x_xgd', 'x_stx', 'x_cf'];
const MXL = { gsax: 0, sv: 0.9, gd5: 0, xgd: 0, stx: 0, cf: 0.5 };

const sig = z => 1 / (1 + Math.exp(-z));
const logit = p => Math.log(p / (1 - p));
const r4 = v => +v.toFixed(4);
const implied = o => o < 0 ? -o / (100 - o) : 100 / (100 + o);
const priced = v => v !== null && v !== undefined && v !== '' && isFinite(v) && +v !== 0;
/* the market's chance of the home side and its total, from a line: the moneyline with the margin taken out */
function marketOf(line) {
  if (!line || !priced(line.homeML) || !priced(line.awayML)) return { mk: null, total: line && isFinite(line.total) && line.total !== null ? +line.total : null };
  const h = implied(+line.homeML), a = implied(+line.awayML);
  return { mk: h / (h + a), total: line.total !== null && line.total !== undefined && isFinite(line.total) ? +line.total : null };
}
const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

/* ---------- the running inputs: every final replayed in date order ---------- */
const LG = { att: 60, sh: 0.1, sv: 0.9 };
class Feats {
  constructor(P, eloParams) { this.P = P; this.elo = new Elo(eloParams); this.T = {}; this.season = null; }
  newSeason(s) {
    if (this.season !== null && s !== this.season) {
      const c = this.P.carry;
      for (const t of Object.values(this.T)) {
        for (const [k, m] of [['sf', LEAGUE.shots], ['sa', LEAGUE.shots], ['af', LG.att], ['aa', LG.att], ['sh', LG.sh], ['sv', LG.sv]]) t[k] = m + (t[k] - m) * c;
        t.dates = []; t.road = 0;
        for (const k in MXL) t.mx[k] = MXL[k] + (t.mx[k] - MXL[k]) * c;
      }
    }
    if (s !== this.season) this.elo.newSeason(s);
    this.season = s;
  }
  team(id) { return this.T[id] || (this.T[id] = { sf: LEAGUE.shots, sa: LEAGUE.shots, af: LG.att, aa: LG.att, sh: LG.sh, sv: LG.sv, dates: [], road: 0, mx: Object.assign({}, MXL) }); }
  /* a game's inputs before it is played, on the line given */
  pre(g, line) {
    const pre = this.elo.predict(g), H = this.team(g.home), A = this.team(g.away);
    const inN = (t, n) => t.dates.filter(d => days(d, g.date) <= n).length;
    const { mk } = marketOf(line);
    const f = { pElo: pre.pHome, mk, mkl: mk === null ? logit(pre.pHome) : logit(mk),
      netS: (H.sf - H.sa) - (A.sf - A.sa), netA: (H.af - H.aa) - (A.af - A.aa), pdo: (H.sh + H.sv) - (A.sh + A.sv),
      in7: inN(H, 7) - inN(A, 7), b3in4: (inN(H, 3) >= 2 ? 1 : 0) - (inN(A, 3) >= 2 ? 1 : 0), home3: H.road >= 3 ? 1 : 0 };
    f.eloL = logit(pre.pHome);
    for (const k in MXL) f['x_' + k] = H.mx[k] - A.mx[k];
    return f;
  }
  /* a final: the Elo, the schedule, and from its box score the clubs' averages */
  play(g, b, mp) {
    this.elo.play(g);
    const H = this.team(g.home), A = this.team(g.away);
    H.dates.push(g.date); A.dates.push(g.date); H.road = 0; A.road++;
    /* Model X's averages, from each club's MoneyPuck row of the game (none where MoneyPuck has not got to it: the averages wait) */
    if (mp) for (const [t, id, opp] of [[H, g.home, g.away], [A, g.away, g.home]]) {
      const r = mpRow(mp, g.date, id, opp); if (!r) continue;
      const v = { gsax: r.xgaRaw - r.ga, sv: r.sogA > 5 ? 1 - r.ga / r.sogA : t.mx.sv, gd5: r.gf5 - r.ga5, xgd: r.xgF - r.xgA, stx: r.ppx + r.pkx, cf: r.cf5 === null ? t.mx.cf : r.cf5 };
      for (const k in MXL) t.mx[k] += this.P.a * (v[k] - t.mx[k]);
    }
    if (!b) return;
    const sk = t => b.skaters.filter(x => x.team === t);
    const sog = t => sk(t).reduce((s, x) => s + (x.s || 0), 0), bl = t => sk(t).reduce((s, x) => s + (x.bs || 0), 0);
    const sh = sog(g.home), sa = sog(g.away), a = this.P.a;
    if (sh > 5 && sa > 5) {
      const ah = sh + bl(g.away), aa = sa + bl(g.home);
      H.sf += a * (sh - H.sf); H.sa += a * (sa - H.sa); A.sf += a * (sa - A.sf); A.sa += a * (sh - A.sa);
      H.af += a * (ah - H.af); H.aa += a * (aa - H.aa); A.af += a * (aa - A.af); A.aa += a * (ah - A.aa);
      H.sh += a * (g.hs / sh - H.sh); H.sv += a * ((1 - g.as / sa) - H.sv); A.sh += a * (g.as / sa - A.sh); A.sv += a * ((1 - g.hs / sh) - A.sv);
    }
  }
}

/* ---------- the data ---------- */
function readBox(dataDir) {
  const box = {};
  for (const f of fs.readdirSync(dataDir).filter(f => /^box_\d+\.jsonl$/.test(f))) for (const l of fs.readFileSync(path.join(dataDir, f), 'utf8').split('\n')) { if (!l) continue; const b = JSON.parse(l); box[b.id] = b; }
  return box;
}
function readLines(dataDir) {
  const f = path.join(dataDir, 'lines.json'); if (!fs.existsSync(f)) return {};
  const L = JSON.parse(fs.readFileSync(f, 'utf8')), ix = Object.fromEntries(L.cols.map((c, i) => [c, i])), out = {};
  for (const r of L.rows) out[r[ix.id]] = { homeML: r[ix.homeML], awayML: r[ix.awayML], total: r[ix.total] };
  return out;
}
/* data/mp.json by date and club: a game's row is the club's on its date (a day either side, MoneyPuck's date being the local one)
   against the same opponent */
function readMP(dataDir) {
  const f = path.join(dataDir, 'mp.json'); if (!fs.existsSync(f)) return null;
  const o = JSON.parse(fs.readFileSync(f, 'utf8')), ix = Object.fromEntries(o.cols.map((c, i) => [c, i])), out = new Map();
  for (const r of o.rows) { const x = {}; for (const c of o.cols) x[c] = r[ix[c]]; out.set(x.date + '|' + x.team, x); }
  return out;
}
const dayOff = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
function mpRow(mp, date, team, opp) {
  for (const n of [0, -1, 1]) { const r = mp.get(dayOff(date, n) + '|' + team); if (r && r.opp === opp) return r; }
  return null;
}
/* every final in date order: the finished seasons, then this season's from the games given (each with its frozen line and player view) */
function finalsOf(dataDir, season, games) {
  const rows = Hist.rows(dataDir).map(r => Object.assign({}, r)), seen = new Set(rows.map(r => String(r.id)));
  for (const g of games || []) if (g.state === 'final' && g.hs !== null && g.hs !== undefined && !seen.has(String(g.id))) {
    rows.push({ id: g.id, season, type: g.type, date: g.date, home: g.home, away: g.away, hs: g.hs, as: g.as, periods: g.periods, neutral: g.neutral, line: g.line || null, pm: g.pm || null });
    seen.add(String(g.id));
  }
  return rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
}
/* the replay: each final's inputs before it (from FIRST - 1 on, where the box scores begin) and the running state after the last */
function replay(Pa, eloParams, finals, box, lines, mp) {
  const F = new Feats(Pa, eloParams), rows = [];
  for (const g of finals) {
    F.newSeason(g.season);
    if (g.season >= FIRST - 1) rows.push(Object.assign(F.pre(g, lines[g.id] || g.line || null), { id: g.id, season: g.season, type: g.type, win: g.hs > g.as ? 1 : 0 }));
    F.play(g, box[g.id], mp);
  }
  return { F, rows };
}

/* ---------- the model on a row of inputs ---------- */
const xP = (X, f) => sig(X.w[0] + (X.feats || FEATS).reduce((s, k, i) => s + X.w[i + 1] * f[k], 0));

/* ---------- fitting: the logistic regression by Newton's method, every weight to six places ---------- */
function solve(M) {
  const k = M.length;
  for (let c = 0; c < k; c++) {
    let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let q = c; q <= k; q++) M[r][q] -= f * M[c][q]; }
  }
  return M.map((r, i) => r[k] / r[i]);
}
function fitX(rows, feats) {
  const X = rows.map(f => [1].concat((feats || FEATS).map(k => f[k]))), y = rows.map(f => f.win), k = X[0].length;
  let w = new Array(k).fill(0);
  for (let it = 0; it < 30; it++) {
    const M = Array.from({ length: k }, () => new Array(k + 1).fill(0));
    for (let i = 0; i < X.length; i++) {
      const p = sig(X[i].reduce((s, v, j) => s + v * w[j], 0)), e = p - y[i], v = p * (1 - p);
      for (let a = 0; a < k; a++) { M[a][k] += e * X[i][a]; for (let b = 0; b < k; b++) M[a][b] += v * X[i][a] * X[i][b]; }
    }
    const d = solve(M); w = w.map((x, i) => x - d[i]);
    if (d.every(x => Math.abs(x) < 1e-12)) break;
  }
  return { w: w.map(v => +v.toFixed(6)) };
}
const logloss = (ps, ys) => { let s = 0; for (let i = 0; i < ps.length; i++) { const p = Math.min(0.999, Math.max(0.001, ps[i])); s -= ys[i] * Math.log(p) + (1 - ys[i]) * Math.log(1 - p); } return s / ps.length; };
const score = (ps, ys) => ({ n: ps.length, logloss: r4(logloss(ps, ys)), acc: r4(ps.reduce((a, p, i) => a + ((p >= 0.5) === (ys[i] === 1) ? 1 : 0), 0) / ps.length) });
const sha = o => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 12);

function fit() {
  const log = m => console.log(new Date().toISOString().slice(11, 19), m);
  const model = JSON.parse(fs.readFileSync(path.join(DATA, 'model.json'), 'utf8'));
  const S = fs.existsSync(STATE_F) ? JSON.parse(fs.readFileSync(STATE_F, 'utf8')) : null;
  const finals = finalsOf(DATA, S && S.season, S && S.games);
  const done = [...new Set(Hist.rows(DATA).map(r => r.season))].sort((a, b) => a - b), LAST = done[done.length - 1];
  const WALK = done.filter(s => s > FIRST);
  const { rows } = replay(P, model.params, finals, readBox(DATA), readLines(DATA), readMP(DATA));
  const lined = rows.filter(f => f.mk !== null);
  log(`${finals.length} finals; fitted on ${FIRST}-${LAST} (${lined.filter(f => f.season >= FIRST && f.season <= LAST).length} with a line), walked forward on ${WALK.join(', ')}`);
  /* walk-forward: each season by weights fitted on the seasons before it, against the market's own chance and the team Elo */
  const walk = {};
  for (const s of WALK) {
    const X = fitX(lined.filter(f => f.season >= FIRST && f.season < s)), te = rows.filter(f => f.season === s), wm = te.filter(f => f.mk !== null);
    const MX = Object.assign({ feats: MXF }, fitX(rows.filter(f => f.season >= FIRST && f.season < s), MXF));
    walk[s] = { x: score(te.map(f => xP(X, f)), te.map(f => f.win)), mx: score(te.map(f => xP(MX, f)), te.map(f => f.win)), market: score(wm.map(f => f.mk), wm.map(f => f.win)), teamElo: score(te.map(f => f.pElo), te.map(f => f.win)) };
    log(`walk-forward ${s}: the model ${walk[s].x.logloss}, Model X ${walk[s].mx.logloss}, the market ${walk[s].market.logloss}, team Elo ${walk[s].teamElo.logloss}`);
  }
  const x = Object.assign({ P, feats: FEATS }, fitX(lined.filter(f => f.season >= FIRST && f.season <= LAST)));
  const v = sha({ x });
  const mx = Object.assign({ P, feats: MXF }, fitX(rows.filter(f => f.season >= FIRST && f.season <= LAST), MXF)), vx = sha({ mx });
  const now = rows.filter(f => f.season > LAST), nm = now.filter(f => f.mk !== null);
  const season = now.length ? { season: now[0].season, through: S && S.published, x: score(now.map(f => xP(x, f)), now.map(f => f.win)), mx: score(now.map(f => xP(mx, f)), now.map(f => f.win)), market: nm.length ? score(nm.map(f => f.mk), nm.map(f => f.win)) : null, teamElo: score(now.map(f => f.pElo), now.map(f => f.win)) } : null;
  const out = { v, vx, fitted: { on: new Date().toISOString().slice(0, 10), seasons: [FIRST, LAST], walk: WALK, games: lined.filter(f => f.season >= FIRST && f.season <= LAST).length }, x, mx, report: { walk, season } };
  fs.writeFileSync(OUTF, JSON.stringify(out));
  log(`wrote data/models.json (${v}): ${JSON.stringify(x.w)}; Model X (${vx}): ${JSON.stringify(mx.w)}`);
}

/* ---------- the job: the model's chance on a game ---------- */
/* the call's `models`: the game model's chance, and Model X's beside it where data/models.json has it (compared on the Pick'em
   Record only: it makes no pick, edge or side of the site's) */
const callOf = (M, f) => M.mx ? { v: M.v, x: { pHome: r4(xP(M.x, f)) }, mx: { v: M.vx, pHome: r4(xP(M.mx, f)) } } : { v: M.v, x: { pHome: r4(xP(M.x, f)) } };
/* the running state after every final (this season's from `games`), for update.js: call(g, line) gives a game to come its chance,
   and past(id) a final's, on what was known before its puck drop and the line frozen with its call; null where data/models.json is
   not there */
function prepare(dataDir, season, games, eloParams) {
  const f = path.join(dataDir, 'models.json'); if (!fs.existsSync(f)) return null;
  const M = JSON.parse(fs.readFileSync(f, 'utf8'));
  const { F, rows } = replay(M.x.P, eloParams, finalsOf(dataDir, season, games), readBox(dataDir), {}, readMP(dataDir));
  F.newSeason(season);
  const byId = new Map(rows.filter(r => r.season === season).map(r => [String(r.id), r]));
  return {
    M,
    call: (g, line) => callOf(M, F.pre(g, line)),
    past: id => byId.has(String(id)) ? callOf(M, byId.get(String(id))) : null,
  };
}

module.exports = { prepare, callOf, marketOf, xP, fitX, Feats, replay, finalsOf, readBox, readLines, readMP, FEATS, MXF, FIRST, sha };
if (require.main === module) {
  if (process.argv[2] === 'fit') fit();
  else { console.log('node tools/models.js fit'); process.exit(2); }
}
