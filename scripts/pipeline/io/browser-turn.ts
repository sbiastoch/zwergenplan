/**
 * Listen, die nur ein Knopf weiterführt (Plan 0103, E2 bis E5; ADR 0064): drücken, abwarten, prüfen, was geschah. Die
 * Seite selbst kommt aus `io/browser.ts`, die einzige Stelle mit Playwright. Welcher Knopf dran ist, entscheidet
 * `lib/turn-targets.ts`, ob eine Seite etwas taugt, `lib/list-pages.ts`.
 */
import { standOf } from "../lib/calendar-end.ts";
import { programmeText } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { isListPage } from "../lib/next-page.ts";
import { requestLog, type SeenRequest } from "../lib/turn-requests.ts";
import { bringsMore, KEY, leadsAway, MARK, namesMore, turnPlan, turnTargets } from "../lib/turn-targets.ts";

/** Widgets laden nach: gewartet wird, bis die Textlänge zwei Takte gleich bleibt, höchstens so lange */
export const SETTLE_TIMEOUT_MS = 15_000;
export const SETTLE_TICK_MS = 1000;

/** Eine offene Seite, so schmal wie hier gebraucht */
export interface LivePage {
  url(): string;
  /** Dokument, in dem alles nummeriert ist, was man sieht und drücken kann (`MARK`), und seine Umgebung benannt (`KEY`) */
  marked(): Promise<string>;
  /** `false`: Der Knopf steht nicht mehr da */
  press(ref: string): Promise<boolean>;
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

const MARKS = new RegExp(` (?:${MARK}|${KEY})="[^"]*"`, "g");
export const withoutMarks = (html: string): string => html.replace(MARKS, "");

/** Wartet, bis die Seite ruht, und nennt, was man dann sieht. `isBusy`: Läuft noch etwas, auf das es ankommt? */
async function settle(live: LivePage, isBusy: () => boolean): Promise<string> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let last = await live.visibleText();
  for (let stable = 0; Date.now() < deadline && (stable < 2 || isBusy()); ) {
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
  /** Der letzte Stand, den der Lauf las */
  let shown = read(o.html);
  let hasPressed = false;
  let isLost = false;
  const log = requestLog(live.requests);
  const targetsOf = ({ html, url }: { html: string; url: string }) => turnTargets({ html, finalUrl: url, first });
  const failure = (r: SeenRequest): Turned => {
    const reason = r.reason ?? "keine Antwort nach dem Klick";
    return { kind: r.state === "gesperrt" ? "gesperrt" : "gestoert", reason };
  };

  /** Drückt den Knopf, wie er jetzt dasteht: Beim Warten auf den Host baute das Skript die Seite vielleicht neu */
  const pressNow = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const target = plan.again(targetsOf(read(await live.marked())));
      if (target && (await live.press(target.ref))) return true;
      await live.wait(SETTLE_TICK_MS);
    }
    return false;
  };

  /** `to`: die wievielte Seite der Liste der Klick öffnen soll */
  const click = async (to: number): Promise<Turned | "ohne Wirkung"> => {
    log.begin();
    const before = await live.visibleText();
    if (!(await pressNow())) return { kind: "gestoert", reason: "Der Knopf verschwand vor dem Klick" };
    const after = await settle(live, log.isWaiting);
    const now = read(await live.marked());
    const move = log.move();
    // Was eine Fehlerseite nachlädt, macht sie nicht zur nächsten Seite
    if (move?.state === "gescheitert" || move?.state === "gesperrt") return failure(move);
    // Manche Seite schickt alles mit und klappt es nur auf: Das Dokument bleibt gleich, zu sehen ist mehr
    const isUnfolded = namesMore(after, [before]);
    const isFresh = isUnfolded || bringsMore(now.text, shown.text);
    const failed = log.failed(isFresh);
    if (failed) return failure(failed);
    if (!isUnfolded && standOf(now.text) === standOf(shown.text)) {
      shown = now;
      return "ohne Wirkung";
    }
    if (move) {
      // Wo eine Weiterleitung landet, sieht die Vorprüfung der Anfragen nicht
      await o.check(now.url);
      if (!isListPage(now.url, first, to)) {
        await live.back();
        await settle(live, () => false);
        const back = read(await live.marked());
        isLost = standOf(back.text) !== standOf(shown.text);
        shown = back;
        return "ohne Wirkung";
      }
    }
    log.learn(isFresh);
    shown = now;
    return {
      kind: "seite",
      page: { status: 200, finalUrl: now.url, contentType: "text/html", body: withoutMarks(now.html) },
    };
  };

  return async (nextBar) => {
    if (nextBar) plan.nextBar(targetsOf(shown));
    if (isLost) return { kind: "fertig", left: "Der Klick führte weg, und zurück geht es nicht" };
    const target = plan.next(targetsOf(shown));
    if (target === "leiste-zu-ende") return { kind: target };
    if (target === "fertig") {
      const isAway = leadsAway({ html: shown.html, finalUrl: shown.url, first });
      const left = plan.left() ?? (isAway ? "„Nächste Seite“ führt aus der Liste" : undefined);
      return { kind: target, left: hasPressed ? left : "Knopf nicht sichtbar" };
    }
    hasPressed = true;
    // Lädt die Liste von einem anderen Host, gilt auch dessen Abstand
    const { host } = new URL(shown.url);
    for (const url of log.hosts()) if (new URL(url).host !== host) await slot(url, async () => undefined);
    const r = await slot(shown.url, () => click(target.to));
    plan.pressed(r !== "ohne Wirkung" && r.kind === "seite");
    return r === "ohne Wirkung" ? { kind: "leiste-zu-ende" } : r;
  };
}
