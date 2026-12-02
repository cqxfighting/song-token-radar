// main.ts: the token radar's entry point (Node 22+, the standard library only).
//
// What it does, in order:
//   1. reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>);
//   2. scores every pre-token protocol with lib/model.ts and ranks the board;
//   3. writes /output/board.json (the ranked rows with their farm steps) and /output/data.js (the same
//      board, compact, as the page's only data source);
//   4. copies dashboard/ and screenshots/ into /output;
//   5. writes /output/dossier.json with the vendored make.fun library, last, because the scorer rebuilds
//      it from /output and compares the bytes.
//
// Nothing is fetched, nothing is randomised and nothing is read twice: the same snapshot writes the same
// bytes on every run, which is what the grader's two runs are compared on.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir out && $env:MAKEFUN_OUTPUT_DIR='out'; node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, SnapshotError } from './lib/model.ts';
import { buildDossier, DossierError } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The caps the scorer runs with (board gate + dossier gate). The caps only refuse; they never shape. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** `--name <value>` or `--name=<value>` out of the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Say why and stop, with the exit code the gate's harness tells apart from a crash. */
function stop(code: number, message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  stop(2, `no snapshot at ${inputFile}: pass --input <snapshot.json|directory>, or mount the sealed /input`);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

let snapshot: ReturnType<typeof parseSnapshot>;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
} catch (err) {
  if (err instanceof SnapshotError) stop(2, err.message);
  throw err;
}

const { board, radar, calibration } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) stop(1, `the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });

// board.json: the ranked rows, farm steps included, one object with the model and the calibration beside
// them so a reader of the file alone can see where every number came from.
const boardDocument = {
  schema: 'token-radar/board/v2',
  model_version: radar.model_version,
  as_of: radar.as_of,
  source: radar.source,
  floor_usd: radar.floor_usd,
  model: radar.model,
  calibration: radar.calibration,
  stats: radar.stats,
  rows: board,
};
writeFileSync(join(out, 'board.json'), `${JSON.stringify(boardDocument)}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's plain files into `to`, skipping dot files; returns the names copied. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const page = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
if (!page.includes('index.html')) stop(1, 'dashboard/index.html is missing: the dossier has no page to read');
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  stop(1, `screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
}
if (shots.length > SCREENSHOT_CAPS.max) stop(1, `screenshots/ holds ${shots.length} images, over the ${SCREENSHOT_CAPS.max} the gate takes`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) stop(1, `screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const size = statSync(join(out, 'screenshots', name)).size;
  if (size > SCREENSHOT_CAPS.max_bytes) stop(1, `screenshots/${name} is ${size} bytes, over the ${SCREENSHOT_CAPS.max_bytes} one may be`);
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
let dossierBytes = 0;
try {
  const dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS });
  dossierBytes = dossier.length;
  writeFileSync(join(out, 'dossier.json'), dossier);
} catch (err) {
  if (err instanceof DossierError) stop(1, err.message);
  throw err;
}

const m = (v: number): string => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${v}`);
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows ranked (${radar.stats.early_rows} under the ${m(snapshot.floor_usd)} floor), ` +
    `${radar.live.length} trading protocols kept beside the board\n` +
    `token radar: ${calibration.bands.filter((b) => b.source === 'band').length}/${calibration.bands.length} TVL bands calibrated on ` +
    `${calibration.pooled_n} trading records, pooled median multiple ${radar.calibration.pooled_median}\n` +
    `token radar: top of the board ${board[0]!.name} at ${m(board[0]!.implied_value_usd)} implied, ` +
    `${m(radar.stats.total_implied_usd)} implied over the whole board, median age ${radar.stats.median_age_days} days\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${page.length} files), screenshots/ (${shots.length} images), ` +
    `dossier.json (${Math.round(dossierBytes / 1024)} KiB)\n`,
);
