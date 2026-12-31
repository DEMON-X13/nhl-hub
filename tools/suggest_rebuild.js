/* The suggested parlays' record rebuilt on today's models (by hand, once; the owner's ask of 31 December 2026: "yes do so from the
   beginning of when we started taking the records", after the game model of nhl v38 and the props adjustments replaced the models the
   record's days were taken on). Every locked day of this season is taken again, as suggest.js --replay takes a day: from the last state
   the site published on main's first-parent line before the day's first puck drop, with the day's lines fresh in it, booted in today's
   page at that state's clock. Before the page is booted the state is given today's models, on what was known then:
   - the game model's chance (tools/models.js, nhl v38) on every game of this season the current state has called by it (`xv`), the
     moneyline's edge and side worked again on the old state's own line (update.js's xCall); the puck line and the total stay the goals
     layer's, which nhl v38 kept;
   - the props adjustments (tools/props_adj.js) on its projections, on the box scores before the day alone.
   DraftKings' lines and player lines are the old state's, as read then. Each day is `src: 'replay'` with `from: { commit, published }`;
   the days still to lock are left as the job took them. Graded on every box score of the season (the state carries only 14 days), so a
   player leg of an old day settles as it would have; the job's grading holds a settled leg where its box score is gone. The header is
   today's rule alone (no `tiersBefore`, no `changed`): every day is taken by it.
   node tools/suggest_rebuild.js   (on a full clone: git fetch --unshallow origin main) */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const SG = require('./suggest');

const ROOT = path.join(__dirname, '..'), DATA = path.join(ROOT, 'data');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const implied = am => am === null || am === undefined ? null : (am > 0 ? 100 / (am + 100) : -am / (-am + 100));
const r3 = x => +x.toFixed(3), EDGE = 0.05;

/* every box score of a season in the state's `box` shape (update.js's boxWindow, with no window) */
const savesOf = x => typeof x.sa === 'number' && isFinite(x.sa) && typeof x.ga === 'number' && isFinite(x.ga) ? x.sa - x.ga : null;
const sidesOf = b => [b.home, b.away].map(t => {
  const gs = (b.goalies || []).filter(x => x && x.team === t && x.id && x.toi > 0);
  if (gs.length < 2) return gs.length ? { st: gs[0], rel: [] } : null;
  const st = gs.find(x => x.st), rel = gs.filter(x => x !== st);
  return st && rel.every(x => savesOf(x) > 0) ? { st, rel } : { unsure: gs };
}).filter(Boolean);
function allBox(season) {
  const games = {}, f = path.join(DATA, `box_${season}.jsonl`);
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line) continue; const b = JSON.parse(line), n = v => typeof v === 'number' && isFinite(v) ? v : null;
    const sk = {}, gk = {}, rel = [], uns = [];
    for (const x of b.skaters || []) if (x && x.id && x.toi > 0) sk[String(x.id)] = [n(x.g), n(x.a), n(x.s), n(x.bs)];
    for (const side of sidesOf(b)) {
      if (side.unsure) { uns.push(...side.unsure.map(x => String(x.id))); continue; }
      gk[String(side.st.id)] = savesOf(side.st); rel.push(...side.rel.map(x => String(x.id)));
    }
    games[String(b.id)] = Object.assign({ s: sk, g: gk }, rel.length ? { r: rel.sort() } : {}, uns.length ? { u: uns.sort() } : {});
  }
  return { games };
}

/* an old state given today's models, as of its own publish */
function upgrade(st, cur, boxGames, A, P, C) {
  const now = new Map(cur.games.filter(g => g.xv && g.models).map(g => [g.id, g]));
  let calls = 0;
  for (const g of st.games || []) {
    const c = now.get(g.id); if (!c || g.date !== c.date) continue;
    g.pHome = c.pHome; g.pick = c.pHome >= 0.5 ? 'home' : 'away'; g.models = c.models; g.xv = 1;
    delete g.mlEdge; delete g.mlPick;
    const L = g.line, ih = L ? implied(L.homeML) : null, ia = L ? implied(L.awayML) : null;
    if (ih !== null && ia !== null) { g.mlEdge = { home: r3(g.pHome - ih), away: r3(1 - g.pHome - ia) }; g.mlPick = g.mlEdge.home >= EDGE ? 'home' : g.mlEdge.away >= EDGE ? 'away' : null; }
    calls++;
  }
  let sk = 0;
  if (st.props && st.props.games && Object.keys(st.props.games).length) {
    const first = Object.values(st.props.games).map(x => x.date).sort()[0];
    sk = A.apply(st.props, st, boxGames.filter(b => b.date < first), A.read(), P.dist, C);
  }
  return { calls, sk };
}

async function main() {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error('this clone is shallow: git fetch --unshallow origin main first');
  const file = path.join(DATA, 'suggest_ledger.json'), L = SG.readLedger(file);
  const cur = JSON.parse(fs.readFileSync(path.join(ROOT, 'state.json'), 'utf8')), nowMs = Date.parse(cur.published);
  const A = require('./props_adj'), P = require('./props'), C = JSON.parse(fs.readFileSync(path.join(DATA, 'props_model.json'), 'utf8')).params;
  const boxGames = require('./players').loadGames().games;
  /* each day's last state before its first puck drop: a second pass's, published and committed before it, its lines fresh */
  const commits = git('log', '--first-parent', '--format=%H %cI', process.env.SUGGEST_REF || 'origin/main', '--', 'state.json').trim().split('\n').map(l => l.split(' ')).reverse();
  const pick = {};
  for (const [sha, at] of commits) {
    let st; try { st = JSON.parse(git('show', `${sha}:state.json`)); } catch (e) { continue; }
    if (st.pass === 'scores' || st.season !== cur.season) continue;
    const pub = Date.parse(st.published), first = SG.daysOf(st);
    for (const [d, f] of Object.entries(first)) {
      if (!(pub < f) || !(Date.parse(at) < f) || f > nowMs) continue;
      const fresh = st.games.some(g => g.date === d && g.line && g.line.at && Math.floor(Date.parse(g.line.at) / 60000) === Math.floor(pub / 60000));
      if (fresh && (!pick[d] || Date.parse(pick[d].pub) < pub)) pick[d] = { sha, pub, first: f };
    }
  }
  const days = {};
  for (const [d, e] of Object.entries(L.days)) if (Date.parse(e.lock) > nowMs || SG.seasonOf(d) !== cur.season) days[d] = e;   // still to lock, or another season's: kept
  let made = 0;
  for (const d of Object.keys(pick).sort()) {
    if (days[d]) continue;
    const { sha, first } = pick[d], st = JSON.parse(git('show', `${sha}:state.json`)), up = upgrade(st, cur, boxGames, A, P, C);
    const w = await SG.bootPage(JSON.stringify(st), Date.parse(st.published));
    try {
      const s = SG.setOf(w, d);
      if (!s.games.length) continue;
      days[d] = Object.assign({ date: d, lock: new Date(first).toISOString(), taken: st.published, src: 'replay', from: { commit: sha, published: st.published } }, s);
      made++;
      console.log(`${d}: ${sha.slice(0, 7)} (${st.published}), ${up.calls} calls, ${up.sk} skaters adjusted, ${s.games.length} games: ` + SG.TIERS.map(([id, label]) => `${label} ${s.tiers[id] ? s.tiers[id].legs.length + ' legs' : 'none'}`).join(', '));
    } finally { w.close(); }
  }
  const gone = Object.keys(L.days).filter(d => !days[d]);
  if (gone.length) console.log(`no state to rebuild from, left out: ${gone.join(', ')}`);
  L.tiers = SG.TIERS; delete L.tiersBefore; delete L.changed;
  L.days = Object.fromEntries(Object.entries(days).sort());
  SG.gradeAll(L, Object.assign({}, cur, { box: allBox(cur.season) }), nowMs);
  SG.write(file, L);
  const s = SG.summarize(L, cur.season);
  console.log(`rebuilt ${made} days; the record: ` + SG.TIERS.map(([id, label]) => `${label} ${s.tiers[id].won}-${s.tiers[id].lost} (${s.tiers[id].units >= 0 ? '+' : ''}${s.tiers[id].units.toFixed(2)} units)`).join(', ') + `, ${s.pending} pending`);
}
main().catch(e => { console.error(e.stack || e); process.exit(1); });
