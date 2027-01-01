import { describe, expect, it } from "vitest";
import type { PlacesBefore } from "./answer.ts";
import { type Answered, complaintsOf, placeFinding } from "./complaints.ts";
import type { Placed } from "./compose.ts";
import { linesOf } from "./passages.ts";
import type { OtherReason, RawEvent } from "./raw.ts";
import { firstReading, placeBefore, rawEvent, TEST_PAGE } from "./test-events.ts";
import { viewOf } from "./view.ts";

const HORIZON = { from: "2026-10-05", to: "2027-10-05" };
const HEAD = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT"];
const offer = (
  title: string,
  lines: readonly number[],
  over: Partial<RawEvent> = {},
  answer: Placed["answer"] = "bekannt",
): Placed => ({
  event: rawEvent(title, over),
  lines,
  label: `events.0 („${title}“)`,
  answer,
});
const dates = (...days: string[]): Partial<RawEvent> => ({
  schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) },
});

/** Einwände zu einer Seite (ohne die beiden Kopfzeilen), von der alles gelesen wurde; Zeile 3 ist die erste */
function complaints(
  page: readonly string[],
  offers: readonly Placed[] = [],
  reasons: Record<number, OtherReason> = {},
  over: Partial<Answered> = {},
) {
  const reading = firstReading([...HEAD, ...page]);
  return complaintsOf({
    offers,
    gone: [],
    reasons: new Map(Object.entries(reasons).map(([n, r]) => [Number(n), r])),
    rows: viewOf(reading),
    page: reading.lines,
    details: "",
    provider: "",
    venues: [],
    horizon: HORIZON,
    freeDays: {},
    ...over,
  });
}

describe("complaintsOf: Titel", () => {
  it("nennt er einen Tag, der nicht in den Zeilen steht, geht er zurück", () => {
    const page = ["Yoga mit Baby", "mittwochs 10 Uhr"];
    const yoga = (title: string, over = {}) => ({ ...offer(title, [3, 4]), ...over });
    expect(complaints(page, [yoga("Yoga mit Baby (ab 14.10.2026, 9 Uhr)")])).toEqual([
      "events.0 („Yoga mit Baby (ab 14.10.2026, 9 Uhr)“): sein Titel nennt 2026-10-14, 09:00, seine Zeilen nicht",
    ]);
    // Zu Unverändertem fragt niemand noch einmal
    expect(complaints(page, [yoga("Yoga mit Baby (ab 14.10.2026)", { answer: undefined })])).toEqual([]);
  });
});

describe("complaintsOf: Bekannte Termine, die der Antwort fehlen", () => {
  const entry = (day: string) => ["Babyrunde", `${day}2026, 9 Uhr`];
  const page = [...entry("12.10."), ...entry("19.10."), ...entry("26.10.")];
  const round = (omitted: string[], lines = [3, 4, 5, 6, 7, 8]) => ({
    ...offer("Babyrunde", lines, { schedule: { kind: "dates", dates: [{ start: "2026-10-26T09:00" }] } }),
    omitted,
  });

  it("stehen sie noch in seinen Zeilen, fragt der Lauf, ob sie weiter gelten", () => {
    expect(complaints(page, [round(["2026-10-12T09:00", "2026-10-19T09:00", "2026-11-02T09:00"])])).toEqual([
      "events.0 („Babyrunde“): hatte bisher auch 2026-10-12 09:00, 2026-10-19 09:00, seine Zeilen nennen diese Tage noch; finden die Termine weiter statt, gehören sie mit in dates, sonst bleibt es dabei",
    ]);
    expect(complaints(page, [round(["2026-10-12T09:00"], [5, 6, 7, 8])], { 3: "abgesagt", 4: "abgesagt" })).toEqual([]);
  });

  it("sagt die Liste den Tag ab, fragt niemand", () => {
    const off = [...page.slice(0, 3), "Am 19.10.2026 entfällt die Babyrunde", ...page.slice(4)];
    expect(complaints(off, [round(["2026-10-19T09:00"])])).toEqual([]);
  });
});

describe("complaintsOf: Zeilen ohne Erklärung", () => {
  const page = ["PEKiP", "mittwochs 10 Uhr", "Stillcafé", "freitags", "von 9 bis 11 Uhr", "Über uns"];

  it("Tag oder Uhrzeit gehört zu einem Angebot oder hat einen Grund; Zeilen beisammen sind ein Einwand", () => {
    expect(complaints(page, [offer("PEKiP", [3, 4])])).toEqual([
      "Zeilen 6-7 („freitags“): Tag, Uhrzeit oder Ferien, aber weder in lines eines Angebots noch unter other",
    ]);
    expect(complaints(page, [offer("PEKiP", [3, 4])], { 6: "ohne-kind", 7: "ohne-kind" })).toEqual([]);
  });

  it("eine erklärte Zeile dazwischen trennt zwei Stellen", () => {
    expect(complaints(["montags 9 Uhr", "Büro", "dienstags 9 Uhr"], [], { 4: "kein-kinderangebot" })).toHaveLength(2);
    expect(complaints(["montags 9 Uhr", "Büro", "dienstags 9 Uhr"])).toHaveLength(1);
  });

  it("Zeilen, die nur zum Verständnis dastehen, zählen nicht", () => {
    const rows = viewOf(firstReading([...HEAD, ...page])).map((r) => ({ ...r, hot: r.n !== 6 && r.n !== 7 }));
    expect(complaints(page, [offer("PEKiP", [3, 4])], {}, { rows })).toEqual([]);
  });

  it("Datum in der Überschrift eines Abschnitts zählt nicht", () => {
    expect(complaints([`## Seite 2: https://example.org/termine-2026-10-12 (html)`, "Willkommen"])).toEqual([]);
  });

  it("ein Grund am Kopf einer Reihe gilt für alle ihre Termine", () => {
    const series = ['{"SUMMARY":"Seniorenkreis"}', "Mo 2026-10-12 14:00–16:00", "Mo 2026-10-19 14:00–16:00"];
    const next = ['{"SUMMARY":"Krabbelgruppe"}', "Mi 2026-10-14 10:00–11:30"];
    expect(complaints([...series, ...next], [], { 3: "ohne-kind" })).toEqual([
      "Zeile 7 („Mi 2026-10-14 10:00–11:30“): Tag, Uhrzeit oder Ferien, aber weder in lines eines Angebots noch unter other",
    ]);
  });
});

describe("complaintsOf: Fundstelle belegt das Angebot nicht", () => {
  const own = (...lines: string[]) => ({
    details: ["## Seite 2: https://example.org/kurs (html)", ...lines].join("\n"),
  });

  it("ohne Tag oder ohne Uhrzeit", () => {
    const page = ["PEKiP", "Ein Kurs für Babys", "mittwochs 10 Uhr"];
    const other = { 5: "fremd" } as const;
    expect(complaints(page, [offer("PEKiP", [3, 4])], other)).toEqual([
      "events.0 („PEKiP“): seine Zeilen nennen keinen Wochentag und kein Datum und keine Uhrzeit",
    ]);
    expect(complaints(page, [offer("PEKiP", [3, 4, 5])])).toEqual([]);
    expect(complaints(page, [offer("PEKiP", [3, 4])], other, own("mittwochs von 10 bis 11 Uhr"))).toEqual([]);
    // Eine Kursseite, die zu einer anderen Zeile gehört, belegt nichts (Plan 0087, E5)
    const foreign = own("Babymassage", "mittwochs von 10 bis 11 Uhr");
    expect(complaints([...page, "Babymassage"], [offer("PEKiP", [3, 4])], other, foreign)).toHaveLength(1);
  });

  it("einzelne Tage, die dort nicht stehen", () => {
    const page = ["PEKiP 10 Uhr", "14.10., 21.10. und 28.10.2026"];
    const invented = offer("PEKiP", [3, 4], dates("2026-10-14", "2026-10-21", "2026-11-04"));
    expect(complaints(page, [invented])).toEqual(["events.0 („PEKiP“): seine Zeilen nennen nicht den 2026-11-04"]);
    expect(complaints(page, [invented], {}, own("Ersatztermin: 4.11."))).toEqual([]);
  });

  it("läuft ein Kurs schon, gehören seine vergangenen Termine dazu, auch in UTC", () => {
    const lessons = ["2026-09-23", "2026-09-30", "2026-10-07"].map((d) => `"startDateTime": "${d}T08:00:00.000Z",`);
    const course = (...days: string[]) => offer("PEKiP", [3, 4, 5, 6], { format: "kurs", ...dates(...days) });
    const page = ["PEKiP", ...lessons];
    expect(complaints(page, [course("2026-10-07")])).toEqual([
      "events.0 („PEKiP“): läuft schon, seine Zeilen nennen auch den 2026-09-23, 2026-09-30; diese Termine gehören mit in dates, auch wenn sonst alles gleich ist",
    ]);
    expect(complaints(page, [course("2026-09-23", "2026-09-30", "2026-10-07")])).toEqual([]);
    // Ein anderer Wochentag oder Beginn ist etwas anderes, und bei einer Gruppe zählt nur, was kommt
    const info = [
      "PEKiP",
      "Infoabend 24.09.2026, 10 Uhr",
      "Mi 23.09.2026, 19 Uhr",
      "Stand: Mi 24.04.2024, 10 Uhr",
      "Mi 07.10.2026, 10 Uhr",
    ];
    expect(complaints(info, [{ ...course("2026-10-07"), lines: [3, 4, 5, 6, 7] }])).toEqual([]);
    const group = offer("PEKiP", [3, 4, 5, 6], { format: "regelmaessig", ...dates("2026-10-07") });
    expect(complaints(page, [group])).toEqual([]);
  });

  it("Tage vor heute und Tage in einem genannten Zeitraum sind belegt", () => {
    const span = offer("PEKiP", [3], dates("2026-09-30", "2026-10-14", "2026-10-21", "2026-10-28"));
    expect(complaints(["PEKiP, Mi 14.10. – 28.10.26, 10 Uhr"], [span])).toEqual([]);
  });

  it("was unverändert dasteht, wird nicht noch einmal geprüft", () => {
    expect(complaints(["PEKiP", "Ein Kurs für Babys"], [{ ...offer("PEKiP", [3, 4]), answer: undefined }])).toEqual([]);
  });
});

describe("complaintsOf: Bestätigt die Antwort ein altes Ende?", () => {
  const [own, other] = ["https://example.org/kurs?id=1", "https://example.org/kurs?id=2"];
  const pageOf = (n: number, url: string, until: string) =>
    `## Seite ${n}: ${url} (html)\n15.01.2027\n${until}\nFreitag ( 10:45 – 11:15 )\n12 Einheiten`;
  const details = [pageOf(2, own, "23.04.2027"), pageOf(3, other, "07.05.2027")].join("\n\n");
  const schedule = {
    kind: "weekly" as const,
    weekdays: ["FR" as const],
    start: "10:45",
    from: "2027-01-15",
    until: "2027-04-09",
  };
  const read = (url: string, over: Partial<Placed> = {}, rule: RawEvent["schedule"] = schedule, freeDays = {}) =>
    complaints(
      ["Schwimmen mit Baby", "freitags 10:45 Uhr, ab 15.01.2027"],
      [{ ...offer("Schwimmen", [3, 4], { url, schedule: rule, format: "kurs" }), ...over }],
      {},
      { details, freeDays },
    );

  it("nennt seine Detailseite ein anderes, fragt der Lauf nach; die eines anderen Kurses sagt dazu nichts", () => {
    expect(read(own)).toEqual([
      "events.0 („Schwimmen“): nach dieser Antwort endet es am 2027-04-09, seine Zeilen nennen aber den 2027-04-23; geht es bis dahin, gehört dieser Tag in until",
    ]);
    expect(read(TEST_PAGE)).toEqual([]);
    expect(read(own, { answer: undefined })).toEqual([]);
    // Ein Ende aus dem Schuljahr hat die Antwort nicht genannt
    expect(read(own, { isEndDerived: true })).toEqual([]);
  });

  it("wo er wegen einer bloßen Anzahl endet, hängt an den Ferien", () => {
    const { until: _, ...open } = schedule;
    const counted = { ...open, count: 12, skipHolidays: true };
    const freeDays = { "2027-02-12": "Faschingsferien", "2027-03-26": "Osterferien", "2027-04-02": "Osterferien" };
    expect(read(own, {}, counted, freeDays)).toEqual([]);
    expect(read(own, {}, counted)).toHaveLength(1);
  });
});

describe("complaintsOf: Gründe, die der Text widerlegt", () => {
  it("vorbei, aber der Tag kommt erst noch", () => {
    expect(complaints(["Fr 16.10.2026 10 Uhr", "Fr 2.10.2026 10 Uhr"], [], { 3: "vorbei", 4: "vorbei" })).toEqual([
      "Zeile 3 („Fr 16.10.2026 10 Uhr“): vorbei, aber der 2026-10-16 kommt erst noch",
    ]);
    // ohne Jahr bleibt offen, welches gemeint ist
    expect(complaints(["Fr 16.10. 10 Uhr"], [], { 3: "vorbei" })).toEqual([]);
  });

  it("was erst nach dem Horizont beginnt, ist noch vorbei; am letzten Tag des Horizonts nicht mehr", () => {
    const page = ["Di 05.10.2027 10 Uhr", "Mi 06.10.2027 10 Uhr"];
    expect(complaints(page, [], { 3: "vorbei", 4: "vorbei" })).toEqual([
      "Zeile 3 („Di 05.10.2027 10 Uhr“): vorbei, aber der 2027-10-05 kommt erst noch",
    ]);
  });

  it("vorbei, aber der Wochentag passt erst ins nächste Jahr (gemessen: „Freitag 15.01.2026“ für 2027)", () => {
    expect(complaints(["Freitag 15.01.2026", "Donnerstag 15.01.2026"], [], { 3: "vorbei", 4: "vorbei" })).toEqual([
      "Zeile 3 („Freitag 15.01.2026“): vorbei, aber der Wochentag passt nur zum 2027-01-15; ist das Jahr vertippt, kommt der Termin erst noch",
    ]);
    // auch im nächsten Jahr schon vorbei
    expect(complaints(["Donnerstag 15.01.2025"], [], { 3: "vorbei" })).toEqual([]);
    // Der Zeitraum beginnt mit einem richtigen Tag desselben Jahres: Da ist eher der Wochentag falsch
    expect(complaints(["Fr 09.01.2026 – Fr 19.03.2026"], [], { 3: "vorbei" })).toEqual([]);
    // Erst drei Tage her: ebenso
    expect(complaints(["Samstag, 2. Oktober 2026"], [], { 3: "vorbei" })).toEqual([]);
  });

  it("kein Kinderangebot, aber die Zeile nennt eines", () => {
    expect(complaints(["Babymassage, Mo 9 Uhr"], [], { 3: "kein-kinderangebot" })).toEqual([
      "Zeile 3 („Babymassage, Mo 9 Uhr“): kein-kinderangebot, aber die Zeile nennt etwas für kleine Kinder",
    ]);
    expect(complaints(["Babymassage, Mo 9 Uhr"], [], { 3: "fremd" })).toEqual([]);
    expect(complaints(["So 2027-10-31 09:15–10:15"], [], { 3: "kein-kinderangebot" })).toEqual([]);
    expect(complaints(["Rückbildung, Mo 9 Uhr"], [], { 3: "kein-kinderangebot" })).toEqual([]);
    expect(complaints(["Rückbildung mit Baby, Mo 9 Uhr"], [], { 3: "kein-kinderangebot" })).toHaveLength(1);
  });

  it("aussortiert, obwohl die Zeile ein Alter unter 3 nennt (Plan 0097, E8)", () => {
    expect(complaints(["Familienturnen ca 2,5-5 Jahre", "Do 16.45-17.30"], [], { 3: "ab-3", 4: "ab-3" })).toEqual([
      "Zeile 3 („Familienturnen ca 2,5-5 Jahre“): ab-3, aber die Zeile nennt ein Alter unter 3 Jahren",
    ]);
    expect(complaints(["Kleine Entdecker für Kinder von 2-3 Jahren, Mi 16 Uhr"], [], { 3: "ohne-kind" })).toHaveLength(
      1,
    );
    expect(complaints(["Eltern-Kind-Turnen 3-5 Jahre, Do 16 Uhr"], [], { 3: "ab-3" })).toEqual([]);
    expect(complaints(["Erste Hilfe für Säuglinge und Kleinkinder, Sa 10 Uhr"], [], { 3: "ohne-kind" })).toEqual([]);
    // Wer Kinder unter 3 ausschließt, nennt ihr Alter auch
    for (const line of [
      "Theater, für Kinder unter 3 Jahren nicht geeignet, So 15 Uhr",
      "Theater, nicht für Kinder unter 3 Jahren, So 15 Uhr",
      "Theater, kein Einlass bis 3 Jahre, So 15 Uhr",
      "Theater, So 15 Uhr. Kinder unter 3 Jahren sowie Säuglinge haben noch keinen Einlass.",
    ])
      expect(complaints([line], [], { 3: "ab-3" }), line).toEqual([]);
    // „Keinen Eintritt“ zahlen heißt: Sie dürfen hinein
    expect(complaints(["So 15 Uhr, Kinder unter 3 Jahren zahlen keinen Eintritt"], [], { 3: "ab-3" })).toHaveLength(1);
    expect(complaints(["Spielkreis bis 3 Jahre, Mi 9 Uhr. Nicht in den Ferien"], [], { 3: "ohne-kind" })).toHaveLength(
      1,
    );
    // Ein anderer Veranstalter bleibt es auch mit Altersangabe
    expect(complaints(["Babyfit 1-2 Jahre, Mo 9 Uhr"], [], { 3: "fremd" })).toEqual([]);
  });

  it("ohne Termin: Auch wo Tag und Uhrzeit stehen, kann der Start noch in Planung sein", () => {
    const page = ["Yoga mit Baby", "mittwochs 17.30 Uhr", "Start in Planung"];
    expect(complaints(page, [], { 4: "ohne-termin" })).toEqual([]);
  });
});

describe("complaintsOf: Ein Termin über mehrere Tage", () => {
  const PAGE = ["Musik für Babys", "Do, 8.10.2026, 10 Uhr", "–", "Do, 26.11.2026, 11 Uhr"];
  const spanning = (end: string): Partial<RawEvent> => ({
    schedule: { kind: "dates", dates: [{ start: "2026-10-08T10:00", end }] },
  });

  it("ist meist der erste und der letzte Tag einer Reihe", () => {
    expect(complaints(PAGE, [offer("Musik", [3, 4, 5, 6], spanning("2026-11-26T11:00"))])).toEqual([
      "events.0 („Musik“): der Termin vom 2026-10-08 endet erst am 2026-11-26; nennt die Quelle nur den ersten und den letzten Tag einer Reihe, ist es eine Wochenregel mit from und until",
    ]);
    const night = spanning("2026-10-09T01:00");
    expect(complaints(PAGE, [offer("Lesenacht", [3, 4, 5, 6], night)])).toHaveLength(1);
    expect(complaints(PAGE, [offer("Musik", [3, 4, 5, 6], spanning("2026-10-08T11:00"))])).toEqual([]);
  });

  it("was unverändert dasteht, wird nicht noch einmal geprüft", () => {
    const unchanged = { ...offer("Musik", [3, 4, 5, 6], spanning("2026-11-26T11:00")), answer: undefined };
    expect(complaints(PAGE, [unchanged])).toEqual([]);
  });
});

describe("complaintsOf: Ist ein Kind dabei?", () => {
  const PAGE = ["Kurse mit Baby", "Rückbildung", "mittwochs 10 bis 11 Uhr", "6 Wochen nach der Geburt"];
  const read = (lines: readonly number[], answer: "neu" | "bekannt" = "neu") =>
    complaints(PAGE, [offer("Rückbildung", lines, {}, answer)]);

  it("nennt die Fundstelle eines neuen Angebots keines, fragt der Lauf nach", () => {
    expect(read([4, 5, 6])).toEqual([
      "events.0 („Rückbildung“): seine Zeilen nennen kein Kind; nimmt eines teil, fehlt in lines die Zeile, die es sagt, sonst gehört es nicht dazu (ohne-kind)",
    ]);
    expect(read([3, 4, 5, 6])).toEqual([]);
  });

  it("erklärt der Kataloghinweis den Gruppennamen mit einem Alter, fragt niemand nach", () => {
    const list = ["Mo, 15:00 Uhr: Küken", "Mo, 16:00 Uhr: Yoga"];
    const hints = ["Nestlinge 4–8, Piepmatzen 12–18 Monate, Küken 1,5–3 Jahre; Spatzen weglassen"];
    const ask = (title: string, line: number) =>
      complaints(list, [offer(title, [line], { schedule: weekly }, "neu")], {}, { hints }).filter((c) =>
        c.includes("ohne-kind"),
      );
    const weekly: RawEvent["schedule"] = { kind: "weekly", weekdays: ["MO"], start: "15:00", from: "2026-10-05" };
    expect(ask("Küken", 3)).toEqual([]);
    expect(ask("Yoga", 4)).toHaveLength(1);
  });

  it("bei einem bekannten ist es schon entschieden", () => {
    expect(read([4, 5, 6], "bekannt")).toEqual([]);
  });

  it("die eigene Detailseite zählt mit, die eines anderen Kurses nicht", () => {
    const [own, other] = ["https://example.org/kurs?id=1", "https://example.org/kurs?id=2"];
    const details = [
      `## Seite 2: ${own} (html)`,
      "## TEXT",
      "Bitte Babydecke mitbringen",
      "",
      `## Seite 3: ${other} (html)`,
      "## TEXT",
      "Nur für dich",
    ].join("\n");
    const linked = (url: string) =>
      complaints(PAGE, [offer("Rückbildung", [4, 5, 6], { url }, "neu")], {}, { details });
    expect(linked(own)).toEqual([]);
    expect(linked(other)).toHaveLength(1);
  });
});

describe("complaintsOf: Stehen die Termine schon fest?", () => {
  const PAGE = ["Eltern-Kind-Turnen", "montags 16 Uhr", "Die genauen Termine stehen noch nicht fest.", "Infos", "Büro"];
  const said = (page: readonly string[], over: Partial<RawEvent> = {}) =>
    complaints(page, [offer("Eltern-Kind-Turnen", [3, 4], { ...rule, ...over })]);
  const rule: Partial<RawEvent> = {
    schedule: { kind: "weekly", weekdays: ["MO"], start: "16:00", from: "2026-10-05", skipHolidays: true },
  };

  it("eine Wochenregel neben einem solchen Satz ist vielleicht erfunden", () => {
    expect(said(PAGE)).toEqual([
      "events.0 („Eltern-Kind-Turnen“): Zeile 5 („Die genauen Termine stehen noch nicht fest.“) spricht gegen seine Termine; stimmt das, gehört es nicht dazu (ohne-termin)",
    ]);
  });

  it("einzelne Tage prüft der Text selbst, und weiter weg geht es um etwas anderes", () => {
    expect(said(["Turnen für Kinder", "Mo 12.10. 10 Uhr", "in Planung!"], dates("2026-10-12"))).toEqual([]);
    expect(said([...PAGE.slice(0, 2), "Infos", "Büro", "Yoga", "in Planung!"])).toEqual([]);
  });

  it("dann ist ein bekanntes Angebot auch zu Recht weg", () => {
    const gone = [{ label: "K1 („Eltern-Kind-Turnen“)", event: rawEvent("Eltern-Kind-Turnen", rule) }];
    const about = (page: readonly string[]) =>
      complaints(page, [], { 3: "ohne-termin", 4: "ohne-termin" }, { gone }).filter((c) => c.startsWith("K1"));
    expect(about(PAGE)).toEqual([]);
    expect(about(PAGE.filter((l) => !l.includes("fest")))).toHaveLength(1);
  });
});

describe("complaintsOf: Stimmt der Ort?", () => {
  const venues = [
    { id: "haus", name: "Waldverein", address: "Gemeindehaus, Winterstraße 22, 90431 Nürnberg" },
    { id: "wald", name: "Waldacker", address: "Schiestlstraße, 90427 Nürnberg (Kraftshof)" },
  ];
  const at = (venueId: string, line: string, answer: Placed["answer"]) =>
    complaints(
      ["Waldspielgruppe für Kinder", "mittwochs 10 Uhr, Waldverein", line],
      [offer("Waldspielgruppe", [3, 4, 5], { venueId }, answer)],
      {},
      { venues, provider: "Waldverein" },
    );
  const objection = "events.0 („Waldspielgruppe“): seine Zeilen nennen den Ort wald, nicht haus";

  it("nennt sie den angegebenen auch, ist es eine Frage und kein Einwand", () => {
    const line = "Mi im Waldacker, Fr in der Winterstraße";
    for (const answer of ["neu", "bekannt"] as const) expect(at("wald", line, answer)).toEqual([]);
    const about = (over: Partial<Placed>) =>
      placeFinding(
        { ...offer("Waldspielgruppe", [3], { venueId: "wald" }), ...over },
        { page: linesOf(["", "", line].join("\n")), details: "", venues, provider: "Waldverein" },
      );
    const asks = "seine Zeilen nennen mehrere Orte (haus, wald), angegeben ist wald";
    expect(about({})).toEqual({
      label: "events.0 („Waldspielgruppe“)",
      title: "Waldspielgruppe",
      kind: "frage",
      text: `events.0 („Waldspielgruppe“): ${asks}; welcher gilt, gehört als venueId unter changes, auch wenn es wald bleibt`,
      lines: [3],
    });
    // Zu einem neuen hat die Antwort ihn gewählt, hier steht er fest, und nach Unverändertem fragt niemand
    const silent: Partial<Placed>[] = [{ answer: "neu" }, { isPlaced: true }, { answer: undefined }];
    for (const over of silent) expect(about(over), JSON.stringify(over)).toBeUndefined();
  });

  it("die Fundstelle nennt einen anderen Ort des Anbieters, mit Straße oder Namen", () => {
    for (const line of ["Treffpunkt: Spielplatz Schiestlstr. Kraftshof", "Treffpunkt: Waldacker"]) {
      expect(at("haus", line, "neu"), line).toEqual([objection]);
      expect(at("wald", line, "neu"), line).toEqual([]);
    }
  });

  it("die Detailseite eines anderen Kurses sagt nichts über seinen Ort", () => {
    const at = (url: string) =>
      complaints(
        ["Waldspielgruppe für Kinder", "mittwochs 10 Uhr"],
        [offer("Waldspielgruppe", [3, 4], { venueId: "haus", url: "https://example.org/kurs/1" }, "neu")],
        {},
        { venues, provider: "Waldverein", details: `## Seite 2: ${url} (html)\nTreffpunkt: Waldacker` },
      );
    expect(at("https://example.org/kurs/1")).toEqual([objection]);
    expect(at("https://example.org/kurs/2")).toEqual([]);
  });

  describe("nach der Rückfrage", () => {
    const page = [
      "Waldspielgruppe für Kinder",
      "mittwochs 10 Uhr",
      "Treffpunkt: Waldacker",
      "Winterstraße 22",
      "Im Büro",
    ];
    /** Die zweite Antwort nennt diese Zeilen; an der ersten fiel `before` auf */
    const second = (lines: number[], before: PlacesBefore, over: Partial<Placed> = {}, venueId = "haus") =>
      complaints(
        page,
        [{ ...offer("Waldspielgruppe", lines, { venueId }, "neu"), ...over }],
        { 3: "fremd", 4: "fremd" },
        { venues, provider: "Waldverein", before },
      );

    it("streicht sie bei einem neuen die Zeile mit dem Ort, zählt die der ersten weiter, auch unter anderer Nummer", () => {
      for (const label of ["events.0", "events.1"]) {
        const before = [placeBefore(label, "Waldspielgruppe", [3, 4, 5])];
        expect(second([3, 4], before), label).toEqual([objection]);
        // Den Ort hat sie dabei gewählt: Ergänzt sie seine Zeile oder wechselt sie zum anderen, ist alles gesagt
        expect(second([3, 4, 5, 6], before), label).toEqual([]);
        expect(second([3, 4], before, {}, "wald"), label).toEqual([]);
      }
      // ein anderes Angebot
      expect(second([3, 4], [placeBefore("events.0", "Waldspielgruppe", [5])])).toEqual([]);
      expect(second([3, 4], [placeBefore("events.0", "Waldbaden", [3, 4, 5])])).toEqual([]);
    });

    it("bei einem bekannten bleibt er offen, bis ein Ort feststeht: Eine Zeile mehr sagt nicht, welcher gilt", () => {
      const label = "K1 („Waldspielgruppe“)";
      const before = [placeBefore("K1", "Waldspielgruppe", [3, 4, 5])];
      const known = { label, answer: "bekannt" } as const;
      expect(second([3, 4, 5, 6], before, known)).toEqual([before[0]?.text]);
      // Auch wenn sie zurücknimmt, was sie zu einem unveränderten sagte
      expect(second([3, 4], before, { label, answer: undefined })).toEqual([before[0]?.text]);
      expect(second([3, 4, 5, 6], before, { ...known, isPlaced: true })).toEqual([]);
      expect(second([3, 4, 5, 6], [], known)).toEqual([]);
      // Bei einem neuen zählt der Titel, hier nur das Kürzel
      expect(second([3, 4], [placeBefore("K2", "Waldspielgruppe", [3, 4, 5])], known)).toEqual([]);
    });
  });

  it("„gleich“ sagt nichts über den Ort: Zu einem bekannten Angebot verlangt der Einwand immer einen, auch den alten", () => {
    expect(at("haus", "Treffpunkt: Waldacker", "bekannt")).toEqual([
      `${objection}; welcher gilt, gehört als venueId unter changes, auch wenn es haus bleibt`,
    ]);
  });
});

describe("complaintsOf: weg gemeldet, steht aber noch da", () => {
  const PAGE = [
    "Unsere Partner",
    "*MusikZauber (6–15 Mon.) 07.10.–16.12.",
    "Mi 10:00–10:45 Uhr",
    "*TanzMäuse, Fr 9:30 Uhr",
    "PEKiP",
    "montags 9 Uhr",
  ];
  const gone = (title: string, over: Partial<RawEvent> = {}) => ({
    label: `K1 („${title}“)`,
    event: rawEvent(title, over),
  });
  const RULE = { kind: "weekly", from: "2026-10-07", skipHolidays: true } as const;
  const musik = gone("MusikZauber Mi 10:00", { schedule: { ...RULE, weekdays: ["WE"], start: "10:00" } });
  const others = (reason: OtherReason) => Object.fromEntries([4, 5, 6, 7, 8].map((n) => [n, reason]));
  const about = (missing: Answered["gone"], reason: OtherReason) =>
    complaints(PAGE, [], others(reason), { gone: missing }).filter((c) => c.startsWith("K1"));

  it("Titelwort, Wochentag und Beginn stehen beisammen unter einem Grund, der nur die Einordnung betrifft", () => {
    expect(about([musik], "fremd")).toEqual([
      "K1 („MusikZauber Mi 10:00“): steht noch in Zeile 5 („Mi 10:00–10:45 Uhr“) und ist nicht weg; dass es dazugehört, ist schon entschieden",
    ]);
    expect(about([musik], "ohne-termin")).toHaveLength(1);
  });

  it("auch einzelne Termine zählen über Wochentag und Beginn", () => {
    const listed = gone("MusikZauber", { schedule: { kind: "dates", dates: [{ start: "2026-10-14T10:00" }] } });
    expect(about([listed], "fremd")).toHaveLength(1);
  });

  it("abgesagt, vorbei und erst ab 3 Jahren sind Gründe, warum ein Angebot verschwindet", () => {
    for (const reason of ["abgesagt", "vorbei", "ab-3"] as const) expect(about([musik], reason), reason).toEqual([]);
  });

  it("ein einzelnes Titelwort ist oft nur der Ort", () => {
    const page = ["Oper für Große", "Opernhaus", "Mi 10 Uhr"];
    const tour = gone("Familienführung im Opernhaus", musik.event);
    const said = complaints(page, [], { 3: "fremd", 4: "fremd", 5: "fremd" }, { gone: [tour] });
    expect(said.filter((c) => c.startsWith("K1"))).toEqual([]);
  });

  it("ein anderer Name, Wochentag oder Beginn ist ein anderes Angebot", () => {
    const at = (weekday: "WE" | "FR", start: string) => ({ schedule: { ...RULE, weekdays: [weekday], start } });
    expect(about([gone("KlangKiste", at("WE", "10:00"))], "fremd")).toEqual([]);
    expect(about([gone("MusikZauber", at("FR", "10:00"))], "fremd")).toEqual([]);
    expect(about([gone("MusikZauber", at("WE", "11:00"))], "fremd")).toEqual([]);
  });

  it("ohne unterscheidendes Wort im Titel zählt die Art der Gruppe", () => {
    const page = ["Krabbelgruppe, Mi 10 Uhr", "Stillcafé, Do 10 Uhr"];
    const group = (weekday: "WE" | "TH") =>
      gone("Krabbelgruppe", { schedule: { ...RULE, weekdays: [weekday], start: "10:00" } });
    const said = (weekday: "WE" | "TH") =>
      complaints(page, [], { 3: "fremd", 4: "ab-3" }, { gone: [group(weekday)] }).filter((c) => c.startsWith("K1"));
    expect(said("WE")).toHaveLength(1);
    expect(said("TH")).toEqual([]);
  });
});

describe("complaintsOf: Was gilt in den Ferien? (Plan 0072, E2)", () => {
  const PAGE = ["PEKiP", "mittwochs 10 Uhr", "Büro", "Die Kurse finden nicht in den Schulferien statt."];
  const RULE = /^Zeile 6 \(„Die Kurse finden nicht in den Schulferien statt.“\): Tag, Uhrzeit oder Ferien, aber weder/;
  const pekip = (lines: readonly number[], pause?: Placed["pause"]): Placed => ({
    ...offer("PEKiP", lines),
    ...(pause ? { pause } : {}),
  });

  it("ein Satz zu den Ferien gehört zu den Angeboten, für die er gilt, oder hat einen Grund", () => {
    expect(complaints(PAGE, [pekip([3, 4])])).toEqual([expect.stringMatching(RULE)]);
    expect(complaints(PAGE, [pekip([3, 4, 6])])).toEqual([]);
    expect(complaints(PAGE, [pekip([3, 4])], { 6: "kein-kinderangebot" })).toEqual([]);
  });

  it("die Antwort nennt Ausfälle, seine Zeilen nicht: nur ein Einwand, wenn die Seite irgendwo etwas dazu sagt", () => {
    const said = (page: readonly string[]) => complaints(page, [pekip([3, 4], "unbelegt")], { 6: "fremd" });
    expect(said(PAGE)).toEqual([expect.stringContaining("seine Zeilen sagen nichts zu Ferien oder einer Pause")]);
    expect(said(PAGE.with(3, "Weihnachtspause bis 8.1."))).toHaveLength(1);
    // Sonst ist nichts zu klären: Die Angabe ist schon weg, der Hinweis bleibt
    expect(said(PAGE.with(3, "Weitere Kurse im Haus"))).toEqual([]);
  });

  it("seine Zeilen nennen eine Pause, die Antwort nimmt alle Ferien aus", () => {
    for (const pause of ["Weihnachtspause bis 8.1.", "Am 29.12. kein Treff"])
      expect(complaints(PAGE.with(3, pause), [pekip([3, 4, 6], "unbelegt")]), pause).toEqual([
        "events.0 („PEKiP“): seine Zeilen nennen eine Pause, aber nicht alle Ferien; dann bleibt skipHolidays weg, und in except stehen die Termine, die in die Pause fallen",
      ]);
  });

  it("seine Zeilen nennen Ferien, die Antwort sagt dazu nichts", () => {
    expect(complaints(PAGE, [pekip([3, 4, 6], "offen")])).toEqual([
      "events.0 („PEKiP“): seine Zeilen nennen Ferien; sagen sie, ob es dann stattfindet, fehlt skipHolidays oder except",
    ]);
  });
});

describe("complaintsOf: Widerspricht die Antwort der eigenen Detailseite? (Plan 0095, E3)", () => {
  const URL = "https://beispiel.de/kurs/271-1";
  const days = ["11.01.2027", "18.01.2027", "01.02.2027"];
  const details = [
    `## Seite 2: ${URL} (html)`,
    "Kurs 271-1",
    "3 Termine",
    ...days.map((d) => `Montag ${d} 10:00 - 11:00 Uhr`),
    "Entgelt",
    "45,00 €",
  ].join("\n");
  const page = ["Yoga mit Baby", "Kurs 271-1", "montags 10:00 - 11:00 Uhr, 11.01.2027 bis 01.02.2027"];
  const rule = { kind: "weekly" as const, weekdays: ["MO" as const], start: "10:00", end: "11:00", from: "2027-01-11" };
  const yoga = (over: Partial<RawEvent> = {}, hasOwnPage = true): Placed => ({
    ...offer("Yoga mit Baby", [3, 4, 5], {
      format: "kurs",
      url: URL,
      schedule: { ...rule, until: "2027-02-01" },
      price: "45 €",
      ...over,
    }),
    ...(hasOwnPage ? { hasOwnPage } : {}),
  });
  const listed = dates("2027-01-11", "2027-01-18", "2027-02-01");
  const found = (o: Placed, text = details) => complaints(page, [o], {}, { details: text });

  it("nennt er andere Tage, gehen beide zurück", () => {
    expect(found(yoga())).toEqual([
      "events.0 („Yoga mit Baby“): seine Detailseite zählt alle Termine auf, nicht dabei sind 2027-01-25 10:00; genau die aufgezählten gehören in dates",
    ]);
    expect(found(yoga(listed))).toEqual([]);
  });

  it("sagt nur die Liste einen Tag ab, bleibt er ausgefallen", () => {
    const off = [...page, "am 25.01.2027 kein Kurs"];
    const all = details
      .replace("3 Termine", "4 Termine")
      .replace("Entgelt", "Montag 25.01.2027 10:00 - 11:00 Uhr\nEntgelt");
    const o = { ...yoga(listed), lines: [3, 4, 5, 6] };
    expect(complaints(page, [yoga(listed)], {}, { details: all })).toHaveLength(1);
    expect(complaints(off, [o], {}, { details: all })).toEqual([]);
  });

  it("fehlt der Preis, nennt ihn der Einwand, mit den Terminen zusammen in einem", () => {
    expect(found(yoga({ price: undefined, cost: "kostenpflichtig" }))).toEqual([
      expect.stringMatching(/in dates; sie nennt den Preis 45,00 €, er fehlt in price$/),
    ]);
    const free = details.replace("45,00", "0,00");
    expect(found(yoga({ ...listed, price: undefined, cost: "kostenpflichtig" }), free)).toEqual([
      expect.stringMatching(/seine Detailseite nennt 0 € als Preis, also ist es kostenlos \(cost\)$/),
    ]);
    expect(found(yoga({ ...listed, price: undefined, cost: "kostenlos" }), free)).toEqual([]);
    // „kostenlos“, und die Seite nennt einen Preis
    expect(found(yoga({ ...listed, price: undefined, cost: "kostenlos" }))).toHaveLength(1);
  });

  it("steht nicht fest, dass es seine Seite ist, fragt niemand", () => {
    expect(found(yoga({ price: undefined }, false))).toEqual([]);
  });
});

describe("complaintsOf: Seitenverzeichnis (Plan 0097)", () => {
  const [ONE, TWO] = ["https://beispiel.de/baer-1/", "https://beispiel.de/baer-2/"];
  const page = [ONE, TWO, "https://beispiel.de/impressum/"];
  const details = [
    `## Seite 2: ${ONE} (html)\nDer Bär\nSamstag, 9. Januar 2027, 10 Uhr`,
    `## Seite 3: ${TWO} (html)\nDer Bär\nSonntag, 10. Januar 2027, 10 Uhr`,
    "## Seite 4: https://beispiel.de/impressum/ (html)\nImpressum",
  ].join("\n\n");

  it("übergeht die Antwort eine Adresse, deren Seite einen Termin nennt, geht sie zurück", () => {
    const over = { details };
    const bear = offer("Der Bär", [3], { url: ONE, ...dates("2027-01-09") });
    const said =
      "Zeile 4 („https://beispiel.de/baer-2/“): Tag, Uhrzeit oder Ferien, aber weder in lines eines Angebots noch unter other";
    expect(complaints(page, [bear], {}, over)).toEqual([said]);
    expect(complaints(page, [bear], { 4: "ab-3" }, over)).toEqual([]);
  });

  it("ein Grund, dem ihre Seite widerspricht, geht zurück wie bei einer gewöhnlichen Zeile", () => {
    const shown = (text: string) => ({ details: `## Seite 2: ${ONE} (html)\nDer Bär\n${text}` });
    const said = (reason: OtherReason, text: string) => complaints([ONE], [], { 3: reason }, shown(text));
    expect(said("vorbei", "Samstag, 9. Januar 2027, 10 Uhr")).toEqual([
      "Zeile 3 („https://beispiel.de/baer-1/“): vorbei, aber der 2027-01-09 kommt erst noch",
    ]);
    expect(said("ab-3", "Ab 2,5 Jahren")).toEqual([expect.stringContaining("nennt ein Alter unter 3 Jahren")]);
    expect(said("ab-3", "Ab 3 Jahren")).toEqual([]);
  });

  it("ein bekanntes Angebot, dessen Seite noch dasselbe sagt, ist nicht weg", () => {
    const { event } = offer("Hasenfratz", [], { url: ONE, ...dates("2027-01-09") });
    const over = { details: details.replace("Der Bär", "Hasenfratz"), gone: [{ event, label: "K1 („Hasenfratz“)" }] };
    expect(complaints(page, [], { 3: "ohne-kind", 4: "ohne-kind" }, over)).toEqual([
      expect.stringContaining("K1 („Hasenfratz“): steht noch in Zeile 3"),
    ]);
  });

  it("ein Satz zu Ferien auf der Seite daneben gilt nicht für dieses Angebot", () => {
    const schedule: RawEvent["schedule"] = { kind: "weekly", weekdays: ["SA"], start: "10:00", from: "2027-01-09" };
    const group = { ...offer("Der Bär", [3], { url: ONE, schedule }), pause: "unbelegt" as const };
    const holidays = details.replace("Sonntag, 10. Januar 2027, 10 Uhr", "In den Ferien geschlossen");
    expect(complaints(page, [group], { 4: "ohne-termin" }, { details: holidays })).toEqual([]);
  });

  it("was auf der Seite daneben steht, gehört zu einer anderen Vorstellung", () => {
    const { event } = offer("Hasenfratz", [], { url: ONE, ...dates("2027-01-09") });
    const lost = [{ event, label: "K1 („Hasenfratz“)" }];
    const sorted = { 3: "ohne-kind", 4: "ohne-kind" } as const;
    // „demnächst“ steht nebenan und entschuldigt nicht, dass K1 fehlt
    const soon = details.replace("Der Bär", "Hasenfratz").replace("Sonntag, 10. Januar 2027", "demnächst, Sonntag");
    expect(complaints(page, [], sorted, { details: soon, gone: lost })).toEqual([
      expect.stringContaining("K1 („Hasenfratz“): steht noch in Zeile 3"),
    ]);
    // Titel auf der einen, Tag und Uhrzeit auf der anderen Seite: Das ist nicht K1
    const apart = details.replace("Der Bär\nSonntag", "Hasenfratz\nSonntag");
    expect(complaints(page, [], sorted, { details: apart, gone: lost })).toEqual([]);
  });
});
