/* THE PROPS MODEL'S ADJUSTMENTS (31 December 2026): three corrections laid over the props model's means, each a
   multiplier fitted on the finished seasons against those means, and the saves model's level and spread refitted. The owner's
   ask after the props research of that day ("no trials. full send it"): the research tried them on 70% of games and scored the
   survivors once on a sealed 30% (every stat better in every season, walk-forward), the script and its numbers in the project's
   research/props folder.

   - Power play (points, goals, assists, shots): a skater's share of his ice time on the power play, recent (an average with a
     half-life of 5 games) less long run (60), the long run itself, and his share of his club's power-play time, recent less long
     run. The props model's rate is one rate an hour of all ice, so a player moved onto the first unit is under-projected.
   - Usage and the opponent (shots, blocked shots): his last 3 games' ice time over his last 8 (a role change), and how many of
     the stat the opponent allows a game to his position (forwards apart from defencemen) against the league; for shots also
     home ice and both clubs' back-to-backs.
   - The game line (shots, saves): DraftKings' closing total and moneyline split into each side's expected goals (fitted share);
     shots take it beside players.js's expected goals, a goalie's saves the opponent's, and the saves' level and sd are refitted
     (the props model said about a save too many a start). With no line, players.js's expected goals stand in for the market's.

   Each is mu * exp(w . x), fitted by Newton's method (Poisson or the stat's negative binomial; a normal for saves) on the rows of
   2023-24 to the last finished season, their means the props model's walk-forward ones (each season by the constants searched on
   the seasons before it, as props_model.json's report has them), so nothing is fitted on the season in play. `node
   tools/props_adj.js fit` writes data/props_adj.json (source), with a report of this season so far scored out of sample. The job
   (props.js, after its numbers, Blood's or this repo's JavaScript: the adjustment is JavaScript alone, so the Blood check of the
   numbers under it is untouched) applies it to every projection; the shadow ledger, decided FAIL on 13 November 2026, keeps the
   props model it registered. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const DATA = process.env.NHL_DATA || path.join(ROOT, 'data');
const ADJ_F = path.join(DATA, 'props_adj.json');
const BASE = 2.935;                                          // the props model's average game, its context base
const grp = pos => pos === 'D' ? 'D' : 'F';
const valOf = (p, k) => k === 'pts' ? (p.g || 0) + (p.a || 0) : k === 'g' || k === 'a' ? p[k] || 0 : p[k];
const imp = a => a < 0 ? -a / (-a + 100) : 100 / (a + 100);
const fin = x => x !== null && x !== undefined && x !== '' && isFinite(x);
const r3 = x => Math.round(x * 1000) / 1000;
const r6 = x => Math.round(x * 1e6) / 1e6;
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* ---------- the history: every boxed game in date order, the state before each day ---------- */
const AR = 1 - Math.pow(0.5, 1 / 5), AL = 1 - Math.pow(0.5, 1 / 60), AT = 1 - Math.pow(0.5, 1 / 25);
const ASTATS = ['g', 'a', 'pts', 's', 'bs'];
function newState() { return { pp: new Map(), toi: new Map(), team: new Map(), lg: {}, last: new Map(), season: null, sf: new Map(), lgS: [] }; }
const ew = (o, k, v, al) => { o[k] = o[k] === undefined ? v : o[k] + al * (v - o[k]); };
/* a skater's features for a game, from the state before its day */
function skFeat(St, pid, pos, team, opp, home, b2b, obb) {
  const h = St.pp.get(pid), t = St.toi.get(pid) || [], o = St.team.get(opp) || {}, gr = grp(pos);
  const f = { pp: h ? [h.rp / h.rt - h.lp / h.lt, h.lp / h.lt - 0.1, h.ru - h.lu] : [0, 0, 0] };
  const avg = n => { const a = t.slice(-n); return a.reduce((x, q) => x + q, 0) / a.length; };
  f.toi = t.length >= 4 ? Math.log(avg(3) / avg(8)) : 0;
  f.opp = {}; for (const k of ASTATS) { const b = St.lg['al' + k + gr]; f.opp[k] = b && o['al' + k + gr] !== undefined ? Math.log(o['al' + k + gr] / b) : 0; }
  f.home = home ? 0.5 : -0.5; f.b2b = b2b ? 1 : 0; f.obb = obb ? 1 : 0;
  return f;
}
/* a day's games move the state */
function step(St, day) {
  for (const g of day) {
    const made = {};
    for (const tm of [g.home, g.away]) made[tm] = g.skaters.filter(p => p.team === tm).reduce((a, p) => a + (p.pptoi || 0), 0) / 5;
    for (const p of g.skaters) {
      if (!(p.toi > 0)) continue;
      const pp = p.pptoi || 0, u = made[p.team] > 0 ? Math.min(1, pp / made[p.team]) : null;
      let h = St.pp.get(p.id);
      if (!h) St.pp.set(p.id, { rp: pp, rt: p.toi, lp: pp, lt: p.toi, ru: u || 0, lu: u || 0, n: 1 });
      else {
        h.n++; const ar = Math.max(AR, 1 / h.n), al = Math.max(AL, 1 / h.n);
        h.rp += ar * (pp - h.rp); h.rt += ar * (p.toi - h.rt); h.lp += al * (pp - h.lp); h.lt += al * (p.toi - h.lt);
        if (u !== null) { h.ru += ar * (u - h.ru); h.lu += al * (u - h.lu); }
      }
    }
    for (const tm of [g.home, g.away]) {
      const o = tm === g.home ? g.away : g.home, theirs = g.skaters.filter(p => p.team === o && p.toi > 0);
      const t = St.team.get(tm) || {}; St.team.set(tm, t);
      for (const gr of ['F', 'D']) {
        const q = theirs.filter(p => grp(p.pos) === gr), hr = q.reduce((x, p) => x + p.toi, 0) / 3600; if (!hr) continue;
        for (const k of ASTATS) { if (q.some(p => valOf(p, k) === undefined)) continue; const v = q.reduce((x, p) => x + valOf(p, k), 0) / hr; ew(t, 'al' + k + gr, v, 0.05); ew(St.lg, 'al' + k + gr, v, 0.003); }
      }
    }
    for (const p of g.skaters) { if (!(p.toi > 0)) continue; const h = St.toi.get(p.id) || []; St.toi.set(p.id, h); h.push(p.toi); if (h.length > 25) h.shift(); }
    for (const tm of [g.home, g.away]) St.last.set(tm, g.date);
  }
}
/* every boxed game walked; `onDay(day, St)` sees the state before each day's games are added */
function history(games, onDay) {
  const St = newState();
  for (let i = 0; i < games.length;) {
    let j = i; while (j < games.length && games[j].date === games[i].date) j++;
    const day = games.slice(i, j); i = j;
    if (day[0].season !== St.season) { St.season = day[0].season; for (const t of St.team.values()) for (const k in t) { const b = St.lg[k]; if (b !== undefined) t[k] = b + 0.5 * (t[k] - b); } }
    if (onDay) onDay(day, St);
    step(St, day);
  }
  return St;
}

/* ---------- the game line: each side's expected goals ---------- */
const tCache = new Map();
/* the total's Poisson mean whose over and under, the margin out, are the price's; the home side's no-vig chance */
function market(line) {
  if (!line || ![line.hml, line.aml, line.tot].every(fin)) return null;
  const po = fin(line.oo) ? imp(+line.oo) : 0.5, pu = fin(line.uo) ? imp(+line.uo) : 0.5, q = po / (po + pu), L = +line.tot;
  const p = imp(+line.hml) / (imp(+line.hml) + imp(+line.aml)), key = L + '|' + q.toFixed(4);
  let T = tCache.get(key);
  if (T === undefined) {
    let a = 2, b = 12;
    for (let it = 0; it < 40; it++) { const m = (a + b) / 2; let pmf = Math.exp(-m), under = 0, push = 0;
      for (let k = 0; k <= Math.floor(L); k++) { if (k < L) under += pmf; else push = pmf; pmf *= m / (k + 1); }
      const over = 1 - under - push; if (over / (over + under) < q) a = m; else b = m; }
    tCache.set(key, T = (a + b) / 2);
  }
  return { T, p };
}
/* a side's own and opponent's expected goals from a line, by the fitted share: own = c T (0.5 + k (p - 0.5)) */
function sides(line, home, sh) {
  const m = market(line); if (!m) return null;
  const p = home ? m.p : 1 - m.p;
  return { own: sh.c * m.T * (0.5 + sh.k * (p - 0.5)), opp: sh.c * m.T * (0.5 - sh.k * (p - 0.5)) };
}
const lb = v => Math.log(v / BASE);

/* ---------- the features a stat's multiplier reads ---------- */
const SPEC = { pp: ['pts', 'a', 'g', 's'], fo: { s: ['opp', 'home', 'toi', 'b2b', 'obb'], bs: ['toi', 'opp'] }, gl: ['s'] };
function xPP(f) { return f.pp; }
function xFO(f, stat) { return SPEC.fo[stat].map(n => n === 'opp' ? f.opp[stat] : f[n]); }
/* shots' game-line term: [1, log own market goals, log players.js goals]; none with no line */
function xGL(own, xg) { return [1, lb(own), lb(xg)]; }
const dot = (w, x) => x.reduce((a, v, i) => a + v * w[i], 0);
/* the multiplier on a skater's mean, stat by stat: 1 where the stat has none */
function multOf(A, stat, f, own, xg) {
  let z = 0;
  if (A.pp[stat]) z += dot(A.pp[stat], xPP(f));
  if (A.fo[stat]) z += dot(A.fo[stat], xFO(f, stat));
  if (A.gl[stat] && xg > 0 && own > 0) z += dot(A.gl[stat], xGL(own, xg));
  return Math.exp(z);
}
const svMult = (A, oppGoals) => Math.exp(dot(A.sv.w, [1, lb(oppGoals)]));

/* ---------- the job's part: every projection adjusted ---------- */
/* out: props.json's object (props.js's numbers); S the state; games the boxed games in date order; dist the props model's */
function apply(out, S, games, A, dist, C) {
  if (!out || !out.games || !A) return 0;
  const St = history(games);
  const byId = new Map((S.games || []).map(g => [String(g.id), g]));
  const played = new Map(); for (const g of S.games || []) for (const t of [g.home, g.away]) (played.get(t) || played.set(t, new Set()).get(t)).add(g.date);
  for (const t of St.last.keys()) (played.get(t) || played.set(t, new Set()).get(t)).add(St.last.get(t));
  let n = 0;
  for (const [gid, row] of Object.entries(out.games)) {
    const g = byId.get(String(gid)) || row, ln = g.line ? { hml: g.line.homeML, aml: g.line.awayML, tot: g.line.total, oo: g.line.overOdds, uo: g.line.underOdds } : null;
    const yday = addDays(row.date, -1);
    for (const side of ['home', 'away']) {
      const team = row[side], opp = side === 'home' ? row.away : row.home, home = side === 'home' && !g.neutral;
      const xg = row.cx && row.cx[side] ? row.cx[side].xg : null, oxg = row.cx && row.cx[side === 'home' ? 'away' : 'home'] ? row.cx[side === 'home' ? 'away' : 'home'].xg : null;
      const mk = sides(ln, side === 'home', A.share);
      const b2b = !!(played.get(team) && played.get(team).has(yday)), obb = !!(played.get(opp) && played.get(opp).has(yday));
      const P = row[side + 'P']; if (!P) continue;
      for (const p of P.skaters) {
        const f = skFeat(St, p.id, p.pos, team, opp, home, b2b, obb);
        for (const k of ASTATS) {
          const m = multOf(A, k, f, mk ? mk.own : null, xg); if (m === 1) continue;
          const mu = r3(p[k].mu * m), D = dist(k, mu, C);
          p[k] = { mu, d: D.d };
        }
        n++;
      }
      P.skaters.sort((a, b) => b.pts.mu - a.pts.mu || (a.id < b.id ? -1 : 1));
      if (P.goalie && P.goalie.sv) {
        const og = mk ? mk.opp : oxg;
        const mu = r3(P.goalie.sv.mu * (og > 0 ? svMult(A, og) : Math.exp(A.sv.w[0]))), sd = A.sv.sd;
        P.goalie.sv = Object.assign({ mu, sd }, dist('sv', mu, { gk: { sd } }));
      }
    }
  }
  if (out.params) out.params.svSd = A.sv.sd;
  out.adj = { sha: A.sha, fitted: A.fitted, through: A.through };
  return n;
}
function read() {
  if (!fs.existsSync(ADJ_F)) return null;
  const A = JSON.parse(fs.readFileSync(ADJ_F, 'utf8'));
  if (shaOf(A.w) !== A.sha) throw new Error(`data/props_adj.json's weights are not the ones its sha names (${shaOf(A.w)} vs ${A.sha}): refit or restore it`);
  return Object.assign({ sha: A.sha, fitted: A.fitted, through: A.through }, A.w);
}
const shaOf = w => crypto.createHash('sha256').update(JSON.stringify(w)).digest('hex').slice(0, 12);

/* ---------- the fit ---------- */
function solve(A, b) { const n = b.length; A = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let k = i + 1; k < n; k++) s -= A[i][k] * x[k]; x[i] = s / A[i][i]; } return x; }
/* mu exp(w . x) by Newton's method: the negative binomial of dispersion r (null: Poisson), or a normal (saves); ridge on each weight */
function newton(X, y, mu, rs, normal, ridge) {
  const n = X[0].length; let w = Array(n).fill(0);
  for (let it = 0; it < 25; it++) {
    const g = Array(n).fill(0), H = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? ridge + 1e-9 : 0));
    for (let i = 0; i < n; i++) g[i] -= ridge * w[i];
    for (let t = 0; t < y.length; t++) {
      const x = X[t], m = mu[t] * Math.exp(dot(w, x));
      let gr, h; if (normal) { gr = (y[t] - m) * m; h = m * m; } else { const f = rs[t] ? rs[t] / (rs[t] + m) : 1; gr = (y[t] - m) * f; h = m * f; }
      for (let i = 0; i < n; i++) { g[i] += gr * x[i]; for (let j = 0; j < n; j++) H[i][j] += h * x[i] * x[j]; }
    }
    const d = solve(H, g); let big = 0; for (let i = 0; i < n; i++) { w[i] += d[i]; big = Math.max(big, Math.abs(d[i])); }
    if (big < 1e-8) break;
  }
  return w.map(r6);
}
/* the rows: every skater game and goalie start of the seasons given, the props model's walk-forward mean beside its features */
function rowsFor(seasons) {
  const PR = require('./props'), PJ = require('./players');
  const M = JSON.parse(fs.readFileSync(path.join(DATA, 'props_model.json'), 'utf8')), PJson = JSON.parse(fs.readFileSync(path.join(DATA, 'players.json'), 'utf8'));
  const lines = readLines();
  const cache = new Map(), viewsFor = p => { const k = JSON.stringify(p); if (!cache.has(k)) cache.set(k, PR.gamesWithViews(PJ, p)); return cache.get(k); };
  const sk = [], gk = [];
  for (const s of seasons) {
    const C = M.report.walk[s] ? M.report.walk[s].constants : M.params, pw = PJson.report && PJson.report.walk && PJson.report.walk[s];
    const V = viewsFor(pw ? pw.params : PJson.params), by = new Map();
    for (const k of ASTATS) PR.walk(V.games, V.view, { H: C.sk[k].H, carry: C.sk[k].carry }, ({ b, s: p, prior, etoi, ctx, x, shotsKnown }) => {
      if (b.season !== s) return; const key = b.id + '|' + p.id; let r = by.get(key);
      if (!r) { r = { gid: String(b.id), season: s, pid: p.id, pos: p.pos, team: p.team, home: p.team === b.home, opp: p.team === b.home ? b.away : b.home, xg: ctx ? ctx.xg : null,
        y: { g: p.g || 0, a: p.a || 0, pts: (p.g || 0) + (p.a || 0), s: shotsKnown ? p.s : null, bs: shotsKnown ? p.bs : null }, mu: {}, r: {}, line: lines[b.id] || null }; by.set(key, r); }
      r.mu[k] = PR.skMean(k, x, prior, etoi, ctx, C.sk[k]); r.r[k] = C.sk[k].r;
    }, null);
    sk.push(...by.values());
    PR.walk(V.games, V.view, { H: C.gk.H, carry: C.gk.carry }, null, ({ b, gl, start, x, lgsv, ctx }) => {
      if (b.season !== s || !start) return; const home = gl.team === b.home;
      gk.push({ gid: String(b.id), season: s, home, mu: PR.gkMean(x, lgsv, ctx, C.gk, C.lgShotsHalf), sd: C.gk.sd, y: gl.sa - gl.ga, line: lines[b.id] || null, goals: null, oxg: null });
    });
    const goals = new Map(); for (const b of V.games) if (b.season === s) for (const t of [b.home, b.away]) goals.set(b.id + '|' + t, b.skaters.filter(p => p.team === t).reduce((a, p) => a + (p.g || 0), 0));
    const vw = V.view;
    for (const r of gk.filter(r => r.season === s)) { const v = vw.get(r.gid); r.oxg = v ? (r.home ? v.la : v.lh) : null; }
    for (const r of sk.filter(r => r.season === s)) r.goals = goals.get(r.gid + '|' + r.team);
  }
  /* the features, each game's from the state before its day */
  const want = new Map(); for (const r of sk) (want.get(r.gid) || want.set(r.gid, []).get(r.gid)).push(r);
  const boxes = PJ.loadGames().games;
  history(boxes, (day, St) => {
    for (const g of day) {
      const rs = want.get(String(g.id)); if (!rs) continue;
      const yday = addDays(g.date, -1);
      for (const r of rs) r.f = skFeat(St, r.pid, r.pos, r.team, r.opp, r.home && !g.neutral, St.last.get(r.team) === yday, St.last.get(r.opp) === yday);
    }
  });
  return { sk: sk.filter(r => r.f), gk };
}
function readLines() {
  const out = {}, f = path.join(DATA, 'lines.json');
  if (fs.existsSync(f)) { const L = JSON.parse(fs.readFileSync(f, 'utf8')), ix = Object.fromEntries(L.cols.map((c, i) => [c, i]));
    for (const r of L.rows) out[r[ix.id]] = { hml: r[ix.homeML], aml: r[ix.awayML], tot: r[ix.total], oo: r[ix.overOdds], uo: r[ix.underOdds] }; }
  const sf = process.env.NHL_STATE || path.join(ROOT, 'state.json');
  if (fs.existsSync(sf)) for (const g of JSON.parse(fs.readFileSync(sf, 'utf8')).games || []) if (g.line && !out[g.id]) out[g.id] = { hml: g.line.homeML, aml: g.line.awayML, tot: g.line.total, oo: g.line.overOdds, uo: g.line.underOdds };
  return out;
}
/* the weights on the rows given */
function fitOn(R) {
  /* the market's goal share: own = c T (0.5 + k (p - 0.5)), by Poisson likelihood on each side's goals */
  const G = new Map(); for (const r of R.sk) { const m = market(r.line); if (m && r.goals !== undefined && r.goals !== null) G.set(r.gid + '|' + r.team, { T: m.T, d: (r.home ? m.p : 1 - m.p) - 0.5, y: r.goals }); }
  const a = [...G.values()]; let share = null;
  for (let i = 0; i <= 50; i++) { const k = i / 50, mu = a.map(x => x.T * (0.5 + k * x.d)), c = a.reduce((s, x) => s + x.y, 0) / mu.reduce((s, x) => s + x, 0);
    const ll = a.reduce((s, x, j) => s + x.y * Math.log(c * mu[j]) - c * mu[j], 0); if (!share || ll > share.ll) share = { ll, k, c }; }
  share = { k: r6(share.k), c: r6(share.c) };
  const w = { share, pp: {}, fo: {}, gl: {}, sv: null };
  const use = (r, k) => r.y[k] !== null && r.y[k] !== undefined && r.mu[k] > 0;
  for (const k of SPEC.pp) { const rs = R.sk.filter(r => use(r, k)); w.pp[k] = newton(rs.map(r => xPP(r.f)), rs.map(r => r.y[k]), rs.map(r => r.mu[k]), rs.map(r => r.r[k]), false, 1); }
  for (const k of Object.keys(SPEC.fo)) { const rs = R.sk.filter(r => use(r, k)); w.fo[k] = newton(rs.map(r => xFO(r.f, k)), rs.map(r => r.y[k]), rs.map(r => r.mu[k]), rs.map(r => r.r[k]), false, 1); }
  for (const k of SPEC.gl) { const rs = R.sk.filter(r => use(r, k) && r.xg > 0 && sides(r.line, r.home, share));
    w.gl[k] = newton(rs.map(r => xGL(sides(r.line, r.home, share).own, r.xg)), rs.map(r => r.y[k]), rs.map(r => r.mu[k]), rs.map(r => r.r[k]), false, 1e-6); }
  const gs = R.gk.filter(r => sides(r.line, r.home, share));
  const og = r => sides(r.line, r.home, share).opp;
  const sw = newton(gs.map(r => [1, lb(og(r))]), gs.map(r => r.y), gs.map(r => r.mu), null, true, 1e-6);
  const sd = Math.sqrt(gs.reduce((s, r) => s + (r.y - r.mu * Math.exp(dot(sw, [1, lb(og(r))]))) ** 2, 0) / gs.length);
  w.sv = { w: sw, sd: r6(sd) };
  return w;
}
/* this season so far, out of sample: the log-likelihood a player-game, adjusted against the props model's own */
function report(w, R) {
  const PR = require('./props'), out = {};
  for (const k of ASTATS) { let n = 0, d = 0;
    for (const r of R.sk) { if (r.y[k] === null || r.y[k] === undefined || !(r.mu[k] > 0)) continue; const mk = sides(r.line, r.home, w.share);
      const m1 = r.mu[k] * multOf(w, k, r.f, mk ? mk.own : null, r.xg); d += PR.nbLog(r.y[k], m1, r.r[k]) - PR.nbLog(r.y[k], r.mu[k], r.r[k]); n++; }
    out[k] = { n, gain_x1000: +(1000 * d / n).toFixed(3) }; }
  let n = 0, d = 0, b0 = 0, b1 = 0;
  for (const r of R.gk) { const mk = sides(r.line, r.home, w.share), og = mk ? mk.opp : r.oxg, m1 = r.mu * (og > 0 ? svMult(w, og) : Math.exp(w.sv.w[0]));
    d += PR.normLog(r.y, m1, w.sv.sd) - PR.normLog(r.y, r.mu, r.sd); b0 += r.mu - r.y; b1 += m1 - r.y; n++; }
  out.sv = { n, gain_x1000: +(1000 * d / n).toFixed(3), bias_before: +(b0 / n).toFixed(3), bias_after: +(b1 / n).toFixed(3) };
  return out;
}
function fitMain() {
  const M = JSON.parse(fs.readFileSync(path.join(DATA, 'props_model.json'), 'utf8'));
  const finished = Object.keys(M.report.walk).map(Number).sort(), current = M.through + 1;
  console.log(`props_adj fit: rows of ${finished.join(', ')} (the props model's walk-forward means); ${current} scored out of sample`);
  const R = rowsFor(finished.concat([current]));
  const tr = { sk: R.sk.filter(r => r.season < current), gk: R.gk.filter(r => r.season < current) }, te = { sk: R.sk.filter(r => r.season === current), gk: R.gk.filter(r => r.season === current) };
  const w = fitOn(tr), rep = report(w, te);
  const A = { v: 1, fitted: new Date().toISOString().slice(0, 10), through: current - 1, from: finished[0], sha: shaOf(w), w, report: { season: current, rows: te.sk.length, starts: te.gk.length, scores: rep } };
  fs.writeFileSync(ADJ_F, JSON.stringify(A, null, 1) + '\n');
  console.log(`wrote ${path.relative(ROOT, ADJ_F)} (${A.sha}): ` + JSON.stringify(rep));
}
if (require.main === module) { if (process.argv[2] === 'fit') fitMain(); else { console.error('usage: node tools/props_adj.js fit'); process.exit(2); } }
module.exports = { apply, read, history, skFeat, market, sides, multOf, svMult, fitOn, rowsFor, report, shaOf, SPEC };
