/**
 * Ausnahmen von robots.txt (ADR 0054, Plan 0083), rein: welcher Katalogeintrag eine gesperrte Adresse deckt und wann er
 * trotzdem nicht gilt. Den Abruf der `llms.txt` und den Stand des Laufs hält `io/http.ts`.
 */
import { createHash } from "node:crypto";
import type { Provider } from "../../../src/domain/schema.ts";
import { normalize } from "./robots.ts";

export type RobotsException = NonNullable<Provider["programme"][number]["despiteRobots"]>;

/** Abstand je Host bei einer Ausnahme, wenn die robots.txt keinen größeren nennt */
export const EXCEPTION_DELAY_MS = 5000;

export const exceptionsOf = (catalog: ReadonlyArray<Pick<Provider, "programme">>): RobotsException[] =>
  catalog.flatMap((p) => p.programme.flatMap((g) => (g.despiteRobots ? [g.despiteRobots] : [])));

/** `…/plan?ort=1&von={von}` → `…/plan?ort=1`: der Anfang bis zur letzten Grenze vor dem Platzhalter */
const beforePlaceholder = (url: string) => url.replace(/[/?&][^/?&{]*\{(von|bis)\}.*$/, "");

/** Adressen, von denen der Katalog weiß, dass sie gesperrt sind (ADR 0060, Punkt 5) */
export const knownBansOf = (catalog: ReadonlyArray<Pick<Provider, "programme">>): Array<{ prefix: string }> =>
  catalog.flatMap((p) =>
    p.programme.flatMap((g) => [
      ...(g.blocked ? [{ prefix: beforePlaceholder(g.url) }] : []),
      ...(g.despiteRobots ? [{ prefix: g.despiteRobots.prefix }] : []),
    ]),
  );

/** Ausnahmen, deren Adressanfang die URL deckt: gleicher Origin, und der Anfang endet an einer Grenze des Pfads */
export function coveringExceptions<T extends { prefix: string }>(exceptions: readonly T[], url: string): T[] {
  const u = new URL(url);
  const path = normalize(`${u.pathname}${u.search}`);
  return exceptions.filter((e) => {
    const p = new URL(e.prefix);
    const start = normalize(`${p.pathname}${p.search}`);
    if (u.origin !== p.origin || !path.startsWith(start)) return false;
    const next = path[start.length];
    return next === undefined || start.endsWith("/") || "/?&".includes(next);
  });
}

export type LlmsState =
  | { kind: "keine" }
  | { kind: "text"; digest: string }
  /** 401 oder 403: Es gibt eine Antwort, die wir nicht lesen dürfen */
  | { kind: "verwehrt" }
  | { kind: "gestoert" };

/** Prüfsumme für `despiteRobots.llms`: Zeilenenden und Rand zählen nicht */
export const llmsDigest = (text: string): string =>
  createHash("sha256").update(text.replace(/\r\n?/g, "\n").trim()).digest("hex").slice(0, 16);

export function llmsFromResponse(r: { status: number; contentType: string; body: string }): LlmsState {
  if (r.status === 401 || r.status === 403) return { kind: "verwehrt" };
  if (r.status === 429 || r.status >= 500) return { kind: "gestoert" };
  // viele Websites antworten auf jede Adresse mit ihrer HTML-Seite; der Header allein genügt nicht, sonst gälte eine
  // falsch ausgelieferte llms.txt als keine (Arch-Review, M1)
  const html = /^\s*<(!doctype|html)/i.test(r.body) || (/html/i.test(r.contentType) && /^\s*</.test(r.body));
  if (r.status < 200 || r.status >= 300 || html || r.body.trim() === "") return { kind: "keine" };
  return { kind: "text", digest: llmsDigest(r.body) };
}

/** Warum die Ausnahme nicht gilt, sonst `undefined`. Von mehreren deckenden Einträgen genügt einer. */
export function exceptionRefusal(
  covering: readonly RobotsException[],
  llms: LlmsState,
): { reason: string; klasse: "gesperrt" | "voruebergehend" } | undefined {
  if (llms.kind === "keine") return undefined;
  if (llms.kind === "gestoert") return { reason: "llms.txt nicht erreichbar", klasse: "voruebergehend" };
  if (llms.kind === "verwehrt") return { reason: "llms.txt darf nicht gelesen werden", klasse: "gesperrt" };
  if (covering.some((e) => e.llms === llms.digest)) return undefined;
  return { reason: `llms.txt neu oder geändert, bitte lesen (llms: ${llms.digest})`, klasse: "gesperrt" };
}

export interface ExceptionStat {
  prefix: string;
  /** so oft ließ die Ausnahme eine gesperrte Adresse zu (je Sprung, im Browser mehrfach je Seite) */
  admitted: number;
  refused?: string;
}

/** Abschnitt „Ausnahmen von robots.txt“ für die Berichte; leer, wenn der Lauf keine brauchte */
export function renderRobotsExceptions(stats: readonly ExceptionStat[]): string {
  if (stats.length === 0) return "";
  const rows = [...stats].sort((a, b) => a.prefix.localeCompare(b.prefix));
  return [
    "## Ausnahmen von robots.txt (ADR 0054)",
    "",
    ...rows.map((s) => `- ${s.prefix}: ${s.admitted} × zugelassen${s.refused ? `; gilt nicht: ${s.refused}` : ""}`),
    "",
  ].join("\n");
}
