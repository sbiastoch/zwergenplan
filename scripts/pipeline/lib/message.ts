/**
 * Nachricht an das Modell für eine Lesung (Plan 0032, E4; Plan 0071, E5), rein. Der Prompt (`prompt/extract.md`) erklärt
 * ihren Aufbau und bleibt bei jeder Lesung gleich.
 */
import type { MergedProvider } from "../../../src/domain/found-venues.ts";
import { REGIONS } from "../../../src/domain/regions.ts";
import type { Provider } from "../../../src/domain/schema.ts";
import { isAddressList } from "./lines.ts";
import { keyOf, type Reading } from "./reading.ts";
import type { Row } from "./view.ts";

/**
 * Katalogauszug für das Modell (Extraktion und Richter): ohne `notes` (ADR 0025), IDs, Koordinaten und gesperrte oder
 * reine Info-Seiten.
 */
export function messageExcerpt(p: MergedProvider) {
  const venues =
    p.role === "anbieter" ? p.venues.map(({ id, name, address, hint }) => ({ id, name, address, hint })) : [];
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    ...(p.role === "anbieter" && p.age ? { age: p.age } : {}),
    availability: p.availability,
    venues,
    programme: p.programme
      .filter((g) => g.use !== "info" && !g.blocked)
      .map(({ url, kind, render, use, hint }) => ({ url, kind, render, use, hint })),
  };
}

/**
 * Text, dessen Änderung eine ganze Lesung auslöst: was das Modell aus dem Katalog sieht, dazu, welche Detailseiten es
 * liest. Ein neues Prüfdatum, eine Notiz oder Koordinate liest nichts neu.
 */
export const catalogExcerpt = (p: Provider): string =>
  JSON.stringify([p.region, messageExcerpt(p), p.programme.map((g) => g.detail ?? null)]);

/**
 * - `ganze Seite`: alle Zeilen, bekannte Angebote nur zum Wiederfinden
 * - `Folgelesung`: das Neue mit seiner Umgebung
 * - `Nachfrage`: noch einmal alles, was zu keinem Angebot gehört, weil auf einer großen Seite welche unbeantwortet blieben
 */
export type ReadKind = "ganze Seite" | "Folgelesung" | "Nachfrage";

export interface Question {
  kind: ReadKind;
  reading: Reading;
  /** Zeilen dieses Aufrufs */
  rows: readonly Row[];
  part?: { index: number; count: number };
}

/** Was die letzte Lesung über ein Angebot weiß, ohne das, was Code setzt; auch einen unklaren Ort (ADR 0057) setzt er */
const knownLine = (reading: Reading, index: number, isUnclear: (venueId: string) => boolean) =>
  `${keyOf(index)} ${JSON.stringify(reading.events[index], (key, value) =>
    ["providerId", "sourceUrl", "url", "via", "keepIds", "openEnd", "movingTo", "verdict"].includes(key) ||
    (key === "venueId" && isUnclear(value))
      ? undefined
      : value,
  )}`;

function partLine({ kind, reading, part }: Question): string[] {
  if (!part) return [];
  const known =
    reading.asked.size === 0
      ? ""
      : kind === "Nachfrage"
        ? " Zu jedem bekannten Angebot antwortest du trotzdem: Steht es nicht in diesem Teil, ist es hier `weg`."
        : " Von den bekannten Angeboten beantwortest du nur die, die in diesem Teil stehen.";
  return [
    `Teil ${part.index} von ${part.count}: Die Eingabe ist auf ${part.count} Aufrufe verteilt. Erfasse die Angebote, die in diesem Teil stehen; die übrigen kommen aus den anderen Teilen.${known}`,
  ];
}

/** Ohne diesen Satz bestätigt das Modell meist die alte Angabe, auch gegen einen neuen Hinweis (Plan 0079, E5) */
const NEW_EXCERPT =
  "Der Katalogauszug ist neu, diese Angebote sind noch ohne ihn gelesen. Vergleiche jedes mit den Hinweisen (`hint`, `availability.how`): Widerspricht ihnen eine Angabe, ist das Angebot `geaendert`, auch wenn seine Zeilen gleich geblieben sind. Schließt ein Hinweis es aus, ist es ausnahmsweise `weg`, obwohl es noch dasteht, und seine Zeilen stehen mit ihrem Grund unter `other`.\n";

export function readMessage(
  question: Question,
  o: {
    excerpt: Provider;
    horizon: { from: string; to: string };
    details?: string | undefined;
    isUnclear?: (venueId: string) => boolean;
  },
): string {
  const { kind, reading, rows } = question;
  const { from, to } = o.horizon;
  const known = [...reading.asked].map((index) => knownLine(reading, index, o.isUnclear ?? (() => false)));
  return [
    `Heute: ${from}\nHorizont: ${from} bis ${to}\nRegion: ${REGIONS[o.excerpt.region].name} und Umgebung\nLesung: ${kind}`,
    ...partLine(question),
    ...(isAddressList(reading.lines.map((l) => l.text)) ? [LISTED] : []),
    `## Anbieter\n${JSON.stringify(messageExcerpt(o.excerpt), null, 1)}`,
    ...(known.length > 0
      ? [`## Bekannte Angebote\n${reading.isExcerptNew ? NEW_EXCERPT : ""}${known.join("\n")}`]
      : []),
    rows.flatMap((r) => r.shown ?? []).join("\n"),
    ...(o.details ? [o.details] : []),
  ].join("\n\n");
}

/** Die Regel des Prompts, „ein Stück mit all seinen Vorstellungen“, gilt hier nicht (Plan 0097) */
const LISTED =
  "Seitenverzeichnis: Jede Zeile ist die Adresse einer Seite, und was dort steht, folgt unten. Jede Seite ist ein eigenes Angebot mit genau ihrer Zeile in `lines` und ihrer Adresse als `url`, auch beim selben Stück an einem anderen Tag. Ein bekanntes Angebot bleibt bei seiner Seite. Nur wenn deren Adresse fehlt, suchst du die Seite, die seinen Termin nennt, und gibst ihre Zeile und `url` an.";

/** So viele Punkte nennt eine Nachbesserung; von den übrigen weiß das Modell nichts */
export const MAX_FEEDBACK_LINES = 30;

/** Dieselbe Nachricht noch einmal, dazu die Antwort und was daran auffiel */
export function repairMessage(user: string, output: unknown, findings: readonly string[]): string {
  const more = findings.length - MAX_FEEDBACK_LINES;
  const lines = [...findings.slice(0, MAX_FEEDBACK_LINES), ...(more > 0 ? [`… und ${more} weitere`] : [])];
  return [
    user,
    `## Korrektur\nAn deiner vorigen Antwort fiel auf:\n${lines.map((l) => `- ${l}`).join("\n")}`,
    `Vorige Antwort:\n${JSON.stringify(output)}`,
    "Gib die vollständige, korrigierte Antwort. Was stimmt, bleibt. Nennen die Zeilen eines Angebots eine Angabe nicht, ist sie falsch, oder in `lines` fehlt die Zeile, in der sie steht.",
  ].join("\n\n");
}
