/**
 * Mitschnitt gelungener Antworten in einem Ordner (Plan 0104, E11): Zwei Fassungen des Codes lesen damit dieselben
 * Seiten, und was sich unterscheidet, liegt am Code. Liegt eine Antwort da, kommt sie ohne Anfrage und ohne Warten von
 * dort. Ohne `startRecording` tut dieses Modul nichts.
 *
 * Aufgehoben werden ganze Seiten fremder Anbieter. Deshalb liegt der Ordner nie im Repo, und er kommt in kein Artefakt.
 *
 * Der Schlüssel einer Antwort enthält alles, wovon sie abhängt, auch die Prüfsumme des Codes, der sie holt: Ändert der
 * sich, holt jede Fassung ihre Antworten selbst. Im Zweifel steht eher zu viel darin, das kostet nur eine Anfrage.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { z } from "zod";
import { importsOf } from "../../lib/import-graph.ts";
import { botWall, isFile, programmeText } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { hostOf } from "../lib/url.ts";
import type { Turned } from "./browser-turn.ts";

const REPO = resolve(import.meta.dirname, "../../..");

/** `import type` lädt nichts */
const TYPE_ONLY = /^(?:import|export) type\b[^;"]*\bfrom "[^"]*";/gm;

/** Diese Dateien (Pfade im Repo) und alles, was sie zur Laufzeit laden, ohne Pakete */
export function filesBehind(entries: readonly string[], root = REPO): string[] {
  const found = new Set(entries);
  // ein Set liefert beim Durchlaufen auch, was unterwegs dazukommt
  for (const file of found)
    for (const next of importsOf(file, readFileSync(join(root, file), "utf8").replace(TYPE_ONLY, ""))) found.add(next);
  return [...found].sort();
}

const IO = "scripts/pipeline/io";
/** Mit ihm wechseln Playwright samt Browser und der Parser der Seiten */
const LOCKFILE = "pnpm-lock.yaml";
/** Von welchem Code eine Antwort abhängt */
const CODE = {
  http: () => [`${IO}/http.ts`],
  // `browser-turn.ts` nennt, wie lange eine Seite Zeit zum Nachladen hat
  seite: () => [`${IO}/browser.ts`, `${IO}/browser-turn.ts`, LOCKFILE],
  // Welcher Knopf dran ist und ob ein Klick etwas brachte, entscheidet viel mehr Code
  liste: (root: string) => [...filesBehind([`${IO}/browser.ts`, "scripts/pipeline/lib/list-pages.ts"], root), LOCKFILE],
} satisfies Record<string, (root: string) => string[]>;

// Zustand des Prozesses, also eines Laufs, wie in `io/http.ts`
let tape:
  | {
      dir: string;
      root: string;
      sums: Map<string, string>;
      /** Merkzettel der Hosts, die schon einen früheren Lauf mit HTTP 429 abwiesen */
      paused: ReadonlySet<string>;
    }
  | undefined;

/** Nur, was nichts veröffentlicht, darf Seiten aus einem Mitschnitt lesen: Sie können von gestern sein */
export const mayRecord = (
  command: string | undefined,
  { dryRun, buildOnly }: { dryRun: boolean; buildOnly: boolean },
) => command === "fetch" || (command === "nightly" && dryRun && !buildOnly);

/** `root`: nur für Tests, wo der Code liegt, dessen Prüfsumme zählt */
export function startRecording(dir: string, root = REPO): void {
  const target = resolve(dir);
  const fromRepo = relative(REPO, target);
  if (fromRepo !== ".." && !fromRepo.startsWith("../"))
    throw new Error(`Der Mitschnitt enthält Seiten Dritter und darf nicht im Repo liegen: ${target}`);
  mkdirSync(target, { recursive: true });
  tape = {
    dir: target,
    root,
    sums: new Map(),
    paused: new Set(readdirSync(target).filter((f) => f.startsWith(PAUSE))),
  };
}

/** Nur für Tests */
export function stopRecording(): void {
  tape = undefined;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const PAUSE = "pause-";
const pauseFile = (url: string) => `${PAUSE}${sha256(hostOf(url) ?? url)}`;

/** Ein Host bittet mit HTTP 429 um Pause: Die folgenden Läufe mit diesem Mitschnitt fragen ihn nicht mehr */
function notePause(url: string, status: number): void {
  if (tape && status === 429) writeFileSync(join(tape.dir, pauseFile(url)), "");
}

/**
 * Bat dieser Host schon einen früheren Lauf um Pause? Dann beginnt hier keine Anfrage an ihn (ADR 0060, Punkt 4). Im
 * selben Lauf entscheidet wie live, wer abruft; sonst sähe der Vergleich etwas anderes als die Nacht.
 */
export const wantsPause = (url: string): boolean => tape?.paused.has(pauseFile(url)) === true;

/** Was nicht lesbar ist, gilt als nicht vorhanden, etwa nach einem Abbruch mitten im Schreiben */
function read<T>(schema: z.ZodType<T>, file: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(readFileSync(file, "utf8"))).data;
  } catch {
    return undefined;
  }
}

/** Eine Stelle im Mitschnitt: was dort liegt, und wie etwas dorthin kommt */
interface Slot<T> {
  answer: T | undefined;
  keep: (answer: T) => void;
}

/** `undefined`, wenn dieser Lauf nichts mitschneidet */
function slotFor<T>(kind: keyof typeof CODE, schema: z.ZodType<T>, question: unknown): Slot<T> | undefined {
  if (!tape) return undefined;
  const { dir, root, sums } = tape;
  const code = () => [...CODE[kind](root), `${IO}/recording.ts`].map((f) => [f, readFileSync(join(root, f), "utf8")]);
  const sum = sums.get(kind) ?? sha256(JSON.stringify(code()));
  sums.set(kind, sum);
  const file = join(dir, `${sha256(JSON.stringify([kind, sum, question]))}.json`);
  return { answer: read(schema, file), keep: (answer) => writeFileSync(file, JSON.stringify(answer)) };
}

/** Sperrseite eines Bot-Schutzes, auch mit HTTP 200; gesucht wie beim Lesen. Die andere Fassung bekommt vielleicht die Seite */
const isWall = (body: string, url: string): boolean =>
  !isFile(body) && botWall(programmeText("html", body, url)) !== undefined;

/** Steht die Antwort fest? 404 und 410 sagen auch beim nächsten Mal dasselbe, etwa bei einer robots.txt, die es nicht gibt */
const isSettled = (status: number) => (status >= 200 && status < 400) || status === 404 || status === 410;

const HttpAnswer = z.object({
  status: z.number(),
  headers: z.array(z.tuple([z.string(), z.string()])),
  /** base64; fehlt, wenn niemand den Inhalt las */
  body: z.string().optional(),
});

export interface HttpQuestion {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | undefined;
  /** Mit einer anderen Frist oder Zahl der Versuche wäre dieselbe Anfrage vielleicht gescheitert */
  timeoutMs: number;
  retries: number;
  /** `false`: Nur die Adresse zählt (`resolvePageUrl`), dann steht auch nach einer 403 fest, wo sie endet */
  readBody: boolean;
}

/** Ein Sprung eines HTTP-Abrufs; die Header samt Schlüsseln einer API stehen nur als Prüfsumme im Mitschnitt */
export function recordedHttp(question: HttpQuestion) {
  const slot = slotFor("http", HttpAnswer, { ...question, headers: [...new Headers(question.headers)] });
  if (!slot) return undefined;
  const { answer } = slot;
  return {
    answer: answer && {
      status: answer.status,
      headers: new Headers(answer.headers),
      bytes: answer.body === undefined ? undefined : new Uint8Array(Buffer.from(answer.body, "base64")),
    },
    /** `read`: nur, wenn der Abruf den Inhalt las */
    keep(
      { status, headers }: Pick<Response, "status" | "headers">,
      read: { bytes: Uint8Array; text: string } | undefined,
    ): void {
      notePause(question.url, status);
      if (!isSettled(status) && (question.readBody || status === 429 || status >= 500)) return;
      if (read && isWall(read.text, question.url)) return;
      slot.keep({
        status,
        headers: [...headers].filter(([name]) => name !== "set-cookie"),
        ...(read ? { body: Buffer.from(read.bytes).toString("base64") } : {}),
      });
    },
  };
}

const Page = z.object({ status: z.number(), finalUrl: z.string(), contentType: z.string(), body: z.string() });
/** Steht fest, was der Browser zeigte? Merkt nebenbei die Bitte um Pause */
function isSettledPage({ status, finalUrl, body }: FetchedPage): boolean {
  notePause(finalUrl, status);
  return isSettled(status) && !isWall(body, finalUrl);
}

/**
 * Wo der Browser landete. Nur dafür gilt robots.txt, wie beim Abruf selbst: Was ein Skript danach in die Adresszeile
 * schreibt (`finalUrl`), prüft auch er nicht
 */
const Landed = z.string();

/** Eine Seite aus dem Browser; `question`: alles, was `io/browser.ts` ihm vorgibt */
export function recordedPage(question: { target: string; userAgent: string; timeoutMs: number; retries: number }) {
  const slot = slotFor("seite", z.object({ page: Page, landed: Landed }), question);
  return (
    slot && {
      answer: slot.answer,
      keep: (answer: { page: FetchedPage; landed: string }): void => {
        if (isSettledPage(answer.page)) slot.keep(answer);
      },
    }
  );
}

const List = z.object({
  page: Page,
  landed: Landed,
  /** jeder Klick in seiner Reihenfolge, und was er tat */
  turns: z.array(
    z.object({
      nextBar: z.boolean(),
      turned: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("seite"), page: Page }),
        z.object({ kind: z.literal("leiste-zu-ende"), isUnfolded: z.boolean().exactOptional() }),
        z.object({ kind: z.literal("fertig"), left: z.string().optional() }),
        z.object({ kind: z.literal("gesperrt"), reason: z.string() }),
      ]),
    }),
  ),
});

/** Eine Liste, die nur ein Knopf weiterführt: offen im Browser oder aus dem Mitschnitt (`OpenedList` in `io/browser.ts`) */
interface Opened {
  page: FetchedPage;
  turn: (nextBar: boolean) => Promise<Turned>;
  close(): Promise<void>;
}

/**
 * Eine solche Liste ganz oder gar nicht: Die Klicks hängen aneinander. Geschrieben wird sie beim Schließen, und nur, wenn
 * nichts scheiterte.
 */
export function recordedList(question: { target: string; number: number; first: string }) {
  const slot = slotFor("liste", List, question);
  if (!slot) return undefined;
  const { answer } = slot;
  return {
    answer: answer && { list: replayed(answer), landed: answer.landed },
    record(list: Opened, landed: string): Opened {
      const turns: z.infer<typeof List>["turns"] = [];
      let isWhole = isSettledPage(list.page);
      return {
        page: list.page,
        turn: async (nextBar) => {
          try {
            const turned = await list.turn(nextBar);
            if (turned.kind === "gestoert" || (turned.kind === "seite" && !isSettledPage(turned.page))) isWhole = false;
            else turns.push({ nextBar, turned });
            return turned;
          } catch (e) {
            isWhole = false;
            throw e;
          }
        },
        close: async () => {
          await list.close();
          if (isWhole) slot.keep({ page: list.page, landed, turns });
        },
      };
    },
  };
}

function replayed({ page, turns }: z.infer<typeof List>): Opened {
  let at = 0;
  return {
    page,
    turn: async (nextBar) => {
      const next = turns[at++];
      // Die Liste gilt dann als gestört, und der Vergleich meldet sie
      if (next?.nextBar !== nextBar) throw new Error("Der Mitschnitt dieser Liste reicht nicht so weit");
      return next.turned;
    },
    close: async () => undefined,
  };
}

const Ended = z.object({ at: z.number() });

/**
 * Ende der letzten Anfrage je Host, für den Abstand nach `Crawl-delay`. Im Mitschnitt gilt es über den Prozess hinaus:
 * Die zweite Fassung fragt gleich nach der ersten, und der Host will auch dann seine Pause.
 */
export function hostEnds(): { get: (host: string) => number | undefined; set: (host: string, at: number) => void } {
  const ends = new Map<string, number>();
  const fileOf = (host: string) => tape && join(tape.dir, `ende-${sha256(host)}.json`);
  return {
    get(host) {
      const file = fileOf(host);
      return ends.get(host) ?? (file ? read(Ended, file)?.at : undefined);
    },
    set(host, at) {
      ends.set(host, at);
      const file = fileOf(host);
      if (file) writeFileSync(file, JSON.stringify({ at }));
    },
  };
}
