/**
 * Listen, die nur ein Knopf weiterführt (Plan 0103, E2 bis E5; ADR 0064): drücken, abwarten, prüfen, was geschah. Die
 * Seite selbst kommt aus `io/browser.ts`, die einzige Stelle mit Playwright. Welcher Knopf dran ist, entscheidet
 * `lib/turn-targets.ts`, ob eine Seite etwas taugt, `lib/list-pages.ts`.
 */
import { standOf } from "../lib/calendar-end.ts";
import { programmeText } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { isListPage } from "../lib/next-page.ts";
import { MARK, namesMore, type TurnTarget, turnPlan, turnTargets } from "../lib/turn-targets.ts";

/** Widgets laden nach: gewartet wird, bis die Textlänge zwei Takte gleich bleibt, höchstens so lange */
export const SETTLE_TIMEOUT_MS = 15_000;
export const SETTLE_TICK_MS = 1000;

/** Anfrage der offenen Seite: `xhr`, `fetch` oder ein Dokument */
export interface SeenRequest {
  url: string;
  /** lädt ein anderes Dokument in das Fenster */
  isMove: boolean;
  /** `gescheitert`: auch HTTP ab 400; `gesperrt`: gar nicht erst gesendet */
  state: "offen" | "beantwortet" | "gescheitert" | "gesperrt";
  reason?: string;
}

/** Eine offene Seite, so schmal wie hier gebraucht */
export interface LivePage {
  url(): string;
  /** Dokument, in dem alles nummeriert ist, was man sieht und drücken kann (`MARK`) */
  marked(): Promise<string>;
  press(ref: string): Promise<void>;
  /** Was man sieht; während ein anderes Dokument lädt, leer */
  visibleText(): Promise<string>;
  back(): Promise<void>;
  wait(ms: number): Promise<void>;
  /** seit dem Öffnen, in der Reihenfolge ihres Beginns */
  requests: readonly SeenRequest[];
}

export type Turned =
  | { kind: "seite"; page: FetchedPage }
  | { kind: "leiste-zu-ende" }
  | { kind: "fertig"; left?: string | undefined }
  | { kind: "gesperrt"; reason: string }
  | { kind: "gestoert"; reason: string };

const MARKS = new RegExp(` ${MARK}="\\d+"`, "g");
export const withoutMarks = (html: string): string => html.replace(MARKS, "");

/** Host und Pfad, Ziffern gleichgesetzt: Seite 2 und Seite 3 kommen von derselben Stelle */
const sourceOf = (url: string): string => {
  const { host, pathname } = new URL(url);
  return `${host}${pathname.replace(/\d+/g, "0")}`;
};

/** Anfragen, von deren Stelle gar keine Antwort kam: Wer regelmäßig nachfragt, hat immer eine offen */
function unheard(requests: readonly SeenRequest[]): SeenRequest[] {
  const heard = new Set(requests.flatMap((r) => (r.state === "beantwortet" ? [sourceOf(r.url)] : [])));
  return requests.filter((r) => !heard.has(sourceOf(r.url)));
}

/** Wartet, bis die Seite ruht, und nennt, was man dann sieht. `isBusy`: Läuft noch etwas, auf das es ankommt? */
async function settle(live: LivePage, isBusy: (seen: string) => boolean): Promise<string> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let last = await live.visibleText();
  for (let stable = 0; Date.now() < deadline && (stable < 2 || isBusy(last)); ) {
    await live.wait(SETTLE_TICK_MS);
    const seen = await live.visibleText();
    stable = seen.length === last.length ? stable + 1 : 0;
    last = seen;
  }
  return last;
}

export function turner(o: {
  live: LivePage;
  /** Dokument beim Öffnen (`marked`) */
  html: string;
  /** Adresse der ersten Seite der Liste, und die wievielte offen ist */
  first: string;
  number: number;
  /** Platz des Hosts beim Taktgeber */
  slot: <T>(url: string, fn: () => Promise<T>) => Promise<T>;
  /** robots.txt an der Stelle, wo ein Klick landete */
  check: (url: string) => Promise<unknown>;
}): (nextBar: boolean) => Promise<Turned> {
  const { live, first, slot } = o;
  const plan = turnPlan(o.number);
  const read = (html: string) => ({ html, url: live.url(), text: programmeText("html", html, live.url()) });
  let shown = read(o.html);
  let hasPressed = false;
  let isLost = false;
  /** Woher die Liste kommt: was bei jedem erfolgreichen Klick antwortete, mit einer Adresse */
  let sources = new Map<string, string>();
  /** Was dabei nebenher lief, etwa eine gesperrte Statistik. Beim letzten Klick wäre sie sonst eine Störung */
  const noise = new Set<string>();
  const learn = (since: number) => {
    const all = live.requests.slice(since).map((r) => ({ ...r, key: sourceOf(r.url) }));
    const now = new Map(all.flatMap((r) => (r.state === "beantwortet" ? [[r.key, r.url] as const] : [])));
    if (now.size === 0) return;
    const both = new Map([...now].filter(([key]) => sources.has(key)));
    sources = both.size > 0 ? both : now;
    for (const { key } of all) if (!sources.has(key)) noise.add(key);
    for (const key of sources.keys()) noise.delete(key);
  };
  const targets = () => turnTargets({ html: shown.html, finalUrl: shown.url, first });
  /** Anfragen, auf die es ankommt; auch die an eine neue Stelle, denn vielleicht wechselt die Liste ihre Quelle */
  const relevant = (since: number) => live.requests.slice(since).filter((r) => !noise.has(sourceOf(r.url)));

  const click = async (target: TurnTarget & { to: number }): Promise<Turned | "ohne Wirkung"> => {
    const since = live.requests.length;
    const before = await live.visibleText();
    await live.press(target.ref);
    // Steht schon etwas anderes da, hält eine Seite, die dauernd nachfragt, den Lauf nicht bis zum Zeitlimit auf
    const after = await settle(live, (seen) => {
      const asked = relevant(since);
      return (seen.length === before.length ? asked : unheard(asked)).some((r) => r.state === "offen");
    });
    const now = read(await live.marked());
    const asked = relevant(since);
    const isAnswered = asked.length === 0 || asked.some((r) => r.state === "beantwortet");
    // Manche Seite schickt alles mit und klappt es nur auf: Das Dokument bleibt gleich, zu sehen ist mehr
    const isChanged = standOf(now.text) !== standOf(shown.text) || namesMore(after, [before]);
    if (!isAnswered || !isChanged) {
      const silent = unheard(asked);
      const banned = silent.find((r) => r.state === "gesperrt");
      if (banned) return { kind: "gesperrt", reason: banned.reason ?? "gesperrt" };
      const failed = silent.find((r) => r.state === "gescheitert") ?? silent.find((r) => r.state === "offen");
      if (failed) return { kind: "gestoert", reason: failed.reason ?? "keine Antwort nach dem Klick" };
      return "ohne Wirkung";
    }
    if (live.requests.slice(since).some((r) => r.isMove && r.state === "beantwortet")) {
      // Wo eine Weiterleitung landet, sieht die Vorprüfung der Anfragen nicht
      await o.check(now.url);
      if (!isListPage(now.url, first, target.to)) {
        await live.back();
        await settle(live, () => false);
        const back = read(await live.marked());
        isLost = standOf(back.text) !== standOf(shown.text);
        shown = back;
        return "ohne Wirkung";
      }
    }
    learn(since);
    shown = now;
    return {
      kind: "seite",
      page: { status: 200, finalUrl: now.url, contentType: "text/html", body: withoutMarks(now.html) },
    };
  };

  return async (nextBar) => {
    if (nextBar) plan.nextBar(targets());
    if (isLost) return { kind: "fertig", left: "Der Klick führte weg, und zurück geht es nicht" };
    const target = plan.next(targets());
    if (target === "leiste-zu-ende") return { kind: target };
    if (target === "fertig") return { kind: target, left: hasPressed ? plan.left() : "Knopf nicht sichtbar" };
    hasPressed = true;
    // Lädt die Liste von einem anderen Host, gilt auch dessen Abstand
    const { host } = new URL(shown.url);
    const others = new Map([...sources.values()].map((url) => [new URL(url).host, url] as const));
    for (const [other, url] of others) if (other !== host) await slot(url, async () => undefined);
    const r = await slot(shown.url, () => click(target));
    plan.pressed(r !== "ohne Wirkung" && r.kind === "seite");
    return r === "ohne Wirkung" ? { kind: "leiste-zu-ende" } : r;
  };
}
