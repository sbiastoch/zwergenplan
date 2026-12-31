import { describe, expect, it } from "vitest";
import { type RawEvent, withoutContacts } from "./raw.ts";
import { completedBy, mergeParts, type SplitRow, splitInput, splitRows } from "./split.ts";

const header = (n: number, kind = "html") => `## Seite ${n}: https://example.org/s${n} (${kind})`;
const filler = (n: number, chars: number) => `Text ${n} ${"x".repeat(Math.max(0, chars - 8))}`;

/** Ein Kurs wie bei fbs-nuernberg.de: Titel, Termine, Felder, „Angebot drucken »“ am Ende. */
function course(i: number): string[] {
  return [
    `Kurs ${i}: Eltern-Kind-Turnen`,
    "Für Familien mit Kindern von 1 – 3 Jahren",
    "Kursformat: Präsenz",
    `Beschreibung ${i} ${"b".repeat(200)}`,
    `Dienstag, ${String(i).padStart(2, "0")}.10.2026, von 9.30-10.30 Uhr`,
    "Beginn:",
    `${String(i).padStart(2, "0")}.10.2026`,
    "Kurs-Nr.:",
    `EKBE ${i}`,
    "Leitung:",
    `Person ${i}`,
    "Gebühren:",
    "Kursgebühr 63,00 €",
    "Angebot drucken »",
  ];
}

const lines = (parts: string[]) => parts.flatMap((p) => p.split("\n"));
/** Inhaltszeilen ohne die wiederholten Kopfzeilen der Teile */
const content = (parts: string[]) => lines(parts).filter((l) => !l.startsWith("## Seite") && !l.startsWith("## Kand"));

/** Aufteilen mit der Anordnung, die der Abruf kennt: Seiten 1–n wie `header`, Kandidaten wie im Text angegeben. */
const URLS = Array.from({ length: 9 }, (_, i) => `https://example.org/s${i + 1}`);
const split = (text: string, max: number, candidates = Number(/^## Kandidaten \((\d+)\)$/m.exec(text)?.[1] ?? 0)) =>
  splitInput(text, max, { pageUrls: URLS, candidates }).parts;

describe("splitInput", () => {
  it("bis zur Schwelle: genau der Eingabetext, ein Teil", () => {
    const text = `${header(1)}\n## TEXT\nKrabbeln`;
    expect(split(text, text.length)).toEqual([text]);
  });

  it("Seiten bleiben ganz und werden der Reihe nach zu Teilen bis zur Schwelle gepackt", () => {
    const pages = [1, 2, 3].map((n) => `${header(n)}\n## TEXT\n${filler(n, 300)}`);
    const parts = split(pages.join("\n"), 700);
    expect(parts).toEqual([`${pages[0]}\n${pages[1]}`, pages[2]]);
  });

  it("eine Seite über der Schwelle: Schnitt nur nach der letzten wiederkehrenden Zeile eines Eintrags", () => {
    const body = ["## TEXT", "Navigation", "Kurse", ...Array.from({ length: 12 }, (_, i) => course(i + 1)).flat()];
    const text = [header(1), ...body].join("\n");
    const parts = split(text, 1500);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(1500);
      // jeder Teil nennt die Seite (für sourceUrl) und endet an einer Eintragsgrenze
      expect(p.startsWith(`${header(1)}\n`)).toBe(true);
      expect(p.endsWith("Angebot drucken »")).toBe(true);
    }
    // kein Eintrag über zwei Teile, nichts verloren, nichts doppelt
    for (let i = 1; i <= 12; i++) expect(parts.filter((p) => p.includes(`EKBE ${i}\n`)).length).toBe(1);
    expect(content(parts)).toEqual(body);
  });

  it("JSON (iCal): Schnitt nur zwischen den Objekten der obersten Liste", () => {
    const item = (i: number) => [
      "{",
      `"SUMMARY": "Krabbelgruppe ${i}",`,
      `"DTSTART": "2026-10-${10 + i}T10:00",`,
      "},",
    ];
    const json = [
      "## ICAL",
      "[",
      ...Array.from({ length: 9 }, (_, i) => item(i)).flat(),
      "{",
      '"SUMMARY": "x"',
      "}",
      "]",
    ];
    const text = [header(1, "ical"), ...json].join("\n");
    const parts = split(text, 260);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) {
      const body = p.split("\n").slice(1);
      const opens = body.filter((l) => l === "{").length;
      const closes = body.filter((l) => l === "}," || l === "}").length;
      expect(opens).toBe(closes);
    }
    expect(content(parts)).toEqual(json);
  });

  it("verschachteltes JSON: Schnitt eine Ebene tiefer, wenn die oberste nicht reicht", () => {
    const item = (i: number) => [
      "{",
      `"title": "Kurs ${i}",`,
      `"meta": { "a": [1, 2] },`,
      `"text": "Klammer } im Text ${i}"`,
      "},",
    ];
    const json = [
      "{",
      '"data": [',
      ...Array.from({ length: 8 }, (_, i) => item(i)).flat(),
      '{ "title": "letzter" }',
      "],",
      '"total": 9',
      "}",
    ];
    const text = [header(1, "json-api"), ...json].join("\n");
    const parts = split(text, 300);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts)
      for (let i = 0; i < 8; i++) if (p.includes(`"Kurs ${i}"`)) expect(p).toContain(`Klammer } im Text ${i}"\n},`);
    expect(content(parts)).toEqual(json);
  });

  it("ohne wiederkehrende Zeile: Schnitt an Zeilengrenzen, jeder Teil unter der Schwelle", () => {
    const body = Array.from({ length: 40 }, (_, i) => `Zeile ${i} ${"z".repeat(40)}`);
    const parts = split([header(1), ...body].join("\n"), 600);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(600);
    expect(content(parts)).toEqual(body);
  });

  it("Kandidaten: in den ersten Teil, in den sie passen, sonst ein eigener Teil", () => {
    const pages = [1, 2].map((n) => `${header(n)}\n## TEXT\n${filler(n, n === 1 ? 540 : 300)}`);
    const cands = `## Kandidaten (2)\n{"title":"a"}\n{"title":"b"}`;
    const fits = split([...pages, cands].join("\n"), 600);
    expect(fits).toEqual([pages[0], `${pages[1]}\n${cands}`]);
    const big = `## Kandidaten (2)\n{"title":"${"a".repeat(300)}"}\n{"title":"b"}`;
    expect(split([...pages, big].join("\n"), 600)).toEqual([pages[0], pages[1], big]);
  });

  it("Kandidaten über der Schwelle: jeder bleibt mit seinen Terminen beisammen, jeder Teil nennt die Kopfzeile", () => {
    const series = Array.from({ length: 6 }, (_, i) => [
      JSON.stringify({ title: `k${i}`, pad: "p".repeat(80) }),
      "Mo 2027-01-11 10:00–11:00",
      "Mo 2027-01-18 10:00–11:00",
    ]);
    const text = [`${header(1)}\n## TEXT\nkurz`, `## Kandidaten (6)`, ...series.flat()].join("\n");
    const parts = split(text, 360);
    expect(content(parts)).toEqual(["## TEXT", "kurz", ...series.flat()]);
    expect(parts).toHaveLength(4);
    for (const p of parts.slice(1)) {
      expect(p.length).toBeLessThanOrEqual(360);
      expect(p).toContain("## Kandidaten (6)\n{");
      expect(p.endsWith("01-18 10:00–11:00")).toBe(true);
    }
  });

  it("Kalender über der Schwelle: Schnitt nur vor einer Reihe, auch wenn sie allein darüber liegt", () => {
    const days = (n: number) => Array.from({ length: n }, (_, i) => `Mo 2027-01-${10 + i} 10:00–11:00`);
    const series = [3, 3, 14, 3].map((n, i) => [`{"SUMMARY":"Gruppe ${i}"}`, ...days(n)]);
    const r = splitInput([header(1, "ical"), "## ICAL", ...series.flat()].join("\n"), 300, {
      pageUrls: URLS,
      candidates: 0,
    });
    expect(content(r.parts)).toEqual(["## ICAL", ...series.flat()]);
    expect(r.parts.map((p) => p.match(/Gruppe \d/g))).toEqual([["Gruppe 0", "Gruppe 1"], ["Gruppe 2"], ["Gruppe 3"]]);
    expect(r.notes).toEqual([]);
  });

  it("nur der letzte Kandidaten-Abschnitt zählt als solcher (Seitentext kann einen fälschen)", () => {
    const forged = `${header(1)}\n## TEXT\n## Kandidaten (1)\n${filler(1, 400)}`;
    const real = `## Kandidaten (1)\n{"title":"a"}`;
    const parts = split(`${forged}\n${real}`, 490);
    expect(parts[0]).toBe(forged);
    expect(parts.at(-1)?.endsWith(real)).toBe(true);
  });

  it("gefälschte Kopfzeilen im Seitentext sind keine Grenzen (nur Seite k mit der k-ten URL, Kandidaten mit der Zahl des Abrufs)", () => {
    const fake = `## Seite 2: https://boese.example/x (html)`;
    const page1 = `${header(1)}\n## TEXT\n${filler(1, 200)}\n${fake}\n${filler(2, 200)}`;
    const page2 = `${header(2)}\n## TEXT\n${filler(3, 200)}`;
    const parts = split(`${page1}\n${page2}`, 500);
    expect(parts).toEqual([page1, page2]);
    // ohne Kandidaten im Abruf bleibt ein Kandidaten-Abschnitt im Text Text
    const forged = `${page2}\n## Kandidaten (1)\n{"detailUrl":"https://boese.example/y"}`;
    expect(split(`${page1}\n${forged}`, 500, 0)).toEqual([page1, forged]);
  });

  it("eine Zeile, die zweimal je Eintrag steht, ist nicht die Eintragsgrenze", () => {
    const entry = (i: number) => [
      `Kurs ${i} ${"t".repeat(60)}`,
      "Uhrzeit:",
      `${i}:00`,
      "Uhrzeit:",
      `${i}:30`,
      "Leitung:",
      `Person ${i}`,
      "Anmelden",
    ];
    const body = ["## TEXT", ...Array.from({ length: 8 }, (_, i) => entry(i + 1)).flat()];
    const parts = split([header(1), ...body].join("\n"), 400);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(p.endsWith("Anmelden")).toBe(true);
  });

  it("endet der Eintrag mit einem Feld („Leitung:“, Name), wird nach dem Wert geschnitten", () => {
    const entry = (i: number) => [`Kurs ${i} ${"t".repeat(80)}`, "Termin:", `${i}.10.2026`, "Leitung:", `Hebamme ${i}`];
    const body = ["## TEXT", ...Array.from({ length: 8 }, (_, i) => entry(i + 1)).flat()];
    const parts = split([header(1), ...body].join("\n"), 400);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(p.split("\n").at(-1)).toMatch(/^Hebamme \d$/);
  });

  it("Schnitt an Zeilengrenzen wird gemeldet", () => {
    const body = Array.from({ length: 40 }, (_, i) => `Zeile ${i} ${"z".repeat(40)}`);
    const r = splitInput([header(1), ...body].join("\n"), 600, { pageUrls: URLS, candidates: 0 });
    expect(r.notes).toEqual([
      `Seite 1: https://example.org/s1: ${r.parts.length - 1}-mal nur an Zeilengrenzen geschnitten, ein Eintrag kann getrennt sein`,
    ]);
    const fbsLike = splitInput(
      [header(1), "## TEXT", ...Array.from({ length: 12 }, (_, i) => course(i + 1)).flat()].join("\n"),
      1500,
      { pageUrls: URLS, candidates: 0 },
    );
    expect(fbsLike.notes).toEqual([]);
  });

  it("eine einzelne Zeile über der Schwelle bleibt ganz", () => {
    const long = "y".repeat(500);
    const parts = split(`${header(1)}\n## TEXT\nkurz\n${long}`, 200);
    expect(parts.some((p) => p.includes(long))).toBe(true);
  });
});

describe("splitRows", () => {
  it("`extra` zählt mit, aber nur bei einer gezeigten Zeile (Plan 0087, E3)", () => {
    const rows = [header(1), "eins", header(2), "zwei"].map((text) => ({ text, shown: text }));
    const partsOf = (list: SplitRow[]) => splitRows(list, 500, { pageUrls: URLS, candidates: 0 }).parts.length;
    const [first, eins, ...rest] = rows as [SplitRow, SplitRow, ...SplitRow[]];
    expect(partsOf(rows)).toBe(1);
    expect(partsOf([first, { ...eins, extra: 480 }, ...rest])).toBe(2);
    expect(partsOf([first, { text: "eins", extra: 480 }, ...rest])).toBe(1);
  });

  it("zählt nur, was in der Nachricht steht, und schneidet nach dem ganzen Text", () => {
    const rows = [header(1), "## TEXT", ...Array.from({ length: 12 }, (_, i) => course(i + 1)).flat()].map(
      (text, i) => ({ n: i + 1, text, ...(text.startsWith("Beschreibung") ? {} : { shown: text }) }),
    );
    const { parts, notes } = splitRows(rows, 1500, { pageUrls: URLS, candidates: 0 });
    // zwölf Kurse mit je 215 Zeichen, die nicht dastehen: zwei Teile statt vier
    expect(parts).toHaveLength(2);
    expect(notes).toEqual([]);
    for (const part of parts) {
      expect(part[0]?.n).toBe(1);
      expect(part.at(-1)?.text).toBe("Angebot drucken »");
    }
    expect(parts.flat().map((r) => r.n)).toEqual(
      [...rows.slice(0, rows.length).map((r) => r.n)].toSpliced(parts[0]?.length ?? 0, 0, 1),
    );
  });
});

const ev = (
  title: string,
  from: string | string[],
  format: RawEvent["format"] = "kurs",
): Pick<
  RawEvent,
  "title" | "sourceUrl" | "venueId" | "schedule" | "format" | "age" | "keepIds" | "cost" | "availability" | "url"
> => ({
  venueId: "v",
  sourceUrl: "https://example.org/liste",
  url: "https://example.org/liste",
  cost: "kostenpflichtig",
  availability: { status: "frei" },
  title,
  format,
  schedule: {
    kind: "dates",
    dates: (Array.isArray(from) ? from : [from]).map((d) => ({ start: `${d}T10:00` })),
  },
});
const window = { from: "2026-10-11", to: "2027-10-11", freeDays: {} };
const merge = (parts: Array<Array<ReturnType<typeof ev>>>) => mergeParts(parts, window);

describe("mergeParts", () => {
  it("vereinigt der Reihe nach, gleiche Events (Titel, Ort, Termine) aus späteren Teilen nur einmal", () => {
    const a = ev("Krabbeln", "2026-10-12");
    const r = merge([
      [a, ev("Turnen", "2026-10-12")],
      [ev("Krabbeln", "2026-10-12"), ev("Krabbeln", "2026-10-19")],
    ]);
    expect(r.events.map((e) => e.title)).toEqual(["Krabbeln", "Turnen", "Krabbeln"]);
    expect(r.events[0]).toMatchObject(a);
    expect(r.notes).toEqual(["Teil 2: „Krabbeln“ entfällt, gleich „Krabbeln“ aus Teil 1"]);
  });

  it("zwei Kurse zur selben Zeit am selben Ort bleiben zwei, auch wenn Alter, Tag und Uhrzeit im Titel gleich sind", () => {
    const long = ev("Japanische Spielgruppe (1–3 Jahre), Fr 09:30 Uhr", ["2027-01-15", "2027-01-22", "2027-01-29"]);
    const short = ev("Montessori English Playgroup, 1–3 Jahre, Fr 9:30 Uhr", ["2027-01-15", "2027-01-22"]);
    expect(merge([[long], [short]])).toMatchObject({ events: [long, short], notes: [] });
  });

  it("zwei Kurse mit eigener Kursnummer bleiben zwei, auch mit ähnlichem Namen (Plan 0099)", () => {
    const course = (title: string, n: string) => ({ ...ev(title, "2027-01-27"), url: `https://example.org/kurs/${n}` });
    const [baby, treff] = [course("Elternstart – Kurs", "27-1053"), course("Elternstart – Offener Treff", "27-1005")];
    expect(merge([[baby], [treff]])).toMatchObject({ events: [baby, treff], notes: [] });
    expect(merge([[baby], [{ ...treff, url: "https://example.org/familie/27-1053" }]]).events).toHaveLength(1);
  });

  it("Parallelkurse mit gleichem Titel und Terminplan bleiben zwei, gleich wie die Seite geteilt ist (Plan 0099)", () => {
    const course = (n: string) => ({ ...ev("PEKiP, Mo 9:30", "2027-01-27"), url: `https://example.org/kurs/${n}` });
    const [a, b] = [course("271-1100"), course("271-1101")];
    for (const parts of [
      [[a, b]],
      [[a], [b]],
      [
        [a, b],
        [a, b],
      ],
    ])
      expect(merge(parts).events.map((e) => e.url)).toEqual([a.url, b.url]);
  });

  it("regelmäßig: gleiche ID (gekürzter Titel, Ort) aus einem späteren Teil ist dasselbe Angebot, beide Titel im Hinweis", () => {
    const head = "MilchZeit – Offener Treff für Schwangere und Eltern mit Baby";
    const r = merge([
      [ev(`${head} (Mi 9–10 Uhr)`, "2026-10-14", "regelmaessig")],
      [ev(`${head}, Mittwoch 9 Uhr`, "2026-10-28", "regelmaessig"), ev("Krabbelkäfer", "2026-10-14", "regelmaessig")],
    ]);
    expect(r.events.map((e) => e.title)).toEqual([`${head} (Mi 9–10 Uhr)`, "Krabbelkäfer"]);
    // Jeder Teil kennt nur seine Tage der Reihe; keiner geht verloren (Plan 0087, E8)
    expect(r.events[0]?.schedule).toEqual(ev("", ["2026-10-14", "2026-10-28"]).schedule);
    expect(r.notes).toEqual([`Teil 2: „${head}, Mittwoch 9 Uhr“ entfällt, gleich „${head} (Mi 9–10 Uhr)“ aus Teil 1`]);
  });

  it("anders formuliert und gleich gebaut: enthaltene Termine entfallen, sonst Titel des ersten", () => {
    const first = ev("BewegungsOase – offener Treff montags (1–4 Jahre)", ["2026-10-12", "2026-10-19"], "regelmaessig");
    const sameTreff = ev("BewegungsOase: offener Bewegungstreff für Kinder 1–4 Jahre", "2026-10-12", "regelmaessig");
    const course = ev("Mit Kleinkindern unterwegs – gesunde Snacks (Vormittag)", "2026-11-06");
    const longer = ev("Mit Kleinkindern unterwegs – gesunde Snacks (9:45)", ["2026-11-06", "2026-11-13"]);
    const other = ev("PEKiP Freitag", "2026-11-06");
    const r = merge([
      [first, course],
      [sameTreff, longer, other],
    ]);
    expect(r.events.map((e) => e.title)).toEqual([
      first.title,
      course.title,
      // mehr Termine als das erste: bleibt, unter dessen Titel, damit der Build die Termine vereinigt (windowKey)
      course.title,
      "PEKiP Freitag",
    ]);
    expect(r.events[2]?.schedule).toEqual(longer.schedule);
    expect(r.notes).toHaveLength(2);
  });

  it("zur selben Zeit am selben Ort, aber mit anderer Anzahl: zwei Kurse", () => {
    const course = (title: string, count?: number) => ({
      ...ev(title, "2026-10-12"),
      schedule: {
        kind: "weekly" as const,
        weekdays: ["MO" as const],
        start: "09:30",
        from: "2026-10-12",
        ...(count === undefined ? { until: "2026-12-14" } : { count }),
      },
    });
    const long = course("Japanische Spielgruppe, Mo 9:30", 22);
    const short = course("Englische Spielgruppe, Mo 9:30", 10);
    expect(merge([[long], [short]]).events.map((e) => e.title)).toEqual([long.title, short.title]);
    // Derselbe Kurs, anders formuliert: Nennen beide dieselbe oder nur eine Seite die Anzahl, bleibt es einer
    const again = "Japanische Spielgruppe für Eltern und Kind";
    expect(merge([[long], [course(again, 22)]]).events).toHaveLength(1);
    expect(merge([[course(long.title, 10)], [course(again)]]).events).toHaveLength(1);
  });

  it("parallele Gruppen mit gemeinsamem Stichwort bleiben beide: anderes Alter, Format oder andere Uhrzeit", () => {
    const young = { ...ev("Spielgruppe Zwergenland (1–2 J.)", "2026-10-12"), age: { minMonths: 12, maxMonths: 24 } };
    const old = { ...ev("Spielgruppe Zwergenland (2–3 J.)", "2026-10-12"), age: { minMonths: 24, maxMonths: 36 } };
    const treff = ev("Babymassage-Treff", "2026-10-12", "regelmaessig");
    const taster = ev("Babymassage Schnupperstunde", "2026-10-12", "einmalig");
    const later = {
      ...ev("Spielgruppe Zwergenland (1–2 J.)", "2026-10-12"),
      age: { minMonths: 12, maxMonths: 24 },
      schedule: { kind: "dates" as const, dates: [{ start: "2026-10-12T11:00" }] },
    };
    const r = merge([
      [young, treff],
      [old, taster, later],
    ]);
    expect(r.events).toHaveLength(5);
    expect(r.notes).toEqual([]);
  });

  it("vergangene Termine zählen nicht für den ersten Termin von Nicht-Kursen", () => {
    const a = ev("Krabbeltreff Montag", ["2026-10-05", "2026-10-12"], "regelmaessig");
    const b = ev("Krabbeltreff am Montag", "2026-10-12", "regelmaessig");
    expect(merge([[a], [b]]).events).toHaveLength(1);
  });

  it("Das ID-Erbe eines Events, das entfällt, geht auf seinen Zwilling über; dessen eigenes gilt vor", () => {
    const START = "2026-10-12T10:00:00+02:00";
    const heir = (title: string, id: string) => ({ ...ev(title, "2026-10-12"), keepIds: { [START]: id } });
    const keptBy = (...parts: Array<ReturnType<typeof ev>>) =>
      merge(parts.map((e) => [e])).events.map((e) => e.keepIds);
    // gleicher Schlüssel, dann gleich gebaut
    expect(keptBy(ev("PEKiP Montag", "2026-10-12"), heir("PEKiP Montag", "alt"))).toEqual([{ [START]: "alt" }]);
    expect(keptBy(ev("PEKiP Montag", "2026-10-12"), heir("PEKiP am Montag", "alt"))).toEqual([{ [START]: "alt" }]);
    expect(keptBy(heir("PEKiP Montag", "eigen"), heir("PEKiP am Montag", "alt"))).toEqual([{ [START]: "eigen" }]);
  });

  it("sagt nur eine Fassung etwas zu den Ferien, zählt für beide der erste sichere Termin (Plan 0072, E4)", () => {
    const freeDays = { "2026-11-02": "Herbstferien" };
    const monday = (title: string, skipHolidays?: boolean) => ({
      ...ev(title, "2026-11-02", "regelmaessig"),
      schedule: {
        kind: "weekly" as const,
        weekdays: ["MO" as const],
        start: "10:00",
        from: "2026-10-26",
        ...(skipHolidays === undefined ? {} : { skipHolidays }),
      },
    });
    const titles = (second: ReturnType<typeof ev>) =>
      mergeParts([[monday("Krabbeltreff Montag")], [second]], { ...window, from: "2026-11-01", freeDays }).events.map(
        (e) => e.title,
      );
    expect(titles(monday("Krabbeltreff am Montag", true))).toEqual(["Krabbeltreff Montag"]);
    expect(titles(monday("Krabbeltreff am Montag", false))).toHaveLength(2);
  });

  it("innerhalb eines Teils bleibt alles (dort prüft validateRaw)", () => {
    const r = merge([[ev("Krabbeln", "2026-10-12"), ev("Krabbeln", "2026-10-12")]]);
    expect(r.events).toHaveLength(2);
  });
});

describe("completedBy: was die bleibende Fassung offen lässt, sagt die andere", () => {
  type Stated = Parameters<typeof completedBy>[1];
  const page: Stated = {
    cost: "kostenpflichtig",
    availability: { status: "unbekannt" },
    url: "https://www.hebamme.example/",
  };
  const list: Stated = {
    cost: "kostenlos",
    price: "zahlt die Krankenkasse",
    availability: { status: "warteliste", note: "Warteliste offen" },
    url: "https://hebamme.example/kursliste",
  };

  it("Preis mit Kosten, Plätze und den genaueren Link", () => {
    expect(completedBy(page, list)).toEqual(list);
    const noted = {
      ...page,
      availability: { status: "unbekannt", note: withoutContacts("Mail an a@b.example") },
    } as const;
    expect(completedBy(noted, list).availability).toEqual(list.availability);
  });

  it("was sie selbst sagt, bleibt", () => {
    const own: Stated = {
      cost: "kostenpflichtig",
      price: "8 €",
      availability: { status: "unbekannt", note: "Anmeldung ab März" },
      url: "https://hebamme.example/kurse/7",
    };
    expect(completedBy(own, list)).toEqual(own);
    expect(completedBy(list, page)).toEqual(list);
    const free: Stated = { ...page, availability: { status: "frei" }, url: "https://hebamme.example.org/" };
    expect(completedBy(free, list)).toMatchObject({ availability: { status: "frei" }, url: free.url });
  });
});
