// Pilot harness: runs corr.js's finished-seasons measurement with timings, and dumps the built legs for the Blood port.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
const ROOT = process.argv[2], OUT = process.argv[3];
const REAL = path.join(ROOT, 'data'), CORR = path.join(ROOT, 'tools', 'corr.js');
const F0 = JSON.parse(fs.readFileSync(path.join(REAL, 'corr.json'), 'utf8'));
const upto = Math.max(...F0.measured.seasons);
const Hist = require(path.join(ROOT, 'tools', 'hist.js'));
const finished = new Set(Hist.seasons(REAL)), inScope = y => finished.has(y) && y <= upto;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-corr-'));
for (const f of fs.readdirSync(REAL)) {
  const m = /^box_(\d{4})\.jsonl$/.exec(f), pm = /^props_(\d{4})\.jsonl$/.exec(f), sm = /^season_(\d{4})\.json$/.exec(f);
  if (f === 'history.json' || f === 'model.json' || (sm && inScope(+sm[1])) || (m && inScope(+m[1])) || (pm && inScope(+pm[1]))) fs.symlinkSync(path.join(REAL, f), path.join(tmp, f));
}
Object.assign(process.env, { CORR_PART: 'finished', CORR_REAL: REAL, NHL_DATA: tmp, NHL_STATE: path.join(tmp, 'no-state.json') });
const src = fs.readFileSync(CORR, 'utf8') + '\nmodule.exports.__ = { loadData, buildLegs, measure, tableOf, itemsOf, seriesSelfTest, WARM };\n';
const mod = new Module(CORR, module); mod.filename = CORR; mod.paths = Module._nodeModulePaths(path.dirname(CORR)); mod._compile(src, CORR);
const C = mod.exports.__;
const t = () => Number(process.hrtime.bigint()) / 1e6;
let t0 = t(); C.seriesSelfTest(); const tSelf = t() - t0;
t0 = t(); const D = C.loadData(REAL); D.view = D.viewsFor(D.PJson.params); const tLoad = t() - t0;
t0 = t(); const legs = C.buildLegs(D, D.M.params); const tLegs = t() - t0;
const seasons = [...new Set(D.games.map(g => g.season))].sort((a, b) => a - b), last = seasons[seasons.length - 1];
const use = s => s > C.WARM && s <= last;
t0 = t(); const M = C.measure(legs, use); const tMeasure = t() - t0;
const table = C.tableOf(M);
let bad = 0; for (const k of new Set([...Object.keys(F0.rho), ...Object.keys(table)])) if (F0.rho[k] !== table[k]) bad++;
console.log(JSON.stringify({ ms: { selfTest: Math.round(tSelf), loadAndPlayerReplay: Math.round(tLoad), buildLegs: Math.round(tLegs), measure: Math.round(tMeasure) }, entries: Object.keys(M.entries).length, tableEntries: Object.keys(table).length, differFromFile: bad }));
// the legs measure() reads, compact: per game its items and its team block
const picked = legs.filter(g => use(g.season)).map(g => ({
  id: g.id, home: g.home, away: g.away,
  items: C.itemsOf(g).map(it => [it.k, String(it.pid), it.team, it.p, it.y]),
  team: g.team ? { fav: g.team.fav, dog: g.team.dog, mlh: [g.team.ml[g.home].p, g.team.ml[g.home].y], mla: [g.team.ml[g.away].p, g.team.ml[g.away].y], pl: [g.team.pl.p, g.team.pl.y], pld: [g.team.pld.p, g.team.pld.y], tot: [g.team.tot.p, g.team.tot.y] } : null,
}));
fs.writeFileSync(OUT + '/legs.json', JSON.stringify({ seasons: M.seasons, games: picked }));
fs.writeFileSync(OUT + '/js_entries.json', JSON.stringify(M.entries));
fs.rmSync(tmp, { recursive: true, force: true });
