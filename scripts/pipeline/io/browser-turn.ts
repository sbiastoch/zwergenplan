/**
 * Listen, die nur ein Knopf weiterführt (Plan 0103, E2 bis E5; ADR 0064): drücken, abwarten, prüfen, was geschah. Die
 * Seite selbst kommt aus `io/browser.ts`, die einzige Stelle mit Playwright. Welcher Knopf dran ist, entscheidet
 * `lib/turn-targets.ts`, ob eine Seite etwas taugt, `lib/list-pages.ts`.
 */
import { standOf } from "../lib/calendar-end.ts";
import { programmeText } from "../lib/fetch.ts";
import type { FetchedPage } from "../lib/html-extract.ts";
import { isListPage } from "../lib/next-page.ts";
import { type News, reasonOf, requestLog, type SeenRequest } from "../lib/turn-requests.ts";
import { isControl, KEY, leftOver, MARK, namesMore, newsIn, turnPlan, turnTargets } from "../lib/turn-targets.ts";

/** Widgets laden nach: gewartet wird, bis die Textlänge zwei Takte gleich bleibt, höchstens so lange */
export const SETTLE_TIMEOUT_MS = 15_000;
export const SETTLE_TICK_MS = 1000;
/** Fragt der Lauf dabei noch `robots.txt` eines anderen Hosts, zählt das nicht mit, aber mehr als das nie */
const HELD_TIMEOUT_MS = 60_000;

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
  /** `isUnfolded`: Ihre Knöpfe klappten nur auf, was schon im Text stand */
  | { kind: "leiste-zu-ende"; isUnfolded?: boolean }
  | { kind: "fertig"; left?: string | undefined }
  | { kind: "gesperrt"; reason: string }
  | { kind: "gestoert"; reason: string };

type Failure = Exclude<Turned, { kind: "seite" | "leiste-zu-ende" | "fertig" }>;
/** Was ein Klick tat; „aufgeklappt“: Zu sehen ist mehr, dazu kam nichts */
type Pressed = Failure | Extract<Turned, { kind: "seite" }> | { kind: "ohne Wirkung" } | { kind: "aufgeklappt" };

const pageOf = (url: string) => url.replace(/#.*$/, "");
const MARKS = new RegExp(` (?:${MARK}|${KEY})="[^"]*"`, "g");
export const withoutMarks = (html: string): string => html.replace(MARKS, "");

/** Aus „Mehr anzeigen“ wird „Weniger anzeigen“: Das macht aus einem Stand keinen neuen */
const withoutControls = (text: string) =>
  standOf(text)
    .split("\n")
    .filter((l) => !isControl(l))
    .join("\n");

/**
 * Wartet, bis die Seite ruht, und nennt, was man dann sieht. `isBusy`: Läuft noch etwas, auf das es ankommt? Die ruhigen
 * Takte zählen erst danach, denn manches Skript blendet erst aus und setzt die Kurse dann ein. `from`: Kam eine Antwort,
 * aber es sieht noch so aus wie vorher, wartet er bis zum Schluss
 */
async function settle(live: LivePage, isBusy: () => boolean, from?: string): Promise<string> {
  const latest = Date.now() + HELD_TIMEOUT_MS;
  let deadline = Date.now() + SETTLE_TIMEOUT_MS;
  let last = await live.visibleText();
  for (let stable = 0; Date.now() < deadline && (stable < 2 || last === from); ) {
    await live.wait(SETTLE_TICK_MS);
    if (live.requests.some((r) => r.isHeld)) deadline = Math.min(latest, Date.now() + SETTLE_TIMEOUT_MS);
    const seen = await live.visibleText();
    stable = seen.length === last.length && !isBusy() ? stable + 1 : 0;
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
  const start = { html: o.html, finalUrl: shown.url, first };
  let hasPressed = false;
  let isLost = false;
  /** Von der Liste fehlt etwas; `isLast`: Vielleicht fehlt sie ganz, dann hülfe Weiterblättern nicht */
  let gap: { failed: Failure; isLast: boolean } | undefined;
  /** Was für das Ende der Liste spricht, aber nicht sicher ist */
  let lastReason: string | undefined;
  /** Was man sah, wenn ein Klick nur aufklappte: Ein Karussell zeigt irgendwann wieder dasselbe */
  const unfolded: string[] = [];
  const log = requestLog(live.requests, new URL(first).host);
  const targetsOf = ({ html, url }: { html: string; url: string }) => turnTargets({ html, finalUrl: url, first });
  const failure = (r: SeenRequest): Failure => ({
    kind: r.state === "gesperrt" ? "gesperrt" : "gestoert",
    reason: reasonOf(r),
  });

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
  const click = async (to: number): Promise<Pressed> => {
    log.begin();
    const before = await live.visibleText();
    if (!(await pressNow())) return { kind: "gestoert", reason: "Der Knopf verschwand vor dem Klick" };
    const look = async (after: string) => {
      const now = read(await live.marked());
      // Manche Seite schickt alles mit und klappt es nur auf: Das Dokument bleibt gleich, zu sehen ist mehr
      const isUnfolded = namesMore(after, [before, ...unfolded]);
      const found = [newsIn(now.text, shown.text), isUnfolded ? newsIn(after, before) : "nichts"] as const;
      const news: News = (["sicher", "vielleicht"] as const).find((n) => found.includes(n)) ?? "nichts";
      return { after, now, isUnfolded, news };
    };
    let seen = await look(await settle(live, log.isWaiting));
    const move = log.move();
    // Eine Antwort kam, aber noch nichts daraus: Manches Skript wartet erst auf die Bilder
    if (!move && seen.news === "nichts" && log.isAnswered())
      seen = await look(await settle(live, log.isWaiting, seen.after));
    const { after, now, isUnfolded, news } = seen;
    // Was eine Fehlerseite nachlädt, macht sie nicht zur nächsten Seite
    if (move?.state === "gescheitert" || move?.state === "gesperrt") return failure(move);
    const failed = log.failed(news);
    if (failed && news !== "nichts") {
      // Was dasteht, ist gelesen und bleibt; gestört ist die Liste trotzdem
      gap = { failed: failure(failed), isLast: news === "vielleicht" };
    } else if (failed && log.isPastEnd(failed)) {
      lastReason ??= `Hinter der letzten Seite: ${reasonOf(failed)}`;
      shown = now;
      return { kind: "ohne Wirkung" };
    } else if (failed) return failure(failed);
    const isSame = withoutControls(now.text) === withoutControls(shown.text);
    if (!isUnfolded && isSame) {
      shown = now;
      return { kind: "ohne Wirkung" };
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
        return { kind: "ohne Wirkung" };
      }
    }
    // Ohne neues Dokument sagt nur die Adresse, dass vielleicht eine andere Ansicht dasteht: Gelesen ist gelesen
    else if (pageOf(now.url) !== pageOf(shown.url) && !isListPage(now.url, first, to))
      lastReason ??= "Der Klick wechselte die Ansicht";
    log.learn(news);
    shown = now;
    if (isSame) {
      unfolded.push(before, after);
      return { kind: "aufgeklappt" };
    }
    return {
      kind: "seite",
      page: { status: 200, finalUrl: now.url, contentType: "text/html", body: withoutMarks(now.html) },
    };
  };

  /** Warum die Liste vielleicht doch weitergeht */
  const leftAtEnd = (): string | undefined => {
    const end = { html: shown.html, finalUrl: shown.url, first };
    const left = leftOver({ start, end, shown: plan.shown() });
    if (!hasPressed) return left ?? "Ein Knopf ist nicht sichtbar";
    return plan.left() ?? log.doubt() ?? lastReason ?? left;
  };

  return async (nextBar) => {
    if (nextBar) plan.nextBar(targetsOf(shown));
    for (let isUnfolded = false; ; ) {
      if (gap?.isLast) return gap.failed;
      if (isLost) return { kind: "fertig", left: "Der Klick führte weg, und zurück geht es nicht" };
      const target = plan.next(targetsOf(shown));
      if (target === "leiste-zu-ende") return { kind: target };
      if (target === "fertig") return gap?.failed ?? { kind: target, left: leftAtEnd() };
      hasPressed = true;
      // Lädt die Liste von einem anderen Host, gilt auch dessen Abstand
      const { host } = new URL(shown.url);
      for (const url of log.hosts()) if (new URL(url).host !== host) await slot(url, async () => undefined);
      const r = await slot(shown.url, () => click(target.to));
      plan.pressed(r.kind === "seite" || r.kind === "aufgeklappt");
      if (r.kind === "ohne Wirkung") return { kind: "leiste-zu-ende", isUnfolded };
      if (r.kind !== "aufgeklappt") return r;
      isUnfolded = true;
      // Ist alles aufgeklappt, lädt derselbe Knopf vielleicht nach
      if (plan.goesOn(targetsOf(shown))) continue;
      plan.nextBar(targetsOf(shown));
      return { kind: "leiste-zu-ende", isUnfolded };
    }
  };
}
