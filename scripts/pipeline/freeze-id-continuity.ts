/**
 * Eine Nacht als Testfall einfrieren (Plan 0049, Nachtrag 2, B7; Plan 0066, E7). Aufruf:
 * `node scripts/pipeline/freeze-id-continuity.ts [--commit <sha>] [--only <anbieter,…>] [--out <ordner>]`
 *
 * Quelle ist der letzte Nachtlauf, also der letzte Commit, der `data/offers.json` änderte (aus git, nicht aus dem
 * Arbeitsbaum, damit Eingabe und Ergebnis zusammenpassen), mit `--commit` der letzte bis zu diesem Commit. Nach
 * `scripts/pipeline/fixtures/id-continuity/` oder `--out`:
 * - `raw.json.gz`: `data/raw/*.json` dieses Commits, je Anbieter-ID;
 * - `providers.yaml.gz`: `data/providers.yaml` dieses Commits;
 * - `offers.json.gz`: `data/offers.json` dieses Commits, das Ergebnis des Laufs;
 * - `offers-before.json.gz`: `data/offers.json` davor, der Vorstand des Laufs;
 * - `free-days.json.gz`: die freien Tage des Nachtlaufs (OpenHolidays über den Cache, Spanne wie in `io/nightly.ts`);
 * - `ruhend.json.gz`: `data/ruhend.json` vor dem Lauf, die Ruhe seines Builds (Plan 0061, E2); fehlt sie, die leere;
 * - `ruhend-after.json.gz`: `data/ruhend.json` nach dem Lauf, passend zum Fixpunkt (Vorstand = Ergebnis);
 * - `meta.json`: `today` und `generatedAt` des Laufs (`horizon.from`, `generatedAt` aus seinem Ergebnis), der Commit.
 * So baut der Test den Lauf mit demselben Stichtag nach, und ein erneutes Einfrieren ohne neuen Lauf ändert nichts.
 * gzip (Stufe 9, ohne Zeitstempel im Kopf) hält die rund 3,7 MB im Repo bei rund 0,4 MB und die Bytes reproduzierbar.
 * Mit `--only` stehen überall nur diese Anbieter, das sind wenige Kilobyte; `--out` ist dann Pflicht. Gelesen wird mit
 * `frozen-night.ts`.
 *
 * Nicht nach jedem Nachtlauf nötig. Neu einfrieren, wenn eine Änderung am Build-Code IDs gewollt kostet (Begründung
 * im Commit) oder wenn sich das Format von `data/raw` ändert und die Fixture nicht mehr einliest. Das zweite hilft nur
 * mit einer Nacht im neuen Format: Die Lesungen kommen unverändert aus git.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { parse, stringify } from "yaml";
import { inNetwork } from "../../src/domain/regions.ts";
import { OffersFile, ProvidersFile } from "../../src/domain/schema.ts";
import { withoutGitEnv } from "../lib/git-env.ts";
import { ROOT } from "./io/files.ts";
import { freeDaysIn } from "./io/holidays.ts";
import { nightlyWindow } from "./lib/build-offers.ts";
import { RestingFile } from "./lib/resting.ts";

const { values } = parseArgs({
  options: { commit: { type: "string" }, only: { type: "string" }, out: { type: "string" } },
});
const only = values.only?.split(",");
// sonst stünden in der Fixture des ID-Gates nur noch diese Anbieter, und `id-continuity.test.ts` bliebe grün
if (only && values.out === undefined) throw new Error("--only braucht --out");
const OUT = values.out === undefined ? join(ROOT, "scripts/pipeline/fixtures/id-continuity") : resolve(values.out);
// offers.json ist größer als der Standardpuffer von execFileSync (1 MB); eigenes `cwd`, also ohne geerbte GIT_*
// (CLAUDE.md, „git in Tests“): Aus einem Hook gestartet läse es sonst das Repo des Hooks statt ROOT
const run = (...args: string[]) =>
  execFileSync("git", args, { cwd: ROOT, env: withoutGitEnv(), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

const commit = run("log", "-1", "--format=%h", values.commit ?? "HEAD", "--", "data/offers.json").trim();
const show = (rev: string, path: string) => run("show", `${rev}:${path}`);
const offers = show(commit, "data/offers.json");
const after = OffersFile.parse(JSON.parse(offers));
const today = after.horizon.from;
const span = nightlyWindow(today).freeDaysSpan;
const freeDays = await freeDaysIn("vgn")(span.from, span.to);

/** nur `vgn`: Katalog und Lesungen sind allen Netzen gemeinsam (Plan 0078, E3) */
const own = new Set(inNetwork(ProvidersFile.parse(parse(show(commit, "data/providers.yaml"))), "vgn").map((p) => p.id));
const raws: Record<string, unknown> = {};
for (const f of run("ls-tree", "--name-only", `${commit}:data/raw`)
  .split("\n")
  .filter((n) => n.endsWith(".json"))
  .sort()) {
  const id = f.slice(0, -".json".length);
  if (!own.has(id)) continue;
  if (!only || only.includes(id)) raws[id] = JSON.parse(show(commit, `data/raw/${f}`));
}
const unknown = only?.filter((id) => !(id in raws)) ?? [];
if (unknown.length > 0) throw new Error(`--only: ohne Lesung in ${commit}: ${unknown.join(", ")}`);

/** `data/ruhend.json` eines Commits, sonst die leere Ruhe (Plan 0061, E2) */
function restingAt(rev: string): string {
  const listed = run("ls-tree", "--name-only", rev, "data/").split("\n");
  return listed.includes("data/ruhend.json")
    ? show(rev, "data/ruhend.json")
    : JSON.stringify({ generatedAt: after.generatedAt, entries: [] });
}

// Auf die gewählten Anbieter gekürzt; ohne `--only` bleibt der Text aus git, wie er ist
const shorten = <T extends { providerId: string }>(rows: readonly T[]) =>
  rows.filter((r) => only?.includes(r.providerId));
const offersOf = (text: string) => {
  if (!only) return text;
  const file = OffersFile.parse(JSON.parse(text));
  return JSON.stringify({ ...file, offers: shorten(file.offers) });
};
const restingOf = (text: string) => {
  if (!only) return text;
  const file = RestingFile.parse(JSON.parse(text));
  return JSON.stringify({ ...file, entries: shorten(file.entries) });
};
const catalogOf = (text: string) => {
  const catalog = ProvidersFile.parse(parse(text));
  if (!only && own.size === catalog.length) return text;
  return stringify(catalog.filter((p) => own.has(p.id) && (!only || only.includes(p.id))));
};

const gz = (name: string, text: string) => {
  const bytes = gzipSync(text, { level: 9 });
  writeFileSync(join(OUT, name), bytes);
  return bytes.length;
};
mkdirSync(OUT, { recursive: true });
const sizes = {
  "raw.json.gz": gz("raw.json.gz", JSON.stringify(raws)),
  "providers.yaml.gz": gz("providers.yaml.gz", catalogOf(show(commit, "data/providers.yaml"))),
  "offers.json.gz": gz("offers.json.gz", offersOf(offers)),
  "offers-before.json.gz": gz("offers-before.json.gz", offersOf(show(`${commit}^`, "data/offers.json"))),
  "free-days.json.gz": gz("free-days.json.gz", JSON.stringify(freeDays)),
  "ruhend.json.gz": gz("ruhend.json.gz", restingOf(restingAt(`${commit}^`))),
  "ruhend-after.json.gz": gz("ruhend-after.json.gz", restingOf(restingAt(commit))),
};
const meta = { today, generatedAt: after.generatedAt, commit };
// Einrückung wie Biome, das scripts/ prüft
writeFileSync(join(OUT, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
for (const [name, n] of Object.entries(sizes)) process.stdout.write(`${name}: ${(n / 1024).toFixed(0)} KB\n`);
process.stdout.write(
  `Lauf ${commit}: today ${today}, generatedAt ${after.generatedAt}, ${Object.keys(raws).length} Anbieter\n`,
);
