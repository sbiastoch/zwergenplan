/**
 * Die Anhänge eines Pflegelaufs neu auf `main` setzen (Plan 0104, E7), wenn das Nachholen an einem Konflikt scheitert
 * oder `main` inzwischen etwas gegen eine Seite hat. So kostet ein Konflikt nur die betroffene Seite und nicht den Lauf.
 * Gelesen wird aus den Commits des Laufs, denn `angehaengt.json` nennt auch Seiten, die das Größenbudget verwarf.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { catalogDiff, isAppendable } from "../lib/catalog-diff.ts";
import { appendProgramme } from "../lib/catalog-yaml.ts";
import { DiscoverState } from "../lib/discover-state.ts";
import { messageWithPages, rejectedUrls, seiteKey, stateMessageWithCount } from "../lib/pflege.ts";
import { writeJson } from "./files.ts";
import { commitWith, type Git } from "./publish.ts";

const CATALOG_PATH = "data/providers.yaml";
const COST_PATH = "data/kosten.csv";

/** Was hier vom Katalog zählt; seine Form prüft `data:validate` */
const Entries = z.array(
  z.looseObject({ id: z.string(), programme: z.array(z.looseObject({ url: z.string() })).optional() }),
);
type Entries = z.infer<typeof Entries>;
type Page = NonNullable<Entries[number]["programme"]>[number];

const catalogAt = (git: Git, ref: string): Entries => Entries.parse(parse(git(["show", `${ref}:${CATALOG_PATH}`])));
const pagesOf = (catalog: Entries, id: string): Page[] => catalog.find((p) => p.id === id)?.programme ?? [];
const keysOf = (catalog: Entries) => new Set(catalog.flatMap((p) => (p.programme ?? []).map((g) => seiteKey(g.url))));

const stateFiles = (git: Git, ref: string): string[] =>
  git(["ls-tree", "--name-only", ref, "data/discover/"])
    .split("\n")
    .filter((path) => path.endsWith(".json"));

/** Vom Zustand auf `main` zählt nur `abgelehnt`: Ein Feld, das dieser Code noch nicht kennt, hält den Lauf nicht auf */
const Rejections = z.looseObject({ abgelehnt: DiscoverState.shape.abgelehnt });
const rejectionsAt = (git: Git, ref: string) =>
  new Map(stateFiles(git, ref).map((path) => [path, Rejections.parse(JSON.parse(git(["show", `${ref}:${path}`])))]));

const statesAt = (git: Git, ref: string): Map<string, DiscoverState> =>
  new Map(stateFiles(git, ref).map((path) => [path, DiscoverState.parse(JSON.parse(git(["show", `${ref}:${path}`])))]));

interface PflegeCommits {
  appends: Array<{ id: string; message: string; pages: Page[] }>;
  /** Zustand und Kosten; ohne Commit dafür bleibt beides wie auf `main` */
  state?: { message: string; files: Map<string, DiscoverState>; costs: string[] };
}

/** Anhänge und Zustand aus den Commits `base..head` */
function readCommits(git: Git, base: string, head: string): PflegeCommits {
  const out: PflegeCommits = { appends: [] };
  let before = catalogAt(git, base);
  for (const sha of git(["rev-list", "--reverse", `${base}..${head}`]).split("\n")) {
    const message = git(["log", "-1", "--format=%B", sha]);
    const paths = git(["show", "--name-only", "--format=", sha]).split("\n");
    if (paths.includes(CATALOG_PATH)) {
      const after = catalogAt(git, sha);
      const d = catalogDiff(before, after, { allowProgrammeAppend: true });
      if (!d.ok) throw new Error(`G2: ${d.errors.join("; ")}`);
      for (const { id, urls } of d.appended)
        out.appends.push({ id, message, pages: pagesOf(after, id).slice(-urls.length) });
      before = after;
    } else {
      const old = git(["show", `${base}:${COST_PATH}`]).split("\n");
      const all = statesAt(git, sha);
      out.state = {
        message,
        files: new Map([...all].filter(([path]) => paths.includes(path))),
        costs: git(["show", `${sha}:${COST_PATH}`])
          .split("\n")
          .slice(old.length),
      };
    }
  }
  return out;
}

/**
 * Setzt den Lauf `base..head` auf `FETCH_HEAD` neu auf, wenn es sein muss; der Arbeitsbaum steht dabei auf dem Ergebnis
 * des Nachholens. Ohne Konflikt ist das nur nötig, wenn `main` eine der Seiten nicht mehr will: abgelehnt, inzwischen
 * selbst im Katalog (bei welchem Anbieter auch immer), oder der Anbieter wird nicht mehr gecrawlt.
 */
export function appendAgain(o: { git: Git; root: string; base: string; head: string; isConflict: boolean }): void {
  const { git, root } = o;
  const main = "FETCH_HEAD";
  const catalog = catalogAt(git, main);
  const rejections = rejectionsAt(git, main);
  const isRejected = rejectedUrls([...rejections.values()]);
  const before = keysOf(catalogAt(git, o.base));
  const now = keysOf(catalog);
  const isWanted = (id: string, { url }: Page) =>
    !isRejected(url) &&
    (before.has(seiteKey(url)) || !now.has(seiteKey(url))) &&
    !pagesOf(catalog, id).some((g) => seiteKey(g.url) === seiteKey(url)) &&
    catalog.some((p) => p.id === id && isAppendable(p));
  const run = readCommits(git, o.base, o.head);
  if (!o.isConflict && run.appends.every(({ id, pages }) => pages.every((g) => isWanted(id, g)))) return;

  git(["checkout", "-q", "-B", "main", main]);
  let count = 0;
  for (const { id, message, pages } of run.appends) {
    const wanted = pages.filter((g) => isWanted(id, g));
    if (wanted.length === 0) continue;
    const file = join(root, CATALOG_PATH);
    writeFileSync(file, appendProgramme(readFileSync(file, "utf8"), id, wanted));
    git(["add", "--", CATALOG_PATH]);
    commitWith(git, messageWithPages(message, new Set(wanted.map((g) => g.url))));
    count += wanted.length;
  }
  if (!run.state) return;
  // `abgelehnt` pflegt ein Mensch: Es gilt immer der Stand von `main`, der Lauf kennt nur den von seinem Beginn
  for (const [path, state] of run.state.files)
    writeJson(join(root, path), { ...state, abgelehnt: rejections.get(path)?.abgelehnt ?? state.abgelehnt });
  const costs = join(root, COST_PATH);
  const old = readFileSync(costs, "utf8");
  if (run.state.costs.length > 0)
    writeFileSync(costs, `${old}${old.endsWith("\n") ? "" : "\n"}${run.state.costs.join("\n")}\n`);
  git(["add", "-A", "--", "data/discover", COST_PATH]);
  if (git(["diff", "--cached", "--name-only"]) !== "") commitWith(git, stateMessageWithCount(run.state.message, count));
}
