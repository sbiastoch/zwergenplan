import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Candidate } from "./candidate.ts";
import { assembleProvider, type PageOutcome, programmeText } from "./fetch.ts";
import { lineKeys, packKeys } from "./lines.ts";
import { INPUT_EPOCH } from "./normalize.ts";

/**
 * Pin-Test der Eingabe-Epoche (Plan 0049, Nachtrag 2, B1; Plan 0071, E3): Ändert sich der Code, der den Eingabetext oder
 * die Prüfsummen seiner Zeilen erzeugt, sieht jede Seite neu aus, ohne dass sich eine geändert hat. Bliebe die Fassung
 * (`partsHash`) gleich, liefen diese Lesungen am ID-Gate vorbei. Rot heißt: `INPUT_EPOCH` in `lib/normalize.ts` erhöhen
 * und unten Epoche und Werte neu eintragen.
 *
 * Gepinnt ist die ganze Kette einer eingefrorenen Einheit (Arch-Review B, M1): Seitentext je Art (`programmeText` für
 * HTML, iCal und PDF), Zusammensetzung des Einheitentexts (`assembleProvider`: Seitenköpfe, Kandidaten-Abschnitt,
 * Leerraum) und die Prüfsummen (`lineKeys`). Der Abruf (`io/http.ts`) liegt davor und ist hier nicht pinbar: Ändert er,
 * was die Seiten liefern, muss jemand die Epoche von Hand erhöhen (Arch-Review 2, M2).
 */
const PAGES: ReadonlyArray<{ kind: "html" | "ical" | "pdf"; url: string; body: string }> = [
  {
    kind: "html",
    url: "https://fz.example.org/kurse/",
    body: `<html><head><script type="application/ld+json">{"@type":"Event","name":"Krabbelgruppe","startDate":"2026-11-03T09:30"}</script></head>
<body><header>Kopf</header><nav>Menü</nav><main><h1>Kurse</h1><p>Babymassage   dienstags 9:30&nbsp;Uhr</p>
<ul><li>PEKiP, Do 10:00</li><li>Krabbelgruppe Mo 15:30 – <b>ausgebucht</b></li></ul><form><p>Musikgarten, Mi 9:00 Uhr</p><button>Buchen</button></form><form><p>Newsletter</p></form><a href="/anmeldung">Anmeldung</a></main><footer>Tellerringstr. 56</footer></body></html>`,
  },
  {
    kind: "ical",
    url: "https://fz.example.org/kurse.ics",
    body: [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:1",
      "SUMMARY:Eltern-Kind-Turnen",
      "DTSTART;TZID=Europe/Berlin:20261104T100000",
      "DTEND;TZID=Europe/Berlin:20261104T110000",
      "LOCATION:Turnhalle",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n"),
  },
  {
    // zweiter Feed: Serienregel, ganztägiger Termin, UTC-Zeit, die in Berlin schon der nächste Tag ist
    kind: "ical",
    url: "https://fz.example.org/treff.ics",
    body: [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:2",
      "SUMMARY:Babytreff",
      "DTSTART;TZID=Europe/Berlin:20261102T150000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:3",
      "SUMMARY:Herbstfest",
      "DTSTART;VALUE=DATE:20261020",
      "DTEND;VALUE=DATE:20261021",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:4",
      "SUMMARY:Laternenbasteln",
      "DTSTART:20261111T233000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n"),
  },
  {
    kind: "pdf",
    url: "https://fz.example.org/programm.pdf",
    body: "Programm Herbst 2026\f\nStand: 12.10.2026 08:15\n\nKrabbelgruppe\t\tMo 15:30–17:00\r\nPEKiP   Do 10:00 (8 Termine)\n",
  },
];

/** aus einem Sammelkalender, mit zwei Terminen */
const CANDIDATES: readonly Candidate[] = [
  {
    source: "evtermine",
    sourceId: "4711",
    title: "Krabbelgottesdienst",
    description: "Für Kinder bis 3 Jahre mit Eltern.",
    organizer: "Ev. Familienzentrum",
    location: "Gemeindehaus",
    detailUrl: "https://termine.example.org/4711",
    cancelled: false,
    soldOut: false,
    waitlist: false,
    weekly: false,
    occurrences: [{ start: "2026-10-25T10:00" }, { start: "2026-11-08T10:00", end: "2026-11-08T11:00" }],
  },
];

const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

const outcomes = (): PageOutcome[] =>
  PAGES.map((p) => {
    const text = programmeText(p.kind, p.body, p.url);
    // die erste HTML-Seite hat eine Folgeseite (Plan 0073, E2)
    const list = p.kind === "html" ? `${text}\n\n## Seite 2 der Liste\n${text}` : text;
    return { url: p.url, art: p.kind, ok: true, text: list, ms: 0 };
  });

const PINNED = { epoch: 6, text: "81879b3716457f2b", lines: 52, keys: "f768d163cc971d8c" };

describe("INPUT_EPOCH (Pin)", () => {
  it("Eingabetext und Prüfsummen einer eingefrorenen Einheit sind unverändert, sonst Epoche erhöhen", () => {
    const { text } = assembleProvider({ pages: outcomes(), candidates: CANDIDATES });
    const keys = lineKeys(text.split("\n"));
    expect({ epoch: INPUT_EPOCH, text: sha16(text), lines: keys.length, keys: sha16(packKeys(keys)) }).toEqual(PINNED);
  });
});
