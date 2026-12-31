/**
 * Nachtläufe aus der Git-Historie (Plan 0066, E5), nur lesend: Lesungen, Katalog, Bestand und Ruhe je Commit, für das
 * Nachspielen (`lib/replay.ts`). Je Nacht ein `git ls-tree` und ein `git cat-file --batch`; ein `git show` je Datei wären
 * über 6.000 Prozesse. Unveränderte Lesungen bleiben von Nacht zu Nacht im Speicher.
 */
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import type { z } from "zod";
import { dataPath } from "../../../src/domain/data-path.ts";
import { inNetwork, type NetworkId } from "../../../src/domain/regions.ts";
import { OffersFile, ProvidersFile } from "../../../src/domain/schema.ts";
import { withoutGitEnv } from "../../lib/git-env.ts";
import { ProviderRaw, rawsOf } from "../lib/raw.ts";
import type { HistoryNight } from "../lib/replay.ts";
import { RestingFile } from "../lib/resting.ts";
import { ROOT } from "./files.ts";

/** So beginnt der Betreff jedes Nachtlaufs (`nightlyCommitMessage` in `lib/report.ts`) */
const SUBJECT = "data: Nachtlauf";
const CATALOG = "data/providers.yaml";
const RAW = /^data\/raw\/(.+)\.json$/;
// eine Nacht sind rund 4 MB, der Standardpuffer von execFileSync (1 MB) reicht nicht
const MAX_BUFFER = 256 * 1024 * 1024;

export interface NightCommit {
  sha: string;
  /** Zeitpunkt des Commits in UTC. Autorzeit, denn ein `pull --rebase` verschiebt die andere */
  at: string;
}

/** git im Repo `cwd`, ohne geerbte GIT_*-Variablen (CLAUDE.md, „git in Tests“) */
const git = (cwd: string, args: readonly string[], input = ""): Buffer =>
  execFileSync("git", args, { cwd, env: withoutGitEnv(), maxBuffer: MAX_BUFFER, input });

/**
 * Nachtläufe im Zeitraum, der älteste zuerst. `since` und `until` sind Anfänge von ISO-Zeitpunkten in UTC, beide
 * einschließlich: `until: "2026-12-26"` nimmt den ganzen Tag.
 */
export function nightCommits(o: {
  since: string;
  until?: string | undefined;
  cwd?: string;
  network?: NetworkId;
}): NightCommit[] {
  const cwd = o.cwd ?? ROOT;
  if (git(cwd, ["rev-parse", "--is-shallow-repository"]).toString("utf8").trim() === "true")
    throw new Error("flacher Klon: Nächte fehlten, ohne dass man es sähe; erst `git fetch --unshallow`");
  return git(cwd, [
    "log",
    "--reverse",
    "--format=%H%x09%aI%x09%s",
    "--",
    `data/${dataPath(o.network ?? "vgn", "offers.json")}`,
  ])
    .toString("utf8")
    .split("\n")
    .flatMap((line) => {
      const [sha, at, subject] = line.split("\t");
      if (sha === undefined || at === undefined || !subject?.startsWith(SUBJECT)) return [];
      return [{ sha, at: new Date(at).toISOString() }];
    })
    .filter(({ at }) => at >= o.since && (o.until === undefined || at.slice(0, o.until.length) <= o.until));
}

/** Inhalte zu Blob-Nummern in der Reihenfolge der Anfrage; je Eintrag `<oid> blob <größe>\n<inhalt>\n` */
function readBlobs(cwd: string, oids: readonly string[]): string[] {
  const out = git(cwd, ["cat-file", "--batch"], oids.map((oid) => `${oid}\n`).join(""));
  let at = 0;
  return oids.map((oid) => {
    const end = out.indexOf("\n", at);
    const [name, type, size] = out.toString("utf8", at, end).split(" ");
    if (name !== oid || type !== "blob") throw new Error(`git cat-file: unerwartete Antwort zu ${oid}`);
    const start = end + 1;
    at = start + Number(size) + 1;
    return out.toString("utf8", start, at - 1);
  });
}

/**
 * Prüft gegen das heutige Schema. Passt ein alter Stand nicht mehr, nennt der Fehler Commit, Datei und Feld; dann kommt
 * hierher die Umformung alter Stände, oder der Standard von `--seit` rückt vor (Plan 0066, E5).
 */
function checked<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const [issue] = r.error.issues;
  throw new Error(`${where} passt nicht zum Schema: ${issue?.path.join(".") || "ganze Datei"}: ${issue?.message}`);
}

/** Der Bestand eines Netzes in einem Commit, für den Verlauf der Lücken (Plan 0100, M3) */
export function offersAt(commit: string, network: NetworkId, cwd: string = ROOT): OffersFile {
  const path = `data/${dataPath(network, "offers.json")}`;
  const text = git(cwd, ["show", `${commit}:${path}`]).toString("utf8");
  return checked(OffersFile, JSON.parse(text), `${path} in ${commit}`);
}

/** Stände der Commits, einer nach dem anderen gelesen: Es liegt nie mehr als eine Nacht im Speicher */
export function* readNights(
  commits: readonly NightCommit[],
  cwd: string = ROOT,
  network: NetworkId = "vgn",
): Generator<HistoryNight> {
  const OFFERS = `data/${dataPath(network, "offers.json")}`;
  const RESTING = `data/${dataPath(network, "ruhend.json")}`;
  let known: ReadonlyMap<string, ProviderRaw> = new Map();
  for (const { sha } of commits) {
    const files = git(cwd, ["ls-tree", "-r", "-z", sha, "--", "data/raw", OFFERS, CATALOG, RESTING])
      .toString("utf8")
      .split("\0")
      .flatMap((entry) => {
        const [meta, path] = entry.split("\t");
        const oid = meta?.split(" ")[2];
        return oid !== undefined && path !== undefined ? [{ oid, path }] : [];
      });
    const wanted = files.filter((f) => !known.has(f.oid));
    const contents = readBlobs(
      cwd,
      wanted.map((f) => f.oid),
    );
    const texts = new Map(wanted.map((f, i) => [f.path, contents[i] ?? ""] as const));
    const where = (path: string) => `${path} in ${sha.slice(0, 8)}`;
    const text = (path: string): string => {
      const t = texts.get(path);
      if (t === undefined) throw new Error(`${where(path)} fehlt`);
      return t;
    };
    const seen = new Map<string, ProviderRaw>();
    const raws: Record<string, ProviderRaw> = {};
    for (const { oid, path } of files) {
      const id = RAW.exec(path)?.[1];
      if (id === undefined) continue;
      const raw = known.get(oid) ?? checked(ProviderRaw, JSON.parse(text(path)), where(path));
      seen.set(oid, raw);
      raws[id] = raw;
    }
    known = seen;
    const catalog = checked(ProvidersFile, parse(text(CATALOG)), where(CATALOG));
    yield {
      commit: sha.slice(0, 8),
      raws: rawsOf(catalog, network, raws),
      catalog: inNetwork(catalog, network),
      offers: checked(OffersFile, JSON.parse(text(OFFERS)), where(OFFERS)),
      ...(texts.has(RESTING) ? { resting: checked(RestingFile, JSON.parse(text(RESTING)), where(RESTING)) } : {}),
    };
  }
}
