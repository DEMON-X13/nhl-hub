/* The game model's own test (tools/models.js, data/models.json; nhl v38): the fit made again from the committed data and compared
   with the committed file, the market's chance, and update.js's call on a game to come and on a final from before the model. Must end
   "0 failures". Seconds. */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');
const Mo = require('./models');
const ROOT = path.join(__dirname, '..'), DATA = path.join(ROOT, 'data');
let checks = 0; const fails = [];
const chk = (ok, msg) => { checks++; if (!ok) fails.push(msg); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

console.log('THE MARKET AND THE FIT');
{
  const mk = Mo.marketOf({ homeML: -150, awayML: 130, total: 6.5 });
  chk(near(mk.mk, (150 / 250) / (150 / 250 + 100 / 230), 1e-12) && mk.total === 6.5, 'the market: the moneyline with its margin out');
  chk(Mo.marketOf(null).mk === null && Mo.marketOf({ homeML: null, awayML: 120 }).mk === null, 'no line, no market');
  /* a fit finds the weights a logistic was drawn with */
  const rows = []; let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 20000; i++) { const f = { win: 0 }; for (const k of Mo.FEATS) f[k] = rnd() * 2 - 1; const z = 0.2 + Mo.FEATS.reduce((a, k, j) => a + (j - 3) * 0.3 * f[k], 0); f.win = rnd() < 1 / (1 + Math.exp(-z)) ? 1 : 0; rows.push(f); }
  const X = Mo.fitX(rows), want = [0.2].concat(Mo.FEATS.map((k, j) => (j - 3) * 0.3));
  chk(X.w.every((w, i) => Math.abs(w - want[i]) < 0.12), `a fit finds the weights the rows were drawn with (${X.w.join(', ')})`);
  chk(JSON.stringify(Mo.fitX(rows)) === JSON.stringify(X), 'a fit is the same twice');
}

console.log('THE FIT, MADE AGAIN');
const M = JSON.parse(fs.readFileSync(path.join(DATA, 'models.json'), 'utf8'));
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nhl-models-'));
  for (const f of fs.readdirSync(DATA)) if (f !== 'models.json') fs.symlinkSync(path.join(DATA, f), path.join(tmp, f));
  execFileSync(process.execPath, [path.join(__dirname, 'models.js'), 'fit'], { env: Object.assign({}, process.env, { NHL_DATA: tmp, NHL_STATE: path.join(ROOT, 'state.json') }), stdio: ['ignore', 'ignore', 'inherit'] });
  const N = JSON.parse(fs.readFileSync(path.join(tmp, 'models.json'), 'utf8'));
  const strip = o => { const c = JSON.parse(JSON.stringify(o)); delete c.fitted.on; delete c.report.season; return c; };
  chk(JSON.stringify(strip(N)) === JSON.stringify(strip(M)), `the fit made again is data/models.json, its weights and walk-forward table (${N.v} against ${M.v})`);
  chk(M.v === Mo.sha({ x: M.x }), `its sha is its constants' (${M.v})`);
  if (M.mx) chk(M.vx === Mo.sha({ mx: M.mx }) && JSON.stringify(M.mx.feats) === JSON.stringify(Mo.MXF), `Model X's sha is its constants' (${M.vx}), on its own inputs`);
  for (const [s, w] of Object.entries(M.report.walk)) console.log(`    ${s - 1}-${String(s).slice(2)}: the model ${w.x.logloss}, the market ${w.market.logloss}, team Elo ${w.teamElo.logloss}`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("THE JOB'S CALL");
{
  const S = JSON.parse(fs.readFileSync(path.join(ROOT, 'state.json'), 'utf8'));
  const MD = Mo.prepare(DATA, S.season, S.games, S.model.params);
  const g = S.games.find(x => x.state === 'pre' && x.line);
  if (g) {
    const c = MD.call(g, g.line);
    chk(c.v === M.v && c.x.pHome > 0 && c.x.pHome < 1 && JSON.stringify(Object.keys(c)) === (M.mx ? '["v","x","mx"]' : '["v","x"]') && (!M.mx || (c.mx.v === M.vx && c.mx.pHome > 0 && c.mx.pHome < 1)), `${g.away}@${g.home}: the model ${c.x.pHome}${c.mx ? `, Model X ${c.mx.pHome}` : ''}`);
    const noLine = MD.call(g, null);
    chk(noLine.x.pHome > 0 && noLine.x.pHome < 1, 'no line: the model stands on the team Elo\'s chance');
  } else console.log('  no game to come with a line: the call checks skipped');
  const f = S.games.find(x => x.state === 'final');
  if (f) { const p = MD.past(f.id); chk(!!p && p.v === M.v && p.x.pHome > 0 && p.x.pHome < 1, `a final of the season called by the model on its replay (${f.id}: ${p && p.x.pHome})`); }
  chk(MD.past('nope') === null, 'a game it has no final for: none');
}

console.log(`${checks} checks, ${fails.length} failures`);
for (const f of fails) console.log('  FAIL ' + f);
process.exit(fails.length ? 1 : 0);
