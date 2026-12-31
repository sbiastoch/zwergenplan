/**
 * Eine Liste bis zur letzten Seite verfolgen (Plan 0073, E2 und E3), über Links und, wo es keine gibt, über Knöpfe (Plan
 * 0103, E2), ohne eigenes I/O: Der Abruf einer Seite und die offene Seite im Browser kommen vom Aufrufer. Die Texte
 * stehen hintereinander in einer Einheit; wo und warum die Liste endet, sagt `ListEnd`.
 */
import { type Beyond, calendarReader, entriesOf, withoutPager } from "./calendar-end.ts";
import type { FollowedPage, ListEnd, PageOutcome } from "./fetch.ts";
import { lineKeys, NOTHING, packKeys } from "./lines.ts";
import { type EndSign, endsList, isListPage } from "./next-page.ts";
import { addedPart, isControl, namesMore } from "./turn-targets.ts";
import { samePage } from "./url.ts";

type Fetched = Extract<PageOutcome, { ok: true }>;
interface List {
  /** Text aller Seiten, die zählen */
  text: string;
  details: string[];
  ended: ListEnd;
  more: FollowedPage[];
}

/** Was ein Klick ergab (Plan 0103, E2) */
export type TurnOutcome =
  | { kind: "seite"; page: Fetched }
  /** Hier geht es nicht weiter, vielleicht in einer anderen Leiste der Seite */
  | { kind: "leiste-zu-ende"; isUnfolded?: boolean }
  /** `left`: Hier ginge es vielleicht weiter, aber der Klick bewirkte nichts */
  | { kind: "fertig"; left?: string | undefined }
  | { kind: "gesperrt"; reason: string }
  | { kind: "gestoert"; reason: string };

/** Eine Seite, die nur ein Knopf weiterführt, offen im Browser */
export interface OpenList {
  ok: true;
  page: Fetched;
  /** Drückt den nächsten Knopf; mit `nextBar` den einer anderen Leiste, denn hinter dieser kommt nichts mehr */
  turn: (nextBar: boolean) => Promise<TurnOutcome>;
}

/** Eine gelesene Seite: `text` geht an das Modell, `own` ist, was sie den Seiten davor hinzufügt */
interface Stand {
  page: Fetched;
  text: string;
  own: string;
}
interface Stop {
  end: ListEnd["end"];
  reason?: string;
  isOpenEnded?: boolean;
  isRepeated?: boolean;
}

/** Dieselben Zeilen gleich oft? Zähler und Knöpfe („Weniger anzeigen“) machen keine andere Seite */
const contentOf = (text: string) =>
  packKeys(
    lineKeys(withoutPager(text).filter((l) => !isControl(l.trim())))
      .filter((k) => k !== NOTHING)
      .sort(),
  );

/** Danach geht es vielleicht nicht weiter, aber was dasteht, geht an das Modell */
const COUNTED: ReadonlySet<EndSign> = new Set(["zu spät", "nichts Neues"]);

/** Ein Zitat der Seite bleibt im Bericht: Der Grund steht im Zustand, und der ist öffentlich */
const withoutQuote = (reason: string) => reason.replace(/\s*\(„.*$/s, "");
const nameOf = (number: number) => `Seite ${number} der Liste`;

export async function followList(o: {
  first: Fetched;
  /** Adressen, die eine eigene Einheit haben oder der Katalog sperrt */
  catalog: readonly string[];
  /** gewollte Grenze (Entdecken: 3), sonst bis zum Ende */
  maxPages?: number;
  today: string;
  /** Letzter Tag, den der Lauf noch braucht; ein Kalender, der dahinter weiterblättert, ist zu Ende */
  until: string;
  fetchPage: (url: string, number: number, first: string) => Promise<PageOutcome>;
  /** Öffnet die Seite im Browser, wenn nur ein Knopf weiterführt; ohne sie endet die Liste dort `ohne-weg` */
  open?: (url: string, number: number, first: string) => Promise<OpenList | { ok: false; reason: string }>;
}): Promise<List> {
  const { first, today, until } = o;
  const start = first.finalUrl ?? first.url;
  const standOf = (page: Fetched): Stand => ({ page, text: page.text, own: page.text });
  const stands: Stand[] = [standOf(first)];
  /**
   * Seite, die nach dem Ende aussieht; vielleicht geht es dahinter doch weiter. Eine leere und ein Archiv zählen nur
   * dann, eine andere steht schon in `stands`: Was der Lauf gelesen hat, verwirft er nicht
   */
  let doubtful: { stand: Stand; name: string; sign: EndSign; beyond?: Beyond | undefined } | undefined;
  /** Verglichen wird mit der letzten Seite, die zählt */
  let previous = standOf(first);
  let calendar = calendarReader({ today, until });
  calendar.read(first.text);
  const more: FollowedPage[] = [];
  /** Inhalt jeder Seite und wonach sie aussah */
  const contents = new Map<string, EndSign | undefined>([[contentOf(first.text), undefined]]);
  const known = new Set(entriesOf(first.text));
  /** Kursseiten jedes Stands hinter einem Knopf, auch der Karten ohne Termin: Den nennt oft erst die Kursseite */
  const turnedDetails: string[] = [];

  const finish = ({ end, reason, isOpenEnded }: Stop, pages = stands.length): List => ({
    text: stands.map((s, i) => (i === 0 ? s.text : `## ${nameOf(i + 1)}\n${s.text}`)).join("\n\n"),
    details: [...new Set([...stands.flatMap((s) => s.page.details ?? []), ...turnedDetails])],
    ended: { pages, end, ...(reason ? { reason } : {}), ...(isOpenEnded ? { isOpenEnded } : {}) },
    more,
  });
  const isLeftOut = () => doubtful !== undefined && !COUNTED.has(doubtful.sign);
  /** Es geht nicht weiter: War die letzte Seite leer oder ein Archiv, bleibt offen, ob es das war */
  const atLast = (): Stop =>
    doubtful && isLeftOut() ? { end: "unklar", reason: `${doubtful.name}: ${doubtful.sign}` } : { end: "ende" };

  /** Nimmt eine gelesene Seite auf und sagt, ob die Liste damit zu Ende ist */
  const take = (stand: Stand, name: string): Stop | undefined => {
    const content = contentOf(stand.page.text);
    const isRepeated = contents.has(content);
    // Verglichen wird mit der letzten Seite, die Tage nennt
    const before = doubtful?.sign === "archiv" ? doubtful.stand : previous;
    const entries = entriesOf(stand.own);
    const beyond = calendar.read(stand.own);
    const sign =
      endsList({ first: first.text, previous: before.own, page: stand.own, today }) ??
      (beyond ? "zu spät" : undefined) ??
      // Ein Kalender nur mit Wochentagen blättert ewig weiter und wiederholt sich dabei
      (entries.every((k) => known.has(k)) ? "nichts Neues" : undefined);
    for (const k of entries) known.add(k);
    // Zwei Wochen Ferien: lauter gleiche leere Blätter, und dann geht es weiter
    const isPause = sign === "leer" && calendar.isPause() && (!isRepeated || contents.get(content) === sign);
    if (isRepeated && !isPause) return { end: "unklar", reason: `${name}: schon gelesen`, isRepeated };
    contents.set(content, sign);
    if (!sign && doubtful && isLeftOut()) stands.push(doubtful.stand);
    if (!sign || COUNTED.has(sign)) {
      stands.push(stand);
      previous = stand;
    }
    if (sign && doubtful && !(isPause && doubtful.sign === sign)) {
      const signs = [doubtful.sign, sign];
      const isCalendar = signs.includes("zu spät") && !signs.includes("archiv");
      // Hinter allem, was der Lauf braucht: ein Ende, an dem nichts unklar ist, außer das Jahr ist nur erschlossen
      if (isCalendar && ![doubtful.beyond, beyond].includes("erschlossen")) return { end: "ende", isOpenEnded: true };
      return {
        end: "unklar",
        reason: `${doubtful.name}: ${doubtful.sign}, danach ${sign}`,
        ...(isCalendar ? { isOpenEnded: true } : {}),
      };
    }
    doubtful = sign && { stand, name, sign, beyond };
    return undefined;
  };

  /**
   * Von Seite `number - 1` an drückt der Browser. Jede Leiste der Seite ist ein eigener Durchgang mit eigenem Ende; eine
   * endlose Terminübersicht über der Kursliste nimmt dieser weder ihre Seiten noch ihren Schutz.
   */
  const press = async (at: Fetched, number: number): Promise<List> => {
    const noWay = (reason: string): Stop => ({ end: "ohne-weg", reason });
    const isFull = (page: number) => o.maxPages !== undefined && page > o.maxPages;
    if (!o.open || isFull(number)) return finish(noWay("Es gibt weitere Seiten, der Code findet sie nicht"));
    const url = at.finalUrl ?? at.url;
    const list = await o.open(url, number - 1, start);
    if (!list.ok) return finish(noWay(withoutQuote(list.reason)));
    let shown = list.page;
    const standNow = (page: Fetched): Stand => {
      const part = addedPart(shown.text, page.text);
      return part ? { page, ...part } : standOf(page);
    };
    if (
      namesMore(
        shown.text,
        stands.map((s) => s.text),
      )
    ) {
      stands.push({ page: shown, ...(addedPart(at.text, shown.text) ?? standOf(shown)) });
      more.push({ url, ok: true, chars: shown.text.length });
    }
    contents.set(contentOf(shown.text), undefined);
    turnedDetails.push(...(shown.details ?? []));
    for (const k of entriesOf(shown.text)) known.add(k);
    const base = stands.length;

    const bars: Array<Stop & { pages: number }> = [];
    let atStart = base;
    /** Seiten, die der Lauf in dieser Leiste las, auch leere */
    let read = 0;
    const startBar = () => {
      doubtful = undefined;
      previous = standOf(shown);
      calendar = calendarReader({ today, until });
      calendar.read(shown.text);
      atStart = stands.length;
      read = 0;
    };
    const endBar = (stop: Stop) => {
      const pages = stands.length - atStart;
      bars.push(stop.isRepeated ? { end: "ende", isRepeated: true, pages } : { ...stop, pages });
      startBar();
    };
    /** Seiten ohne die eines endlosen Kalenders: Dessen Länge schwankt und sagt nichts */
    const counted = () =>
      base + bars.reduce((sum, b) => sum + (b.isOpenEnded ? 0 : b.pages), 0) + (stands.length - atStart);
    const settled = (left?: string): List => {
      // Klappte der Klick nur auf, was schon im Text stand, ist alles gelesen
      const isDry = stands.length === base && !bars.some((b) => b.isRepeated);
      const reason = left ?? (isDry ? "Kein Klick brachte neue Termine" : undefined);
      // Nur ein Kalender ohne Ende: Neben einer Liste, die heute nichts brachte, nähme er dieser den Schutz
      const isOpenEnded =
        !reason && bars.some((b) => b.isOpenEnded) && bars.every((b) => b.isOpenEnded || b.isRepeated);
      const pages = isOpenEnded ? stands.length : counted();
      const stop = reason ? noWay(reason) : (bars.find((b) => b.end === "unklar") ?? { end: "ende" as const });
      return finish({ end: stop.end, ...(stop.reason ? { reason: stop.reason } : {}), isOpenEnded }, pages);
    };

    startBar();
    let isNextBar = false;
    let hasTurned = false;
    for (let page = number; ; ) {
      if (isFull(page)) return finish({ end: "ende" }, counted());
      const r = await list.turn(isNextBar);
      isNextBar = false;
      if (r.kind === "gesperrt" || r.kind === "gestoert") {
        const reason = withoutQuote(r.reason);
        more.push({ url: shown.finalUrl ?? url, ok: false, reason: r.reason });
        // Ging es noch nie weiter, war das nie anders: kein Fall für den Wächter, außer es waren gestern mehr Seiten
        return finish(hasTurned ? { end: r.kind, reason: `${nameOf(page)}: ${reason}` } : noWay(reason), counted());
      }
      if (r.kind === "fertig") {
        if (read > 0) endBar(atLast());
        return settled(r.left);
      }
      if (r.kind === "leiste-zu-ende") {
        const stop = atLast();
        // Klappte sie nur auf, was schon im Text stand, ist alles gelesen
        endBar(r.isUnfolded && stop.end === "ende" ? { ...stop, isRepeated: true } : stop);
        continue;
      }
      hasTurned = true;
      read++;
      turnedDetails.push(...(r.page.details ?? []));
      more.push({ url: r.page.finalUrl ?? r.page.url, ok: true, chars: r.page.text.length });
      const stop = take(standNow(r.page), nameOf(page));
      shown = r.page;
      page++;
      if (stop) {
        endBar(stop);
        isNextBar = true;
      }
    }
  };

  /** Alle Links sind gelesen. Steht daneben ein Knopf, führt er vielleicht eine zweite Liste weiter; bekannt ist keine */
  const linksDone = (stop: Stop): List =>
    finish(
      first.list?.next && first.list.more
        ? { ...stop, end: "ohne-weg", reason: "Neben der Blätterleiste steht ein Knopf zum Nachladen" }
        : stop,
    );

  const seen = [first.url, start];
  let current = first;
  for (let number = 2; ; number++) {
    const name = nameOf(number);
    const next = current.list?.next;
    if (next === undefined) return current.list?.more ? press(current, number) : linksDone(atLast());
    if (o.catalog.some((url) => samePage(url, next))) return linksDone({ end: "ende" });
    if (seen.some((url) => samePage(url, next))) return linksDone({ end: "unklar", reason: `${name}: schon gelesen` });
    if (o.maxPages !== undefined && number > o.maxPages) return finish({ end: "ende" });
    seen.push(next);
    const page = await o.fetchPage(next, number, start);
    if (!page.ok) {
      more.push({ url: next, ok: false, reason: page.reason });
      const end = page.klasse === "gesperrt" ? "gesperrt" : "gestoert";
      return finish({ end, reason: `${name}: ${withoutQuote(page.reason)}` });
    }
    if (page.finalUrl && !isListPage(page.finalUrl, start, number)) {
      more.push({ url: next, ok: false, reason: "führt woanders hin" });
      return finish({ end: "gestoert", reason: `${name}: führt woanders hin` });
    }
    more.push({ url: next, ok: true, chars: page.text.length });
    const stop = take(standOf(page), name);
    if (stop) return linksDone(stop);
    current = page;
  }
}
