/** Events und Lesungen für Unit-Tests: ein vollständiges Event, von dem ein Test nur nennt, worauf es ihm ankommt */
import type { PlacesBefore } from "./answer.ts";
import type { ExtractInput, ExtractOutcome } from "./extract.ts";
import type { Range } from "./lines.ts";
import { carryReasons, compare, dayHeadings, linesOf } from "./passages.ts";
import type { OtherReason, RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";

export const TEST_PAGE = "https://example.org/familientreff/programm";

export const rawEvent = (title: string, over: Partial<RawEvent> = {}): RawEvent => ({
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title,
  summary: "Spielen und Austausch für Familien mit Babys.",
  category: "krabbel-spielgruppen",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  url: TEST_PAGE,
  sourceUrl: TEST_PAGE,
  availability: { status: "ohne-anmeldung" },
  schedule: { kind: "weekly", weekdays: ["WE"], start: "10:00", end: "11:30", from: "2026-10-07" },
  ...over,
});

/** Ergebnis eines falschen Extraktors: Alle Angebote stehen in der ersten Zeile unter dem Seitenkopf */
export const okOutcome = (events: RawEvent[], model = "haiku"): Extract<ExtractOutcome, { kind: "ok" }> => ({
  kind: "ok",
  events,
  at: events.map(() => "2"),
  model,
});

/** Kennung der Einheit, die ein Extraktor gerade liest */
export const unitOfInput = (input: ExtractInput): string =>
  input.pageUrls[0] === undefined ? "kandidaten" : `seite:${input.pageUrls[0]}`;

/** Neues Angebot, wie das Modell es unter `events` nennt */
export function newOffer(title: string, lines: string, over: Partial<RawEvent> = {}) {
  const { providerId: _p, sourceUrl: _s, category = "krabbel-spielgruppen", ...fields } = rawEvent(title, over);
  return { ...fields, category, lines };
}

/** Einwand zum Ort, wie ihn die Antwort davor hinterließ; `label` ist „K1“ oder „events.0“ */
export const placeBefore = (
  label: string,
  title: string,
  lines: readonly number[],
  over: Partial<PlacesBefore[number]> = {},
): PlacesBefore[number] => {
  const name = `${label} („${title}“)`;
  return { label: name, title, kind: "einwand", text: `${name}: Einwand davor`, lines, isAsked: true, ...over };
};

/** Erste Lesung: nichts ist bekannt */
export const firstReading = (page: readonly string[]): Reading => ({
  lines: linesOf(page.join("\n")),
  layout: { pageUrls: [TEST_PAGE], candidates: 0 },
  events: [],
  asked: new Set(),
});

/** Folgelesung: `before` hat die letzte Nacht gelesen, `now` steht heute da */
export function followUp(
  before: readonly string[],
  now: readonly string[],
  known: ReadonlyArray<{ event: RawEvent; at: readonly Range[] }>,
  {
    reasons = {},
    past = new Set(),
    concerned = new Set(),
  }: { reasons?: Record<number, OtherReason>; past?: ReadonlySet<string>; concerned?: ReadonlySet<number> } = {},
): Reading {
  const lines = linesOf(now.join("\n"));
  const last = linesOf(before.join("\n"));
  const old = last.map((l) => l.key);
  const stand = { old, days: dayHeadings(last), at: known.map((k) => k.at) };
  const comparison = compare(stand, lines, past, { concerned });
  const stored = new Map(Object.entries(reasons).map(([n, reason]) => [Number(n), reason]));
  return {
    lines,
    layout: { pageUrls: [TEST_PAGE], candidates: 0 },
    events: known.map((k) => k.event),
    asked: new Set(comparison.states.flatMap((s, i) => (s.kind === "offen" ? [i] : []))),
    since: { comparison, reasons: carryReasons({ old, reasons: stored }, lines, comparison) },
  };
}
