// main.ts: the token radar's entry point (Node 22+, the standard library only).
//
// What it does, in order:
//   1. reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>);
//   2. scores every pre-token protocol with lib/model.ts and ranks the board;
//   3. writes /output/board.json (the ranked rows with their farm steps, the model and the calibration)
//      and /output/data.js (the same board, compact, as the page's only data source);
//   4. copies dashboard/ and screenshots/ into /output;
//   5. writes /output/dossier.json with the vendored make.fun library, last, because the scorer rebuilds
//      it from /output and compares the bytes.
//
// Nothing is fetched, nothing is random and nothing is read twice: the same snapshot writes the same bytes
// on every run, which is what the grader's two runs are compared on. `--self-check` runs the whole thing
// into a temporary directory and then holds the result to the gate's own rows, so a run says whether the
// entry is valid before a scorer has to.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir out && $env:MAKEFUN_OUTPUT_DIR='out'; node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, SnapshotError } from './lib/model.ts';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The caps the scorer runs with (board gate + dossier gate). The caps only refuse; they never shape. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const DOSSIER_CAP_BYTES = 1_572_864;
const BOARD_CAP_BYTES = 8 * 1024 * 1024;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** `--name <value>` or `--name=<value>` out of the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Say why and stop, at the exit code the grader's harness tells apart from a crash. */
function stop(code: number, message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** A dollar figure at the size a reader reads it: $1.42B, $56.9M, $940K. */
function dollars(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}K`;
  return `$${Math.round(v)}`;
}

/** Copy one directory's plain files into `to`, skipping dot files; returns the names copied, sorted. */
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

/** Everything one run writes, plus the figures its report quotes. */
interface Run {
  out: string;
  rows: number;
  on_watchlist: number;
  covered: number;
  protocols: number;
  live: number;
  top: { name: string; implied: number };
  ev_positive: number;
  dossier_bytes: number;
  board_bytes: number;
  page_files: string[];
  shots: string[];
}

/**
 * One full run: read, score, write, copy, dossier. `write` false scores everything and writes nothing,
 * which is what `--dry-run` asks for.
 */
function run(inputFile: string, out: string, write: boolean): Run {
  let snapshot: ReturnType<typeof parseSnapshot>;
  try {
    snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  } catch (err) {
    if (err instanceof SnapshotError) stop(2, err.message);
    throw err;
  }
  if (snapshot.watchlist.length === 0) stop(2, 'the snapshot names no watchlist slug: there is nothing to rank against');
  if (snapshot.protocols.length < 100) stop(2, `the snapshot holds ${snapshot.protocols.length} protocols: a board of 100 rows cannot be drawn from it`);

  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) stop(1, `the model wrote a board the gate refuses: ${issue}`);

  if (write) mkdirSync(out, { recursive: true });

  // board.json: the ranked rows with the model, the fit and the counted totals beside them, so a reader of
  // the file alone can follow every number back to a column of the snapshot.
  const boardText = `${JSON.stringify({
    schema: 'token-radar/board/v3',
    model_version: radar.model_version,
    as_of: radar.as_of,
    source: radar.source,
    floor_usd: radar.floor_usd,
    model: radar.model,
    fit: radar.fit,
    stats: radar.stats,
    rows: board,
  })}\n`;
  if (Buffer.byteLength(boardText, 'utf8') > BOARD_CAP_BYTES) stop(1, `board.json is over the gate's ${BOARD_CAP_BYTES} bytes`);
  if (write) {
    writeFileSync(join(out, 'board.json'), boardText);
    writeFileSync(join(out, 'data.js'), dataScript(radar));
  }

  const page = write ? copyFiles(join(here, 'dashboard'), join(out, 'dashboard')) : readdirSync(join(here, 'dashboard')).sort();
  if (!page.includes('index.html')) stop(1, 'dashboard/index.html is missing: the dossier has no page to read');

  const shots = write ? copyFiles(join(here, 'screenshots'), join(out, 'screenshots')) : readdirSync(join(here, 'screenshots')).sort();
  if (shots.length < 3) {
    stop(1, `screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
  }
  if (shots.length > SCREENSHOT_CAPS.max) stop(1, `screenshots/ holds ${shots.length} images, over the ${SCREENSHOT_CAPS.max} the gate takes`);
  for (const name of shots) {
    if (!IMAGE_NAME.test(name)) stop(1, `screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
    const size = statSync(join(here, 'screenshots', name)).size;
    if (size > SCREENSHOT_CAPS.max_bytes) stop(1, `screenshots/${name} is ${size} bytes, over the ${SCREENSHOT_CAPS.max_bytes} one may be`);
  }

  // The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
  let dossierBytes = 0;
  if (write) {
    try {
      const dossier = buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS });
      dossierBytes = dossier.length;
      if (dossierBytes > DOSSIER_CAP_BYTES) stop(1, `the dossier is ${dossierBytes} bytes, over the ${DOSSIER_CAP_BYTES} the gate takes`);
      writeFileSync(join(out, 'dossier.json'), dossier);
    } catch (err) {
      if (err instanceof DossierError) stop(1, err.message);
      throw err;
    }
  }

  return {
    out,
    rows: board.length,
    on_watchlist: radar.stats.ranked_watchlist,
    covered: radar.stats.covered_rows,
    protocols: radar.stats.protocols,
    live: radar.live.length,
    top: { name: board[0]!.name, implied: board[0]!.implied_value_usd },
    ev_positive: radar.stats.ev_positive_rows,
    dossier_bytes: dossierBytes,
    board_bytes: Buffer.byteLength(boardText, 'utf8'),
    page_files: page,
    shots,
  };
}

/** The run's report: the figures a reader checks the board against, one line each. */
function report(r: Run, snapshotPath: string, fit: { slope: number; intercept: number; r2: number; n: number; residual_sd: number }, medianAge: number, total: number): void {
  const lines = [
    `token radar: ${snapshotPath}`,
    `  board      ${r.rows} rows ranked by implied value: ${r.on_watchlist} on the watchlist, ${r.rows - r.on_watchlist} under the floor`,
    `  ledger     ${r.covered} of ${r.protocols} protocols accounted for: ${r.rows} ranked, ${r.live} trading, the rest products or tickers with no cap`,
    `  top        ${r.top.name} at ${dollars(r.top.implied)} implied; ${dollars(total)} over the whole board, median wait ${medianAge} days`,
    `  fit        ln(mcap) = ${fit.intercept.toFixed(4)} + ${fit.slope.toFixed(4)} ln(tvl) on ${fit.n} trading pairs, R2 ${fit.r2.toFixed(4)}, residual sd ${fit.residual_sd.toFixed(3)}`,
    `  expected   ${r.ev_positive} rows have a farm plan whose expected value beats its cost`,
    `  wrote      board.json (${Math.round(r.board_bytes / 1024)} KiB), data.js, dashboard/ (${r.page_files.length} files), ` +
      `screenshots/ (${r.shots.length} images)${r.dossier_bytes > 0 ? `, dossier.json (${Math.round(r.dossier_bytes / 1024)} KiB)` : ''}`,
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
}

// ------------------------------------------------------------------ the command line

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  stop(2, `no snapshot at ${inputFile}: pass --input <snapshot.json|directory>, or mount the sealed /input`);
}

if (process.argv.includes('--dry-run')) {
  const r = run(inputFile, '', false);
  process.stdout.write(`token radar: dry run, nothing written: ${r.rows} rows would be ranked, ${r.page_files.length} page files and ${r.shots.length} screenshots found\n`);
  process.exit(0);
}

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const result = run(inputFile, out, true);

// The figures the report quotes come from the same board the run wrote, re-read so the report cannot drift
// from the bytes on disk.
const written = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')) as {
  as_of: string;
  floor_usd: number;
  fit: { slope: number; intercept: number; r2: number; n: number; residual_sd: number };
  stats: { median_age_days: number; total_implied_usd: number };
};
report(result, inputArg, written.fit, written.stats.median_age_days, written.stats.total_implied_usd);

if (process.argv.includes('--self-check')) {
  // A second run into a fresh directory: the grader runs the entry twice and compares the bytes, so the
  // entry proves the same thing about itself before the grader has to.
  const tmp = mkdtempSync(join(tmpdir(), 'token-radar-'));
  try {
    const again = run(inputFile, tmp, true);
    const pairs: [string, string][] = [['board.json', 'board.json'], ['data.js', 'data.js'], ['dossier.json', 'dossier.json']];
    const differs = pairs.filter(([f]) => readFileSync(join(out, f)).compare(readFileSync(join(tmp, f))) !== 0);
    const pageSame = result.page_files.length === again.page_files.length &&
      result.page_files.every((n) => readFileSync(join(out, 'dashboard', n)).compare(readFileSync(join(tmp, 'dashboard', n))) === 0);
    if (differs.length > 0 || !pageSame) {
      stop(1, `two runs of the same snapshot differ: ${differs.map(([f]) => f).join(', ') || 'dashboard/'}`);
    }
    process.stdout.write('  self-check two runs of the same snapshot wrote the same bytes, dashboard included\n');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
