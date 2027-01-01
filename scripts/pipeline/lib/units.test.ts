import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { Offer as OfferSchema } from "../../../src/domain/schema.ts";
import { addDays } from "../../../src/domain/time.ts";
import { formatRanges, lineKeys, packKeys, toRanges } from "./lines.ts";
import { passagesOf } from "./passages.ts";
import { RawEvent } from "./raw.ts";
import {
  adoptedOn,
  caseUnits,
  duplicateUnitIds,
  KANDIDATEN,
  matchUnits,
  pageOfUnit,
  type UnitEvents,
  unitExcerpt,
  unitIdOf,
  unitsOf,
} from "./units.ts";
import { asRead, type ReadOffer } from "./wording.ts";

const page = (url: string, over: Partial<Anbieter["programme"][number]> = {}): Anbieter["programme"][number] => ({
  url,
  kind: "html",
  use: "termine",
  ...over,
});

function anbieter(programme: Anbieter["programme"], over: Partial<Anbieter> = {}): Anbieter {
  return {
    id: "fam",
    publicId: shortId("fam"),
    role: "anbieter",
    region: "nuernberg",
    name: "Familienzentrum",
    url: "https://example.org/",
    venues: [{ id: "fam", name: "Haus", address: "Hauptstr. 1, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.08 } }],
    programme,
    availability: { shown: "nein" },
    verified: "2026-10-26",
    notes: ["Protokoll"],
    ...over,
  };
}

describe("unitIdOf (E1)", () => {
  it("Vorlage statt ausgefüllter URL, bei request mit Body-Hash", () => {
    expect(unitIdOf({ url: "https://example.org/kal?von={von}" })).toBe("seite:https://example.org/kal?von={von}");
    const body = '{"von":"{von}"}';
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 8);
    expect(unitIdOf({ url: "https://example.org/api", request: { method: "POST", body } })).toBe(
      `seite:https://example.org/api#${hash}`,
    );
  });
});

describe("caseUnits (Eval je Einheit)", () => {
  it("je Einheit ihre eigenen Seiten, neu nummeriert; Kandidaten getrennt", () => {
    const p = anbieter([page("https://example.org/a"), page("https://example.org/b")]);
    const cand = {
      source: "stadt-vk" as const,
      sourceId: "1",
      title: "Treff",
      description: "",
      detailUrl: "https://stadt.de/1",
      cancelled: false,
      soldOut: false,
      waitlist: false,
      weekly: false,
      occurrences: [{ start: "2026-11-02T10:00" }],
    };
    const units = caseUnits({
      catalog: p,
      today: "2026-10-26",
      text: `## Seite 1: https://example.org/a (html)\nA\n\n## Seite 2: https://example.org/b (html)\nB\n\n## Kandidaten (1)\n${JSON.stringify(cand)}`,
      pageUrls: ["https://example.org/a", "https://example.org/b"],
      candidates: [cand],
    });
    expect(units.map((u) => [u.def.id, u.pageUrls, u.candidates.length])).toEqual([
      ["seite:https://example.org/a", ["https://example.org/a"], 0],
      ["seite:https://example.org/b", ["https://example.org/b"], 0],
      ["kandidaten", [], 1],
    ]);
    expect(units[1]?.text).toBe("## Seite 1: https://example.org/b (html)\nB");
  });
});

describe("duplicateUnitIds (E1, data:validate)", () => {
  it("meldet dieselbe Vorlage zweimal, info zählt nicht", () => {
    const dup = anbieter([page("https://example.org/a"), page("https://example.org/a", { use: "verfuegbarkeit" })]);
    expect(duplicateUnitIds(dup)).toEqual(["seite:https://example.org/a"]);
    const info = anbieter([page("https://example.org/a"), page("https://example.org/a", { use: "info" })]);
    expect(duplicateUnitIds(info)).toEqual([]);
  });
});

describe("pageOfUnit (Plan 0101)", () => {
  it("findet die Terminseite mit `auto` und `hint`, auch hinter einer Info-Seite mit derselben Adresse", () => {
    const url = "https://example.org/a";
    const appended = page(url, { auto: "2026-10-06", hint: "nur mit Baby" });
    expect(pageOfUnit([page(url, { use: "info" }), appended], `seite:${url}`)).toBe(appended);
    expect(pageOfUnit([page(url, { use: "info" })], `seite:${url}`)).toBeUndefined();
  });
});

describe("unitsOf (E1)", () => {
  const p = anbieter([
    page("https://example.org/a"),
    page("https://example.org/info", { use: "info" }),
    page("https://example.org/plaetze", { use: "verfuegbarkeit", render: "browser" }),
    page("https://example.org/zu", { blocked: { reason: "Login", since: "2026-10-01" } }),
    page("https://example.org/b", { kind: "pdf" }),
  ]);

  it("je Terminseite eine Einheit in Katalogreihenfolge, Beilagen in jeder, info und blocked ausgenommen", () => {
    expect(unitsOf(p, { candidates: false, hadKandidaten: false })).toEqual([
      { id: "seite:https://example.org/a", own: 0, beilagen: [2] },
      { id: "seite:https://example.org/b", own: 4, beilagen: [2] },
    ]);
  });

  it("kandidaten zuletzt, wenn es Kandidaten gibt oder der Vorzustand sie hatte", () => {
    for (const opts of [
      { candidates: true, hadKandidaten: false },
      { candidates: false, hadKandidaten: true },
    ])
      expect(unitsOf(p, opts).map((u) => u.id)).toEqual([
        "seite:https://example.org/a",
        "seite:https://example.org/b",
        KANDIDATEN,
      ]);
  });

  it("coveredBy und skipCrawl: nur kandidaten", () => {
    const overs: Partial<Anbieter>[] = [
      { coveredBy: "stadt" },
      { skipCrawl: { reason: "nur Sammelkalender", since: "2026-10-01" } },
    ];
    for (const over of overs)
      expect(unitsOf(anbieter(p.programme, over), { candidates: false, hadKandidaten: false })).toEqual([
        { id: KANDIDATEN, beilagen: [] },
      ]);
  });
});

describe("unitExcerpt (E3, Nachtrag 1)", () => {
  const programme = [
    page("https://example.org/a", { hint: "Hinweis A" }),
    page("https://example.org/b", { hint: "Hinweis B" }),
    page("https://example.org/plaetze", { use: "verfuegbarkeit", hint: "Plätze" }),
    page("https://example.org/info", { use: "info", hint: "Info" }),
  ];
  const p = anbieter(programme);
  const [a, b] = unitsOf(p, { candidates: true, hadKandidaten: false });
  const kand = unitsOf(p, { candidates: true, hadKandidaten: false }).at(-1);
  const hints = (x: Anbieter) => x.programme.map((g) => [g.url.replace("https://example.org/", ""), g.hint ?? null]);

  it("alle Seiten ohne info, Hinweise nur der eigenen Seite und der Beilagen; ohne notes", () => {
    if (!a || !kand) throw new Error("Einheiten fehlen");
    const x = unitExcerpt(p, a);
    expect(hints(x)).toEqual([
      ["a", "Hinweis A"],
      ["b", null],
      ["plaetze", "Plätze"],
    ]);
    expect(x).not.toHaveProperty("notes");
    expect(hints(unitExcerpt(p, kand))).toEqual([
      ["a", null],
      ["b", null],
      ["plaetze", null],
    ]);
  });

  it("coveredBy: Die Hinweise der Kalenderseite gelten für die Kandidaten, denn eine andere Einheit gibt es nicht", () => {
    const covered = { ...p, coveredBy: "kalender" };
    const [only, ...more] = unitsOf(covered, { candidates: true, hadKandidaten: false });
    if (!only) throw new Error("Einheit fehlt");
    expect(more).toEqual([]);
    expect(hints(unitExcerpt(covered, only))[0]).toEqual(["a", "Hinweis A"]);
  });

  it("geänderte hint einer anderen Seite ändert den Auszug nicht, eine neue Seite schon", () => {
    if (!a || !b) throw new Error("Einheiten fehlen");
    const changed = anbieter(programme.map((g) => (g.url.endsWith("/b") ? { ...g, hint: "neu" } : g)));
    expect(unitExcerpt(changed, a)).toEqual(unitExcerpt(p, a));
    expect(unitExcerpt(changed, b)).not.toEqual(unitExcerpt(p, b));
    const more = anbieter([...programme, page("https://example.org/c")]);
    expect(unitExcerpt(more, a)).not.toEqual(unitExcerpt(p, a));
  });

  it("Seiten, die mit dem Anbieter kamen, bleiben im Auszug; später angehängte nicht (Plan 0098, D1)", () => {
    const url = (x: string) => `https://example.org/${x}`;
    const adopted = [page(url("a"), { auto: "2027-01-04" }), page(url("b"), { auto: "2027-01-04" })];
    const now = anbieter(adopted);
    const later = anbieter([...adopted, page(url("c"), { auto: "2027-02-03" })]);
    const [first] = unitsOf(now, { candidates: false, hadKandidaten: false });
    if (!first) throw new Error("Einheit fehlt");
    expect(unitExcerpt(now, first).programme.map((g) => g.url)).toEqual([url("a"), url("b")]);
    expect(unitExcerpt(later, first)).toEqual(unitExcerpt(now, first));
    expect([now, anbieter([page(url("a")), ...adopted.slice(1)])].map(adoptedOn)).toEqual(["2027-01-04", undefined]);
    // Bekannte Grenze: Streicht jemand die von Hand eingetragene Seite, zählt er als selbst aufgenommen
    expect(adoptedOn(anbieter([page(url("d"), { auto: "2027-02-01" })]))).toBe("2027-02-01");
  });

  it("Detailseiten ändern nur den Auszug ihrer Terminseite (Plan 0070, E1)", () => {
    if (!a || !b || !kand) throw new Error("Einheiten fehlen");
    const detail = "https://example.org/kurs/";
    const withDetail = anbieter(programme.map((g) => (g.url.endsWith("/b") ? { ...g, detail } : g)));
    expect(unitExcerpt(withDetail, a)).toEqual(unitExcerpt(p, a));
    expect(unitExcerpt(withDetail, kand)).toEqual(unitExcerpt(p, kand));
    expect(unitExcerpt(withDetail, b).programme.map((g) => g.detail)).toEqual([undefined, detail, undefined]);
  });
});

const W = { from: "2026-10-26", to: "2027-10-26" };
/** Wochenregel mit so vielen Terminen. Die Anzahl nennt sie nicht: An ihr allein erkennt der Abgleich schon zwei Kurse */
const weekly = (from: string, count: number): Extract<RawEvent["schedule"], { kind: "weekly" }> => ({
  kind: "weekly",
  weekdays: ["MO"],
  start: "10:00",
  end: "11:00",
  from,
  until: addDays(from, 7 * (count - 1)),
  skipHolidays: false,
});
const dates = (days: string[]): RawEvent["schedule"] => ({
  kind: "dates",
  dates: days.map((d) => ({ start: `${d}T10:00`, end: `${d}T11:00` })),
});
const MONDAYS = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];

function ev(title: string, format: RawEvent["format"], schedule: RawEvent["schedule"], over: Partial<RawEvent> = {}) {
  return RawEvent.parse({
    providerId: "fam",
    venueId: "fam",
    title,
    summary: "Für Babys.",
    topics: ["pekip"],
    category: "babykurse",
    format,
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    url: "https://example.org/a",
    sourceUrl: "https://example.org/a",
    availability: { status: "unbekannt" },
    schedule,
    ...over,
  });
}
const unit = (id: string, events: RawEvent[], failed = false): UnitEvents => ({ id, failed, events });
const offer = (title: string, format: Offer["format"], days: string[], id = "aaaaaaaa"): ReadOffer =>
  asRead(
    OfferSchema.parse({
      id,
      providerId: "fam",
      venueId: "fam",
      title,
      summary: "Für Babys.",
      category: "babykurse",
      topics: ["pekip"],
      format,
      registration: "mit-anmeldung",
      cost: "kostenpflichtig",
      sessions: days.map((d) => ({ start: `${d}T10:00:00+01:00`, end: `${d}T11:00:00+01:00` })),
      availability: { status: "unbekannt", checkedAt: "2026-10-26T05:00:00+01:00" },
      url: "https://example.org/a",
      sourceUrl: "https://example.org/a",
    }),
  );
const run = (units: UnitEvents[], previous?: ReadOffer[]) => matchUnits(units, { previous, horizon: W, freeDays: {} });
const titles = (r: ReturnType<typeof run>) => r.units.map((u) => u.events.map((e) => `${e.title}/${e.format}`));

describe("matchUnits (E12)", () => {
  it("PEKiP als kurs und regelmaessig aus zwei Einheiten → eines, mit Hinweis", () => {
    const r = run([
      unit("seite:a", [ev("PEKiP", "kurs", weekly("2026-11-02", 7))]),
      unit("seite:b", [ev("PEKiP-Kurs", "regelmaessig", weekly("2026-11-02", 7))]),
    ]);
    expect(titles(r)).toEqual([["PEKiP/kurs"], []]);
    expect(r.notes).toEqual([
      "„PEKiP-Kurs“ (regelmaessig, 7 Termine) entfällt, gleich „PEKiP“ (kurs, 7 Termine) aus seite:a",
    ]);
  });

  it("zwei Kurse mit eigener Kursnummer aus zwei Einheiten bleiben zwei (Plan 0099)", () => {
    const course = (title: string, n: string, schedule: RawEvent["schedule"], format: RawEvent["format"] = "kurs") => ({
      ...ev(title, format, schedule),
      url: `https://example.org/kurs/${n}`,
    });
    const both = (n: string, format?: RawEvent["format"]) =>
      titles(
        run([
          unit("seite:a", [course("Elternstart", "27-1053", weekly("2026-11-02", 7))]),
          unit("seite:b", [course("Elternstart-Kurs", n, dates(MONDAYS), format)]),
        ]),
      ).flat();
    expect(both("27-1005")).toHaveLength(2);
    expect(both("27-1005", "regelmaessig")).toHaveLength(2);
    expect(both("27-1053")).toHaveLength(1);
    expect(both("27-1053", "regelmaessig")).toHaveLength(1);
  });

  it("1:n wie theater-mummpitz: die einmalig-Fassung des Vorstands bleibt, auch aus der späteren Einheit", () => {
    const previous = MONDAYS.map((d, i) => offer("Babykonzert", "einmalig", [d], `aaaaaaa${i}`));
    const r = run(
      [
        unit("seite:a", [ev("Babykonzert", "regelmaessig", weekly("2026-11-02", 7))]),
        unit("seite:b", [ev("Babykonzert", "einmalig", dates(MONDAYS))]),
      ],
      previous,
    );
    expect(titles(r)).toEqual([[], ["Babykonzert/einmalig"]]);
  });

  it("kennt der Vorstand keines der Formate, zählen mehr künftige Termine, gleich welche Zeiten dort stehen", () => {
    const units = [
      unit("seite:a", [ev("Krabbeln", "kurs", weekly("2026-11-02", 7))]),
      unit("seite:b", [ev("Krabbeln", "einmalig", dates(MONDAYS.slice(0, 5)))]),
    ];
    // Vorher zählten gemeinsame Termine, verglichen aber Ortszeit mit Zeitpunkten: je nach Zeitzone der Maschine traf
    // dabei ein Angebot zu einer anderen Stunde
    for (let hour = 0; hour < 24; hour++) {
      const time = `T${String(hour).padStart(2, "0")}:00:00+01:00`;
      const old = offer("Krabbeln", "regelmaessig", MONDAYS.slice(0, 5));
      const sessions = old.sessions.map((s) => ({ ...s, start: s.start.replace("T10:00:00+01:00", time) }));
      expect(titles(run(units, [{ ...old, sessions }])), time).toEqual([["Krabbeln/kurs"], []]);
    }
  });

  it("nennen beide Seiten die Anzahl und ist sie verschieden, sind es zwei Kurse", () => {
    const read = (dates: number, count?: number) => ({ ...weekly("2026-11-02", dates), ...(count ? { count } : {}) });
    const kept = (first: RawEvent["schedule"], second: RawEvent["schedule"]) =>
      titles(
        run([
          unit("seite:a", [ev("Elternstart NRW", "kurs", first)]),
          unit("seite:b", [ev("Elternstart NRW", "regelmaessig", second)]),
        ]),
      ).flat();
    expect(kept(read(5, 5), read(18, 18))).toEqual(["Elternstart NRW/kurs", "Elternstart NRW/regelmaessig"]);
    expect(kept(read(5, 5), read(5, 5))).toHaveLength(1);
    // Nennt sie nur eine Seite, ist es einer
    expect(kept(read(5, 5), read(18))).toHaveLength(1);
  });

  it("ohne Vorstand: die Fassung mit mehr künftigen Terminen, bei Gleichstand die frühere", () => {
    const more = run([
      unit("seite:a", [ev("Krabbeln", "kurs", weekly("2026-11-02", 5))]),
      unit("seite:b", [ev("Krabbeln", "regelmaessig", weekly("2026-11-02", 6))]),
    ]);
    expect(titles(more)).toEqual([[], ["Krabbeln/regelmaessig"]]);
    const tie = run([
      unit("seite:a", [ev("Krabbeln", "kurs", weekly("2026-11-02", 6))]),
      unit("seite:b", [ev("Krabbeln", "regelmaessig", weekly("2026-11-02", 6))]),
    ]);
    expect(titles(tie)).toEqual([["Krabbeln/kurs"], []]);
  });

  it("ohne Vorstand zählen nur sichere Termine: Wer zu den Ferien schweigt, hat sonst immer mehr (Plan 0072, E4)", () => {
    const freeDays: Record<string, string> = { "2026-11-16": "Herbstferien", "2026-11-23": "Herbstferien" };
    const named = dates(MONDAYS.filter((d) => !freeDays[d]));
    const silent: RawEvent["schedule"] = {
      kind: "weekly",
      weekdays: ["MO"],
      start: "10:00",
      end: "11:00",
      from: "2026-11-02",
      count: 7,
    };
    const [open, exact] = [ev("Krabbeln", "regelmaessig", silent), ev("Krabbeln", "kurs", named)];
    const kept = (...pages: RawEvent[]) =>
      matchUnits(
        pages.map((e, i) => unit(`seite:${i}`, [e])),
        { previous: undefined, horizon: W, freeDays },
      ).units.flatMap((u) => u.events.map((e) => [e.format, e.others]));
    // Beide nennen fünf sichere Termine: Es bleibt die frühere, und die Termine der anderen gehen mit
    expect(kept(open, exact)).toEqual([["regelmaessig", [named]]]);
    expect(kept(exact, open)).toEqual([["kurs", [silent]]]);
  });

  it("verglichen wird, was beide zusammen über die Ferien sagen: Ein Kurs mit Anzahl läuft dann länger (Plan 0072)", () => {
    const freeDays = Object.fromEntries(["2026-11-02", "2026-11-09", "2026-11-16"].map((d) => [d, "Herbstferien"]));
    const counted = (over: object) =>
      ({
        kind: "weekly",
        weekdays: ["MO"],
        start: "10:00",
        from: "2026-11-02",
        count: 4,
        ...over,
      }) as RawEvent["schedule"];
    const pages = [
      ev("Krabbeln", "regelmaessig", counted({})),
      ev("Krabbeln", "kurs", counted({ skipHolidays: true })),
    ];
    for (const pair of [pages, pages.toReversed()]) {
      const { units } = matchUnits(
        pair.map((e, i) => unit(`seite:${i}`, [e])),
        { previous: undefined, horizon: W, freeDays },
      );
      expect(units.flatMap((u) => u.events.map((e) => e.schedule))).toEqual([counted({ skipHolidays: true })]);
    }
  });

  it("Einheit im Fehler verliert immer und steht nach den Einheiten mit ok", () => {
    const previous = [offer("Krabbeln", "regelmaessig", MONDAYS)];
    const r = run(
      [
        // auch mit einer anderen Anzahl: Ihr alter Stand sagt nicht, dass es zwei Kurse sind
        unit("seite:a", [ev("Krabbeln", "regelmaessig", { ...weekly("2026-11-02", 7), count: 7 })], true),
        unit("seite:b", [ev("Krabbeln", "kurs", { ...weekly("2026-11-02", 5), count: 5 })]),
      ],
      previous,
    );
    expect(r.units.map((u) => u.id)).toEqual(["seite:b", "seite:a"]);
    expect(titles(r)).toEqual([["Krabbeln/kurs"], []]);
  });

  it("Das ID-Erbe einer Fassung, die entfällt, geht auf die über, die bleibt, auch über zwei Stufen; das eigene gilt vor", () => {
    const START = "2026-11-02T10:00:00+01:00";
    const version = (format: RawEvent["format"], times: number, id?: string) =>
      ev("Krabbeln", format, weekly("2026-11-02", times), id ? { keepIds: { [START]: id } } : {});
    const survivors = (...events: RawEvent[]) =>
      run(events.map((e, i) => unit(`seite:${i}`, [e]))).units.flatMap((u) =>
        u.events.map((e) => [e.format, e.keepIds]),
      );
    expect(survivors(version("kurs", 5, "alt"), version("regelmaessig", 6), version("kurs", 7))).toEqual([
      ["kurs", { [START]: "alt" }],
    ]);
    // auch wenn die spätere entfällt
    expect(survivors(version("kurs", 6), version("regelmaessig", 5, "alt"))).toEqual([["kurs", { [START]: "alt" }]]);
    expect(survivors(version("kurs", 5, "alt"), version("regelmaessig", 6, "neu"))).toEqual([
      ["regelmaessig", { [START]: "neu" }],
    ]);
    expect(survivors(version("kurs", 5), version("regelmaessig", 6))).toEqual([["regelmaessig", undefined]]);
  });

  it("zeigt der Vorstand beide als zwei Angebote, bleiben beide: Eine ID geht nur über das ID-Gate", () => {
    // Gemessen: Die Übersicht nennt nur Tag und Uhrzeit, die eigene Seite zwei Kurse mit ihren Terminen. Ist der erste
    // Kurs vorbei, träfe die Übersicht den zweiten, den der Vorstand längst zeigt.
    const COURSE = "Babymassage, Fr 11:15 Uhr – Kurs Jan./Feb. 2027";
    const GROUP = "Babymassage Freitag 11:15 Uhr (ab ca. 6 Wochen)";
    const [course, group] = [
      ev(COURSE, "kurs", dates(MONDAYS.slice(0, 5))),
      ev(GROUP, "regelmaessig", weekly("2026-11-02", 7)),
    ];
    const units = [unit("seite:kurse", [course]), unit("seite:uebersicht", [group])];
    const shown = [
      offer(COURSE, "kurs", MONDAYS.slice(0, 5), "aaaaaaaa"),
      offer(GROUP, "regelmaessig", MONDAYS, "bbbbbbbb"),
    ];
    const both = [[`${COURSE}/kurs`], [`${GROUP}/regelmaessig`]];
    expect(titles(run(units))).toEqual([[], [`${GROUP}/regelmaessig`]]);
    expect(titles(run(units, shown.slice(0, 1)))).toEqual([[`${COURSE}/kurs`], []]);
    expect(titles(run(units, shown))).toEqual(both);
    // auch unter neuem Titel ist es noch dasselbe Angebot
    const renamed = { ...group, title: "Babymassage Freitag (ausgebucht)" };
    expect(titles(run([unit("seite:kurse", [course]), unit("seite:uebersicht", [renamed])], shown))).toEqual([
      [`${COURSE}/kurs`],
      ["Babymassage Freitag (ausgebucht)/regelmaessig"],
    ]);
    // Ein gleichnamiges zu anderer Zeit ist keins der beiden
    const elsewhen = offer(GROUP, "regelmaessig", ["2026-11-06", "2026-11-13"], "cccccccc");
    expect(titles(run(units, [...shown.slice(0, 1), elsewhen]))).toEqual([[], [`${GROUP}/regelmaessig`]]);
    // und eines an einem anderen Ort auch nicht
    const elsewhere = { ...offer(COURSE, "kurs", MONDAYS, "dddddddd"), venueId: "aussenstelle" };
    expect(titles(run(units, [elsewhere, ...shown.slice(1)]))).toEqual([[], [`${GROUP}/regelmaessig`]]);
  });

  it("haben im Vorstand beide dasselbe Format, unterscheidet sie ihr Titel", () => {
    const [january, always] = ["Babymassage – Kurs im Januar", "Babymassage montags"];
    const days = MONDAYS.slice(0, 5);
    const units = [
      unit("seite:a", [ev(january, "kurs", dates(days))]),
      unit("seite:b", [ev(always, "kurs", weekly("2026-11-02", 7))]),
    ];
    const shown = [offer(january, "kurs", days, "aaaaaaaa"), offer(always, "kurs", MONDAYS, "bbbbbbbb")];
    expect(titles(run(units, shown))).toEqual([[`${january}/kurs`], [`${always}/kurs`]]);
    expect(titles(run(units))).toEqual([[], [`${always}/kurs`]]);
  });

  it("gleich gebaute Fassungen bleiben für mergeParts", () => {
    const r = run([
      unit("seite:a", [ev("PEKiP", "kurs", weekly("2026-11-02", 7))]),
      unit("seite:b", [ev("PEKiP-Kurs", "kurs", weekly("2026-11-02", 7))]),
    ]);
    expect(titles(r)).toEqual([["PEKiP/kurs"], ["PEKiP-Kurs/kurs"]]);
  });

  it("anderes Alter (unverträglich), Gruppe A/B, dieselbe Einheit und kandidaten bleiben", () => {
    const young = { age: { minMonths: 0, maxMonths: 6 } };
    const old = { age: { minMonths: 12, maxMonths: 24 } };
    expect(
      titles(
        run([
          unit("seite:a", [ev("PEKiP", "kurs", weekly("2026-11-02", 7), young)]),
          unit("seite:b", [ev("PEKiP", "regelmaessig", weekly("2026-11-02", 7), old)]),
        ]),
      ),
    ).toEqual([["PEKiP/kurs"], ["PEKiP/regelmaessig"]]);
    expect(
      titles(
        run([
          unit("seite:a", [ev("Babyschwimmen Gruppe A", "kurs", weekly("2026-11-02", 7))]),
          unit("seite:b", [ev("Babyschwimmen Gruppe B", "regelmaessig", weekly("2026-11-02", 7))]),
        ]),
      ),
    ).toEqual([["Babyschwimmen Gruppe A/kurs"], ["Babyschwimmen Gruppe B/regelmaessig"]]);
    expect(
      titles(
        run([
          unit("seite:a", [
            ev("PEKiP", "kurs", weekly("2026-11-02", 7)),
            ev("PEKiP", "regelmaessig", weekly("2026-11-02", 7)),
          ]),
        ]),
      ),
    ).toEqual([["PEKiP/kurs", "PEKiP/regelmaessig"]]);
    expect(
      titles(
        run([
          unit("seite:a", [ev("PEKiP", "kurs", weekly("2026-11-02", 7))]),
          unit(KANDIDATEN, [ev("PEKiP", "regelmaessig", weekly("2026-11-02", 7))]),
        ]),
      ),
    ).toEqual([["PEKiP/kurs"], ["PEKiP/regelmaessig"]]);
  });

  it("weniger als 80 % gemeinsame künftige Termine: beide bleiben", () => {
    const r = run([
      unit("seite:a", [ev("PEKiP", "kurs", dates(MONDAYS.slice(0, 5)))]),
      unit("seite:b", [ev("PEKiP", "regelmaessig", weekly("2026-11-23", 4))]),
    ]);
    expect(titles(r)).toEqual([["PEKiP/kurs"], ["PEKiP/regelmaessig"]]);
  });
});

describe("matchUnits: dieselbe Stelle auf zwei Seiten (Plan 0071, E8)", () => {
  const PASSAGE = ["Angst – wie Eltern ihre Kinder unterstützen", "28.04.2027", "16:00", "bis 17:00 Uhr"];
  /** Einheit mit gelesener Seite: je Event die Zeilen, an denen es steht, und welche davon nur zu ihm gehören */
  const told = (id: string, ...rows: Array<[RawEvent, readonly string[]]>): UnitEvents => ({
    ...unit(
      id,
      rows.map(([e]) => e),
    ),
    passages: passagesOf({
      events: rows.map(([e]) => e),
      read: {
        whole: "2026-10-26T05:00:00+01:00",
        excerpt: "a",
        lines: packKeys(lineKeys(LINES)),
        at: rows.map(([, lines]) => formatRanges(toRanges(lines.map((l) => LINES.indexOf(l) + 1)))),
      },
    }),
  });
  const LINES = [...PASSAGE, "ANMELDEN", "Regeln und Grenzen"];
  const age = (minMonths: number, maxMonths: number) => ({ age: { minMonths, maxMonths } });
  const talk = (title: string, over: Partial<RawEvent> = {}) => ev(title, "einmalig", dates(["2026-11-04"]), over);
  const [LIST, SEARCH] = ["Elternvortrag „Angst“ (FamilienOase)", "FamilienOase: Umgang mit Sorgen"];
  /** Denselben Vortrag las das Modell auf einer Seite „0–3“, auf der anderen „0–4 Jahre“ */
  const [first, second] = [talk(LIST, age(0, 36)), talk(SEARCH, age(0, 48))];
  const both = [[`${LIST}/einmalig`], [`${SEARCH}/einmalig`]];
  /** erste Seite mit `PASSAGE`, zweite mit einer Zeile mehr */
  const pages = (a: RawEvent, b: RawEvent, lines: readonly string[] = [...PASSAGE, "ANMELDEN"]) => [
    told("seite:liste", [a, PASSAGE]),
    told("seite:suche", [b, lines]),
  ];

  it("liest das Modell das Alter dort verschieden, genügt ein ähnlicher Titel", () => {
    const r = run(pages(first, second));
    expect(titles(r)).toEqual([[`${LIST}/einmalig`], []]);
    expect(r.notes).toEqual([
      `„${SEARCH}“ (einmalig, 1 Termine) entfällt, gleich „${LIST}“ (einmalig, 1 Termine) aus seite:liste`,
    ]);
    // ebenso beim Format, und gleich, welche Seite die Zeile mehr hat
    const [course, group] = [
      ev("PEKiP (mittwochs)", "kurs", weekly("2026-11-02", 7)),
      ev("PEKiP-Gruppe für Eltern und Baby", "regelmaessig", weekly("2026-11-02", 7)),
    ];
    const swapped = [told("seite:a", [course, [...PASSAGE, "ANMELDEN"]]), told("seite:b", [group, PASSAGE])];
    expect(titles(run(swapped))).toEqual([["PEKiP (mittwochs)/kurs"], []]);
  });

  it("eine andere Zeile, und es sind zwei: Den Rest teilen sich alle Vorträge der Reihe", () => {
    expect(titles(run(pages(first, second, ["Regeln und Grenzen", ...PASSAGE.slice(1)])))).toEqual(both);
  });

  it("gleich gebaute bleiben für mergeParts, das ihre Termine vereinigt", () => {
    const [short, long] = [MONDAYS.slice(0, 5), MONDAYS.slice(0, 6)];
    const units = pages(ev("PEKiP (montags)", "kurs", dates(short)), ev("PEKiP für Babys", "kurs", dates(long)));
    const shown = [offer("PEKiP (montags)", "kurs", short)];
    expect(titles(run(units, shown))).toEqual([["PEKiP (montags)/kurs"], ["PEKiP für Babys/kurs"]]);
  });

  it("Titel ohne gemeinsames Wort: zwei Angebote, denn eine Zeile kann zwei Gruppen nennen", () => {
    const other = talk("Umgang mit Sorgen", age(0, 48));
    expect(titles(run(pages(first, other)))).toEqual([[`${LIST}/einmalig`], ["Umgang mit Sorgen/einmalig"]]);
  });

  it("dasselbe, wenn die Seite dort zwei ähnlich genannte Angebote führt: Keines entfällt wegen des anderen", () => {
    const [mini, maxi] = [talk("Zwerge im Musikgarten", age(12, 24)), talk("Käfer im Musikgarten", age(12, 36))];
    const [ZWERGE, KAEFER] = [`${mini.title}/einmalig`, `${maxi.title}/einmalig`];
    const units = [
      told("seite:a", [mini, PASSAGE], [maxi, PASSAGE]),
      told("seite:b", [{ ...maxi }, PASSAGE], [{ ...mini }, [...PASSAGE, "ANMELDEN"]]),
    ];
    // der jeweils gleiche Titel ist gleich gebaut und bleibt für mergeParts
    expect(titles(run(units))).toEqual([
      [ZWERGE, KAEFER],
      [KAEFER, ZWERGE],
    ]);
    // auch wenn das Modell auf einer der Seiten nur eines gefunden hat
    const alone = told("seite:c", [{ ...mini }, PASSAGE]);
    const pair = told("seite:d", [maxi, PASSAGE], [mini, PASSAGE]);
    expect(titles(run([alone, pair]))).toEqual([[ZWERGE], [KAEFER, ZWERGE]]);
    expect(titles(run([pair, alone]))).toEqual([[KAEFER, ZWERGE], [ZWERGE]]);
  });

  it("gleicher Kerntitel, anderes Format: eines wie ohne Fundstelle, auch in der zweiten Nacht", () => {
    const [short, long] = ["Rückbildung", "Rückbildungskurs mit Baby im Familienzentrum am Stadtpark"];
    const units = pages(ev(short, "kurs", weekly("2026-11-02", 7)), ev(long, "regelmaessig", weekly("2026-11-02", 7)));
    expect(titles(run(units))).toEqual([[`${short}/kurs`], []]);
    expect(titles(run(units, [offer(short, "kurs", MONDAYS)]))).toEqual([[`${short}/kurs`], []]);
  });

  it("aus „5 Termine (10 UE)“ werden keine zwei Kurse, auch wenn jede Seite eine andere Anzahl daraus liest", () => {
    const counted = (count: number) => ({ ...weekly("2026-11-02", count), count });
    const units = pages(ev("Elternstart", "kurs", counted(5)), ev("Elternstart", "regelmaessig", counted(10)));
    expect(titles(run(units)).flat()).toHaveLength(1);
  });

  it("andere Zeit oder widersprechende Angaben: zwei", () => {
    const later = ev(SEARCH, "einmalig", dates(["2026-11-11"]), age(0, 48));
    expect(titles(run(pages(first, later)))).toEqual(both);
    const [a, b] = [talk("Babyschwimmen Gruppe A", age(0, 36)), talk("Babyschwimmen Gruppe B", age(0, 48))];
    expect(titles(run(pages(a, b)))).toEqual([[`${a.title}/einmalig`], [`${b.title}/einmalig`]]);
    expect(titles(run(pages(talk(LIST, age(0, 6)), talk(SEARCH, age(12, 24)))))).toEqual(both);
  });

  it("ohne Fundstelle entscheidet der Titel: vor Plan 0071 gelesen, oder an der Stelle steht nichts", () => {
    const [one, two] = pages(first, second);
    if (!one || !two) throw new Error("zwei Seiten erwartet");
    expect(titles(run([one, { ...two, passages: undefined }]))).toEqual(both);
    expect(titles(run(pages(first, second, [])))).toEqual(both);
  });
});
