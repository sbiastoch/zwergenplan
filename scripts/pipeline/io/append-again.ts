/**
 * Was ein Lauf von Pflege oder Entdecken an den Katalog hängte, neu auf `main` setzen (Plan 0104, E7), wenn das Nachholen
 * an einem Konflikt scheitert oder `main` inzwischen etwas dagegen hat. So kostet ein Konflikt nur die betroffene Seite
 * oder den betroffenen Anbieter und nicht den Lauf. Zwei Entdecken nebeneinander stoßen immer zusammen, denn beide hängen
 * am Ende des Katalogs an. Gelesen wird aus den Commits des Laufs, denn `angehaengt.json` nennt auch Seiten, die das
 * Größenbudget verwarf.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { catalogDiff, isAppendable } from "../lib/catalog-diff.ts";
import { appendEntries, appendProgramme } from "../lib/catalog-yaml.ts";
import { reservedIds } from "../lib/discover.ts";
import { DiscoverState } from "../lib/discover-state.ts";
import { addKlaerfall } from "../lib/klaerfall.ts";
import { messageWithPages, rejectedUrls, seiteKey, stateMessageWithCount } from "../lib/pflege.ts";
import { writeJson } from "./files.ts";
import { commitWith, type Git } from "./publish.ts";

const CATALOG_PATH = "data/providers.yaml";
const COST_PATH = "data/kosten.csv";

/** Was hier vom Katalog zählt; seine Form prüft `data:validate` */
const Entries = z.array(
  z.looseObject({
    id: z.string(),
    publicId: z.string().optional(),
    name: z.string().optional(),
    url: z.string().optional(),
    programme: z
      .array(
        z.looseObject({
          url: z.string(),
          use: z.string().optional(),
          auto: z.string().optional(),
          blocked: z.unknown().optional(),
        }),
      )
      .optional(),
  }),
);
type Entries = z.infer<typeof Entries>;
type Page = NonNullable<Entries[number]["programme"]>[number];

/** geprüft, aber unverändert zurück: Zod stellte die Felder um, die es kennt, und so stünden sie dann im Katalog */
const catalogAt = (git: Git, ref: string): Entries => {
  const catalog = parse(git(["show", `${ref}:${CATALOG_PATH}`]));
  Entries.parse(catalog);
  return catalog;
};
const pagesOf = (catalog: Entries, id: string): Page[] => catalog.find((p) => p.id === id)?.programme ?? [];
/** wie `crawlScope`: Eine Info-Seite liest niemand, es sei denn, sie ist gesperrt; dann bleibt sie es */
const isOpenInfo = (g: Page) => g.use === "info" && !g.blocked;
/** ohne die offenen Info-Seiten von `id`: Eine davon hängt die Pflege noch einmal an, als Terminseite */
const keysOf = (catalog: Entries, id?: string) =>
  new Set(
    catalog.flatMap((p) => (p.programme ?? []).flatMap((g) => (p.id === id && isOpenInfo(g) ? [] : [seiteKey(g.url)]))),
  );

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

interface RunCommits {
  /** Pflege: Seiten an bekannten Anbietern */
  appends: Array<{ id: string; message: string; pages: Page[] }>;
  /** Entdecken: neue Anbieter, je einer mit seinen Rohdaten in einem Commit */
  news: Array<{ entry: Entries[number]; message: string; sha: string }>;
  /** Zustand und Kosten; ohne Commit dafür bleibt beides wie auf `main` */
  state?: { message: string; files: Map<string, DiscoverState>; costs: string[] };
}

/** Anhänge, neue Anbieter und Zustand aus den Commits `base..head` */
function readCommits(git: Git, base: string, head: string): RunCommits {
  const out: RunCommits = { appends: [], news: [] };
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
      for (const entry of after.filter((p) => d.added.includes(p.id))) out.news.push({ entry, message, sha });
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
 * des Nachholens. Ohne Konflikt ist das nur nötig, wenn `main` etwas davon nicht mehr will: abgelehnt, inzwischen selbst
 * im Katalog (eine Seite bei welchem Anbieter auch immer), oder der Anbieter wird nicht mehr gecrawlt. Ein neuer
 * Anbieter, von dem eine Seite inzwischen dort steht, ist derselbe noch einmal und entfällt ganz. Ist nur seine ID
 * vergeben, wartet er als Klärfall: Der nächste Lauf prüft ihn wieder und gibt ihm eine freie.
 */
export function appendAgain(o: { git: Git; root: string; base: string; head: string; isConflict: boolean }): void {
  const { git, root } = o;
  const main = "FETCH_HEAD";
  const catalog = catalogAt(git, main);
  const rejections = rejectionsAt(git, main);
  const isRejected = rejectedUrls([...rejections.values()]);
  const start = catalogAt(git, o.base);
  const isFree = (url: string, id?: string) =>
    !isRejected(url) && (keysOf(start, id).has(seiteKey(url)) || !keysOf(catalog, id).has(seiteKey(url)));
  const isWanted = (id: string, { url }: Page) =>
    isFree(url, id) &&
    !pagesOf(catalog, id).some((g) => !isOpenInfo(g) && seiteKey(g.url) === seiteKey(url)) &&
    catalog.some((p) => p.id === id && isAppendable(p));
  const reserved = reservedIds([...rejections.values()]);
  const isTaken = ({ id, publicId }: Entries[number]) =>
    catalog.some((p) => p.id === id || (publicId !== undefined && p.publicId === publicId));
  const isOther = ({ id, publicId, url, programme = [] }: Entries[number]) =>
    !reserved.ids.has(id) &&
    !(publicId !== undefined && reserved.publicIds.has(publicId)) &&
    !(url !== undefined && isRejected(url)) &&
    programme.every((g) => isFree(g.url));
  const run = readCommits(git, o.base, o.head);
  const others = run.news.filter(({ entry }) => isOther(entry));
  const news = others.filter(({ entry }) => !isTaken(entry));
  const isSettled =
    news.length === run.news.length && run.appends.every(({ id, pages }) => pages.every((g) => isWanted(id, g)));
  if (!o.isConflict && isSettled) return;

  git(["checkout", "-q", "-B", "main", main]);
  for (const { entry, message, sha } of news) {
    const file = join(root, CATALOG_PATH);
    writeFileSync(file, appendEntries(readFileSync(file, "utf8"), [entry]));
    git(["checkout", "-q", sha, "--", `data/raw/${entry.id}.json`]);
    git(["add", "--", CATALOG_PATH]);
    commitWith(git, message);
  }
  let count = news.length;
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
  const waiting = others.filter(({ entry }) => isTaken(entry));
  const first = [...run.state.files.keys()][0];
  for (const [path, state] of run.state.files) {
    const own = waiting.filter(({ message }) => {
      const region = `data/discover/${/^data: neuer Anbieter \S+ \((\S+)\)/.exec(message)?.[1]}.json`;
      return (run.state?.files.has(region) ? region : first) === path;
    });
    const next = own.reduce((s, { entry, message }) => {
      const url = /^Fund-URL: (\S+)$/m.exec(message)?.[1] ?? entry.url;
      const day = entry.programme?.find((g) => g.auto)?.auto;
      if (!url || !day) return s;
      const find = { name: entry.name ?? entry.id, url, warum: "schon einmal geprüft", quelle: "klaerfall" };
      return addKlaerfall(s, find, `ID ${entry.id} inzwischen vergeben`, "lauf", day);
    }, state);
    writeJson(join(root, path), { ...next, abgelehnt: rejections.get(path)?.abgelehnt ?? state.abgelehnt });
  }
  const costs = join(root, COST_PATH);
  const old = readFileSync(costs, "utf8");
  if (run.state.costs.length > 0)
    writeFileSync(costs, `${old}${old.endsWith("\n") ? "" : "\n"}${run.state.costs.join("\n")}\n`);
  git(["add", "-A", "--", "data/discover", COST_PATH]);
  if (git(["diff", "--cached", "--name-only"]) !== "") commitWith(git, stateMessageWithCount(run.state.message, count));
}
