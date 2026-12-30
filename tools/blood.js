/* The job's steps that have a Blood build (blood/, CLAUDE.md "Blood"): tools/players.js's daily run and the numbers of
   tools/props.js's. Where NHL_BLOOD names the built binary (the workflow builds it first), the step is Blood's; without it, or
   where the binary fails, the JavaScript runs as it always did, a warning said, so a toolchain in pre-alpha can never stop a
   publish. Exit 3 from the binary is a case it leaves to the JavaScript on purpose (no players.json yet, no ledger yet).
   NHL_BLOOD_CHECK=1 (the simulation's step in the workflow) runs both and fails unless Blood wrote what the JavaScript writes,
   byte for byte: the check that the port is the same tool on every day the simulation plays. */
const fs = require('fs');
const { spawnSync } = require('child_process');

const binary = () => (process.env.NHL_BLOOD && fs.existsSync(process.env.NHL_BLOOD)) ? process.env.NHL_BLOOD : null;
const checking = () => process.env.NHL_BLOOD_CHECK === '1';
const warn = m => { console.log(m); if (process.env.GITHUB_ACTIONS) console.log(`::warning title=nhl blood::${m}`); };

/* run the binary's tool; true where it did the step */
function run(tool, env) {
  const b = binary(); if (!b) return false;
  const r = spawnSync(b, [tool], { stdio: 'inherit', env: Object.assign({}, process.env, env) });
  if (r.status === 0) return true;
  if (r.status === 3) { console.log(`Blood's ${tool} leaves this run to the JavaScript`); return false; }
  const why = r.error ? r.error.message : r.signal || `exit ${r.status}`;
  if (checking()) throw new Error(`Blood's ${tool} failed (${why})`);
  warn(`Blood's ${tool} failed (${why}): the JavaScript runs instead`);
  return false;
}

const snap = files => files.map(f => fs.existsSync(f) ? fs.readFileSync(f) : null);
const put = (files, s) => files.forEach((f, i) => { if (s[i] === null) { if (fs.existsSync(f)) fs.unlinkSync(f); } else fs.writeFileSync(f, s[i]); });
/* the first place two texts part, for the message */
const where = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `at byte ${i}: Blood …${b.slice(Math.max(0, i - 80), i + 60)}… JavaScript …${a.slice(Math.max(0, i - 80), i + 60)}…`; };

/* A whole step: Blood's, or (checking) Blood's set aside, the JavaScript's run, and the two compared; `strip` takes out of a file
   what may differ in time alone. Returns true where Blood's files stand and the JavaScript need not run. */
function step(tool, files, env, js, strip = x => x) {
  if (!binary()) { js(); return; }
  if (!checking()) { if (!run(tool, env)) js(); return; }
  const before = snap(files);
  const ok = run(tool, env);
  const blood = snap(files);
  put(files, before);
  js();
  if (!ok) return;
  const after = snap(files);
  files.forEach((f, i) => {
    const a = after[i] === null ? '' : strip(after[i].toString('utf8')), b = blood[i] === null ? '' : strip(blood[i].toString('utf8'));
    if (a !== b) throw new Error(`Blood's ${tool} wrote ${f} other than the JavaScript does, ${where(a, b)}`);
  });
  console.log(`Blood's ${tool}: the same files as the JavaScript's (${files.length})`);
}

module.exports = { binary, checking, run, step, snap, put, where, warn };
