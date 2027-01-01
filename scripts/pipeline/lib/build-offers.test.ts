import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import { OffersFile, type Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import {
  type BuildInput,
  batchesFromRaw,
  buildFromState,
  buildOffers,
  type Candidate,
  dropSameSourceDuplicates,
  isNewRun,
  nightlyWindow,
} from "./build-offers.ts";
import { packKeys } from "./lines.ts";
import { ProviderRaw, RawBatch, RawEvent, type UnitState } from "./raw.ts";
import type { RestingFile } from "./resting.ts";
import { checkIdContinuity, type Draft, SAME_SOURCE_SESSIONS } from "./stable-ids.ts";
import { asRead, type ReadOffer } from "./wording.ts";

const { providers: fixtureProviders } = loadFixtures();
const aggregator: Provider = {
  id: "ev-kalender",
  role: "aggregator",
  region: "nuernberg",
  adapter: "evtermine",
  name: "Sammelkalender (fiktiv)",
  url: "https://example.org/kalender",
  programme: [{ url: "https://example.org/kalender/json", kind: "json-api", use: "termine" }],
  availability: { shown: "nein" },
  verified: "2026-10-04",
};
const providers: Provider[] = [
  // evtermine ordnet über die vid in den Programm-URLs zu (Plan 0031)
  ...fixtureProviders.map((p) =>
    p.id === "stadtbibliothek-beispiel"
      ? {
          ...p,
          coveredBy: "ev-kalender",
          programme: [
            {
              url: "https://www.evangelische-termine.de/veranstaltungen?vid=999",
              kind: "html" as const,
              use: "termine" as const,
            },
          ],
        }
      : p,
  ),
  aggregator,
];

const CHECKED = "2026-10-05T05:00:00+02:00";
/** Abgleich zwischen Einheiten ohne Vorstand (Plan 0048, E12) */
const MATCH = { previous: undefined, horizon: { from: "2026-10-05", to: "2027-02-05" }, freeDays: {} };
const base = (over: Partial<BuildInput> = {}): BuildInput => ({
  batches: [],
  providers,
  catalog: providers,
  freeDays: { "2026-11-04": "Herbstferien" },
  horizon: { from: "2026-10-05", to: "2027-02-05" },
  generatedAt: "2026-10-05T06:00:00+02:00",
  sources: { evtermine: "ok" },
  ...over,
});

const ev = (over: Record<string, unknown> = {}) => ({
  providerId: "familientreff-beispiel",
  venueId: "familientreff-beispiel-haus",
  title: "Offener Krabbeltreff",
  summary: "Spielen und Austausch für Familien mit Babys.",
  category: "krabbel-spielgruppen",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  url: "https://example.org/familientreff/krabbeltreff",
  sourceUrl: "https://example.org/familientreff/programm",
  availability: { status: "ohne-anmeldung" },
  schedule: {
    kind: "weekly",
    weekdays: ["WE"],
    start: "10:00",
    end: "11:30",
    from: "2026-10-07",
    until: "2026-11-18",
    skipHolidays: true,
  },
  ...over,
});
const batch = (name: string, events: unknown[], status: Record<string, unknown> = {}) => ({
  name,
  checkedAt: CHECKED,
  batch: RawBatch.parse({ providers: status, events }),
});
const ok = { status: "ok", checked: [] };

describe("buildOffers", () => {
  it("expandiert Regeln mit Offset, ohne Ferien, und vergibt neue IDs aus dem Schlüssel (ADR 0022)", () => {
    const { file, report } = buildOffers(
      base({ batches: [batch("batch-1", [ev()], { "familientreff-beispiel": ok })] }),
    );
    expect(report.errors).toEqual([]);
    const [treff] = file?.offers ?? [];
    expect(treff?.id).toBe(shortId("familientreff-beispiel--offener-krabbeltreff--familientreff-beispiel-haus"));
    expect(treff?.sessions.map((s) => s.start)).toEqual([
      "2026-10-07T10:00:00+02:00",
      "2026-10-14T10:00:00+02:00",
      "2026-10-21T10:00:00+02:00",
      "2026-10-28T10:00:00+01:00",
      // 4.11. Herbstferien
      "2026-11-11T10:00:00+01:00",
      "2026-11-18T10:00:00+01:00",
    ]);
    expect(treff?.availability).toEqual({ status: "ohne-anmeldung", checkedAt: CHECKED });
    expect(report.providers.ok).toEqual(["familientreff-beispiel"]);
  });

  it("zerlegt Einzeltermine, schätzt fehlende Enden, kappt das Alter und nimmt nur den Horizont", () => {
    const { file, report } = buildOffers(
      base({
        batches: [
          batch("batch-1", [
            ev({
              title: "Babymassage-Schnupperstunde",
              format: "einmalig",
              registration: "mit-anmeldung",
              cost: "kostenpflichtig",
              price: "10 €",
              age: { minMonths: 1, maxMonths: 72 },
              availability: { status: "frei" },
              registrationWindow: { deadline: "2026-10-15T12:00" },
              schedule: {
                kind: "dates",
                dates: [{ start: "2026-10-01T10:00" }, { start: "2026-10-17T10:00" }, { start: "2026-10-24T10:00" }],
              },
            }),
          ]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    expect(file?.offers.map((o) => o.id)).toEqual(
      [
        "familientreff-beispiel--babymassage-schnupperstunde-20261017t1000--familientreff-beispiel-haus",
        "familientreff-beispiel--babymassage-schnupperstunde-20261024t1000--familientreff-beispiel-haus",
      ].map((key) => shortId(key)),
    );
    expect(file?.offers[0]?.sessions).toEqual([
      { start: "2026-10-17T10:00:00+02:00", end: "2026-10-17T11:00:00+02:00" },
    ]);
    expect(file?.offers[0]?.age).toEqual({ minMonths: 1, maxMonths: 36 });
    expect(file?.offers[0]?.registrationWindow).toEqual({ deadline: "2026-10-15T12:00:00+02:00" });
    expect(report.notes.join("\n")).toContain("Endzeit bei 3 Termin(en) auf 60 Min. geschätzt");
  });

  it("Geburtszeitraum im Titel ersetzt das Alter bei Kurs und Einzeltermin, nicht bei regelmäßig (Plan 0053, E3)", () => {
    const course = (title: string, over: Record<string, unknown> = {}) =>
      ev({
        title,
        format: "kurs",
        registration: "mit-anmeldung",
        age: { minMonths: 0, maxMonths: 12 },
        schedule: { kind: "dates", dates: [{ start: "2026-10-12T09:30" }, { start: "2026-10-19T09:30" }] },
        ...over,
      });
    const { file, report } = buildOffers(
      base({
        batches: [
          batch("batch-1", [
            course("PEKiP Babys geb. April–Juni 2026"),
            course("Schnupperstunde (geb. Juni–Aug. 2026)", {
              format: "einmalig",
              schedule: { kind: "dates", dates: [{ start: "2026-10-12T09:30" }, { start: "2027-01-11T09:30" }] },
            }),
            course("Musikgarten geb. 04/2021-07/2021"),
            ev({ title: "Miniclub: Kinder geb. 02-06/2026", age: { minMonths: 4, maxMonths: 9 } }),
          ]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    const ages = Object.fromEntries((file?.offers ?? []).map((o) => [`${o.title} ${o.sessions[0]?.start}`, o.age]));
    expect(ages).toEqual({
      "PEKiP Babys geb. April–Juni 2026 2026-10-12T09:30:00+02:00": { minMonths: 3, maxMonths: 6 },
      "Schnupperstunde (geb. Juni–Aug. 2026) 2026-10-12T09:30:00+02:00": { minMonths: 1, maxMonths: 4 },
      "Schnupperstunde (geb. Juni–Aug. 2026) 2027-01-11T09:30:00+01:00": { minMonths: 4, maxMonths: 7 },
      "Miniclub: Kinder geb. 02-06/2026 2026-10-07T10:00:00+02:00": { minMonths: 4, maxMonths: 9 },
    });
    expect(report.notes.join("\n")).toContain("Musikgarten geb. 04/2021-07/2021");
  });

  it("Einzeltermine eines Jahrgangs: wächst er über 36 Monate, entfallen nur die späteren Termine (Arch-Review 0053, M1)", () => {
    // geb. 10/2023: am 12.10.2026 35–36 Monate, am 11.1.2027 38–39 Monate
    const { file, report } = buildOffers(
      base({
        batches: [
          batch("batch-1", [
            ev({
              title: "Spielstunde (geb. 10/2023)",
              format: "einmalig",
              registration: "mit-anmeldung",
              schedule: { kind: "dates", dates: [{ start: "2026-10-12T09:30" }, { start: "2027-01-11T09:30" }] },
            }),
          ]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    expect(file?.offers.map((o) => [o.sessions[0]?.start, o.age])).toEqual([
      ["2026-10-12T09:30:00+02:00", { minMonths: 35, maxMonths: 36 }],
    ]);
    expect(report.notes.join("\n")).toContain("1 Termin(e) erst ab über 36 Monaten – entfallen");
  });

  it("Kurse behalten vergangene Termine; laufen über den Horizont; Kurse nach dem Horizont entfallen", () => {
    const kurs = ev({
      title: "PEKiP",
      format: "kurs",
      registration: "mit-anmeldung",
      cost: "kostenpflichtig",
      topics: ["pekip"],
      availability: { status: "wenige" },
      schedule: {
        kind: "weekly",
        weekdays: ["TU"],
        start: "09:30",
        end: "11:00",
        from: "2026-09-22",
        count: 4,
        skipHolidays: true,
      },
    });
    const spaet = ev({
      ...kurs,
      title: "PEKiP Frühjahr",
      schedule: { kind: "dates", dates: [{ start: "2027-03-02T09:30" }] },
    });
    const { file, report } = buildOffers(base({ batches: [batch("batch-1", [kurs, spaet])] }));
    expect(report.errors).toEqual([]);
    expect(file?.offers).toHaveLength(1);
    expect(file?.offers[0]?.id).toBe(
      shortId("familientreff-beispiel--pekip-20260922t0930--familientreff-beispiel-haus"),
    );
    expect(file?.offers[0]?.sessions).toHaveLength(4);
    expect(report.notes.join("\n")).toContain("Kurs beginnt nach dem Horizont");
  });

  it("schreibt laufende Kurse mit dem Altbestand fort (ID bleibt stabil)", () => {
    const first = buildOffers(
      base({
        batches: [
          batch("batch-1", [
            ev({
              title: "PEKiP",
              format: "kurs",
              topics: ["pekip"],
              schedule: {
                kind: "dates",
                dates: ["2026-09-29", "2026-10-06", "2026-10-13"].map((d) => ({ start: `${d}T09:30` })),
              },
            }),
          ]),
        ],
      }),
    ).file as OffersFile;
    const second = buildOffers(
      base({
        previous: first,
        horizon: { from: "2026-10-12", to: "2027-02-12" },
        generatedAt: "2026-10-12T06:00:00+02:00",
        batches: [
          batch("batch-1", [
            ev({
              title: "PEKiP",
              format: "kurs",
              topics: ["pekip"],
              schedule: { kind: "dates", dates: [{ start: "2026-10-13T09:30" }] },
            }),
          ]),
        ],
      }),
    );
    expect(second.file?.offers.map((o) => o.id)).toEqual(first.offers.map((o) => o.id));
    expect(second.file?.offers[0]?.sessions).toHaveLength(3);
    expect(second.report.notes.join("\n")).toContain("Kurs fortgeschrieben");
  });

  it("Geburtszeitraum bei fortgeschriebenem Kurs: Alter am wirklichen Kursbeginn (Plan 0053, E3)", () => {
    const pekip = (dates: string[]) =>
      ev({
        title: "PEKiP geb. April–Juni 2026",
        format: "kurs",
        topics: ["pekip"],
        schedule: { kind: "dates", dates: dates.map((d) => ({ start: `${d}T09:30` })) },
      });
    const first = buildOffers(
      base({ batches: [batch("batch-1", [pekip(["2026-09-29", "2026-10-06", "2026-10-13"])])] }),
    ).file as OffersFile;
    const second = buildOffers(
      base({
        previous: first,
        horizon: { from: "2026-10-12", to: "2027-02-12" },
        generatedAt: "2026-10-12T06:00:00+02:00",
        batches: [batch("batch-1", [pekip(["2026-10-13"])])],
      }),
    );
    // am 29.9.: geb. 30.6. → 2 Monate, geb. 1.4. → 5 Monate (am 13.10. wären es 3–6)
    expect(first.offers[0]?.age).toEqual({ minMonths: 2, maxMonths: 5 });
    expect(second.file?.offers[0]?.sessions).toHaveLength(3);
    expect(second.file?.offers[0]?.age).toEqual({ minMonths: 2, maxMonths: 5 });
  });

  it("nennt die Quelle erstmals alle Termine, fallen die nur gerechneten vergangenen weg (Plan 0070, E3)", () => {
    const night = (from: string, schedule: unknown, previous?: OffersFile, over: Record<string, unknown> = {}) =>
      buildOffers(
        base({
          ...(previous ? { previous } : {}),
          horizon: { from, to: "2027-02-12" },
          generatedAt: `${from}T06:00:00+02:00`,
          batches: [batch("batch-1", [ev({ title: "PEKiP", format: "kurs", topics: ["pekip"], schedule, ...over })])],
        }),
      ).file as OffersFile;
    // fortgeschrieben auch am 13.10.; später nennt die Seite alle Termine, und an diesem Tag war keiner
    const rule = { kind: "weekly", weekdays: ["TU"], start: "09:30", from: "2026-10-06", skipHolidays: true };
    const first = night("2026-10-05", rule);
    expect(first.offers[0]).toMatchObject({ endKnown: false });
    const days = ["2026-10-06", "2026-10-20", "2026-10-27"];
    const dates = days.map((d) => ({ start: `${d}T09:30` }));
    const second = night("2026-10-19", { kind: "dates", dates }, first);
    expect(second.offers.map((o) => o.id)).toEqual(first.offers.map((o) => o.id));
    expect(second.offers[0]?.sessions.map((s) => s.start.slice(0, 10))).toEqual(days);
    // ebenso, wenn sie nur einen Beginn nennt: Die gerechneten davor gab es nie
    const begin = night("2026-10-19", { kind: "dates", dates: dates.slice(1, 2) }, first, { openEnd: true });
    expect(begin.offers.map((o) => o.id)).toEqual(first.offers.map((o) => o.id));
    expect(begin.offers[0]?.sessions.map((s) => s.start.slice(0, 10))).toEqual(days.slice(1, 2));
    // steht weiter nur eine Regel da, sagen sie noch, dass der Kurs läuft
    const still = night("2026-10-19", { ...rule, from: "2026-10-20" }, first);
    expect(still.offers[0]?.sessions[0]?.start.slice(0, 10)).toBe("2026-10-06");
  });

  it("übernimmt bei der Fortschreibung nur vergangene Termine (verlegter Termin erscheint nicht doppelt)", () => {
    const kurs = (dates: string[]) =>
      ev({
        title: "PEKiP",
        format: "kurs",
        topics: ["pekip"],
        schedule: { kind: "dates", dates: dates.map((d) => ({ start: `${d}T09:30` })) },
      });
    const first = buildOffers(
      base({ batches: [batch("batch-1", [kurs(["2026-09-29", "2026-10-06", "2026-10-13", "2026-10-20"])])] }),
    ).file as OffersFile;
    const second = buildOffers(
      base({
        previous: first,
        horizon: { from: "2026-10-12", to: "2027-02-12" },
        generatedAt: "2026-10-12T06:00:00+02:00",
        batches: [batch("batch-1", [kurs(["2026-10-13", "2026-10-27"])])], // 20.10. auf 27.10. verlegt
      }),
    );
    expect(second.file?.offers[0]?.id).toBe(first.offers[0]?.id);
    expect(second.file?.offers[0]?.sessions.map((s) => s.start.slice(0, 10))).toEqual([
      "2026-09-29",
      "2026-10-06",
      "2026-10-13",
      "2026-10-27",
    ]);
  });

  it("verwirft vergangene Kurse statt den Build abzubrechen; fehlende Stunde beim geschätzten Ende", () => {
    const { file, report } = buildOffers(
      base({
        horizon: { from: "2026-10-05", to: "2027-04-05" },
        batches: [
          batch("batch-1", [
            ev({
              title: "Alter Kurs",
              format: "kurs",
              schedule: { kind: "dates", dates: [{ start: "2026-06-01T10:00" }] },
            }),
            ev({
              title: "Frühschoppen",
              format: "einmalig",
              registrationWindow: { deadline: "2027-03-28T02:15" },
              schedule: { kind: "dates", dates: [{ start: "2027-03-28T01:30" }] },
            }),
          ]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    expect(report.notes.join("\n")).toContain("Kurs ist schon vorbei");
    expect(report.notes.join("\n")).toContain("Anmeldefrist 2027-03-28T02:15 entfällt");
    expect(file?.offers[0]?.sessions[0]).toEqual({
      start: "2027-03-28T01:30:00+01:00",
      end: "2027-03-28T03:30:00+02:00", // real 60 Minuten über die Umstellung
    });
  });

  it("vereinigt regelmäßige Termine gleicher ID und meldet Konflikte", () => {
    const mo = ev({ schedule: { kind: "dates", dates: [{ start: "2026-10-12T10:00" }] } });
    const doZusatz = ev({
      topics: ["elterncafe"],
      schedule: { kind: "dates", dates: [{ start: "2026-10-15T10:00" }] },
    });
    const merged = buildOffers(base({ batches: [batch("batch-1", [mo]), batch("batch-2", [doZusatz])] }));
    expect(merged.file?.offers).toHaveLength(1);
    expect(merged.file?.offers[0]?.sessions).toHaveLength(2);
    expect(merged.file?.offers[0]?.topics).toEqual(["krabbelgruppe", "elterncafe"]);

    const lang = "Eltern-Kind-Kurs Musikschule (Kulturwerkstatt Auf AEG, dienstags";
    const gekuerzt = buildOffers(
      base({
        batches: [
          batch("batch-1", [ev({ title: `${lang} 15:45 Uhr)` })]),
          batch("batch-2", [ev({ title: `${lang} 16:45 Uhr)` })]),
        ],
      }),
    );
    expect(gekuerzt.report.errors[0]).toContain("erst nach der Kürzung");

    const conflict = buildOffers(
      base({ batches: [batch("batch-1", [mo, ev({ ...doZusatz, cost: "kostenpflichtig" })])] }),
    );
    expect(conflict.file).toBeUndefined();
    expect(conflict.report.errors[0]).toContain("andere Merkmale");
  });

  it("entfernt Dubletten nach Rangfolge: Anbieterseite > stadt-vk > frankenkids > evtermine", () => {
    const konzert = (via?: string, title = "Babykonzert im Advent") =>
      ev({
        ...(via ? { via } : {}),
        title,
        format: "einmalig",
        topics: ["konzert"],
        schedule: { kind: "dates", dates: [{ start: "2026-12-06T10:00" }] },
      });
    const { file, report } = buildOffers(
      base({
        batches: [
          batch("aggregatoren", [konzert("frankenkids", "Adventliches Babykonzert"), konzert("stadt-vk")]),
          batch("batch-1", [konzert(undefined, "Babykonzert im Advent (Familientreff)")]),
        ],
      }),
    );
    expect(file?.offers).toHaveLength(1);
    expect(file?.offers[0]?.title).toBe("Babykonzert im Advent (Familientreff)");
    expect(report.notes.filter((n) => n.includes("Dublette"))).toHaveLength(2);

    const ohneAnbieter = buildOffers(
      base({ batches: [batch("aggregatoren", [konzert("frankenkids"), konzert("stadt-vk")])] }),
    );
    expect(ohneAnbieter.file?.offers).toHaveLength(1);
  });

  it("meldet mögliche Dubletten über Anbietergrenzen (gleicher Ort, Beginn, ähnlicher Titel)", () => {
    const shared = providers.map((p) =>
      p.id === "musikschule-beispiel" && p.role === "anbieter"
        ? { ...p, venues: p.venues.map((v) => ({ ...v, geo: { lat: 49.4521, lon: 11.0767 } })) }
        : p,
    );
    const zweimal = (providerId: string, venueId: string) =>
      ev({
        providerId,
        venueId,
        title: "Babymassage mit Hebamme",
        format: "einmalig",
        schedule: { kind: "dates", dates: [{ start: "2026-10-20T11:00" }] },
      });
    const { report } = buildOffers(
      base({
        providers: shared,
        batches: [
          batch("batch-1", [
            zweimal("familientreff-beispiel", "familientreff-beispiel-haus"),
            zweimal("musikschule-beispiel", "musikschule-beispiel-sued"),
          ]),
        ],
      }),
    );
    expect(report.notes.join("\n")).toContain("Mögliche Dublette über Anbieter");
  });

  it("übernimmt Altangebote bei Fehlern, ausgefallenem Sammelkalender und ungeprüften Anbietern", () => {
    const { file: prev } = loadFixtures();
    const { file, report } = buildOffers(
      base({
        previous: prev,
        horizon: { from: "2026-10-15", to: "2027-02-15" },
        generatedAt: "2026-10-15T06:00:00+02:00",
        sources: { evtermine: "fehler" },
        batches: [
          batch("batch-1", [], {
            "familientreff-beispiel": { status: "fehler", reason: "503", checked: [] },
            "musikschule-beispiel": ok,
            "theater-beispiel": ok,
          }),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    const providersOf = new Set(file?.offers.map((o) => o.providerId));
    expect(providersOf).toEqual(new Set(["familientreff-beispiel", "stadtbibliothek-beispiel", "gemeinde-beispiel"]));
    expect(file?.offers.some((o) => o.title === "Elterncafé am Montag")).toBe(false); // Termin vorbei
    const treff = file?.offers.find((o) => o.title === "Offener Krabbeltreff");
    expect(treff?.sessions.every((s) => s.start >= "2026-10-15")).toBe(true); // regelmäßig: nur ab from
    const pekip = file?.offers.find((o) => o.format === "kurs" && o.providerId === "familientreff-beispiel");
    expect(pekip?.sessions).toHaveLength(8); // Kurs unverändert
    expect(report.failures).toEqual([{ id: "familientreff-beispiel", reason: "503" }]);
    expect(report.notes.join("\n")).toContain("ev-kalender nicht erreichbar");
    expect(report.notes.join("\n")).toContain("in diesem Lauf nicht geprüft");
    // übernommene Angebote behalten ihre ID aus dem Vorstand (ADR 0022)
    const before = new Map(prev.offers.map((o) => [o.title, o.id]));
    for (const o of file?.offers ?? []) expect(o.id).toBe(before.get(o.title));
  });

  it("aus data/raw: Anbieter ohne Raw-Datei behalten den Vorstand, auch mit coveredBy (Plan 0032, E5)", () => {
    const { file: prev } = loadFixtures();
    const raw = (over: Partial<UnitState>): ProviderRaw =>
      ProviderRaw.parse({
        version: 2,
        units: { "seite:https://example.org/x": { events: [], status: "keine-termine", checkedAt: CHECKED, ...over } },
      });
    const hashed = { inputHash: "a".repeat(64), model: "haiku", changedAt: CHECKED };
    const { batches, notes } = batchesFromRaw(
      {
        "familientreff-beispiel": raw({ ...hashed, status: "ok", events: [RawEvent.parse(ev())] }),
        // nie extrahiert, Fehler: Vorstand bleibt
        "gemeinde-beispiel": raw({ status: "fehler", reason: "HTTP 503", failingSince: CHECKED }),
        // bearbeitet, keine Termine: Angebote entfallen
        "musikschule-beispiel": raw({ ...hashed }),
        "theater-beispiel": raw({ ...hashed, status: "ok", events: [RawEvent.parse(ev({ venueId: "abgerissen" }))] }),
        "nicht-mehr-im-katalog": raw({ ...hashed }),
      },
      providers,
      MATCH,
    );
    expect(notes.join("\n")).toContain("nicht-mehr-im-katalog.json: kein Anbieter im Katalog");
    expect(notes.join("\n")).toContain("abgerissen nicht im Katalog");
    const { file, report } = buildOffers(
      base({
        previous: prev,
        horizon: { from: "2026-10-15", to: "2027-02-15" },
        generatedAt: "2026-10-15T06:00:00+02:00",
        batches,
        perProviderStatus: true,
      }),
    );
    expect(report.errors).toEqual([]);
    const own = (id: string) => file?.offers.filter((o) => o.providerId === id) ?? [];
    const previousOf = (id: string) => prev.offers.filter((o) => o.providerId === id);
    // stadtbibliothek-beispiel (coveredBy, ohne Raw-Datei) und gemeinde-beispiel (fehler) behalten ihren Vorstand
    for (const id of ["stadtbibliothek-beispiel", "gemeinde-beispiel"]) {
      expect(previousOf(id).length).toBeGreaterThan(0);
      expect(own(id).map((o) => o.id)).toEqual(
        previousOf(id)
          .filter((o) => o.sessions.some((s) => s.start >= "2026-10-15"))
          .map((o) => o.id),
      );
    }
    expect(report.notes.join("\n")).toContain("noch nicht bearbeitet");
    expect(own("musikschule-beispiel")).toEqual([]);
    expect(own("familientreff-beispiel").map((o) => o.title)).toContain("Offener Krabbeltreff");
    expect(own("familientreff-beispiel")[0]?.availability.checkedAt).toBe(CHECKED);
    expect(report.failures).toEqual([{ id: "gemeinde-beispiel", reason: "seite:https://example.org/x: HTTP 503" }]);
  });

  it("aus data/raw: extrahierter Anbieter mit fehler nimmt nur seine Rohdaten, nichts zusätzlich aus dem Vorstand", () => {
    const { file: prev } = loadFixtures();
    const { batches, extracted } = batchesFromRaw(
      {
        "familientreff-beispiel": ProviderRaw.parse({
          version: 2,
          units: {
            "seite:https://example.org/x": {
              events: [RawEvent.parse(ev())],
              inputHash: "a".repeat(64),
              model: "haiku",
              changedAt: CHECKED,
              status: "fehler",
              reason: "HTTP 503",
              failingSince: CHECKED,
              checkedAt: CHECKED,
            },
          },
        }),
      },
      providers,
      MATCH,
    );
    expect([...extracted]).toEqual(["familientreff-beispiel"]);
    const { file, report } = buildOffers(
      base({ previous: prev, batches, perProviderStatus: true, extracted, generatedAt: "2026-10-05T06:00:00+02:00" }),
    );
    expect(report.errors).toEqual([]);
    expect(prev.offers.filter((o) => o.providerId === "familientreff-beispiel").length).toBeGreaterThan(1);
    expect(file?.offers.filter((o) => o.providerId === "familientreff-beispiel").map((o) => o.title)).toEqual([
      "Offener Krabbeltreff",
    ]);
  });

  it("fasst einen laufenden Kurs aus zwei gleichrangigen Quellen über den Fensterschlüssel zusammen (Review m3)", () => {
    const kurs = (dates: string[]) =>
      ev({
        title: "PEKiP",
        format: "kurs",
        topics: ["pekip"],
        schedule: { kind: "dates", dates: dates.map((d) => ({ start: `${d}T09:30` })) },
      });
    const { file, report } = buildOffers(
      base({
        horizon: { from: "2026-10-12", to: "2027-02-12" },
        generatedAt: "2026-10-12T06:00:00+02:00",
        batches: [
          batch("batch-1", [kurs(["2026-09-29", "2026-10-06", "2026-10-13"]), kurs(["2026-10-13", "2026-10-20"])]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    expect(file?.offers).toHaveLength(1);
    expect(file?.offers[0]?.sessions).toHaveLength(4);
  });

  describe("Hauptkategorie category (Plan 0037, E5, E6)", () => {
    it("a) category aus dem Rohevent landet gefaltet im Angebot (kreativ → buehne, Nachtrag A), auch in jedem zerlegten Einzeltermin", () => {
      const { file, report } = buildOffers(
        base({
          batches: [
            batch("batch-1", [
              ev({
                title: "Matschen im Hof",
                format: "einmalig",
                category: "kreativ",
                topics: ["kreativ"],
                schedule: { kind: "dates", dates: [{ start: "2026-10-17T10:00" }, { start: "2026-10-24T10:00" }] },
              }),
            ]),
          ],
        }),
      );
      expect(report.errors).toEqual([]);
      expect(file?.offers.map((o) => o.category)).toEqual(["buehne", "buehne"]);
    });

    const konzert = (category: string, topics: string[], via?: string, title = "Babykonzert im Advent") =>
      ev({
        ...(via ? { via } : {}),
        title,
        format: "einmalig",
        category,
        topics,
        schedule: { kind: "dates", dates: [{ start: "2026-12-06T10:00" }] },
      });

    it("c) gleicher Schlüssel: Die Kategorie der ranghöheren Quelle gewinnt, Themen werden vereinigt", () => {
      const { file, report } = buildOffers(
        base({
          batches: [
            batch("aggregatoren", [konzert("musik", ["musik"], "stadt-vk")]),
            batch("batch-1", [konzert("buehne", ["konzert"])]),
          ],
        }),
      );
      expect(report.errors).toEqual([]);
      expect(file?.offers).toHaveLength(1);
      expect(file?.offers[0]?.category).toBe("buehne");
      expect(file?.offers[0]?.topics).toEqual(["konzert", "musik"]);
    });

    it("c) gleicher Schlüssel und gleicher Rang: Die Kategorie des früheren Events gewinnt", () => {
      const mo = ev({
        category: "krabbel-spielgruppen",
        schedule: { kind: "dates", dates: [{ start: "2026-10-12T10:00" }] },
      });
      const doZusatz = ev({
        category: "treffs-cafes",
        topics: ["elterncafe"],
        schedule: { kind: "dates", dates: [{ start: "2026-10-15T10:00" }] },
      });
      const { file } = buildOffers(base({ batches: [batch("batch-1", [mo]), batch("batch-2", [doZusatz])] }));
      expect(file?.offers).toHaveLength(1);
      expect(file?.offers[0]?.category).toBe("krabbel-spielgruppen");
      expect(file?.offers[0]?.topics).toEqual(["krabbelgruppe", "elterncafe"]);
    });

    it("d) Dublette über den Titel: Das ranghöhere Angebot behält seine Kategorie", () => {
      const { file } = buildOffers(
        base({
          batches: [
            batch("aggregatoren", [konzert("musik", ["musik"], "frankenkids", "Adventliches Babykonzert")]),
            batch("batch-1", [konzert("buehne", ["konzert"], undefined, "Babykonzert im Advent (Familientreff)")]),
          ],
        }),
      );
      expect(file?.offers).toHaveLength(1);
      expect(file?.offers[0]?.category).toBe("buehne");
      expect(file?.offers[0]?.topics).toEqual(["konzert", "musik"]);
    });

    it("e) Übernahme aus dem Altbestand behält die Kategorie; f) die Datei besteht OffersFile", () => {
      const { file: prev } = loadFixtures();
      const { file, report } = buildOffers(
        base({
          previous: prev,
          horizon: { from: "2026-10-15", to: "2027-02-15" },
          generatedAt: "2026-10-15T06:00:00+02:00",
          batches: [
            batch("batch-1", [], {
              "familientreff-beispiel": { status: "fehler", reason: "503", checked: [] },
              "musikschule-beispiel": ok,
              "theater-beispiel": ok,
            }),
          ],
        }),
      );
      expect(report.errors).toEqual([]);
      const offers = file?.offers ?? [];
      expect(offers.length).toBeGreaterThan(0);
      for (const o of offers) expect(o.category).toBe(prev.offers.find((p) => p.id === o.id)?.category);
      expect(OffersFile.safeParse(file).success).toBe(true);
    });
  });

  it("sortiert nach Anbieter, Titel und Beginn (Plan 0015 E13) und hält IDs über Läufe", () => {
    const events = [
      ev({ title: "Zwergentreff" }),
      ev({
        title: "Ärzteinfo",
        format: "einmalig",
        schedule: { kind: "dates", dates: [{ start: "2026-10-20T10:00" }] },
      }),
      ev({ providerId: "musikschule-beispiel", venueId: "musikschule-beispiel-sued", title: "Anfang" }),
    ];
    const first = buildOffers(base({ batches: [batch("batch-1", events)] })).file as OffersFile;
    expect(first.offers.map((o) => o.title)).toEqual(["Ärzteinfo", "Zwergentreff", "Anfang"]);
    // zweiter Lauf mit umformulierten Titeln: gleiche Termine, gleiche IDs
    const renamed = events.map((e) => ({ ...e, title: `${e.title} (neu)` }));
    const second = buildOffers(base({ previous: first, batches: [batch("batch-1", renamed)] }));
    expect(second.report.errors).toEqual([]);
    expect(second.file?.offers.map((o) => o.id).sort()).toEqual(first.offers.map((o) => o.id).sort());
  });

  it("meldet Drift, lässt fehlende Stunde und junge-Alter-Grenzen weg und prüft das Ergebnis", () => {
    const { file, report } = buildOffers(
      base({
        horizon: { from: "2026-10-05", to: "2027-04-05" },
        batches: [
          batch(
            "batch-1",
            [
              ev({ format: "einmalig", schedule: { kind: "dates", dates: [{ start: "2027-03-28T02:30" }] } }),
              ev({ title: "Theater ab 4", age: { minMonths: 48, maxMonths: 72 } }),
              ev({
                title: "Alter Kurs",
                format: "kurs",
                schedule: { kind: "dates", dates: [{ start: "2026-06-01T10:00" }] },
              }),
            ],
            { "familientreff-beispiel": { status: "ok", checked: [], drift: "Programm-PDF umgezogen" } },
          ),
        ],
      }),
    );
    expect(report.drift).toEqual([{ id: "familientreff-beispiel", drift: "Programm-PDF umgezogen" }]);
    expect(report.notes.join("\n")).toContain("gibt es in Berlin nicht");
    expect(report.notes.join("\n")).toContain("erst ab 48 Monaten");
    expect(report.errors).toEqual([]);
    expect(file?.offers).toEqual([]);
  });
});

describe("dropSameSourceDuplicates: Dubletten gleicher Quelle (Plan 0038, E1; ADR 0031)", () => {
  const FROM = "2026-10-05";
  /** n Dienstage 9:30 ab dem 03.11.2026 (Index i ab `first`); bis März ohne Zeitumstellung, also +01:00 */
  const tuesdays = (n: number, first = 0) =>
    Array.from({ length: n }, (_, k) => {
      const day = new Date(Date.UTC(2026, 10, 3 + 7 * (first + k))).toISOString().slice(0, 10);
      return { start: `${day}T09:30:00+01:00`, end: `${day}T11:00:00+01:00` };
    });
  const draft = (over: Partial<Draft> = {}): Draft => ({
    providerId: "turnverein-beispiel",
    venueId: "turnverein-beispiel-halle",
    title: "PEKiP (geb. Jan.–März 2026), dienstags 9:30",
    summary: "Spielen und Bewegen für Babys (fiktiv).",
    category: "babykurse",
    topics: ["pekip"],
    format: "kurs",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    sessions: tuesdays(10),
    availability: { status: "frei", checkedAt: CHECKED },
    url: "https://example.org/turnverein/pekip",
    sourceUrl: "https://example.org/turnverein",
    ...over,
  });
  const cand = (order: number, over: Partial<Draft> = {}, rank = 0): Candidate => {
    const offer = draft(over);
    return {
      offer,
      rank,
      order,
      label: `turnverein-beispiel#${order} „${offer.title}“`,
      batch: "turnverein-beispiel",
    };
  };
  const none: ReadOffer[] = [];
  const asOld = (c: Candidate, id: string, listedAt?: string): ReadOffer =>
    asRead({ id, ...c.offer, ...(listedAt === undefined ? {} : { listedAt }) });

  it("5) gleiche Quelle, gleicher Kerntitel, gleiche Termine → das frühere bleibt, Themen vereinigt", () => {
    const a = cand(0, { age: { minMonths: 0, maxMonths: 12 } });
    const b = cand(1, {
      title: "PEKiP-Gruppe (Babys geb. Jan.–März 2026)",
      topics: ["pekip", "babymassage"],
      category: "bewegung",
      age: { minMonths: 7, maxMonths: 10 },
    });
    const { kept, notes } = dropSameSourceDuplicates([a, b], none, FROM);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.offer).toEqual({ ...a.offer, topics: ["pekip", "babymassage"] });
    expect(notes).toEqual([`${b.label}: Dublette von ${a.label} (gleiche Quelle, gleiche Termine) – entfällt`]);
  });

  it("über buildOffers: zwei Kursnummern bleiben zwei Kurse, auch mit gleichem Titel und Beginn (Plan 0099)", () => {
    const course = (title: string, n: string, count: number) =>
      ev({
        title,
        format: "kurs",
        registration: "mit-anmeldung",
        url: `https://example.org/kurs/${n}`,
        schedule: { kind: "weekly", weekdays: ["WE"], start: "09:00", end: "10:30", from: "2026-11-11", count },
      });
    const built = (title: string, n: string) => {
      const events = [course("Elternstart – Kurs", "27-1053", 5), course(title, n, 9)];
      const { file, report } = buildOffers(base({ batches: [batch("familientreff-beispiel", events)] }));
      expect(report.errors).toEqual([]);
      expect(new Set(file?.offers.map((o) => o.id)).size).toBe(file?.offers.length);
      return file?.offers.map((o) => o.sessions.length).sort();
    };
    expect(built("Elternstart – Offener Treff", "27-1005")).toEqual([5, 9]);
    expect(built("Elternstart – Kurs", "27-1005")).toEqual([5, 9]);
    expect(built("Elternstart – Kurs", "27-1053")).toEqual([9]);
  });

  it("auch gegen eine ranghöhere Quelle bleiben zwei Kursnummern zwei Kurse (Plan 0099)", () => {
    const course = (title: string, n: string, over: Record<string, unknown>) =>
      ev({ title, format: "kurs", url: `https://example.org/kurs/${n}`, ...over });
    const built = (n: string) =>
      buildOffers(
        base({
          batches: [
            batch("familientreff-beispiel", [course("Elternstart – Kurs", "27-1053", {})]),
            batch("aggregatoren", [course("Elternstart – Treff", n, { via: "frankenkids", age: undefined })]),
          ],
        }),
      ).file?.offers.length;
    expect(built("27-1005")).toBe(2);
    expect(built("27-1053")).toBe(1);
  });

  it("5) über buildOffers: zwei Fassungen aus einer Rohdatei → ein Angebot mit Hinweis", () => {
    const pekip = (title: string, topics: string[]) =>
      ev({
        providerId: "turnverein-beispiel",
        venueId: "turnverein-beispiel-halle",
        title,
        topics,
        format: "kurs",
        registration: "mit-anmeldung",
        cost: "kostenpflichtig",
        schedule: {
          kind: "weekly",
          weekdays: ["TU"],
          start: "09:30",
          end: "11:00",
          from: "2026-11-03",
          count: 8,
          skipHolidays: true,
        },
      });
    const { file, report } = buildOffers(
      base({
        batches: [
          batch("turnverein-beispiel", [
            pekip("PEKiP (geb. Jan.–März 2026), dienstags 9:30", ["pekip"]),
            pekip("PEKiP-Gruppe (Babys geb. Jan.–März 2026)", ["pekip", "babymassage"]),
          ]),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    expect(file?.offers.map((o) => [o.title, o.topics])).toEqual([
      ["PEKiP (geb. Jan.–März 2026), dienstags 9:30", ["pekip", "babymassage"]],
    ]);
    expect(report.notes.filter((n) => n.includes("gleiche Quelle, gleiche Termine"))).toEqual([
      "turnverein-beispiel#1 „PEKiP-Gruppe (Babys geb. Jan.–März 2026)“: Dublette von turnverein-beispiel#0 „PEKiP (geb. Jan.–März 2026), dienstags 9:30“ (gleiche Quelle, gleiche Termine) – entfällt",
    ]);
  });

  it("6) Fassung mit Vorgänger gewinnt; Kette A ~ B ~ C → nur A; Eingabe unverändert", () => {
    const x = cand(0, { title: "Babymassage", topics: ["babymassage"] });
    const a = cand(1);
    const b = cand(2, { title: "PEKiP-Gruppe (Babys geb. Jan.–März 2026)", topics: ["pekip", "babymassage"] });
    const input = [x, a, b];
    const before = structuredClone(input);
    const vorstand = dropSameSourceDuplicates(input, [asOld(b, "bbbbbbbb")], FROM);
    // sortiert B, X, A; die Ausgabe steht aber in der Reihenfolge der Eingabe
    expect(vorstand.kept.map((c) => c.order)).toEqual([0, 2]);
    expect(vorstand.kept[1]?.offer.title).toBe(b.offer.title);
    expect(vorstand.notes).toEqual([
      `${a.label}: Dublette von ${b.label} (gleiche Quelle, gleiche Termine) – entfällt`,
    ]);
    expect(input).toEqual(before);

    // Im gemeinsamen Fenster sind A/B, B/C und A/C deckungsgleich (früher Jaccard A/C 8/12, also A und C; Plan 0061,
    // Review 2, Major 5). A behält seine Termine und bekommt die späteren von B und C dazu.
    const chain = [
      cand(0, { sessions: tuesdays(10, 0) }),
      cand(1, { sessions: tuesdays(10, 1) }),
      cand(2, { sessions: tuesdays(10, 2) }),
    ];
    const chainBefore = structuredClone(chain);
    const kette = dropSameSourceDuplicates(chain, none, FROM);
    expect(kette.kept.map((c) => c.order)).toEqual([0]);
    expect(kette.kept[0]?.offer.sessions).toEqual(tuesdays(12));
    expect(kette.notes).toHaveLength(2);
    expect(chain).toEqual(chainBefore);
  });

  it.each<[string, Partial<Draft>, Partial<Draft>, number?]>([
    ["verschiedenem Kerntitel", { title: "Babyturnen (Di 9:30)" }, { title: "PEKiP (Babys im ersten Lebensjahr)" }],
    ["benannten Gruppen", { title: "Spielgruppe Mäuse (Di 9:30)" }, { title: "Spielgruppe Bären (Di 9:30)" }],
    ["verschiedener Gruppenkennung", { title: "PEKiP Gruppe A (Di 9:30)" }, { title: "PEKiP Gruppe B (Di 9:30)" }],
    [
      "Alter 9–15 / 12–36 Monate (Review M2)",
      { title: "Turnen (Di 9:30)", age: { minMonths: 9, maxMonths: 15 } },
      { title: "Turnen (Di 9:30)", age: { minMonths: 12, maxMonths: 36 } },
    ],
    ["verschiedenem Format", { format: "kurs" }, { format: "regelmaessig" }],
    ["verschiedenem Rang (das bleibt Schritt 4)", {}, {}, 1],
  ])("7) Parallelkurse mit gleichen Terminen bleiben beide bei %s", (_, over1, over2, rank2 = 0) => {
    const { kept, notes } = dropSameSourceDuplicates([cand(0, over1), cand(1, over2, rank2)], none, FROM);
    expect(kept.map((c) => c.order)).toEqual([0, 1]);
    expect(notes).toEqual([]);
  });

  it("8) Schwelle SAME_SOURCE_SESSIONS = 0,8 auf den Terminen ab from; laufender Kurs mit und ohne Vergangenes", () => {
    expect(SAME_SOURCE_SESSIONS).toBe(0.8);
    const pair = (n1: number, n2: number) =>
      dropSameSourceDuplicates([cand(0, { sessions: tuesdays(n1) }), cand(1, { sessions: tuesdays(n2) })], none, FROM)
        .kept.length;
    expect(pair(16, 20)).toBe(1);
    // im gemeinsamen Fenster (die ersten 15) deckungsgleich; früher Jaccard 15/19, also 2 (Plan 0061, Major 5)
    expect(pair(15, 19)).toBe(1);
    // Die zweite Fassung beginnt am 01.12. (vor `from` sind es zwei Kurse über verschiedene Zeiträume gewesen)
    const laufend = [cand(0, { sessions: tuesdays(10) }), cand(1, { sessions: tuesdays(6, 4) })];
    const ab = dropSameSourceDuplicates(laufend, none, "2026-12-01");
    expect(ab.kept.map((c) => c.order)).toEqual([0]);
    expect(ab.kept[0]?.offer.sessions).toHaveLength(10);
    // ab FROM liegt die zweite ganz in der ersten: gleich (früher Jaccard 6/10, also 2; Plan 0061, Major 5)
    expect(dropSameSourceDuplicates(laufend, none, FROM).kept).toHaveLength(1);
  });

  describe("Plan 0061, E1.3: die ältere Fassung bleibt", () => {
    const short = (order: number) =>
      cand(order, { title: "Babyturnen 8–15 Monate, Mi 10:45–11:45", sessions: tuesdays(8, 1) });
    const long = (order: number) => cand(order, { title: "Babyturnen 8–15 Monate (Mi 10:45)", sessions: tuesdays(12) });

    it("Fassung mit Vorgänger vor einer ohne, auch gegen `order`; sie behält ihre Termine im Fenster und bekommt die äußeren", () => {
      const s = short(1);
      const { kept, notes } = dropSameSourceDuplicates([long(0), s], [asOld(s, "ssssssss")], FROM);
      expect(kept.map((c) => c.order)).toEqual([1]);
      expect(kept[0]?.offer.sessions).toEqual([...tuesdays(1), ...tuesdays(8, 1), ...tuesdays(3, 9)]);
      expect(kept[0]?.keepId).toBe("ssssssss");
      expect(kept[0]?.keepVia).toBe("dublette");
      expect(notes).toHaveLength(1);
    });

    it("Vorgänger über `sameOfferTwice`, wenn der Fensterschlüssel nicht trifft", () => {
      const s = short(1);
      const renamed = { ...asOld(s, "ssssssss"), title: "Babyturnen 8–15 Monate – mittwochs" };
      const { kept } = dropSameSourceDuplicates([long(0), s], [renamed], FROM);
      // beide treffen den Vorgänger über `sameOfferTwice`, dann entscheidet `order`; das Erbe trägt die ID
      expect(kept.map((c) => c.order)).toEqual([0]);
      expect(kept[0]?.keepId).toBe("ssssssss");
    });

    it("zwei Vorgänger: älteres `listedAt`, ein fehlendes gilt als älter, dann die kleinere ID", () => {
      const a = long(0);
      const b = short(1);
      const run = (pa: ReadOffer, pb: ReadOffer) =>
        dropSameSourceDuplicates([a, b], [pa, pb], FROM).kept.map((c) => [c.order, c.keepId]);
      expect(
        run(asOld(a, "aaaaaaaa", "2026-11-12T06:00:00+01:00"), asOld(b, "bbbbbbbb", "2026-10-01T06:00:00+02:00")),
      ).toEqual([[1, "bbbbbbbb"]]);
      expect(run(asOld(a, "aaaaaaaa", "2026-10-01T06:00:00+02:00"), asOld(b, "bbbbbbbb"))).toEqual([[1, "bbbbbbbb"]]);
      expect(run(asOld(a, "zzzzzzzz"), asOld(b, "bbbbbbbb"))).toEqual([[1, "bbbbbbbb"]]);
      expect(run(asOld(a, "aaaaaaaa"), asOld(b, "bbbbbbbb"))).toEqual([[0, "aaaaaaaa"]]);
    });

    it("ein Erbe des Richters und ein Widerspruch (`null`) bleiben unberührt", () => {
      const s = short(1);
      const richter = { ...long(0), keepId: "rrrrrrrr" };
      const heir = dropSameSourceDuplicates([richter, s], [asOld(s, "ssssssss")], FROM).kept[0];
      expect([heir?.order, heir?.keepId, heir?.keepVia]).toEqual([1, "rrrrrrrr", undefined]);
      const clash = dropSameSourceDuplicates(
        [
          { ...long(0), keepId: "rrrrrrrr" },
          { ...s, keepId: "qqqqqqqq" },
        ],
        [asOld(s, "ssssssss")],
        FROM,
      ).kept[0];
      expect([clash?.keepId, clash?.keepVia]).toEqual([null, undefined]);
    });

    it("auch ein Bleibender ohne Dublette zählt als Anspruch (Arch-Review m3), ebenso ein Richter-Erbe (m4)", () => {
      // T hat denselben Fensterschlüssel wie der Vorgänger, S trifft ihn über `sameOfferTwice` und nimmt eine Dublette auf
      const t = cand(0, { title: "Babyturnen 8–15 Monate", sessions: tuesdays(5) });
      const p = asOld(cand(9, { title: "Babyturnen 8–15 Monate", sessions: tuesdays(10) }), "pppppppp");
      const s1 = cand(1, { title: "Babyturnen 8–15 Monate (Di)", sessions: tuesdays(4, 6) });
      const s2 = cand(2, { title: "Babyturnen 8–15 Monate, dienstags", sessions: tuesdays(4, 6) });
      const { kept } = dropSameSourceDuplicates([t, s1, s2], [p], FROM);
      expect(kept.map((c) => [c.order, c.keepId])).toEqual([
        [0, undefined],
        [1, undefined],
      ]);
      // ein anderer Kandidat trägt das Richter-Erbe auf den Vorgänger: kein Dubletten-Erbe daneben
      const x = cand(3, { title: "Musikgarten", sessions: tuesdays(10) });
      const judged = dropSameSourceDuplicates([{ ...x, keepId: "pppppppp" }, s1, s2], [p], FROM).kept;
      expect(judged.map((c) => [c.order, c.keepId])).toEqual([
        [3, "pppppppp"],
        [1, undefined],
      ]);
    });

    it("teilen sich zwei Überlebende einen Vorgänger, erbt keiner (ADR 0041, Punkt 5)", () => {
      // Vorgänger über 10 Dienstage; X deckt die ersten 5, Y die letzten 4 – X und Y sind keine Dubletten voneinander
      const p = cand(9, { title: "Babyturnen 8–15 Monate", sessions: tuesdays(10) });
      const x = cand(0, { title: "Babyturnen 8–15 Monate (Di)", sessions: tuesdays(5) });
      const x2 = cand(1, { title: "Babyturnen 8–15 Monate, dienstags", sessions: tuesdays(5) });
      const y = cand(2, { title: "Babyturnen 8–15 Monate (Di)", sessions: tuesdays(4, 6) });
      const y2 = cand(3, { title: "Babyturnen 8–15 Monate, dienstags", sessions: tuesdays(4, 6) });
      const { kept } = dropSameSourceDuplicates([x, x2, y, y2], [asOld(p, "pppppppp")], FROM);
      expect(kept.map((c) => [c.order, c.keepId])).toEqual([
        [0, undefined],
        [2, undefined],
      ]);
    });
  });

  it("17) über buildOffers: Zwillinge im Vorstand, beide Fassungen neu betitelt → eine alte ID bleibt (E1 + E2)", () => {
    const pekip = (title: string) =>
      ev({
        providerId: "turnverein-beispiel",
        venueId: "turnverein-beispiel-halle",
        title,
        topics: ["pekip"],
        format: "kurs",
        registration: "mit-anmeldung",
        cost: "kostenpflichtig",
        schedule: {
          kind: "weekly",
          weekdays: ["FR"],
          start: "09:30",
          end: "11:00",
          from: "2026-11-06",
          count: 8,
          skipHolidays: true,
        },
      });
    const status = { "turnverein-beispiel": ok }; // sonst übernähme Schritt 7 den weggefallenen Zwilling
    const once = (title: string, id: string) => {
      const [offer] =
        buildOffers(base({ batches: [batch("turnverein-beispiel", [pekip(title)], status)] })).file?.offers ?? [];
      if (offer === undefined) throw new Error(`kein Angebot für „${title}“`);
      return { ...offer, id };
    };
    // Vorstand aus der Zeit vor Schritt 4b: dasselbe Angebot zweimal, mit gleichen Terminen (Zwillinge, E2)
    const previous: OffersFile = {
      generatedAt: "2026-10-04T06:00:00+02:00",
      horizon: { from: "2026-10-04", to: "2027-02-04" },
      offers: [
        once("PEKiP Fr 9:30 (geb. Jan.–März)", "aaaaaaaa"),
        once("PEKiP-Gruppe (geb. Jan.–März, freitags)", "bbbbbbbb"),
      ],
    };
    // Beide Fassungen neu betitelt: Kein Fensterschlüssel trifft den Vorstand. Beide Entwürfe treffen über
    // `sameOfferTwice` beide Zwillinge; unter Zwillingen gilt seit Plan 0061 (E1.3, Review 2, Minor 8) die Rangfolge
    // der älteren Fassung (älteres `listedAt`, hier gleich, dann die kleinere ID): Vorgänger ist aaaaaaaa. Bei gleichem
    // Vorgänger bleibt das erste Event und erbt die ID aus der Dublettenregel. Früher entschied in Stufe 1 die
    // Titelähnlichkeit (ADR 0031) für bbbbbbbb; welche ID überlebt, ändert nichts daran, worauf ein alter Link zeigt.
    const { file, report } = buildOffers(
      base({
        previous,
        batches: [
          batch(
            "turnverein-beispiel",
            [pekip("PEKiP-Gruppe (Babys geb. Jan.–März)"), pekip("PEKiP Fr 9:30 Uhr (geb. Jan.–März)")],
            status,
          ),
        ],
      }),
    );
    expect(report.errors).toEqual([]);
    const offers = file?.offers ?? [];
    // gezeigt wird weiter der Titel des Vorstands, gelesen wurde der neue (Plan 0068, E3)
    expect(offers.map((o) => [o.id, o.title, o.readTitle])).toEqual([
      ["aaaaaaaa", "PEKiP Fr 9:30 (geb. Jan.–März)", "PEKiP-Gruppe (Babys geb. Jan.–März)"],
    ]);
    expect(report.notes).toContain(
      "turnverein-beispiel#1 „PEKiP Fr 9:30 Uhr (geb. Jan.–März)“: Dublette von turnverein-beispiel#0 „PEKiP-Gruppe (Babys geb. Jan.–März)“ (gleiche Quelle, gleiche Termine) – entfällt",
    );
    expect(report.notes).toContain(
      "IDs: Zwilling im Vorstand – bbbbbbbb „PEKiP-Gruppe (geb. Jan.–März, freitags)“ fällt weg, aaaaaaaa „PEKiP Fr 9:30 (geb. Jan.–März)“ bleibt",
    );
    expect(report.notes).toContain(
      "IDs: geerbt aaaaaaaa „PEKiP Fr 9:30 (geb. Jan.–März)“ → „PEKiP-Gruppe (Babys geb. Jan.–März)“ (Dublette)",
    );
    expect(report.notes.join("\n")).not.toContain("mehrdeutig");
    // Das Netz meldet nur Anbieterwechsel einer bleibenden ID; der Wegfall eines Zwillings ist keiner
    expect(checkIdContinuity(previous, offers)).toEqual([]);
  });
});

describe("listedAt: zuerst im Zwergenplan (Plan 0043, E1)", () => {
  const LATER = "2026-10-06T06:00:00+02:00";
  const weekly = (over: Record<string, unknown> = {}) =>
    ev({
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        end: "11:30",
        from: "2026-10-07",
        skipHolidays: true,
      },
      ...over,
    });
  const dates = (days: string[], over: Record<string, unknown> = {}) =>
    ev({ schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) }, ...over });
  const build = (events: unknown[], over: Partial<BuildInput> = {}) => {
    const { file, report } = buildOffers(base({ batches: [batch("batch-1", events)], ...over }));
    expect(report.errors).toEqual([]);
    return file as OffersFile;
  };
  const again = (previous: OffersFile, events: unknown[], over: Partial<BuildInput> = {}) =>
    build(events, { previous, generatedAt: LATER, ...over });

  it("ein neues Angebot bekommt generatedAt, eine zugeordnete ID behält das Datum des Vorgängers", () => {
    const first = build([ev()]);
    expect(first.offers[0]?.listedAt).toBe("2026-10-05T06:00:00+02:00");
    const second = again(first, [ev({ title: "Offener Krabbeltreff (neu)" }), ev({ title: "Zwergentreff" })]);
    // „(neu)“ ist nur eine andere Formulierung: Gezeigt bleibt der alte Titel (Plan 0068, E3)
    const byTitle = new Map(second.offers.map((o) => [o.readTitle ?? o.title, o]));
    expect(byTitle.get("Offener Krabbeltreff (neu)")?.id).toBe(first.offers[0]?.id);
    expect(byTitle.get("Offener Krabbeltreff (neu)")?.listedAt).toBe("2026-10-05T06:00:00+02:00");
    expect(byTitle.get("Zwergentreff")?.listedAt).toBe(LATER);
  });

  it("ein Vorgänger ohne Feld bleibt ohne (kein Nachtragen für den Bestand)", () => {
    const first = build([ev()]);
    const bare = { ...first, offers: first.offers.map(({ listedAt: _, ...o }) => o) };
    expect(again(bare, [ev()]).offers[0]?.listedAt).toBeUndefined();
  });

  it("die Übernahme aus dem Altbestand behält das Feld", () => {
    const { file: prev } = loadFixtures();
    const listed = prev.offers.filter((o) => o.listedAt !== undefined);
    expect(listed.length).toBeGreaterThan(0);
    const { file } = buildOffers(base({ previous: prev, generatedAt: LATER, batches: [batch("batch-1", [], {})] }));
    const after = new Map(file?.offers.map((o) => [o.id, o.listedAt]));
    const carried = listed.filter((o) => after.has(o.id));
    expect(carried.length).toBeGreaterThan(0);
    for (const o of carried) expect(after.get(o.id)).toBe(o.listedAt);
  });

  it("eine laufende Kursfortschreibung behält das Datum", () => {
    const kurs = (days: string[]) => dates(days, { title: "PEKiP", format: "kurs", topics: ["pekip"] });
    const first = build([kurs(["2026-09-29", "2026-10-06", "2026-10-13"])]);
    const second = again(first, [kurs(["2026-10-13"])], {
      horizon: { from: "2026-10-12", to: "2027-02-12" },
      generatedAt: "2026-10-12T06:00:00+02:00",
    });
    expect(second.offers[0]?.id).toBe(first.offers[0]?.id);
    expect(second.offers[0]?.listedAt).toBe(first.offers[0]?.listedAt);
  });

  it("wächst ein unbefristetes Angebot mit dem Horizont, bleibt das Datum (Review 4, B1)", () => {
    const first = build([weekly()]);
    const second = again(first, [weekly()], {
      horizon: { from: "2026-10-12", to: "2027-02-12" },
      generatedAt: "2026-10-12T06:00:00+02:00",
    });
    expect(second.offers[0]?.sessions.at(-1)?.start.slice(0, 10)).toBe("2027-02-10");
    expect(second.offers[0]?.listedAt).toBe(first.offers[0]?.listedAt);
  });

  it("ein angehängter Nachholtermin kurz nach dem letzten lässt das Datum stehen", () => {
    const first = build([dates(["2026-10-07", "2026-10-14", "2026-10-21"])]);
    const second = again(first, [dates(["2026-10-07", "2026-10-14", "2026-10-21", "2026-11-02"])]);
    expect(second.offers[0]?.id).toBe(first.offers[0]?.id);
    expect(second.offers[0]?.listedAt).toBe(first.offers[0]?.listedAt);
  });

  it("ein neuer Kursdurchgang unter alter ID gilt als neu: im alten Horizont und mindestens 14 Tage Pause", () => {
    const kurs = (days: string[]) => dates(days, { title: "PEKiP", format: "kurs", topics: ["pekip"] });
    const first = build([kurs(["2026-10-07", "2026-10-14", "2026-10-21"])]);
    // 21.10. → 4.11.: genau 14 Tage, im alten Horizont (bis 5.2.2027)
    const run = again(first, [kurs(["2026-10-07", "2026-10-14", "2026-10-21", "2026-11-04", "2026-11-11"])]);
    expect(run.offers[0]?.id).toBe(first.offers[0]?.id);
    expect(run.offers[0]?.listedAt).toBe(LATER);
    // 13 Tage Pause: Fortschreibung
    const close = again(first, [kurs(["2026-10-07", "2026-10-14", "2026-10-21", "2026-11-03"])]);
    expect(close.offers[0]?.listedAt).toBe(first.offers[0]?.listedAt);
  });

  it("regelmäßig: ein weiterer veröffentlichter Termin ist nie ein neuer Durchgang (Arch-Review M1, Bücherzwerge)", () => {
    // monatlich, der Anbieter nennt nur die nächsten Termine; der Januartermin kommt 35 Tage nach dem letzten dazu
    const first = build([dates(["2026-10-22", "2026-11-19", "2026-12-17"])]);
    const second = again(first, [dates(["2026-10-22", "2026-11-19", "2026-12-17", "2027-01-21"])]);
    expect(second.offers[0]?.id).toBe(first.offers[0]?.id);
    expect(second.offers[0]?.listedAt).toBe(first.offers[0]?.listedAt);
  });

  it("isNewRun: erster neuer Termin nach dem alten Horizont ist kein neuer Durchgang", () => {
    const prev = {
      format: "kurs" as const,
      sessions: [{ start: "2026-10-21T10:00:00+02:00", end: "2026-10-21T11:00:00+02:00" }],
    };
    const next = (day: string) => ({
      format: "kurs" as const,
      sessions: [...prev.sessions, { start: `${day}T10:00:00+01:00`, end: `${day}T11:00:00+01:00` }],
    });
    expect(isNewRun(prev, next("2027-02-03"), "2027-02-05")).toBe(true);
    expect(isNewRun(prev, next("2027-02-05"), "2027-02-05")).toBe(true);
    expect(isNewRun(prev, next("2027-02-06"), "2027-02-05")).toBe(false);
    expect(isNewRun(prev, prev, "2027-02-05")).toBe(false);
    expect(isNewRun({ ...prev, format: "regelmaessig" }, next("2027-02-03"), "2027-02-05")).toBe(false);
    // verlegte Uhrzeit: alle Termine „neu“, aber der erste liegt vor dem letzten alten
    const moved = { ...prev, sessions: [{ start: "2026-10-21T10:30:00+02:00", end: "2026-10-21T11:30:00+02:00" }] };
    expect(isNewRun({ ...prev, sessions: next("2026-11-30").sessions }, moved, "2027-02-05")).toBe(false);
  });

  it("isNewRun: kannte der Vorstand nur den Beginn, sind die übrigen Termine kein neuer Durchgang (Plan 0070, E3)", () => {
    const start = { start: "2026-10-21T10:00:00+02:00", end: "2026-10-21T11:00:00+02:00" };
    const later = { start: "2027-01-13T10:00:00+01:00", end: "2027-01-13T11:00:00+01:00" };
    const prev = { format: "kurs" as const, sessions: [start], endKnown: false };
    expect(isNewRun(prev, { format: "kurs", sessions: [start, later] }, "2027-02-05")).toBe(false);
    // ohne diesen Beginn ist es der nächste Kurs
    expect(isNewRun(prev, { format: "kurs", sessions: [later] }, "2027-02-05")).toBe(true);
  });

  it("isNewRun: holt der Kurs nach, was in den Ferien ausfällt, ist er nicht neu (Plan 0072, E3)", () => {
    const on = (...days: string[]) => days.map((d) => ({ start: `${d}T10:00:00+01:00`, end: `${d}T11:00:00+01:00` }));
    const prev = { format: "kurs" as const, sessions: on("2027-01-12", "2027-01-26", "2027-02-09"), endKnown: true };
    // alle zwei Wochen, drei Termine; der 9.2. liegt in den Ferien und fällt doch aus
    const later = { format: "kurs" as const, sessions: on("2027-01-12", "2027-01-26", "2027-02-23") };
    expect(isNewRun({ ...prev, endMayShift: true }, later, "2027-12-31")).toBe(false);
    expect(isNewRun(prev, later, "2027-12-31")).toBe(true);
    // Mehr Termine als genannt holt er nicht nach
    const longer = { ...later, sessions: on("2027-01-12", "2027-01-26", "2027-02-23", "2027-03-09") };
    expect(isNewRun({ ...prev, endMayShift: true }, longer, "2027-12-31")).toBe(true);
  });

  it("das Rohformat kennt das Feld nicht: nur der Build setzt es", () => {
    expect(RawEvent.safeParse({ ...ev(), listedAt: "2026-10-05T06:00:00+02:00" }).success).toBe(false);
    expect(RawEvent.safeParse(ev()).success).toBe(true);
  });
});

describe("Ruhe: Rückkehr nach einer Lücke (Plan 0061, E2)", () => {
  const status = { "familientreff-beispiel": ok };
  const night = (
    generatedAt: string,
    events: unknown[],
    previous?: OffersFile,
    resting?: RestingFile,
    from = "2026-10-05",
  ) => {
    const out = buildOffers(
      base({
        batches: [batch("familientreff-beispiel", events, status)],
        generatedAt,
        horizon: { from, to: "2027-02-05" },
        ...(previous ? { previous } : {}),
        resting: resting ?? { generatedAt, entries: [] },
      }),
    );
    expect(out.report.errors).toEqual([]);
    if (!out.file || !out.resting) throw new Error("kein Ergebnis");
    return { file: out.file, resting: out.resting, notes: out.report.notes };
  };
  const N1 = "2026-10-05T06:00:00+02:00";
  const N2 = "2026-10-06T06:00:00+02:00";
  const N3 = "2026-10-12T06:00:00+02:00";

  it("B1: gleiche ID nach Nächten ohne das Angebot, `listedAt` bleibt", () => {
    const first = night(N1, [ev()]);
    const gap = night(N2, [], first.file, first.resting);
    expect(gap.file.offers).toEqual([]);
    expect(gap.resting.entries.map((e) => e.id)).toEqual([first.file.offers[0]?.id]);
    const back = night(N3, [ev()], gap.file, gap.resting);
    expect(back.file.offers[0]?.id).toBe(first.file.offers[0]?.id);
    expect(back.file.offers[0]?.listedAt).toBe(N1);
    expect(back.resting.entries).toEqual([]);
  });

  it("B2: umformuliert nach der Lücke – alte ID und altes `listedAt` über Stufe 1", () => {
    const first = night(N1, [ev()]);
    const gap = night(N2, [], first.file, first.resting);
    const back = night(N3, [ev({ title: "Krabbeltreff am Mittwoch" })], gap.file, gap.resting);
    expect(back.file.offers[0]?.id).toBe(first.file.offers[0]?.id);
    expect(back.file.offers[0]?.listedAt).toBe(N1);
    expect(back.notes.some((n) => n.startsWith(`IDs: aus der Ruhe ${first.file.offers[0]?.id}`))).toBe(true);
  });

  it("ein Kurs, der nach der Lücke mit neuen Terminen wiederkommt, ist neu (`isNewRun` mit `horizonTo`)", () => {
    const kurs = (days: string[]) =>
      ev({
        title: "PEKiP",
        format: "kurs",
        topics: ["pekip"],
        schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) },
      });
    const first = night(N1, [kurs(["2026-10-07", "2026-10-14", "2026-10-21"])]);
    const gap = night(N2, [], first.file, first.resting);
    const back = night(
      N3,
      [kurs(["2026-10-07", "2026-10-14", "2026-10-21", "2026-11-11", "2026-11-18"])],
      gap.file,
      gap.resting,
    );
    expect(back.file.offers[0]?.id).toBe(first.file.offers[0]?.id);
    expect(back.file.offers[0]?.listedAt).toBe(N3);
    // keine Kursfortschreibung aus der Ruhe: die Ausgabe ist gültig und hat nur die Termine des Entwurfs
    expect(back.file.offers[0]?.sessions).toHaveLength(5);
  });

  it("nennt die Quelle nach der Lücke auch vergangene Termine, zählt der neue Durchgang trotzdem (Arch-Review E2, m2)", () => {
    const kurs = (days: string[]) =>
      ev({
        title: "PEKiP",
        format: "kurs",
        topics: ["pekip"],
        schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) },
      });
    const first = night(N1, [kurs(["2026-10-07", "2026-10-14", "2026-10-21"])]);
    // Lücke ab dem 12.10.: gemerkt werden nur die Beginne ab dann (14. und 21.10.)
    const gap = night("2026-10-12T06:00:00+02:00", [], first.file, first.resting, "2026-10-12");
    expect(gap.resting.entries[0]?.starts).toHaveLength(2);
    const back = night(
      "2026-10-19T06:00:00+02:00",
      [kurs(["2026-10-07", "2026-10-14", "2026-10-21", "2026-11-11", "2026-11-18"])],
      gap.file,
      gap.resting,
      "2026-10-19",
    );
    expect(back.file.offers[0]?.id).toBe(first.file.offers[0]?.id);
    expect(back.file.offers[0]?.listedAt).toBe("2026-10-19T06:00:00+02:00");
  });

  it("mit leerer Ruhe ist die Ausgabe dieselbe wie ohne Ruhe; ohne Ruhe keine fortgeschriebene", () => {
    const { file: previous } = loadFixtures();
    const input = base({ previous, generatedAt: N2, batches: [batch("familientreff-beispiel", [ev()], status)] });
    const without = buildOffers(input);
    const empty = buildOffers({ ...input, resting: { generatedAt: N1, entries: [] } });
    expect(empty.file).toEqual(without.file);
    expect(without.resting).toBeUndefined();
    expect(empty.resting?.entries.length).toBeGreaterThan(0);
  });
});

describe("Der Bestand erinnert sich (Plan 0068)", () => {
  const ID = "familientreff-beispiel";
  type Built = { file: OffersFile; resting: RestingFile; notes: string[] };
  /** eine Nacht auf dem Stand der vorigen, mit der Regel für laufende Kurse */
  const night = (day: string, events: unknown[], before?: Built, over: Partial<BuildInput> = {}): Built => {
    const generatedAt = `${day}T06:00:00+02:00`;
    const out = buildOffers(
      base({
        batches: [batch(ID, events, { [ID]: ok })],
        generatedAt,
        horizon: { from: day, to: "2027-02-05" },
        previous: before?.file,
        resting: before?.resting ?? { generatedAt, entries: [] },
        keepRunning: { raws: {}, rejected: [] },
        ...over,
      }),
    );
    expect(out.report.errors).toEqual([]);
    if (!out.file || !out.resting) throw new Error("kein Ergebnis");
    return { file: out.file, resting: out.resting, notes: out.report.notes };
  };
  const dates = (days: string[]) => ({
    kind: "dates",
    dates: days.map((d) => ({ start: `${d}T10:00`, end: `${d}T11:00` })),
  });
  const DAYS = ["2026-10-06", "2026-10-13", "2026-10-20", "2026-10-27"];
  /** Kurs mit Anmeldung, dienstags ab dem 06.10., jeder Termin einzeln genannt */
  const course = (over: Record<string, unknown> = {}) =>
    ev({
      title: "Babymassage am Dienstag",
      topics: ["babymassage"],
      format: "kurs",
      registration: "mit-anmeldung",
      cost: "kostenpflichtig",
      schedule: dates(DAYS),
      ...over,
    });
  const starts = (n: Built, id: string | undefined) =>
    n.file.offers.find((o) => o.id === id)?.sessions.map((s) => s.start.slice(0, 10));

  it("übernimmt aus dem letzten Bestand keine Ansprechpersonen (Plan 0080)", () => {
    const first = night("2026-10-07", [course()]);
    const note = "Ausgebucht; Fragen an Erika Muster, Tel. 0911 123456";
    const offers = first.file.offers.map((o) => ({ ...o, availability: { ...o.availability, note } }));
    const gone = night("2026-10-14", [], { ...first, file: { ...first.file, offers } });
    expect(gone.file.offers.map((o) => o.availability.note)).toEqual(["Ausgebucht"]);
  });

  it("ein laufender Kurs verschwindet von der Seite, bleibt und kommt mit anderem Titel zurück: gleiche ID, alle Termine, gezeigter Titel", () => {
    const first = night("2026-10-07", [course()]);
    const [listed] = first.file.offers;
    expect(listed).toMatchObject({ title: "Babymassage am Dienstag", endKnown: true });

    const gone = night("2026-10-14", [], first);
    expect(gone.file.offers).toEqual([{ ...listed, unlistedSince: "2026-10-14T06:00:00+02:00" }]);
    expect(gone.resting.entries).toEqual([]);
    expect(gone.notes).toContain(`Laufende Kurse bleiben, obwohl keine Seite sie mehr nennt: ${listed?.id}`);
    const still = night("2026-10-15", [], gone);
    expect(still.file.offers).toEqual(gone.file.offers);

    // die Seite nennt ihn wieder, aber nur noch den letzten Termin
    const back = night(
      "2026-10-21",
      [course({ title: "Babymassage (Di 10 Uhr)", schedule: dates(["2026-10-27"]) })],
      still,
    );
    expect(back.file.offers).toHaveLength(1);
    expect(back.file.offers[0]).toMatchObject({
      id: listed?.id,
      title: "Babymassage am Dienstag",
      readTitle: "Babymassage (Di 10 Uhr)",
      listedAt: listed?.listedAt,
    });
    expect(back.file.offers[0]).not.toHaveProperty("unlistedSince");
    expect(starts(back, listed?.id)).toEqual(DAYS);

    // nach dem letzten Termin entfällt er wie jeder abgelaufene Kurs
    expect(night("2026-10-27", [], back).file.offers.map((o) => o.id)).toEqual([listed?.id]);
    expect(night("2026-10-28", [], back).file.offers).toEqual([]);
  });

  it("ein fremdes Angebot zur selben Zeit am selben Ort erbt die ID eines behaltenen Kurses nicht", () => {
    const first = night("2026-10-07", [course()]);
    const gone = night("2026-10-14", [], first);
    const id = first.file.offers[0]?.id;
    const garden = course({ title: "Musikgarten", topics: ["musik"], schedule: dates(DAYS.slice(2)) });
    const next = night("2026-10-15", [garden], gone);
    expect(next.file.offers.map((o) => [o.title, o.id === id, o.unlistedSince !== undefined]).sort()).toEqual([
      ["Babymassage am Dienstag", true, true],
      ["Musikgarten", false, false],
    ]);
  });

  it("ohne `keepRunning` (ID-Gate, Seitenfinder) geht er wie bisher und ruht", () => {
    const first = night("2026-10-07", [course()]);
    const gone = night("2026-10-14", [], first, { keepRunning: undefined });
    expect(gone.file.offers).toEqual([]);
    expect(gone.resting.entries.map((e) => e.id)).toEqual([first.file.offers[0]?.id]);
    // so war es auch vor der Regel: Er kommt aus der Ruhe zurück und bleibt dann
    const back = night("2026-10-15", [course({ schedule: dates(DAYS.slice(2)) })], gone);
    expect(back.file.offers.map((o) => o.id)).toEqual([first.file.offers[0]?.id]);
    expect(back.resting.entries).toEqual([]);
  });

  describe("eine ID fällt erst nach dem letzten Termin weg, auch wenn zwei Lesungen dasselbe Angebot sind", () => {
    const TWIN = "Babymassage, dienstags 10 Uhr";
    /** Vorstand mit demselben Kurs unter zwei IDs */
    const twins = (): Built => {
      const once = (title: string, id: string) => {
        const [offer] = night("2026-10-07", [course({ title })]).file.offers;
        if (!offer) throw new Error("kein Angebot");
        return { ...offer, id };
      };
      const first = night("2026-10-07", [course()]);
      const offers = [once("Babymassage am Dienstag", "aaaaaaaa"), once(TWIN, "bbbbbbbb")];
      return { ...first, file: { ...first.file, offers } };
    };
    const state = (n: Built) => n.file.offers.map((o) => [o.id, o.unlistedSince !== undefined]).sort();

    it("die neue Lesung nennt ihn einmal (ADR 0031, Punkt 3)", () => {
      expect(state(night("2026-10-14", [course()], twins()))).toEqual([
        ["aaaaaaaa", false],
        ["bbbbbbbb", true],
      ]);
      expect(state(night("2026-10-14", [course()], twins(), { keepRunning: undefined }))).toEqual([
        ["aaaaaaaa", false],
      ]);
    });

    it("sie nennt ihn zweimal, und die Dublettenregel verwirft eine Fassung (ADR 0044, Punkt 3)", () => {
      const both = [course(), course({ title: TWIN })];
      const next = night("2026-10-14", both, twins());
      expect(next.notes.some((n) => n.includes("gleiche Quelle, gleiche Termine"))).toBe(true);
      expect(state(next)).toEqual([
        ["aaaaaaaa", false],
        ["bbbbbbbb", true],
      ]);
      // in der nächsten Nacht ist nichts anders
      expect(state(night("2026-10-15", both, next))).toEqual(state(next));
    });
  });

  it.each<[string, Record<string, unknown>, boolean | undefined]>([
    ["Einzeltermine", dates(DAYS), true],
    ["Enddatum", { ...ev().schedule, weekdays: ["TU"], from: DAYS[0], until: "2026-11-17" }, true],
    ["Anzahl", { ...ev().schedule, weekdays: ["TU"], from: DAYS[0], until: undefined, count: 6 }, true],
    ["kein Ende genannt", { ...ev().schedule, weekdays: ["TU"], from: DAYS[0], until: undefined }, false],
  ])("endKnown nur bei Kursen – %s", (_, schedule, known) => {
    const endKnown = (over: Record<string, unknown>) => {
      const [offer] = night("2026-10-07", [course({ schedule, ...over })]).file.offers;
      if (!offer) throw new Error("kein Angebot");
      return offer.endKnown;
    };
    expect(endKnown({})).toBe(known);
    expect(endKnown({ format: "regelmaessig" })).toBeUndefined();
  });

  it("endKnown: Ist nur der Beginn belegt, erscheint er allein und das Ende ist unbekannt (Plan 0070, E3)", () => {
    const { offers } = night("2026-10-07", [course({ schedule: dates(DAYS.slice(1, 2)), openEnd: true })]).file;
    expect(offers.map((o) => [o.endKnown, o.sessions.length])).toEqual([[false, 1]]);
  });

  it("endKnown beim Vereinigen: Es gilt die Fassung mit dem späteren letzten Termin", () => {
    const open = { ...ev().schedule, weekdays: ["TU"], start: "10:00", end: "11:00", from: DAYS[0], until: undefined };
    const until = { ...open, until: "2026-11-24" };
    const merged = (a: unknown, b: unknown) =>
      night("2026-10-07", [course({ schedule: a }), course({ schedule: b })]).file.offers;
    for (const pair of [
      [dates(DAYS), open],
      [open, dates(DAYS)],
    ]) {
      const [offer, ...rest] = merged(pair[0], pair[1]);
      expect(rest).toEqual([]);
      expect(offer?.endKnown).toBe(false);
    }
    const [both] = merged(dates(DAYS), until);
    expect(both?.endKnown).toBe(true);
    expect(both?.sessions.at(-1)?.start.slice(0, 10)).toBe("2026-11-24");
    // Nennt eine Fassung nur den Beginn, bleibt das Ende der anderen bekannt (Plan 0070, E3)
    const start = course({ schedule: dates(DAYS.slice(1, 2)), openEnd: true });
    for (const pair of [
      [start, course({ schedule: dates(DAYS) })],
      [course({ schedule: dates(DAYS) }), start],
    ]) {
      const { offers } = night("2026-10-07", pair).file;
      expect(offers.map((o) => [o.endKnown, o.sessions.length])).toEqual([[true, DAYS.length]]);
    }
    // auch unter einem anderen Titel: Gemeinsam haben beide dann nur den Beginn
    const later = DAYS.slice(1);
    const other = course({ title: "Babymassage, dienstags 10 Uhr", schedule: dates(later.slice(0, 1)), openEnd: true });
    for (const pair of [
      [other, course({ schedule: dates(later) })],
      [course({ schedule: dates(later) }), other],
    ]) {
      const { offers } = night("2026-10-07", pair).file;
      expect(offers.map((o) => [o.endKnown, o.sessions.length])).toEqual([[true, later.length]]);
    }
  });

  describe("Ferien: Schweigt die Quelle, bleibt der Termin mit einem Hinweis (Plan 0072)", () => {
    const freeDays = Object.fromEntries(["2026-11-02", "2026-11-03", "2026-11-04"].map((d) => [d, "Herbstferien"]));
    const rule = { kind: "weekly", weekdays: ["TU"], start: "10:00", end: "11:00", from: DAYS[0] };
    /** Angebote einer Nacht, je Termin der Tag und dahinter „?“, wenn er einen Hinweis trägt */
    const view = ({ file }: Built) =>
      file.offers.map((o) => ({
        days: o.sessions.map((s) => `${s.start.slice(5, 10)}${s.maybeOff === undefined ? "" : "?"}`).join(" "),
        ...(o.endMayShift ? { endMayShift: true } : {}),
      }));
    const shown = (...events: unknown[]) => view(night("2026-10-07", events, undefined, { freeDays }));
    const all = "10-06 10-13 10-20 10-27 11-03? 11-10 11-17";
    const until = { ...rule, until: "2026-11-17" };

    it("je nachdem, was sie sagt: Hinweis, kein Termin oder ein sicherer", () => {
      expect(shown(course({ schedule: until }))).toEqual([{ days: all }]);
      const [offer] = night("2026-10-07", [course({ schedule: until })], undefined, { freeDays }).file.offers;
      expect(offer?.sessions.find((s) => s.maybeOff)?.maybeOff).toBe("Herbstferien");
      expect(shown(course({ schedule: { ...until, skipHolidays: true } }))).toEqual([
        { days: all.replace(" 11-03?", "") },
      ]);
      expect(shown(course({ schedule: { ...until, skipHolidays: false } }))).toEqual([{ days: all.replace("?", "") }]);
    });

    it("klärt sie es nach den Ferien, gilt das auch rückwirkend: Gerechnet ist nicht gewesen", () => {
      const before = night("2026-10-28", [course({ schedule: until })], undefined, { freeDays });
      const later = (over: object) =>
        view(night("2026-11-11", [course({ schedule: { ...until, ...over } })], before, { freeDays }));
      expect(later({ skipHolidays: true })).toEqual([{ days: all.replace(" 11-03?", "") }]);
      expect(later({ skipHolidays: false })).toEqual([{ days: all.replace("?", "") }]);
      expect(later({})).toEqual([{ days: all }]);
      // Liest sie den Kurs erst ab dem nächsten Termin, sagt sie nichts über den vergangenen
      expect(later({ from: "2026-11-17", skipHolidays: true })).toEqual([{ days: all }]);
    });

    it("steht der letzte Termin mit Hinweis fest, ist auch das Ende nicht mehr offen", () => {
      const counted = { ...rule, count: 7 };
      const before = night("2026-10-28", [course({ schedule: counted })], undefined, { freeDays });
      expect(view(before)).toEqual([{ days: all, endMayShift: true }]);
      const later = night("2026-11-11", [course({ schedule: { ...counted, skipHolidays: true } })], before, {
        freeDays,
      });
      expect(view(later)).toEqual([{ days: all.replace(" 11-03?", "").concat(" 11-24") }]);
    });

    it("klärt sie es mitten in den Ferien, bleibt die ID, obwohl der erste Termin jetzt ein anderer ist", () => {
      const free = Object.fromEntries(["2026-11-03", "2026-11-10"].map((d) => [d, "Herbstferien"]));
      const nights = (first: object, then: object) => {
        const one = night("2026-10-31", [course({ schedule: { ...rule, ...first } })], undefined, { freeDays: free });
        return [one, night("2026-11-02", [course({ schedule: { ...rule, ...then } })], one, { freeDays: free })];
      };
      const silent = { from: "2026-10-31", count: 4 };
      const clear = { ...silent, skipHolidays: true };
      for (const [first, then, days] of [
        [silent, clear, "11-17 11-24 12-01 12-08"],
        [clear, silent, "11-03? 11-10? 11-17 11-24"],
      ] as const) {
        const [one, two] = nights(first, then);
        expect(two && view(two).map((o) => o.days)).toEqual([days]);
        expect(two?.file.offers.map((o) => o.id)).toEqual(one?.file.offers.map((o) => o.id));
      }
    });

    it("auch wenn alle übrigen Termine in die Pause fallen und nachrücken", () => {
      const free = Object.fromEntries(["2026-11-03", "2026-11-10"].map((d) => [d, "Herbstferien"]));
      const nights = (first: object, then: object) => {
        const one = night("2026-11-01", [course({ schedule: { ...rule, count: 6, ...first } })], undefined, {
          freeDays: free,
        });
        return [
          one,
          night("2026-11-02", [course({ schedule: { ...rule, count: 6, ...then } })], one, { freeDays: free }),
        ];
      };
      const [one, two] = nights({}, { skipHolidays: true });
      expect(one && view(one)).toEqual([{ days: "10-06 10-13 10-20 10-27 11-03? 11-10?", endMayShift: true }]);
      expect(two && view(two)).toEqual([{ days: "10-06 10-13 10-20 10-27 11-17 11-24" }]);
      expect(two?.file.offers.map((o) => o.id)).toEqual(one?.file.offers.map((o) => o.id));
    });

    it("ebenso, wenn eine Gruppe nicht mehr in allen Ferien pausiert: Die Umstellung kostet keine ID", () => {
      const group = (over: object) => course({ format: "regelmaessig", schedule: { ...rule, ...over } });
      const before = night("2026-11-02", [group({ skipHolidays: true })], undefined, { freeDays });
      const after = night("2026-11-03", [group({})], before, { freeDays });
      expect(after.file.offers.map((o) => o.id)).toEqual(before.file.offers.map((o) => o.id));
      expect(view(before)[0]?.days).toMatch(/^11-10 /);
      expect(view(after)[0]?.days).toMatch(/^11-03\? 11-10 /);
    });

    it("auch bei Einzelangeboten, die daraus entstehen", () => {
      const single = course({ format: "einmalig", schedule: { ...rule, until: "2026-11-10", from: "2026-10-27" } });
      expect(shown(single).map((o) => o.days)).toEqual(["10-27", "11-03?", "11-10"]);
    });

    describe("eine zweite Fassung bestätigt diesen Tag, sie streicht ihn nicht, gleich welche wegfällt", () => {
      const named = (days: string[], over: Record<string, unknown> = {}) =>
        course({ schedule: dates(days.map((d) => `2026-${d}`)), ...over });
      const silent = course({ schedule: until });
      const without = named(["10-06", "10-13", "10-20", "10-27", "11-10", "11-17"]);
      const withIt = named(["10-06", "10-13", "10-20", "10-27", "11-03", "11-10", "11-17"]);
      const both = (a: unknown, b: unknown) => [shown(a, b), shown(b, a)];

      it("nennt sie ihn, ist er sicher", () => {
        const sure = [{ days: all.replace("?", "") }];
        expect(both(silent, withIt)).toEqual([sure, sure]);
        // ebenso unter einem anderen Titel (Dublette gleicher Quelle)
        const days = ["10-06", "10-13", "10-20", "10-27", "11-03", "11-10", "11-17"];
        expect(both(silent, named(days, { title: "Babymassage, dienstags" }))).toEqual([sure, sure]);
      });

      it("hat sie ohne ihn gleich viele, holt sie ihn nach: Er fällt aus", () => {
        const counted = (schedule: object, over: Record<string, unknown> = {}) =>
          course({ schedule: { ...rule, count: 7, ...schedule }, ...over });
        const caughtUp = [{ days: all.replace(" 11-03?", "").concat(" 11-24") }];
        // unter demselben und unter einem anderen Titel
        for (const over of [{}, { title: "Babymassage, dienstags" }])
          expect(both(counted({}), counted({ skipHolidays: true }, over))).toEqual([caughtUp, caughtUp]);
        // auch, wenn er schon vorbei ist
        const long = { ...rule, count: 14 };
        const pair = [
          course({ schedule: long }),
          course({ schedule: { ...long, skipHolidays: true }, title: "Babymassage, dienstags" }),
        ];
        const past = [pair, pair.toReversed()].map((events) =>
          view(night("2026-11-04", events, undefined, { freeDays })),
        );
        const days = "10-06 10-13 10-20 10-27 11-10 11-17 11-24 12-01 12-08 12-15 12-22 12-29 01-05 01-12";
        expect(past).toEqual([[{ days }], [{ days }]]);
        // Nennt die andere ihn ohne Vorbehalt, widersprechen sie sich, und er bleibt
        const kept7 = [{ days: `${all.replace("?", "")} 11-24` }];
        expect(both(withIt, counted({ skipHolidays: true }))).toEqual([kept7, kept7]);
        // Beginnt sie erst danach, sagt sie nichts über ihn
        const group = { format: "regelmaessig" };
        const later = ["11-10", "11-17", "11-24", "12-01", "12-08", "12-15", "12-22", "12-29"];
        const kept = [{ days: ["10-13 10-20 10-27 11-03?", ...later].join(" ") }];
        expect(both(course({ schedule: until, ...group }), named(later, group))).toEqual([kept, kept]);
      });

      it("fehlt er ihr, endet sie vorher oder schweigt sie selbst, bleibt der Hinweis", () => {
        const kept = [{ days: all }];
        expect(both(silent, without)).toEqual([kept, kept]);
        expect(both(silent, named(["10-06", "10-13", "10-20", "10-27"]))).toEqual([kept, kept]);
        expect(both(silent, course({ schedule: { ...rule, until: "2026-11-10" } }))).toEqual([kept, kept]);
      });
    });

    describe("endMayShift: Ergibt erst die Anzahl das Ende, kommt es später, wenn ein Termin ausfällt (E3)", () => {
      const counted = course({ schedule: { ...rule, count: 7 } });

      it("nur bei einem Termin mit Hinweis und nur, wenn niemand das Ende nennt", () => {
        expect(shown(counted)).toEqual([{ days: all, endMayShift: true }]);
        expect(shown(course({ schedule: { ...rule, count: 4 } }))).toEqual([{ days: "10-06 10-13 10-20 10-27" }]);
        expect(shown(course({ schedule: { ...rule, count: 7, skipHolidays: false } }))).toEqual([
          { days: all.replace("?", "") },
        ]);
        expect(shown(course({ schedule: { ...until, count: 7 } }))).toEqual([{ days: all }]);
        // Der Zeitraum reicht weiter als die Anzahl: Auch dann ergibt erst sie das Ende
        expect(shown(course({ schedule: { ...rule, until: "2026-12-15", count: 7 } }))).toEqual([
          { days: all, endMayShift: true },
        ]);
      });

      it("nennt eine zweite Fassung denselben letzten Termin, steht er fest", () => {
        for (const pair of [
          [counted, course({ schedule: until })],
          [course({ schedule: until }), counted],
        ])
          expect(shown(...pair)).toEqual([{ days: all }]);
        const same = course({ schedule: { ...rule, count: 7 }, title: "Babymassage, dienstags" });
        expect(shown(counted, same)).toEqual([{ days: all, endMayShift: true }]);
      });

      it("ebenso, wenn sie nur den Tag in den Ferien bestätigt; fehlt er ihr, bleibt das Ende offen", () => {
        const named = (days: string[]) => course({ schedule: dates(days.map((d) => `2026-${d}`)) });
        expect(shown(counted, named(["10-27", "11-03", "11-10"]))).toEqual([{ days: all.replace("?", "") }]);
        expect(shown(counted, named(["10-20", "10-27", "11-10"]))).toEqual([{ days: all, endMayShift: true }]);
      });
    });
  });

  it("nach einer ganzen Lesung gilt einmal, was sie neu formuliert; einen bestätigten Titel zeigt sie nicht neu (E3)", () => {
    const titles = (n: Built) => n.file.offers.map((o) => [o.title, o.readTitle]);
    const reread = { freshBatches: new Set([ID]) };
    const first = night("2026-10-07", [course()]);
    const second = night("2026-10-08", [course({ title: "Babymassage für Anfänger" })], first);
    expect(titles(second)).toEqual([["Babymassage am Dienstag", "Babymassage für Anfänger"]]);
    const same = night("2026-10-09", [course({ title: "Babymassage für Anfänger" })], second, reread);
    expect(titles(same)).toEqual(titles(second));
    const fresh = night("2026-10-09", [course({ title: "Babymassage: der Grundkurs" })], second, reread);
    expect(titles(fresh)).toEqual([["Babymassage: der Grundkurs", undefined]]);
    expect(titles(night("2026-10-10", [course({ title: "Babymassage" })], fresh))).toEqual([
      ["Babymassage: der Grundkurs", "Babymassage"],
    ]);
    expect(new Set([first, second, fresh].map((n) => n.file.offers[0]?.id)).size).toBe(1);
  });
});

describe("batchesFromRaw je Einheit (Plan 0048, E6)", () => {
  const ID = "familientreff-beispiel";
  const PAGE = "https://example.org/familientreff/programm";
  const url = (k: number) => `${PAGE}/${k}`;
  /** Katalog mit dem Fixture-Anbieter und `n` Terminseiten */
  /** `last`: Verwendung der letzten Seite, wenn es mehrere sind */
  const catalogWith = (n: number, last: "termine" | "info" = "termine"): Provider[] =>
    providers.map((p) =>
      p.id === ID && p.role === "anbieter"
        ? {
            ...p,
            programme: Array.from({ length: n }, (_, k) => ({
              url: url(k),
              kind: "html" as const,
              use: k > 0 && k === n - 1 ? last : ("termine" as const),
            })),
          }
        : p,
    );
  const unit = (events: unknown[], over: Record<string, unknown> = {}) => ({
    events: events.map((e) => RawEvent.parse(e)),
    inputHash: "a".repeat(64),
    model: "opus",
    changedAt: CHECKED,
    status: "ok",
    checkedAt: CHECKED,
    ...over,
  });
  const v2 = (units: Record<string, ReturnType<typeof unit>>): ProviderRaw =>
    ProviderRaw.parse({ version: 2, units: Object.fromEntries(Object.entries(units)) });
  const build = (raw: ProviderRaw, n: number, previous?: OffersFile) => {
    const catalog = catalogWith(n);
    const r = batchesFromRaw({ [ID]: raw }, catalog, { ...MATCH, previous: previous?.offers.map(asRead) });
    const out = buildOffers(
      base({ providers: catalog, batches: r.batches, perProviderStatus: true, extracted: r.extracted, previous }),
    );
    return { ...r, ...out };
  };

  it("dasselbe regelmäßige Angebot aus zwei Einheiten mit anderem cost: kein Build-Fehler, ein Angebot", () => {
    const { report, file } = build(
      v2({ [`seite:${url(0)}`]: unit([ev()]), [`seite:${url(1)}`]: unit([ev({ cost: "kostenpflichtig" })]) }),
      2,
    );
    expect(report.errors).toEqual([]);
    expect(file?.offers.filter((o) => o.providerId === ID)).toHaveLength(1);
  });

  describe("die eine Seite schweigt zu den Ferien, die andere sagt etwas: ein Angebot (Plan 0072, E4)", () => {
    const freeDays = { "2026-11-04": "Herbstferien" };
    const rule = { kind: "weekly", weekdays: ["WE"], start: "10:00", end: "11:30", from: "2026-10-07" };
    const course = (schedule: object, over: object = {}) =>
      ev({ schedule: { ...rule, ...schedule }, format: "kurs", ...over });
    const open = course({ until: "2026-11-18" });
    const listed = (days: string[], over: object = {}) =>
      ev({
        schedule: { kind: "dates", dates: days.map((d) => ({ start: `2026-${d}T10:00`, end: `2026-${d}T11:30` })) },
        format: "kurs",
        ...over,
      });
    const shownOn = (from: string, ...pages: unknown[]) => {
      const catalog = catalogWith(2);
      const raw = v2(Object.fromEntries(pages.map((e, i) => [`seite:${url(i)}`, unit([e])])));
      const horizon = { ...MATCH.horizon, from };
      const { batches, extracted } = batchesFromRaw({ [ID]: raw }, catalog, { ...MATCH, horizon, freeDays });
      const { file, report } = buildOffers(
        base({ providers: catalog, batches, perProviderStatus: true, extracted, freeDays, horizon }),
      );
      expect(report.errors).toEqual([]);
      return file?.offers.map((o) => [
        o.sessions.map((s) => `${s.start.slice(5, 10)}${s.maybeOff ? "?" : ""}`).join(" "),
        o.endMayShift ?? false,
      ]);
    };
    const shown = (...pages: unknown[]) => shownOn(MATCH.horizon.from, ...pages);
    const DAYS = ["10-07", "10-14", "10-21", "10-28", "11-11", "11-18"];
    const ALL = "10-07 10-14 10-21 10-28 11-04? 11-11 11-18";
    // gleich gebaut (`mergeParts`), dann mit anderem Format (`matchUnits`)
    const BOTH = [{}, { format: "regelmaessig" }];

    it("nennt sie den Tag, findet er statt; nennt sie ihn nicht, heißt das nichts", () => {
      for (const over of BOTH) {
        const sure = [[ALL.replace("?", ""), false]];
        expect(shown(open, listed([...DAYS, "11-04"], over))).toEqual(sure);
        // Bleibt die Regel, weil sie mehr sichere Termine hat, bestätigt ihn die kurze Liste trotzdem
        expect(shown(open, listed(["10-21", "10-28", "11-04"], over))).toEqual(sure);
        expect(shown(open, listed(DAYS, over))).toEqual([[ALL, false]]);
      }
    });

    it("sagt sie „nicht in den Ferien“, gilt das; ein Kurs mit Anzahl holt nach", () => {
      for (const over of BOTH) {
        const said = course({ until: "2026-11-18", skipHolidays: true }, over);
        for (const pages of [
          [open, said],
          [said, open],
        ])
          expect(shown(...pages)).toEqual([[DAYS.join(" "), false]]);
        expect(shown(course({ count: 7 }), said)).toEqual([[`${DAYS.join(" ")} 11-25`, false]]);
      }
    });

    it("nennen beide die Anzahl, werden es nicht mehr, gleich in welcher Reihenfolge und auch mitten in den Ferien", () => {
      const pause = { skipHolidays: true };
      const dayOff = { except: ["2026-11-11"], skipHolidays: false };
      for (const over of BOTH)
        for (const [said, days, left] of [
          [pause, `${DAYS.join(" ")} 11-25`, "11-11 11-18 11-25"],
          [dayOff, "10-07 10-14 10-21 10-28 11-04 11-18 11-25", "11-04 11-18 11-25"],
        ] as const) {
          const [silent, clear] = [course({ count: 7 }), course({ count: 7, ...said }, over)];
          for (const pages of [
            [silent, clear],
            [clear, silent],
          ])
            for (const [from, expected] of [
              ["2026-10-05", days],
              ["2026-11-04", left],
            ] as const) {
              const offers = shownOn(from, ...pages) ?? [];
              expect(offers).toHaveLength(1);
              // Eine Wochengruppe zeigt nur, was noch kommt
              expect([days, expected]).toContain(offers[0]?.[0]);
            }
        }
    });

    it("dass ein Kurs mit Anzahl durchläuft, heißt nicht, dass die Gruppe daneben es das ganze Jahr tut", () => {
      const few = course({ until: "2026-10-28", count: 4, skipHolidays: false });
      expect(shown(ev({ schedule: rule }), few)?.map(([days]) => String(days).includes("11-04?"))).toEqual([true]);
    });

    it("nennt sie den letzten Termin, steht das Ende fest, sonst nicht", () => {
      const counted = course({ count: 7 });
      expect(shown(counted)).toEqual([[ALL, true]]);
      expect(shown(counted, course({ until: "2026-11-18" }, { format: "regelmaessig" }))).toEqual([[ALL, false]]);
      // Eine kurze Terminliste nennt es nicht: Fällt der Tag in den Ferien aus, kommt noch einer dazu
      expect(shown(counted, listed(["10-21", "10-28", "11-11"]))).toEqual([[ALL, true]]);
    });
  });

  it("dieselbe Stelle auf zwei Seiten, verschieden betitelt: ein Angebot (Plan 0071, E8)", () => {
    const read = (...keys: string[]) => ({
      read: { whole: CHECKED, excerpt: "a", lines: packKeys(keys), at: [`1-${keys.length}`] },
    });
    const titlesWith = (...second: string[]) => {
      const { file } = build(
        v2({
          [`seite:${url(0)}`]: unit(
            [ev({ title: "Vortrag über Angst", age: { minMonths: 0, maxMonths: 24 } })],
            read("aaaaaa", "bbbbbb"),
          ),
          [`seite:${url(1)}`]: unit([ev({ title: "Umgang mit Angst" })], read(...second)),
        }),
        2,
      );
      return file?.offers.filter((o) => o.providerId === ID).map((o) => o.title);
    };
    expect(titlesWith("bbbbbb", "aaaaaa", "cccccc")).toEqual(["Vortrag über Angst"]);
    expect(titlesWith("bbbbbb", "cccccc")).toEqual(["Umgang mit Angst", "Vortrag über Angst"]);
  });

  it("dasselbe Angebot aus einer Einheit im Fehler und einer mit ok: es bleibt die Fassung der Einheit mit ok", () => {
    const failed = { status: "fehler", reason: "HTTP 503", failingSince: CHECKED };
    const { file } = build(
      v2({
        [`seite:${url(0)}`]: unit([ev({ summary: "Alte Fassung." })], failed),
        [`seite:${url(1)}`]: unit([ev({ summary: "Neue Fassung." })]),
      }),
      2,
    );
    expect(file?.offers.filter((o) => o.providerId === ID).map((o) => o.summary)).toEqual(["Neue Fassung."]);
  });

  it("Batch je Einheit mit eigenem checkedAt; Reihenfolge mit 11 Einheiten nach Katalogindex (#02 vor #10)", () => {
    const units = Object.fromEntries(
      Array.from({ length: 11 }, (_, k) => [
        `seite:${url(k)}`,
        unit(
          [
            ev({
              title: `Treff ${k}`,
              schedule: {
                ...ev().schedule,
                start: `${String(8 + k).padStart(2, "0")}:00`,
                end: `${String(8 + k).padStart(2, "0")}:45`,
              },
            }),
          ],
          { checkedAt: `2026-10-05T05:${String(k).padStart(2, "0")}:00+02:00` },
        ),
      ]),
    );
    const { batches, file } = build(v2(units), 11);
    expect(batches.map((b) => b.name)).toEqual(
      Array.from({ length: 11 }, (_, k) => `${ID}#${String(k).padStart(2, "0")}`),
    );
    expect(file?.offers.find((o) => o.title === "Treff 7")?.availability.checkedAt).toBe("2026-10-05T05:07:00+02:00");
  });

  it("abgelehnte Seite: ihre Lesung entfällt sofort, die einer nur gestrichenen bleibt (Plan 0068, E2)", () => {
    const raws = {
      [ID]: v2({ [`seite:${url(0)}`]: unit([ev()]), [`seite:${url(1)}`]: unit([ev({ title: "Falscher Verein" })]) }),
    };
    const refused = { anbieter: ID, url: url(1) };
    const run = (pages: number, rejection?: typeof refused, use: "termine" | "info" = "termine") => {
      const r = buildFromState({
        raws,
        catalog: catalogWith(pages, use),
        previous: undefined,
        today: "2026-10-05",
        freeDays: {},
        generatedAt: "2026-10-05T06:00:00+02:00",
        sources: {},
        rejected: rejection ? [rejection] : [],
      });
      expect(r.report.errors).toEqual([]);
      return { titles: r.file?.offers.map((o) => o.title).sort(), notes: r.notes };
    };
    // nur gestrichen: Die Lesung überbrückt, bis die neue Adresse gelesen ist
    expect(run(1).titles).toEqual(["Falscher Verein", "Offener Krabbeltreff"]);
    const r = run(1, refused);
    expect(r.titles).toEqual(["Offener Krabbeltreff"]);
    expect(r.notes).toContain(`data/raw/${ID}.json: seite:${url(1)} ist abgelehnt – entfällt`);
    expect(run(1, { ...refused, anbieter: "anderer-anbieter" }).titles).toHaveLength(2);
    // steht sie wieder im Katalog, gilt der Katalog
    expect(run(2, refused).titles).toHaveLength(2);
    // als Info-Seite liest sie niemand: Nach der Rücknahme bleibt dieser Eintrag übrig (Plan 0101)
    expect(run(2, refused, "info").titles).toEqual(["Offener Krabbeltreff"]);
  });

  it("Einheit im Fehler: ihre alten Events bleiben, neue der anderen kommen, keine ID fehlt", () => {
    const { file: prev } = loadFixtures();
    const failed = {
      status: "fehler",
      reason: "HTTP 404",
      failingSince: CHECKED,
      klasse: "voruebergehend",
      klasseSince: CHECKED,
    };
    const raw = v2({
      [`seite:${url(0)}`]: unit([ev()], failed),
      [`seite:${url(1)}`]: unit([
        ev({ title: "Neuer Kurs am Freitag", schedule: { ...ev().schedule, weekdays: ["FR"] } }),
      ]),
    });
    const { file, report } = build(raw, 2, prev);
    expect(report.errors).toEqual([]);
    const titles = file?.offers.filter((o) => o.providerId === ID).map((o) => o.title);
    expect(titles).toEqual(expect.arrayContaining(["Offener Krabbeltreff", "Neuer Kurs am Freitag"]));
    const oldId = prev.offers.find((o) => o.title === "Offener Krabbeltreff")?.id;
    expect(file?.offers.find((o) => o.title === "Offener Krabbeltreff")?.id).toBe(oldId);
    expect(report.providers.ok).toContain(ID);
  });

  it("Zwillinge verschiedener Einheiten (kurs/regelmaessig) fallen vor mergeParts zusammen, mit Hinweis", () => {
    const kurs = ev({
      format: "kurs",
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        end: "11:30",
        from: "2026-10-07",
        count: 6,
        skipHolidays: false,
      },
    });
    const regel = ev({
      schedule: {
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        end: "11:30",
        from: "2026-10-07",
        count: 6,
        skipHolidays: false,
      },
    });
    const { file, notes } = build(v2({ [`seite:${url(0)}`]: unit([kurs]), [`seite:${url(1)}`]: unit([regel]) }), 2);
    expect(file?.offers.filter((o) => o.providerId === ID)).toHaveLength(1);
    expect(notes.join("\n")).toContain("entfällt, gleich");
  });
});

describe("ID-Erbe aus keepIds (Plan 0049, Nachtrag 2, B3)", () => {
  const status = { "familientreff-beispiel": ok };
  const first = buildOffers(base({ batches: [batch("b", [ev()], status)] })).file;
  const oldId = first?.offers[0]?.id ?? "";
  const renamed = { title: "Krabbelgruppe am Mittwochvormittag", schedule: { ...ev().schedule, start: "10:15" } };

  it("ein umbenanntes Event erbt die alte ID über den Beginn eines seiner Termine", () => {
    const without = buildOffers(base({ previous: first, batches: [batch("b", [ev(renamed)], status)] }));
    expect(without.file?.offers[0]?.id).not.toBe(oldId);
    const heir = ev({ ...renamed, keepIds: { "2026-10-14T10:15:00+02:00": oldId } });
    const r = buildOffers(base({ previous: first, batches: [batch("b", [heir], status)] }));
    expect(r.file?.offers.map((o) => o.id)).toEqual([oldId]);
    expect(r.file?.offers[0]).not.toHaveProperty("keepId");
  });

  it("Einzeltermine: nur der Termin mit Eintrag erbt", () => {
    const once = (keepIds?: Record<string, string>) =>
      ev({
        format: "einmalig",
        title: "Babymassage-Schnupperstunde",
        schedule: { kind: "dates", dates: [{ start: "2026-10-08T10:00" }, { start: "2026-10-15T10:00" }] },
        ...(keepIds ? { keepIds } : {}),
      });
    const before = buildOffers(base({ batches: [batch("b", [once()], status)] })).file;
    const second = before?.offers.find((o) => o.sessions[0]?.start.startsWith("2026-10-15"))?.id ?? "";
    const r = buildOffers(
      base({
        previous: before,
        batches: [
          batch("b", [ev({ ...once({ "2026-10-15T10:00:00+02:00": second }), title: "Babymassage neu" })], status),
        ],
      }),
    );
    const byDay = (day: string) => r.file?.offers.find((o) => o.sessions[0]?.start.startsWith(day))?.id;
    expect(byDay("2026-10-15")).toBe(second);
    expect(byDay("2026-10-08")).not.toBe(second);
  });

  it("zwei verschiedene Erben beim Zusammenlegen: keins gilt, mit Notiz", () => {
    const a = ev({ keepIds: { "2026-10-07T10:00:00+02:00": "aaaaaaaa" } });
    const b = ev({ keepIds: { "2026-10-07T10:00:00+02:00": "bbbbbbbb" } });
    const r = buildOffers(base({ batches: [batch("b", [a, b], status)] }));
    expect(r.report.notes.some((n) => n.includes("ID-Erbe aaaaaaaa und bbbbbbbb treffen zusammen"))).toBe(true);
  });
});

describe("Ursprung je ID (Plan 0049, Nachtrag 2, B2)", () => {
  it("origins nennt den Batch jeder vergebenen ID, nicht den Altbestand", () => {
    const status = { "familientreff-beispiel": ok };
    const r = buildOffers(
      base({
        batches: [
          batch("familientreff-beispiel#00", [ev()], status),
          batch(
            "familientreff-beispiel#01",
            [ev({ title: "Babycafé", schedule: { ...ev().schedule, weekdays: ["FR"] } })],
            status,
          ),
        ],
      }),
    );
    const byTitle = Object.fromEntries((r.file?.offers ?? []).map((o) => [o.title, r.report.origins[o.id]]));
    expect(byTitle).toEqual({
      "Offener Krabbeltreff": "familientreff-beispiel#00",
      Babycafé: "familientreff-beispiel#01",
    });
  });
});

describe("nightlyWindow: Horizont und Spanne der freien Tage des Nachtlaufs (Plan 0049, Nachtrag 2, B7)", () => {
  it("12 Monate Horizont, freie Tage ein Jahr davor bis zwei Jahre danach", () => {
    expect(nightlyWindow("2026-10-31")).toEqual({
      horizon: { from: "2026-10-31", to: "2027-10-31" },
      freeDaysSpan: { from: "2025-10-31", to: "2029-10-31" },
    });
  });
});

describe("vereinte Fassungen im Bericht (`joined`, Plan 0075, E1)", () => {
  const status = { "familientreff-beispiel": ok };
  const other = "https://example.org/familientreff/kalender";
  const day = (title: string, over: Record<string, unknown> = {}) =>
    ev({ title, format: "einmalig", schedule: { kind: "dates", dates: [{ start: "2026-12-06T10:00" }] }, ...over });
  const course = (title: string, days: string[], over: Record<string, unknown> = {}) =>
    ev({
      title,
      format: "kurs",
      schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) },
      ...over,
    });
  const listed = (batches: BuildInput["batches"]) => {
    const { file, report } = buildOffers(base({ batches }));
    expect(report.errors).toEqual([]);
    expect(file?.offers).toHaveLength(1);
    expect(report.joined.map((j) => j.id)).toEqual(report.joined.map(() => file?.offers[0]?.id));
    return report.joined.map((j) => [j.kept.title, j.dropped.title, j.dropped.sourceUrl]);
  };

  it("nichts vereint: leer", () => {
    expect(listed([batch("b", [ev()], status)])).toEqual([]);
  });

  it("gleicher Schlüssel, gleicher und verschiedener Rang", () => {
    const own = day("Babykonzert");
    const again = day("Babykonzert", { sourceUrl: other });
    expect(listed([batch("a", [own]), batch("b", [again])])).toEqual([["Babykonzert", "Babykonzert", other]]);
    expect(listed([batch("a", [{ ...again, via: "stadt-vk" }]), batch("b", [own])])).toEqual([
      ["Babykonzert", "Babykonzert", other],
    ]);
  });

  it("Dublette über den Titel, ranghöhere und gleiche Quelle", () => {
    const calendar = day("Adventliches Babykonzert", { sourceUrl: other, via: "frankenkids" });
    expect(listed([batch("a", [calendar]), batch("b", [day("Babykonzert im Advent")])])).toEqual([
      ["Babykonzert im Advent", "Adventliches Babykonzert", other],
    ]);
    const days = ["2026-10-07", "2026-10-14", "2026-10-21"];
    expect(
      listed([batch("a", [course("Babymassage Kurs", days), course("Babymassage", days, { sourceUrl: other })])]),
    ).toEqual([["Babymassage Kurs", "Babymassage", other]]);
  });

  it("Einheiten eines Anbieters: verschieden gebaut, gleich gebaut, und unter angeglichenem Titel mit dem gelesenen", () => {
    const joinedOf = (...events: unknown[]) => {
      const page = (i: number) => `https://example.org/familientreff/${i}`;
      const id = "familientreff-beispiel";
      const catalog = providers.map((p) =>
        p.id === id && p.role === "anbieter"
          ? {
              ...p,
              programme: events.map((_, i) => ({ url: page(i), kind: "html" as const, use: "termine" as const })),
            }
          : p,
      );
      const units = events.map((e, i) => [
        `seite:${page(i)}`,
        {
          events: [RawEvent.parse({ ...Object(e), sourceUrl: page(i) })],
          inputHash: "h",
          model: "haiku",
          status: "ok",
          checkedAt: CHECKED,
          changedAt: CHECKED,
        },
      ]);
      const raws = { [id]: ProviderRaw.parse({ version: 2, units: Object.fromEntries(units) }) };
      const { file, report } = buildFromState({
        raws,
        catalog,
        previous: undefined,
        today: "2026-10-05",
        freeDays: {},
        generatedAt: "2026-10-05T06:00:00+02:00",
        sources: {},
      });
      expect(report.errors).toEqual([]);
      expect(file?.offers).toHaveLength(1);
      return report.joined.map((j) => [j.kept.title, j.dropped.title, j.dropped.sourceUrl.at(-1)]);
    };
    // `matchUnits`: anderes Format
    expect(joinedOf(ev(), ev({ title: "Krabbeltreff", format: "kurs" }))).toHaveLength(1);
    // `mergeParts`: gleich gebaut
    expect(joinedOf(ev(), ev())).toEqual([["Offener Krabbeltreff", "Offener Krabbeltreff", "1"]]);
    // angeglichener Titel, vereint erst in `buildOffers`
    const [early, late] = [
      ["2026-10-07", "2026-10-14"],
      ["2026-10-07", "2026-10-21"],
    ];
    expect(joinedOf(course("Babymassage", early ?? []), course("Babymassage im Herbst", late ?? []))).toEqual([
      ["Babymassage", "Babymassage im Herbst", "1"],
    ]);
  });
});
