// legs.json -> legs.txt for the Blood port: floats as their exact 64-bit patterns (decimal u64), kinds and clubs as indexes
'use strict';
const fs = require('fs');
const [IN, OUT] = process.argv.slice(2);
const KINDS = ['F:g', 'F:a', 'F:pts', 'F:s', 'F:bs', 'D:g', 'D:a', 'D:pts', 'D:s', 'D:bs', 'G:sv'];
const dv = new DataView(new ArrayBuffer(8));
const bits = x => { dv.setFloat64(0, x); return dv.getBigUint64(0).toString(); };
const L = JSON.parse(fs.readFileSync(IN, 'utf8'));
const out = [`N ${L.games.length}`];
for (const g of L.games) {
  const side = t => { if (t === g.home) return 0; if (t === g.away) return 1; throw new Error('item off both clubs ' + g.id); };
  const T = g.team;
  let line = `G ${g.id} ${g.items.length} ${T ? 1 : 0}`;
  if (T) line += ` ${side(T.fav)} ` + [T.mlh, T.mla, T.pl, T.pld, T.tot].map(([p, y]) => `${bits(p)} ${y}`).join(' ');
  out.push(line);
  for (const [k, pid, team, p, y] of g.items) { const ki = KINDS.indexOf(k); if (ki < 0) throw new Error(k); out.push(`I ${ki} ${pid} ${side(team)} ${bits(p)} ${y}`); }
}
fs.writeFileSync(OUT, out.join('\n') + '\n');
