// Runway: a pre-token radar. Reads the sealed snapshot, ranks protocols with no token by an implied
// value priced off protocols that already trade, and writes the board, the page's data and the dossier.
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, type Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const flag = process.argv.indexOf('--input');
const given = flag >= 0 ? process.argv[flag + 1]! : '/input';
const input = given.endsWith('.json') ? given : join(given, 'snapshot.json');
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapshot = JSON.parse(readFileSync(input, 'utf8')) as Snapshot;
const { board, data } = buildRadar(snapshot);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);
for (const dir of ['dashboard', 'screenshots']) {
  mkdirSync(join(out, dir), { recursive: true });
  for (const name of readdirSync(join(here, dir)).sort()) {
    if (!name.startsWith('.')) copyFileSync(join(here, dir, name), join(out, dir, name));
  }
}
// Last, because the scorer rebuilds the dossier from these files and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: 65_536 }));
console.log(`runway: ${board.length} pre-token rows, ${data.live.length} trading comparables`);
