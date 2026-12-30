/* The props model's daily step (tools/props.js) with its numbers in Blood: the walk over every box score, tonight's
   projections and the shadow ledger are `nhl props` (pilot/blood-job/, built with `blood build -o nhl`); ESPN's reads stay
   here, since Blood's standard library has no HTTPS client: the closing props of new finals before it, DraftKings' player
   lines on the games projected after it. Same inputs (NHL_DATA, NHL_STATE, NHL_NOW, NHL_TODAY, NHL_FIXTURES), same files.
   NHL_BLOOD names the binary (default pilot/blood-job/nhl). */
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const FILE = path.join(ROOT, 'tools', 'props.js');
/* tools/props.js itself, its step not run and its own pieces handed over, so nothing below is a copy that could drift */
const m = new Module(FILE, module); m.filename = FILE; m.paths = Module._nodeModulePaths(path.dirname(FILE));
m._compile(fs.readFileSync(FILE, 'utf8').replace('if (require.main === module)', 'if (false)')
  + '\nObject.assign(module.exports, { record, E, NOW, TODAY, DATA, STATE_F, MODEL_F, OUT_F, log, warn, addDays, readJSON });', FILE);
const P = m.exports;

async function main() {
  const S = fs.existsSync(P.STATE_F) ? P.readJSON(P.STATE_F) : null;
  /* 1. the record: new finals' closing props, once each (ESPN) */
  let rec = { asked: 0, read: 0, none: 0, failed: 0, waiting: 0, why: null };
  try { rec = await P.record(S, false); } catch (e) { P.warn(`closing props: ${e.message}`); rec.failed++; rec.why = e.message; }
  if (!fs.existsSync(P.MODEL_F)) { P.warn('no data/props_model.json: run node tools/props.js fit; no projections this run'); return; }
  const M = P.readJSON(P.MODEL_F);
  if (P.shaOf(M.params) !== M.sha) throw new Error(`data/props_model.json's params are not the ones its sha names (${P.shaOf(M.params)} vs ${M.sha}): refit or restore it`);
  if (!S || !fs.existsSync(path.join(P.DATA, 'players.json'))) { P.warn('no state or players.json: no projections this run'); return; }
  /* 2 to 4. the numbers, in Blood: the walks, the projections, the ledger */
  const core = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nhl-props-')), 'core.json');
  execFileSync(process.env.NHL_BLOOD || path.join(__dirname, 'nhl'), ['props'], { stdio: 'inherit',
    env: Object.assign({}, process.env, { NHL_DATA: P.DATA, NHL_STATE: P.STATE_F, NHL_NOW: P.NOW, NHL_TODAY: P.TODAY, NHL_PROPS_CORE: core }) });
  const out = JSON.parse(fs.readFileSync(core, 'utf8'));
  out.record = rec;
  const prevOut = fs.existsSync(P.OUT_F) ? P.readJSON(P.OUT_F) : null;
  /* 5. DraftKings' player lines on every game projected (ESPN), as tools/props.js reads them */
  const dkQ = { asked: 0, read: 0, none: 0, failed: 0, kept: 0, lines: 0 }, AT = new Date(Date.parse(P.NOW)).toISOString();
  const ids = Object.keys(out.games);
  for (let i = 0; i < ids.length; i += 4) await Promise.all(ids.slice(i, i + 4).map(async gid => {
    dkQ.asked++;
    let r; try { r = await P.E.propBets(gid); } catch (e) { r = { status: 'failed', why: e.message }; }
    let pr = null; if (r.status === 200) { try { pr = P.E.propsOf(r.items); } catch (e) { pr = null; } }
    if (pr && (pr.main.length || pr.yes.length)) { out.games[gid].dk = { status: 200, at: AT, main: pr.main, yes: pr.yes }; dkQ.read++; dkQ.lines += pr.main.length; return; }
    if (r.status === 404 || pr) { out.games[gid].dk = { status: 404, at: AT }; dkQ.none++; return; }
    dkQ.failed++;
    const was = prevOut && prevOut.games && prevOut.games[gid] && prevOut.games[gid].dk;
    if (was && was.status === 200) { out.games[gid].dk = was; dkQ.kept++; }
    else out.games[gid].dk = { status: 'failed', at: AT, why: r.why || 'an answer that could not be read' };
  }));
  out.dk = dkQ;
  P.log(`DraftKings' player lines: ${dkQ.asked} games asked, ${dkQ.read} read (${dkQ.lines} main lines), ${dkQ.none} with none posted yet, ${dkQ.failed} failed${dkQ.kept ? ` (${dkQ.kept} earlier reads kept)` : ''}`);
  const same = prevOut && JSON.stringify(Object.assign({}, prevOut, { generated: null })) === JSON.stringify(Object.assign({}, out, { generated: null }));
  if (same) out.generated = prevOut.generated;
  if (!same) fs.writeFileSync(P.OUT_F, JSON.stringify(out));
  const nP = Object.values(out.games).reduce((a, r) => a + r.homeP.skaters.length + r.awayP.skaters.length, 0);
  P.log(`props.json: ${Object.keys(out.games).length} games through ${P.addDays(P.TODAY, 1)} projected (${nP} skaters)${out.skipped ? `, ${out.skipped} with no lineup from players.js` : ''}; ${same ? 'unchanged' : 'written'}`);
}
main().catch(e => { console.error(e); process.exit(1); });
