'use strict';
const fs = require('fs');
const [JSF, BF] = process.argv.slice(2);
const J = JSON.parse(fs.readFileSync(JSF, 'utf8'));
const dv = new DataView(new ArrayBuffer(8));
const f = s => { dv.setBigUint64(0, BigInt(s)); return dv.getFloat64(0); };
const B = {};
for (const l of fs.readFileSync(BF, 'utf8').split('\n')) { if (!l || l[0] === '#') continue; const [k, raw, se, rho, pairs, games, bound] = l.split(' '); B[k] = { raw: f(raw), se: f(se), rho: f(rho), pairs: +pairs, games: +games, bound: bound === '1' }; }
let bad = [], fields = 0;
for (const k of new Set([...Object.keys(J), ...Object.keys(B)])) {
  if (!J[k] || !B[k]) { bad.push(`${k}: only in ${J[k] ? 'JS' : 'Blood'}`); continue; }
  for (const x of ['raw', 'se', 'rho', 'pairs', 'games', 'bound']) { fields++; if (J[k][x] !== B[k][x]) bad.push(`${k}.${x}: JS ${J[k][x]} Blood ${B[k][x]}`); }
}
console.log(`${Object.keys(J).length} JS entries, ${Object.keys(B).length} Blood entries, ${fields} fields compared, ${bad.length} differ`);
for (const b of bad.slice(0, 30)) console.log('  ' + b);
