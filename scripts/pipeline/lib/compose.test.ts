import { describe, expect, it } from "vitest";
import type { KnownReply, ReadAnswer } from "./answer.ts";
import { complaintsOf } from "./complaints.ts";
import { type ComposeContext, compose } from "./compose.ts";
import { formatRanges, numbersIn, parseRanges, toRanges } from "./lines.ts";
import type { OfferState } from "./passages.ts";
import type { OtherReason, RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import { candidateSeries, icalSeries } from "./series.ts";
import { firstReading, followUp, newOffer, placeBefore, rawEvent, TEST_PAGE } from "./test-events.ts";

const HEAD = [`## Seite 1: ${TEST_PAGE} (html)`, "## TEXT"];
const ctx: ComposeContext = {
  providerId: "familientreff-beispiel",
  provider: "Familientreff",
  horizon: { from: "2026-10-05", to: "2027-10-05" },
  freeDays: {},
  details: "",
  absent: { unknown: [], gone: [] },
  venues: [{ id: "treff", name: "Familientreff", address: "Familientreff, Winterstraße 22, 90431 Nürnberg" }],
};

const linesIn = (text: string) => numbersIn(parseRanges(text) ?? []);
/** Antwort des Modells, wie sie nach `readAnswer` vorliegt; Bekanntes nach Index */
const answer = (a: {
  known?: Record<number, KnownReply>;
  events?: ReadonlyArray<ReturnType<typeof newOffer>>;
  reasons?: Record<number, OtherReason>;
}): ReadAnswer => ({
  known: new Map(Object.entries(a.known ?? {}).map(([i, reply]) => [Number(i), reply])),
  events: (a.events ?? []).map(({ lines, ...fields }) => ({ fields, lines: linesIn(lines) })),
  reasons: new Map(Object.entries(a.reasons ?? {}).map(([n, reason]) => [Number(n), reason])),
});
const gone: KnownReply = { state: "weg" };
const same = (lines: string): KnownReply => ({ state: "gleich", lines: linesIn(lines), changes: {} });
const changed = (lines: string, changes: Extract<KnownReply, { changes: unknown }>["changes"]): KnownReply => ({
  state: "geaendert",
  lines: linesIn(lines),
  changes,
});
const GONE: KnownReply = { state: "weg" };
const run = (reading: Reading, ...answers: ReadAnswer[]) => compose(answers, reading, ctx);
const placed = (r: ReturnType<typeof compose>) => r.offers.map((o) => [o.event.title, o.lines.join(",")]);

const pekip = rawEvent("PEKiP", { price: "96 €", age: { minMonths: 1, maxMonths: 4 } });
const treff = rawEvent("Krabbeltreff", {
  schedule: { kind: "weekly", weekdays: ["TH"], start: "15:00", end: "16:00", from: "2026-10-08" },
});
const BEFORE = [
  ...HEAD,
  "PEKiP",
  "mittwochs 10 bis 11.30 Uhr",
  "Anmeldung im Büro",
  "Krabbeltreff",
  "donnerstags 15 Uhr",
  "Bis bald!",
];
const KNOWN = [
  { event: pekip, at: [[3, 4]] },
  { event: treff, at: [[6, 7]] },
] as const;

describe("compose: bekannte Angebote", () => {
  it("was unverändert dasteht, bleibt wörtlich, auch wenn das Modell nichts dazu sagt", () => {
    const now = [...BEFORE, "Neu: Babymassage", "freitags 9 Uhr"];
    const r = run(followUp(BEFORE, now, KNOWN), answer({}));
    expect(r.offers).toEqual([
      { event: pekip, lines: [3, 4], label: "K1 („PEKiP“)", answer: undefined },
      { event: treff, lines: [6, 7], label: "K2 („Krabbeltreff“)", answer: undefined },
    ]);
    expect(r.missing).toEqual([]);
  });

  it("eine Änderung ersetzt nur die genannten Felder; null heißt: steht nicht mehr da", () => {
    const now = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? "mittwochs 9 bis 10.30 Uhr" : l));
    const schedule = { ...pekip.schedule, start: "09:00", end: "10:30" } as RawEvent["schedule"];
    const reading = followUp(BEFORE, now, KNOWN);
    const { offers } = run(reading, answer({ known: { 0: changed("3-4", { schedule, price: null }) } }));
    const { price: _, ...rest } = pekip;
    expect(offers[0]).toMatchObject({ lines: [3, 4], answer: "bekannt" });
    expect(offers[0]?.event).toEqual({ ...rest, schedule });
  });

  describe("fragt der Lauf nur, weil ein neuer Satz auch dafür gelten könnte (Plan 0072, E2)", () => {
    const PAUSE = "In den Ferien finden unsere Kurse nicht statt.";
    const reading = followUp(BEFORE, [...BEFORE, "Unser Haus", PAUSE], KNOWN, { concerned: new Set([0, 1]) });
    const stays = [
      ["PEKiP", "3,4"],
      ["Krabbeltreff", "6,7"],
    ];

    it("bleibt es, wie es ist, wenn das Modell es für weg hält oder ein anderes meint", () => {
      const r = run(reading, answer({ known: { 0: GONE, 1: same("6-7") } }));
      expect(placed(r)).toEqual(stays);
      expect(r.offers[0]).toMatchObject({ event: pekip, answer: undefined });
      expect(r.missing).toEqual([]);
      expect(r.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);
      expect(placed(run(reading, answer({ known: { 1: same("6-7,10") } })))).toEqual([
        stays[0],
        ["Krabbeltreff", "6,7,10"],
      ]);
    });

    it("was die Antwort dazu sagt, gilt", () => {
      const schedule = { ...pekip.schedule, skipHolidays: true } as RawEvent["schedule"];
      const r = run(reading, answer({ known: { 0: changed("3-4,10", { schedule }), 1: same("6-7") } }));
      expect(r.offers.map((o) => o.event.schedule)).toEqual([schedule, treff.schedule]);
    });

    it("sagt eine neue Zeile etwas ab, fällt es weg", () => {
      const r = run(reading, answer({ known: { 0: GONE, 1: same("6-7") }, reasons: { 10: "abgesagt" } }));
      expect(placed(r)).toEqual([stays[1]]);
    });

    it("ohne neue Zeile ändert die Antwort nichts, sonst fiele weg, was unverändert dasteht", () => {
      for (const change of [{ age: { minMonths: 36, maxMonths: 72 } }, { price: "99 €" }, { venueId: "anderswo" }]) {
        const r = run(reading, answer({ known: { 0: changed("3-4", change), 1: same("6-7") } }));
        expect(placed(r)).toEqual(stays);
        expect(r.offers[0]).toMatchObject({ event: pekip, answer: undefined });
        expect(r.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);
      }
    });

    describe("ging der Ort zurück", () => {
      const venues = [...ctx.venues, { id: "halle", name: "Turnhalle Nord", address: "Sommerweg 3, 90431 Nürnberg" }];
      const event = { ...pekip, venueId: "treff" };
      const page = BEFORE.map((l) => (l === "Anmeldung im Büro" ? "Turnhalle Nord" : l));
      const now = (line: string, concerned = [0], old = page) =>
        followUp(old, [...old, "Unser Haus", line], [{ event, at: [[3, 5]] }], { concerned: new Set(concerned) });
      const before = [placeBefore("K1", "PEKiP", [3, 4, 5])];
      const said = (r: Reading, reply: KnownReply | undefined, ...rest: ReadAnswer[]) =>
        compose([{ ...answer(reply ? { known: { 0: reply } } : {}), before }, ...rest], r, { ...ctx, venues });

      it("gilt der genannte, auch der alte", () => {
        const schedule = { ...pekip.schedule, skipHolidays: true } as RawEvent["schedule"];
        // Den neuen Satz sah vielleicht ein anderer Teil der Seite
        const rest = answer({ known: { 0: changed("10", { schedule }) } });
        for (const venueId of ["halle", "treff"])
          for (const r of [
            said(now(PAUSE), changed("3-5", { venueId })),
            said(now(PAUSE), changed("3-5", { venueId }), rest),
            said(now(PAUSE), changed("3-5", { venueId, schedule })),
            // Um dieses Angebot ging es gar nicht
            said(now("Alle Kurse kosten 9 €", []), changed("3-5", { venueId })),
          ]) {
            expect(r.offers[0], venueId).toMatchObject({ event: { venueId }, isPlaced: true });
            expect(r.notes).toEqual([]);
          }
      });

      it("schweigt die Antwort dazu, setzt ihn der Code wie in einer ganzen Lesung", () => {
        for (const reply of [same("3-5"), undefined]) {
          const r = said(now(PAUSE), reply);
          expect(r.offers[0]).toMatchObject({ event: { ...event, venueId: "halle" }, isPlaced: true });
          expect(r.notes).toEqual(["K1 („PEKiP“): Ort nach seinen Zeilen halle statt treff"]);
          // Entscheiden seine Zeilen nichts, bleibt es dabei
          const both = page.map((l) => (l === "Turnhalle Nord" ? "Familientreff, bei Regen Turnhalle Nord" : l));
          const [open] = said(now(PAUSE, [0], both), reply).offers;
          expect(open).toMatchObject({ event, answer: "bekannt" });
          expect(open).not.toHaveProperty("isPlaced");
        }
      });
    });

    it("nennt „gleich“ weniger Zeilen als seine Fundstelle, verliert es deren Aussage nicht", () => {
      const event = { ...treff, schedule: { ...treff.schedule, skipHolidays: true } as RawEvent["schedule"] };
      const page = [...HEAD, "Krabbeltreff", "donnerstags 15 Uhr", "Bis bald!", "nicht in den Ferien", "Unser Haus"];
      const known = [
        {
          event,
          at: [
            [3, 4],
            [6, 6],
          ],
        },
      ] as const;
      const now = [...page, "Weihnachtspause vom 21.12. bis 8.1."];
      const { offers } = run(
        followUp(page, now, known, { concerned: new Set([0]) }),
        answer({ known: { 0: same("3-4") } }),
      );
      expect(offers).toMatchObject([{ event, lines: [3, 4, 6], answer: undefined }]);
    });

    it("wendet sie den Satz an, nennt aber seine Zeile nicht, soll das Modell sie nachtragen", () => {
      const schedule = { ...pekip.schedule, skipHolidays: true } as RawEvent["schedule"];
      const free = { ...ctx, freeDays: { "2026-11-04": "Herbstferien" } };
      const { offers } = compose([answer({ known: { 0: changed("3-4", { schedule }) } })], reading, free);
      expect(offers[0]).toMatchObject({ event: pekip, lines: [3, 4], pause: "unbelegt" });
      expect(offers[1]).toMatchObject({ event: treff, answer: undefined });
    });
  });

  it("neue Termine heben „nur der Beginn ist belegt“ auf", () => {
    const open = { ...pekip, format: "kurs" as const, openEnd: true as const };
    const dates = { kind: "dates" as const, dates: [{ start: "2026-10-14T10:00" }, { start: "2026-10-21T10:00" }] };
    const reading = { ...firstReading(BEFORE), events: [open], asked: new Set([0]) };
    const { offers } = run(reading, answer({ known: { 0: changed("3-4", { schedule: dates }) } }));
    expect(offers[0]?.event.schedule).toEqual(dates);
    expect(offers[0]?.event).not.toHaveProperty("openEnd");
  });

  it("Anfang, Ende und Anzahl zusammen ergeben, ob die Ferien ausfallen", () => {
    const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", from: "2026-10-14" };
    // Das Modell nennt oft nur die Anzahl; das Ende steht in der Zeile des Kurses oder auf seiner Detailseite
    const guess = { ...rule, count: 4, skipHolidays: false };
    const freeDays = { "2026-11-04": "Herbstferien", "2026-12-30": "Weihnachtsferien" };
    const url = "https://beispiel.de/pekip";
    const read = (line: string, detail = "", schedule: RawEvent["schedule"] = guess) => {
      const page = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? line : l));
      const kurs = { ...pekip, format: "kurs" as const, url };
      const reading = { ...firstReading(page), events: [kurs], asked: new Set([0]) };
      const said = answer({ known: { 0: changed("3-4", { schedule }) } });
      const details = detail && `## Seite 2: ${url} (html)\n${detail}`;
      return compose([said], reading, { ...ctx, freeDays, details }).offers[0]?.event.schedule;
    };
    const fitted = { ...guess, until: "2026-11-11", except: ["2026-11-04"] };
    expect(read("14.10.–11.11., vier Termine", "", { ...guess, until: "2026-11-11" })).toEqual(fitted);
    expect(read("14.10.–11.11., 4 Einheiten")).toEqual(fitted);
    expect(read("ab 14.10., 4 Einheiten", "Kursdauer 14.10. – 11.11.2026")).toEqual(fitted);
    // Die Detailseite geht vor (ADR 0048)
    expect(read("14.10.–04.11., 4 Einheiten", "14.10. – 11.11.2026")).toEqual(fitted);
    expect(read("14.10.–11.11., 4 Einheiten", "Anmeldung bis 07.10.")).toEqual(fitted);
    // Ohne genanntes Ende und ohne ein Wort zu den Ferien bleibt es offen
    expect(read("ab 14.10., 4 Einheiten")).toEqual({ ...rule, count: 4 });
    // Rundet das Modell das genannte Ende auf einen Kurstag, gilt trotzdem das genannte
    expect(read("14.10.–13.11., 4 Einheiten", "", { ...guess, until: "2026-11-11" })).toEqual({
      ...fitted,
      until: "2026-11-13",
    });
    // Zählt der Anbieter den Tag zwischen den Jahren selbst mit, findet er statt
    const late = { ...guess, from: "2026-12-09" };
    expect(read("09.12.–30.12., 4 Einheiten", "", late)).toEqual({ ...late, until: "2026-12-30" });
  });

  it("beginnen zwei Kurse am selben Tag, gilt die Detailseite, die das Angebot verlinkt", () => {
    const details = [
      "## Seite 2: https://beispiel.de/pekip (html)\nKursdauer 14.10. – 11.11.2026",
      "## Seite 3: https://beispiel.de/yoga (html)\nKursdauer 14.10. – 18.11.2026",
    ].join("\n\n");
    // Fünf oder sechs Mittwoche, je nachdem ob der in den Herbstferien ausfällt
    const freeDays = { "2026-11-04": "Herbstferien" };
    const schedule = { ...pekip.schedule, from: "2026-10-14", count: 5 } as RawEvent["schedule"];
    const endOf = (url: string, text = details) => {
      const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule, url });
      const context = { ...ctx, details: text, freeDays };
      const { offers } = compose([answer({ events: [kurs] })], firstReading(BEFORE), context);
      const read = offers[0]?.event.schedule;
      return read?.kind === "dates" ? undefined : read?.until;
    };
    expect(endOf("https://beispiel.de/pekip")).toBe("2026-11-11");
    expect(endOf("https://beispiel.de/yoga")).toBe("2026-11-18");
    // Fehlt seine Seite heute, bleibt das Ende offen
    expect(endOf("https://beispiel.de/massage", details.split("\n\n")[0])).toBeUndefined();
  });

  describe("nennt die Antwort die Liste statt der Detailseite", () => {
    const [ONE, TWO] = ["https://beispiel.de/kurs?id=1", "https://beispiel.de/kurs?id=2"];
    const page = [
      ...HEAD,
      "Baby 3–6 Monate",
      "freitags 10.45–11.15 Uhr",
      "Baby 6–12 Monate",
      "freitags 11.15–11.45 Uhr",
    ];
    const about = (n: number, url: string, time: string) =>
      `## Seite ${n}: ${url} (html)\n15.01.2027\n09.04.2027\nFreitag ( ${time} )\n10 Einheiten`;
    const only = about(2, ONE, "10:45 – 11:15");
    const both = [only, about(3, TWO, "11:15 – 11:45")].join("\n\n");
    const off = ["2027-02-12", "2027-03-26", "2027-04-02"];
    const freeDays = Object.fromEntries(off.map((day) => [day, "Ferien"]));
    const course = (title: string, start: string, end: string, url = TEST_PAGE) => {
      const until = { from: "2027-01-15", until: "2027-04-09" };
      const schedule = { kind: "weekly" as const, weekdays: ["FR" as const], start, end, ...until };
      return rawEvent(title, { format: "kurs", url, schedule });
    };
    const early = course("Baby 3–6 Monate", "10:45", "11:15");
    const late = course("Baby 6–12 Monate", "11:15", "11:45");
    /**
     * Bekannte Angebote auf einer ganz neu gelesenen Seite, zu denen das Modell nur `gleich` sagt; `missing` und `gone`
     * sind Detailseiten, die heute oder auf Dauer fehlen
     */
    const reread = (
      events: RawEvent[],
      details: string,
      {
        missing = [],
        gone = [],
        replies = {},
      }: { missing?: string[]; gone?: string[]; replies?: Record<number, KnownReply> } = {},
    ) => {
      const known = { ...Object.fromEntries(events.map((_, i) => [i, same(i === 0 ? "3-4" : "5-6")])), ...replies };
      const reading = { ...firstReading(page), events, asked: new Set(events.keys()) };
      return compose([answer({ known })], reading, { ...ctx, freeDays, details, absent: { unknown: missing, gone } });
    };
    const read = (r: ReturnType<typeof compose>) => r.offers.map(({ event }) => [event.url, event.schedule]);
    /** Was die Detailseite zu den Terminen sagt: zehn, also fallen die drei freien Tage aus */
    const fitted = (e: RawEvent) =>
      ({ ...e.schedule, count: 10, skipHolidays: false, except: off }) as typeof e.schedule;

    it("findet der Code sie an Tag und Uhrzeit und liest die Anzahl dort", () => {
      const wanted = [
        [ONE, fitted(early)],
        [TWO, fitted(late)],
      ];
      const known = reread([early, late], both);
      expect(read(known)).toEqual(wanted);
      expect(known.notes).toEqual([
        `K1 („${early.title}“): Detailseite nach Tag und Uhrzeit ${ONE}`,
        `K2 („${late.title}“): Detailseite nach Tag und Uhrzeit ${TWO}`,
      ]);
      const events = [early, late].map((e, i) => newOffer(e.title, i === 0 ? "3-4" : "5-6", e));
      const fresh = compose([answer({ events })], firstReading(page), { ...ctx, freeDays, details: both });
      expect(read(fresh)).toEqual(wanted);
    });

    describe("steht auf der Liste etwas, das nur seine Seite nennt, etwa die Kursnummer", () => {
      const listed = [...HEAD, "Baby-Yoga", "Kurs 271-1", "Baby-Yoga", "Kurs 271-2"];
      const at = (n: number, url: string) =>
        `## Seite ${n}: ${url} (html)\nBaby-Yoga\nKurs 271-${n - 1}\nBeginn\n15.01.2027\n10:45 Uhr`;
      const both = [at(2, ONE), at(3, TWO)].join("\n\n");
      const yoga = (title: string, url = TEST_PAGE) => course(title, "10:45", "11:15", url);
      const [first, second] = [yoga("Baby-Yoga 271-1"), yoga("Baby-Yoga 271-2")];
      const urls = (
        events: RawEvent[],
        details: string,
        absent: Partial<ComposeContext["absent"]> = {},
        page = listed,
      ) => {
        const reading = { ...firstReading(page), events, asked: new Set(events.keys()) };
        const known = Object.fromEntries(events.map((_, i) => [i, same(i === 0 ? "3-4" : "5-6")]));
        const r = compose([answer({ known })], reading, {
          ...ctx,
          details,
          absent: { unknown: [], gone: [], ...absent },
        });
        return r.offers.map((o) => [o.event.url, o.hasOwnPage ?? false]);
      };

      it("bekommt von zwei Kursen zur selben Zeit jeder seine, auch gegen den Link der Antwort", () => {
        const wanted = [
          [ONE, true],
          [TWO, true],
        ];
        expect(urls([first, second], both)).toEqual(wanted);
        expect(urls([yoga(first.title, TWO), yoga(second.title, ONE)], both)).toEqual(wanted);
      });

      it("nennt die Seite eines anderen seine Kursnummer als Ausweichkurs, ist es nicht seine", () => {
        const full = `${at(2, ONE)}\nNoch Plätze frei: Kurs 271-2`;
        // Kurs 1 steht in keinem Angebot, die Seite von Kurs 2 gibt es nicht
        const reading = { ...firstReading(listed), events: [second], asked: new Set([0]) };
        const r = compose([answer({ known: { 0: same("5-6") } })], reading, { ...ctx, details: full });
        expect(r.offers.map((o) => [o.event.url, o.hasOwnPage])).toEqual([[TEST_PAGE, undefined]]);
      });

      it("fehlt heute seine Seite, bleiben die einzeln bekannten Termine, auch wenn die Antwort eine Regel nennt", () => {
        const days = ["2027-01-15", "2027-01-29", "2027-02-05"].map((d) => ({
          start: `${d}T10:45`,
          end: `${d}T11:15`,
        }));
        const known = { ...yoga("Baby-Yoga 271-1", ONE), schedule: { kind: "dates" as const, dates: days } };
        const weekly = { kind: "weekly" as const, weekdays: ["FR" as const], start: "10:45", from: "2027-01-15" };
        const read = (schedule: RawEvent["schedule"], unknown: string[]) => {
          const reading = { ...firstReading(listed), events: [known], asked: new Set([0]) };
          const r = compose([answer({ known: { 0: changed("3-4", { schedule }) } })], reading, {
            ...ctx,
            absent: { unknown, gone: [] },
          });
          return r.offers[0]?.event.schedule;
        };
        expect(read({ ...weekly, count: 10 }, [ONE])).toEqual({ kind: "dates", dates: days });
        expect(read({ ...weekly, count: 10, except: ["2027-01-29"] }, [ONE])).toEqual({
          kind: "dates",
          dates: [days[0], days[2]],
        });
        // Eine andere Reihe, etwa der nächste Durchgang, gilt
        expect(read({ ...weekly, from: "2027-04-09", count: 10 }, [ONE])).toMatchObject({ from: "2027-04-09" });
      });

      it("Titel und Ort genügen nicht: Sie teilt vielleicht ein Kurs, dessen Seite fehlt", () => {
        const page = [...HEAD, "Baby-Yoga", "freitags 10:45 Uhr", "Baby-Yoga", "freitags 10:45 Uhr"];
        // Nur auf Tag und Uhrzeit gestützt gilt der Link nicht als sicher
        expect(urls([first, second], at(2, ONE), {}, page).map(([, isSure]) => isSure)).toEqual([false, false]);
      });

      it("fehlt eine Seite, bekommt ihr Kurs nicht die des Nachbarn, obwohl dort nun allein sein Name steht", () => {
        const only = at(2, ONE);
        expect(urls([first, second], only, { unknown: [TWO] })).toEqual([
          [TEST_PAGE, false],
          [TEST_PAGE, false],
        ]);
        expect(urls([yoga(first.title, ONE), yoga(second.title, TWO)], only, { unknown: [TWO] })[1]).toEqual([
          TWO,
          false,
        ]);
        expect(urls([yoga(first.title, ONE), yoga(second.title, TWO)], only, { gone: [TWO] })[1]?.[0]).not.toBe(ONE);
        // … auch wenn die Antwort sie nennt
        for (const absent of [{ unknown: [TWO] }, { gone: [TWO] }])
          expect(urls([first, yoga(second.title, ONE)], only, absent)[1]).toEqual([TEST_PAGE, false]);
      });
    });

    it("bleibt der Link im Zweifel, wie er ist", () => {
      // Zwei Kurse zur selben Zeit, aber nur eine Seite; oder zwei Seiten zu einem Kurs
      const twin = { ...early, title: "Baby 3–6 Monate, Bahn 2" };
      expect(read(reread([early, twin], only))).toEqual([early, twin].map((e) => [TEST_PAGE, e.schedule]));
      const doubled = [only, about(3, TWO, "10:45 – 11:15")].join("\n\n");
      expect(read(reread([early], doubled))).toEqual([[TEST_PAGE, early.schedule]]);
      const pair = [
        { ...early, url: ONE },
        { ...twin, url: TWO },
      ];
      expect(read(reread(pair, doubled)).map(([url]) => url)).toEqual([ONE, TWO]);
      // Seine Seite nennt keine Uhrzeit, die eines anderen Kurses schon
      const silent = `## Seite 3: ${TWO} (html)\nMitzubringen: ein Handtuch`;
      const linked = { ...early, url: TWO };
      expect(read(reread([linked], [only, silent].join("\n\n")))).toEqual([[TWO, early.schedule]]);
      // Mehrere Vorstellungen, jede mit eigener Seite: Die Liste zeigt alle
      const dates = ["2027-01-15", "2027-01-22"].map((d) => ({ start: `${d}T10:45`, end: `${d}T11:15` }));
      const shows = { kind: "dates" as const, dates };
      const play = { ...early, format: "einmalig" as const, schedule: shows };
      expect(read(reread([play], only))).toEqual([[TEST_PAGE, shows]]);
    });

    it("fehlt heute eine Seite, die sonst niemand verlinkt, ist es vielleicht seine", () => {
      const r = reread([early], only, { missing: [TWO] });
      expect(read(r)).toEqual([[TEST_PAGE, early.schedule]]);
      // Der Hinweis geht auch ans Modell: Die Adresse hielte es für die des Kurses
      expect(r.notes).toEqual([
        `K1 („${early.title}“): ohne Detailseite, solange eine fehlt, die kein anderes Angebot verlinkt`,
      ]);
      // Verlinkt sie ein anderer, ist es dessen Seite, und sein Link bleibt; bis der Kurs wegfällt
      const other = { ...late, url: TWO };
      const missing = [TWO];
      expect(read(reread([early, other], only, { missing }))).toEqual([
        [ONE, fitted(early)],
        [TWO, late.schedule],
      ]);
      expect(read(reread([early, other], only, { missing, replies: { 1: GONE } }))).toEqual([
        [TEST_PAGE, early.schedule],
      ]);
      const linked = compose(
        [answer({ known: { 0: same("3-4") }, events: [newOffer(late.title, "5-6", other)] })],
        { ...firstReading(page), events: [early], asked: new Set([0]) },
        { ...ctx, freeDays, details: only, absent: { unknown: missing, gone: [] } },
      );
      expect(read(linked)[0]).toEqual([ONE, fitted(early)]);
      // Es genügt, wenn die Antwort sie nennt oder die letzte Lesung sie kannte
      for (const [before, said] of [
        [TEST_PAGE, TWO],
        [TWO, TEST_PAGE],
      ] as const) {
        const replies = { 1: changed("5-6", { url: said }) };
        const events = [early, { ...late, url: before }];
        expect(read(reread(events, only, { missing, replies }))[0], said).toEqual([ONE, fitted(early)]);
      }
    });

    it("fehlt seine eigene nur heute, behält er sie, auch wenn das Modell die Liste nennt oder zwei sie teilen", () => {
      const own = { ...early, url: TWO };
      const missing = [TWO];
      expect(read(reread([own], only, { missing }))).toEqual([[TWO, early.schedule]]);
      const replies = { 0: changed("3-4", { url: TEST_PAGE }) };
      const r = reread([own], only, { missing, replies });
      expect([read(r), r.notes]).toEqual([[[TWO, early.schedule]], []]);
      const shared = { ...late, url: TWO };
      expect(read(reread([own, shared], only, { missing }))).toEqual([
        [TWO, early.schedule],
        [TWO, late.schedule],
      ]);
    });

    describe("nennt die Liste den Beginn und das Ende oder die Anzahl, gilt das Übrige weiter", () => {
      const all = fitted(early);
      const off = all.kind === "dates" ? [] : all.except;
      const listed = (
        row: string,
        known: RawEvent["schedule"],
        schedule?: object,
        missing = [TWO],
        over: Partial<Reading> = {},
      ) => {
        const reading = {
          ...firstReading([...page.slice(0, 4), row]),
          events: [{ ...early, url: TWO, schedule: known }],
          ...over,
        };
        const said = schedule && {
          schedule: { ...early.schedule, until: undefined, ...schedule } as RawEvent["schedule"],
        };
        return compose(
          [answer({ known: { 0: said ? changed("3-5", said) : same("3-5") } })],
          { ...reading, asked: new Set([0]) },
          { ...ctx, freeDays, absent: { unknown: missing, gone: [] } },
        ).offers[0]?.event.schedule;
      };

      it.each([
        ["heute fehlt", [TWO]],
        ["es nicht mehr gibt", []],
      ])("ob seine Detailseite %s", (_, missing) => {
        for (const said of [undefined, {}, { count: 10 }]) {
          expect(listed("Beginn 15.01.2027, 10 Einheiten", all, said, missing)).toEqual(all);
          // Kannte die letzte Lesung nur das Ende, verrät die Anzahl, was ausfällt
          expect(listed("Beginn 15.01.2027, 10 Einheiten", early.schedule, said, missing)).toEqual(all);
        }
        for (const said of [undefined, {}, { until: "2027-04-09" }])
          expect(listed("15.01.2027 – 09.04.2027", all, said, missing)).toEqual(all);
      });

      it("eine andere Anzahl gilt ohne das alte Ende, auch wenn nur das bekannt war und sie nicht dazu passt", () => {
        const row = "Beginn 15.01.2027, 8 Einheiten";
        const eight = { ...early.schedule, until: undefined, count: 8 };
        expect(listed(row, all, { count: 8 })).toEqual({ ...eight, except: off });
        expect(listed(row, early.schedule, { count: 8 })).toEqual(eight);
      });

      it("fehlt heute seine Detailseite, ist die Liste der Ausfälle vielleicht nicht vollständig", () => {
        const known = { ...early.schedule, except: ["2027-02-05"] } as RawEvent["schedule"];
        const row = "15.01.2027 – 09.04.2027, am 29.01. kein Kurs";
        const said = { until: "2027-04-09", except: ["2027-01-29"] };
        expect(listed(row, known, said)).toEqual({ ...early.schedule, except: ["2027-01-29", "2027-02-05"] });
        expect(listed(row, known, said, [])).toEqual({ ...early.schedule, except: ["2027-01-29"] });
        // Auch nicht, wenn die Lesung verlangt ist
        const [silent, length, demanded] = [
          row.split(",")[0] ?? "",
          { until: "2027-04-09" },
          { isReread: true as const },
        ];
        expect(listed(silent, known, length, [TWO], demanded)).toEqual(known);
        expect(listed(silent, known, length, [], demanded)).toEqual(early.schedule);
      });
    });

    it("nennt die Antwort dann die eines anderen, gilt weder sie noch, was dort steht", () => {
      const own = { ...early, url: ONE, schedule: fitted(early) };
      const parallel = about(2, TWO, "10:45 – 11:15").replace("09.04.", "05.03.").replace("10 Ein", "7 Ein");
      const schedule = { ...early.schedule, until: "2027-03-05", count: 7 } as RawEvent["schedule"];
      const answered = (from: object) =>
        read(reread([own], parallel, { missing: [ONE], replies: { 0: changed("3-4", { url: TWO, ...from }) } }));
      expect(answered({})).toEqual([[ONE, fitted(early)]]);
      expect(answered({ schedule })).toEqual([[ONE, fitted(early)]]);
    });

    it("beschreibt die genannte Seite einen anderen Kurs, ist es nicht seine", () => {
      const replies = { 0: changed("3-4", { url: TWO }) };
      const right = [
        [ONE, fitted(early)],
        [TWO, fitted(late)],
      ];
      for (const known of [ONE, TWO, TEST_PAGE])
        expect(read(reread([{ ...early, url: known }, late], both, { replies })), known).toEqual(right);
      // Fehlt heute vielleicht seine, bleibt es bei der Liste
      const theirs = about(2, TWO, "11:15 – 11:45");
      const waiting = [[TEST_PAGE, early.schedule], right[1]];
      expect(read(reread([early, { ...late, url: TWO }], theirs, { missing: [ONE], replies }))).toEqual(waiting);
      const events = [early, late].map((e, i) => newOffer(e.title, i === 0 ? "3-4" : "5-6", { ...e, url: TWO }));
      const absent = { unknown: [ONE], gone: [] };
      const fresh = compose([answer({ events })], firstReading(page), { ...ctx, freeDays, details: theirs, absent });
      expect(read(fresh)).toEqual(waiting);
    });

    describe("läuft ein Kurs schon und nennt die Antwort nur den nächsten Termin", () => {
      const next = (e: RawEvent, over = {}) => {
        const schedule = { ...e.schedule, from: "2027-01-22", until: undefined } as RawEvent["schedule"];
        return changed(e === early ? "3-4" : "5-6", { schedule, ...over });
      };
      const [own, other] = [
        { ...early, url: ONE },
        { ...late, url: TWO },
      ];

      it("ist seine Seite weiter seine, auch wenn sie andere Kurse mit Beginn und Uhrzeit nennt", () => {
        const more = `${only}\nWeitere Kurse\nFreitag ( 11:15 – 11:45 ), ab 15.01.2027`;
        const details = [more, about(3, TWO, "11:15 – 11:45")].join("\n\n");
        const url = TEST_PAGE;
        for (const said of [next(early), next(early, { url })])
          expect(read(reread([own, other], details, { replies: { 0: said } }))[0]).toEqual([ONE, fitted(early)]);
      });

      it("findet der Code seine neue Adresse", () => {
        expect(read(reread([early], only, { replies: { 0: next(early) } }))).toEqual([[ONE, fitted(early)]]);
      });

      it("nennt sie ein eigenes Ende, ist es der nächste Durchgang, und die Seite des vorigen ist nicht seine", () => {
        const rest = { from: "2027-04-16", until: "2027-06-25" };
        const now = about(3, TWO, "10:45 – 11:15").replace("15.01.", "16.04.").replace("09.04.", "25.06.");
        const said = { ...early.schedule, ...rest } as RawEvent["schedule"];
        const replies = { 0: changed("3-4", { url: TEST_PAGE, schedule: said }) };
        const [offer] = read(reread([own], `${only}\n\n${now}`, { replies }));
        expect(offer?.[0]).toBe(TWO);
        expect(offer?.[1]).toMatchObject(rest);
      });

      it("ist seine Seite nicht die eines anderen", () => {
        const replies = { 0: changed("3-4", { url: TWO }), 1: next(late) };
        expect(read(reread([own, other], both, { replies })).map(([url]) => url)).toEqual([ONE, TWO]);
      });

      it("gilt seine Uhrzeit von heute: Eine Seite, die nur zur bekannten passt, war die eines anderen", () => {
        const wrong = { ...late, title: early.title, url: TWO };
        const replies = { 0: next(early, { url: TEST_PAGE }) };
        expect(read(reread([wrong, other], both, { replies }))[0]?.[0]).toBe(ONE);
      });
    });

    it("nennt die Antwort nur die Liste, behält er seine bekannte, solange es sie gibt", () => {
      const own = { ...early, url: ONE };
      const replies = { 0: changed("3-4", { url: TEST_PAGE }) };
      // auch wenn eine fehlt, die niemand verlinkt, selbst wenn die Antwort die nennt
      const missing = [TWO];
      for (const r of [
        reread([own], only, { replies }),
        reread([own], only, { missing, replies }),
        reread([own], only, { missing, replies: { 0: changed("3-4", { url: TWO }) } }),
      ])
        expect([read(r), r.notes]).toEqual([[[ONE, fitted(early)]], []]);
      // oder seine nicht sagt, wann er stattfindet
      const silent = `## Seite 2: ${ONE} (html)\n15.01.2027\n09.04.2027\n10 Einheiten`;
      expect(read(reread([own], silent, { replies }))).toEqual([[ONE, fitted(early)]]);
    });

    it("gibt es seine Seite nicht mehr, bekommt er keine andere, auch wenn das Modell die Liste nennt", () => {
      const dead = { ...early, url: TWO };
      expect(read(reread([dead], only, { gone: [TWO] }))).toEqual([[TWO, early.schedule]]);
      const replies = { 0: changed("3-4", { url: TEST_PAGE }) };
      expect(read(reread([dead], only, { gone: [TWO], replies }))).toEqual([[TEST_PAGE, early.schedule]]);
      const relinked = { 0: changed("3-4", { url: TWO }) };
      expect(read(reread([early], only, { gone: [TWO], replies: relinked }))).toEqual([[TWO, early.schedule]]);
      // Für die übrigen Kurse sagt das nichts
      expect(read(reread([early], only, { gone: [TWO] }))).toEqual([[ONE, fitted(early)]]);
    });

    describe("passt sie auch zu einem anderen Angebot, zählt nur eines, das bleibt", () => {
      const twin = { ...early, title: "Baby ab 3 Monate" };
      const PAUSE = "In den Ferien finden unsere Kurse nicht statt.";
      const twins = [
        { event: early, at: [[3, 4]] },
        { event: twin, at: [[5, 6]] },
      ] as const;
      const linkOf = (reading: Reading, ...replies: Array<Record<number, KnownReply>>) =>
        compose(
          replies.map((known) => answer({ known })),
          reading,
          { ...ctx, freeDays, details: only },
        ).offers.map(({ event }) => event.url);

      it("auf einer ganz neu gelesenen Seite gilt `weg`", () => {
        expect(read(reread([early, twin], only, { replies: { 1: GONE } }))).toEqual([[ONE, fitted(early)]]);
      });

      it("steht es unverändert da, bleibt es trotz `weg`", () => {
        const before = [...page, "Bis bald!"];
        const concerned = { concerned: new Set([0, 1]) };
        const reading = followUp(before, [...before, "Unser Haus", PAUSE], twins, concerned);
        expect(linkOf(reading, { 0: same("3-4,9"), 1: GONE })).toEqual([TEST_PAGE, TEST_PAGE]);
      });

      it("steht seine Stelle nicht mehr da, fällt es ohne Antwort weg", () => {
        const now = [...page.slice(0, 4), PAUSE];
        const reading = followUp(page, now, twins, { concerned: new Set([0]) });
        expect(reading.since?.comparison.states[1]).toEqual({ kind: "weg" });
        expect(linkOf(reading, { 0: same("3-5") })).toEqual([ONE]);
      });

      it("auf einer Seite in Teilen fragt der Lauf nach ihm noch einmal, so lange ist es nicht weg", () => {
        const reading = { ...firstReading(page), events: [early, twin], asked: new Set([0, 1]) };
        expect(linkOf(reading, { 0: same("3-4") }, { 1: GONE })).toEqual([TEST_PAGE]);
        expect(linkOf(reading, { 0: same("3-4"), 1: GONE })).toEqual([ONE]);
        const part = compose([answer({ known: { 0: same("3-4") } })], reading, {
          ...ctx,
          freeDays,
          details: only,
          isPart: true,
        });
        expect(part.offers.map(({ event }) => event.url)).toEqual([TEST_PAGE]);
      });

      it("fehlt nur der Teil der Liste, auf dem es stand, behält es der Lauf (Plan 0073)", () => {
        const reading = { ...firstReading(page), events: [early, twin], asked: new Set([0, 1]), missed: new Set([1]) };
        expect(linkOf(reading, { 0: same("3-4") })).toEqual([TEST_PAGE]);
        // Ebenso gehört ihm eine Seite, die heute fehlt
        const events = [early, { ...late, url: TWO }];
        const absent = { unknown: [TWO], gone: [] };
        const r = compose(
          [answer({ known: { 0: same("3-4") } })],
          { ...reading, events },
          { ...ctx, freeDays, details: only, absent },
        );
        expect(read(r)).toEqual([[ONE, fitted(early)]]);
      });
    });

    it("verlinkt das Modell selbst neu, bleibt, was die letzte Lesung wusste und die Seite nicht nennt", () => {
      const link: KnownReply = changed("3-4", { url: ONE });
      const relinked = (event: RawEvent, text: string) =>
        read(reread([event], `## Seite 2: ${ONE} (html)\n${text}`, { replies: { 0: link } }));
      const every = { ...early.schedule, until: undefined, interval: 2 } as RawEvent["schedule"];
      const group = { ...early, format: "regelmaessig" as const, schedule: every };
      expect(relinked(group, "Alle zwei Wochen freitags ( 10:45 – 11:15 )")).toEqual([[ONE, every]]);
      const running = { ...early, schedule: fitted(early) };
      expect(relinked(running, "Freitag ( 10:45 – 11:15 )\n10 Einheiten")).toEqual([[ONE, running.schedule]]);
    });

    it("bekommt der Kurs eine neue Adresse, gilt die neue Seite", () => {
      const linked = { ...early, url: "https://beispiel.de/kurs?id=9", schedule: fitted(early) };
      expect(read(reread([linked], both))).toEqual([[ONE, fitted(early)]]);
      // auch wenn er zugleich eine Woche später beginnt und das Modell nur das sagt
      const later = {
        ...early,
        schedule: { ...early.schedule, from: "2027-01-22", until: "2027-04-16" } as RawEvent["schedule"],
      };
      const moved = about(2, ONE, "10:45 – 11:15").replace("15.01.", "22.01.").replace("09.04.", "16.04.");
      const replies = { 0: changed("3-4", { schedule: later.schedule }) };
      expect(read(reread([linked], moved, { replies }))).toEqual([[ONE, fitted(later)]]);
    });
  });

  it("ob ein Kurs schon läuft, sagt seine eigene Detailseite, nicht die eines anderen", () => {
    const details = [
      "## Seite 2: https://beispiel.de/pekip (html)\nEinstieg jederzeit",
      "## Seite 3: https://beispiel.de/yoga (html)\nBeginn: 23.09.2026",
    ].join("\n\n");
    const schedule = { ...pekip.schedule, from: "2026-10-07" } as RawEvent["schedule"];
    const read = (url: string) => {
      const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule, url });
      return compose([answer({ events: [kurs] })], firstReading(BEFORE), { ...ctx, details });
    };
    expect(read("https://beispiel.de/pekip").offers[0]?.event.format).toBe("regelmaessig");
    const begun = read("https://beispiel.de/yoga");
    expect(begun.offers).toEqual([]);
    expect(begun.notes[0]).toContain("belegt ist nur sein Beginn am 2026-09-23");
  });

  it("ein neuer Kurs bekommt sein Ende ebenso, und ein zweites Lesen ändert nichts daran", () => {
    const page = BEFORE.map((l) => (l === "mittwochs 10 bis 11.30 Uhr" ? "14.10.–11.11., 4 Einheiten" : l));
    const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", from: "2026-10-14" };
    const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule: { ...rule, count: 4, skipHolidays: false } });
    const holidays = { ...ctx, freeDays: { "2026-11-04": "Herbstferien" } };
    const first = compose([answer({ events: [kurs] })], firstReading(page), holidays).offers;
    const fitted = { ...rule, until: "2026-11-11", count: 4, skipHolidays: false, except: ["2026-11-04"] };
    expect(first[0]?.event.schedule).toEqual(fitted);
    const again = { ...firstReading(page), events: first.map((o) => o.event), asked: new Set([0]) };
    const told = answer({ known: { 0: changed("3-4", { price: "98 €" }) } });
    expect(compose([told], again, holidays).offers[0]?.event).toEqual({ ...first[0]?.event, price: "98 €" });
  });

  describe("was in den Ferien gilt, sagen die eigenen Zeilen des Angebots", () => {
    const url = "https://beispiel.de/treff";
    const { schedule: silent } = treff;
    const freeDays = { "2026-11-05": "Herbstferien", "2026-12-31": "Weihnachtsferien" };
    const SENTENCE = [...BEFORE, "In den Schulferien ist kein Treff."];
    const said = (extra: object) => ({ ...silent, ...extra }) as RawEvent["schedule"];
    /** Liest das bekannte Angebot neu; `lines` nennt die Antwort */
    const read = (page: readonly string[], lines: string, extra: object, details = "") => {
      const reading = { ...firstReading(page), events: [{ ...treff, url }], asked: new Set([0]) };
      const told = answer({ known: { 0: changed(lines, { schedule: said(extra) }) } });
      const [offer] = compose([told], reading, { ...ctx, freeDays, details }).offers;
      return { schedule: offer?.event.schedule, pause: offer?.pause };
    };

    it("steht es dort oder auf der Detailseite, gilt die Antwort", () => {
      for (const extra of [{ skipHolidays: true }, { skipHolidays: false }]) {
        expect(read(SENTENCE, "6-7, 9", extra)).toEqual({ schedule: said(extra) });
        const detail = `## Seite 2: ${url} (html)\nAUCH IN DEN FERIEN!`;
        expect(read(BEFORE, "6-7", extra, detail)).toEqual({ schedule: said(extra) });
      }
    });

    it("steht es woanders oder nirgends, bleibt es offen, auch für einen einzelnen Ausfall", () => {
      for (const page of [SENTENCE, BEFORE])
        for (const extra of [{ skipHolidays: true }, { skipHolidays: false }, { except: ["2026-12-31"] }])
          expect(read(page, "6-7", extra)).toEqual({ schedule: silent, pause: "unbelegt" });
      expect(read(BEFORE, "6-7", {})).toEqual({ schedule: silent });
    });

    it("nennen sie Ferien, und die Antwort sagt nichts dazu, fehlt etwas", () => {
      expect(read(SENTENCE, "6-7, 9", {})).toEqual({ schedule: silent, pause: "offen" });
      // Einzelne Ausfälle sagen nicht, dass alle Ferien ausfallen
      const except = { except: ["2026-12-31"] };
      expect(read(SENTENCE, "6-7, 9", except)).toEqual({ schedule: said(except), pause: "offen" });
    });

    it("nennen sie nur bestimmte Ferien, fallen die Termine darin aus, zu den übrigen ist nichts gesagt", () => {
      const page = [...BEFORE, "In den Weihnachtsferien pausiert der Treff."];
      const off = { schedule: said({ except: ["2026-12-31"] }) };
      expect(read(page, "6-7, 9", { skipHolidays: true })).toEqual(off);
      expect(read(page, "6-7, 9", { except: ["2026-12-31"] })).toEqual(off);
      expect(read(page, "6-7, 9", {})).toEqual({ schedule: silent, pause: "offen" });
    });

    it("eine Pause belegt keinen Kursbeginn: Das Modell setzt sonst ihren ersten Tag ein", () => {
      const read = (line: string, from = "2026-12-31", extra = {}) => {
        const kurs = newOffer("Babymassage", "9-10", { format: "kurs", schedule: said({ from, ...extra }) });
        const page = [...BEFORE, "Babymassage donnerstags 15 Uhr", line];
        return compose([answer({ events: [kurs] })], firstReading(page), { ...ctx, freeDays }).offers[0]?.event;
      };
      expect(read("Weihnachtspause 31.12.–6.1.")?.format).toBe("regelmaessig");
      expect(read("Beginn 31.12.")).toMatchObject({ format: "kurs", openEnd: true });
      // Wann es danach losgeht, schon
      const after = read("Nach der Weihnachtspause geht es am 14.01.2027 los, 8 Termine", "2027-01-14", { count: 8 });
      expect(after).toMatchObject({ format: "kurs", schedule: { from: "2027-01-14", count: 8 } });
    });

    it("„auch in den Herbstferien“ ist beantwortet, wenn die Antwort es sagt", () => {
      const page = [...BEFORE, "Auch in den Herbstferien geöffnet"];
      expect(read(page, "6-7, 9", { skipHolidays: false })).toEqual({ schedule: silent });
      expect(read(page, "6-7, 9", {})).toEqual({ schedule: silent, pause: "offen" });
    });

    it("hat das Angebot keinen Termin in den Ferien, ist das alles egal", () => {
      const until = { until: "2026-10-29" };
      expect(read(BEFORE, "6-7", { ...until, skipHolidays: true })).toEqual({ schedule: said(until) });
      expect(read(SENTENCE, "6-7, 9", until)).toEqual({ schedule: said(until) });
    });

    it("eine Annahme aus der letzten Lesung verschwindet, auch wenn sonst alles gleich ist", () => {
      const assumed = { ...treff, schedule: said({ skipHolidays: true }) };
      const reading = { ...firstReading(BEFORE), events: [assumed], asked: new Set([0]) };
      const told = answer({ known: { 0: same("6-7") } });
      expect(compose([told], reading, { ...ctx, freeDays }).offers[0]?.event.schedule).toEqual(silent);
    });

    it("ebenso bei einem Kurs, dessen Ende nur die letzte Lesung kennt", () => {
      const rule = { kind: "weekly" as const, weekdays: ["WE" as const], start: "10:00", from: "2026-09-16" };
      const kurs = {
        ...pekip,
        format: "kurs" as const,
        schedule: { ...rule, until: "2026-12-16", skipHolidays: true },
      };
      const reading = { ...firstReading(BEFORE), events: [kurs], asked: new Set([0]) };
      const told = answer({ known: { 0: changed("3-4", { schedule: { ...rule, from: "2026-10-07" } }) } });
      const { offers, notes } = compose([told], reading, { ...ctx, freeDays: { "2026-11-04": "Herbstferien" } });
      expect(notes).toEqual(["K1 („PEKiP“): wie bei der letzten Lesung: Beginn, Ende"]);
      expect(offers[0]?.event.schedule).toEqual({ ...rule, until: "2026-12-16" });
    });

    it("steht es unverändert da, bleibt es, wie es gelesen wurde", () => {
      const event = { ...treff, schedule: said({ skipHolidays: true }) };
      const now = [...BEFORE, "Neu: Babymassage"];
      const reading = followUp(BEFORE, now, [{ event, at: [[6, 7]] }]);
      expect(compose([answer({})], reading, { ...ctx, freeDays }).offers[0]).toMatchObject({ event });
    });
  });

  describe("läuft ein Kurs, streicht manche Seite seinen Zeitraum: Dann gilt, was die letzte Lesung wusste (ADR 0048)", () => {
    const freeDays = {
      "2026-11-04": "Herbstferien",
      "2026-11-18": "Buß- und Bettag",
      "2026-12-30": "Weihnachtsferien",
      "2027-01-06": "Heilige Drei Könige",
    };
    const OFF = Object.keys(freeDays);
    const rule = {
      kind: "weekly" as const,
      weekdays: ["WE" as const],
      start: "10:00",
      end: "11:30",
      from: "2026-10-07",
    };
    /** „07.10.2026 – 27.01.2027, 13 Einheiten“: Was ausfällt, verrät die Anzahl (`fitCount`) */
    const COURSE = { ...rule, until: "2027-01-27", count: 13, skipHolidays: false, except: OFF };
    type Rule = Partial<Extract<RawEvent["schedule"], { kind: "weekly" }>>;
    const nextIn =
      (over: Partial<Reading>) =>
      (line: string, before: Rule, reply = same("3-4"), day = "2026-11-30", ...others: string[]) => {
        const event = { ...pekip, format: "kurs" as const, schedule: { ...rule, ...before } };
        const lines = [...HEAD, "PEKiP mittwochs 10:00–11:30 Uhr", line, ...others];
        const reading = { ...firstReading(lines), events: [event], ...over };
        const horizon = { from: day, to: "2027-11-30" };
        const r = compose(
          [answer({ known: { 0: reply } })],
          { ...reading, asked: new Set([0]) },
          { ...ctx, freeDays, horizon },
        );
        const { format, schedule } = r.offers[0]?.event ?? {};
        return { format, schedule, pause: r.offers[0]?.pause };
      };
    const next = nextIn({});
    const kept = (schedule: Rule, pause?: "unbelegt") => ({
      format: "kurs",
      schedule: { ...rule, ...schedule },
      pause,
    });

    it.each([
      "13 Einheiten, Einstieg möglich",
      "Einstieg jederzeit möglich",
      "noch bis 27.1., Restplätze",
      // Wie lange er geht, steht auf seiner Detailseite, und die fehlt heute
      "ab 7.10.2026, Restplätze",
      "ab 7.10.2026, 1x wöchentlich eine Stunde",
      "ab 7.10.2026, 1 Einheit dauert 90 Minuten",
      "ab 7.10.2026, 2x wöchentlich, dazu 2 Schnupperstunden",
    ])("„%s“: Zeitraum, Anzahl und Ausfälle bleiben, auch in den Ferien", (line) => {
      for (const day of ["2026-11-30", "2026-12-28"]) expect(next(line, COURSE, undefined, day)).toEqual(kept(COURSE));
      // ebenso aus der Zeit vor Plan 0071, da stand es kürzer da
      const { except: _, ...counted } = { ...COURSE, skipHolidays: true };
      expect(next(line, counted)).toEqual(kept(counted));
      const total = { count: 13, except: ["2026-12-30"] };
      expect(next(line, total)).toEqual(kept(total));
      // Kannte sie nur das Ende, verrät eine Anzahl, die dasteht, was ausfällt
      const ended = { until: "2027-01-27", except: ["2026-12-30"] };
      expect(next(line, ended)).toEqual(kept(line.startsWith("13 Einheiten") ? COURSE : ended));
    });

    it("auch wenn die Antwort neue Termine nennt, aber kein Ende, oder nur eine andere Uhrzeit", () => {
      const line = "13 Einheiten, Einstieg möglich";
      const said = (over: Rule) => changed("3-4", { schedule: { ...rule, ...over } });
      expect(next(line, COURSE, said({ from: "2026-12-02", count: 13 }))).toEqual(kept(COURSE));
      expect(next(line, COURSE, said({ from: "2026-12-02" }))).toEqual(kept(COURSE));
      expect(next(line, COURSE, said({ ...COURSE, start: "09:45" }))).toEqual(kept({ ...COURSE, start: "09:45" }));
    });

    describe("lässt die Antwort weg, was heute nicht dasteht, gilt es weiter", () => {
      // Der Beginn steht da, die Länge nicht: Vielleicht fehlt heute seine Detailseite
      const line = "ab 7.10.2026, wenige Plätze";
      const said = (over: Rule) => changed("3-4", { schedule: { ...rule, ...over } });
      const { until, count, except, skipHolidays } = COURSE;
      const without = (...days: string[]) => except.filter((d) => !days.includes(d));

      it.each<Rule>([
        {},
        { until },
        { count },
        { until, count },
        { until, skipHolidays },
        { except: OFF.slice(0, 2) },
        // Läuft er schon, nennt das Modell manchmal den nächsten Termin
        { from: "2026-12-02" },
        { from: "2026-12-02", until },
      ])("Beginn, Ende, Anzahl und Ausfälle, auch bei einer neuen Uhrzeit: %j", (over) => {
        for (const start of [rule.start, "09:45"])
          expect(next(line, COURSE, said({ ...over, start }))).toEqual(kept({ ...COURSE, start }));
      });

      it("auch wie lange ein Termin dauert, außer es steht da", () => {
        const open = { end: undefined };
        expect(next(line, COURSE, said(open))).toEqual(kept(COURSE));
        const [start, end] = ["09:45", "11:15"];
        expect(next(line, COURSE, said({ ...open, start }))).toEqual(kept({ ...COURSE, start, end }));
        expect(next(`${line}, 60 Minuten`, COURSE, said(open))).toEqual(kept({ ...COURSE, end: "11:00" }));
        // ebenso, wenn die Seite die Termine jetzt einzeln nennt
        const days = ["2026-12-02", "2026-12-16"];
        const dated = (ending: object) => ({
          kind: "dates" as const,
          dates: days.map((day) => ({ start: `${day}T10:00`, ...ending })),
        });
        const listed = changed("3-4", { schedule: dated({}) });
        const { schedule } = next("Mi 2.12.2026, Mi 16.12.2026", COURSE, listed);
        expect(schedule).toEqual({
          kind: "dates",
          dates: days.map((d) => ({ start: `${d}T10:00`, end: `${d}T11:30` })),
        });
      });

      it.each([rule.from, "2026-12-02"])("ein neues Ende gilt, der Rest bleibt; Beginn der Antwort: %s", (from) => {
        const reply = said({ from, until: "2027-01-20" });
        expect(next("ab 7.10.2026, letztes Mal am 20.1.", COURSE, reply)).toEqual(
          kept({ until: "2027-01-20", except }),
        );
      });

      it("eine neue Anzahl gilt ab dem Beginn der Antwort, wenn er irgendwo steht, sonst bleiben die bekannten Termine", () => {
        const from = "2026-12-02";
        const reply = said({ from, count: 5 });
        expect(next("noch 5 Termine", COURSE, reply)).toEqual(kept(COURSE));
        // Sie kann ab da gezählt sein
        const other = "Yoga ab 2.12.2026, donnerstags 9:00 Uhr";
        expect(next("noch 5 Termine", COURSE, reply, "2026-11-30", other)).toEqual(kept({ from, count: 5, except }));
      });

      it("ein neuer Ausfall kommt dazu; nennt der Text einen bekannten Tag oder seine Ferien, zählt die Antwort", () => {
        const off = said({ except: ["2026-12-09"] });
        expect(next("ab 7.10.2026, am 9.12. kein Kurs", COURSE, off)).toEqual(
          kept({ ...COURSE, except: [...except, "2026-12-09"].sort() }),
        );
        // Dann geht die bekannte Anzahl nicht mehr bis zum bekannten Ende, und es bleibt beim Ende
        expect(next("ab 7.10.2026, auch am 30.12.", COURSE, said({}))).toEqual(
          kept({ until, skipHolidays, except: without("2026-12-30") }),
        );
        expect(next("ab 7.10.2026, in den Herbstferien mit Oma", COURSE, said({}))).toEqual(
          kept({ until, except: without("2026-11-04") }),
        );
        const { except: _, ...paused } = { ...COURSE, skipHolidays: true };
        for (const before of [COURSE, paused])
          expect(next("ab 7.10.2026, auch in den Ferien", before, said({ skipHolidays: false }))).toEqual(
            kept({ until, skipHolidays: false }),
          );
      });

      it.each([
        "ab 7.10.2026, am 30.12. kein Kurs",
        "ab 7.10.2026 (nicht in den Herbstferien)",
        "7.10.2026 bis 27.1.2027, nicht in den Herbstferien",
        "ab 7.10.2026, Weihnachtsferien 30.12.–6.1.",
        "ab 7.10.2026 (nicht an Feiertagen)",
      ])("„%s“: Was er absagt, fällt weiter aus, auch wenn die Antwort es weglässt", (text) => {
        expect(next(text, COURSE, said({}))).toEqual(kept(COURSE));
      });

      it("auch neben Beginn, Ende und Anzahl", () => {
        const known = { until, count: 12, skipHolidays, except: [...except, "2026-12-09"].sort() };
        const text = "7.10.2026 bis 27.1.2027, 12 Einheiten, am 9.12. kein Kurs";
        for (const from of [rule.from, "2026-12-02"])
          expect(next(text, known, said({ from, until, count: 12 }))).toEqual(kept(known));
      });

      it("auch bei einer Gruppe, und wenn das Modell sie jetzt für einen Kurs hält; schweigt er, zählt die Antwort", () => {
        const group = { ...rule, except: ["2026-12-09"] };
        const from = (format: RawEvent["format"]) =>
          nextIn({ events: [{ ...pekip, format, schedule: group } as RawEvent] });
        const moved = said({ start: "09:45" });
        const { schedule } = from("regelmaessig")("ab 7.10.2026, am 9.12. kein Treff", {}, moved);
        expect(schedule).toEqual({ ...group, start: "09:45" });
        expect(from("regelmaessig")("ab 7.10.2026, auch am 9.12.", {}, moved).schedule).toEqual({
          ...rule,
          start: "09:45",
        });
        expect(from("regelmaessig")("ab 7.10.2026", {}, moved).schedule).toEqual({ ...rule, start: "09:45" });
        // Läuft er schon, steht der nächste Termin da
        const course = changed("3-4", { format: "kurs", schedule: { ...rule, from: "2026-12-02", until } });
        const text = "7.10.2026 bis 27.1.2027, 12 Einheiten, am 9.12. kein Kurs";
        const whole = { until, count: 12, skipHolidays, except: [...except, "2026-12-09"].sort() };
        expect(from("regelmaessig")(text, {}, course)).toEqual(kept(whole));
      });

      it("nennt er heute andere Tage in der Schulzeit, gelten für die noch kommenden nur die", () => {
        const off = ["2026-11-04", "2026-12-02"];
        const text = "7.10.2026 bis 27.1.2027 (am 9.12. kein Kurs)";
        const moved = said({ until, except: ["2026-12-09"] });
        expect(next(text, { until, except: off }, moved)).toEqual(
          kept({ until, except: ["2026-11-04", "2026-12-09"] }),
        );
        const both = [...off, "2026-12-09"];
        // Der 2.12. ist vorbei
        expect(next(text, { until, except: off }, moved, "2026-12-03")).toEqual(kept({ until, except: both }));
        // Nur die Antwort nennt einen anderen, oder der bekannte steht noch da
        expect(next("7.10.2026 bis 27.1.2027", { until, except: off }, moved)).toEqual(kept({ until, except: both }));
        const still = "7.10.2026 bis 27.1.2027, am 2.12. und 9.12. kein Kurs";
        expect(next(still, { until, except: off }, moved)).toEqual(kept({ until, except: both }));
        // Ein freier Tag sagt nichts über die in der Schulzeit
        const holiday = said({ until, except: ["2026-12-30"] });
        expect(next("7.10.2026 bis 27.1.2027, am 30.12. kein Kurs", { until, except: off }, holiday)).toEqual(
          kept({ until, except: [...off, "2026-12-30"] }),
        );
      });

      it("liest der Lauf die Seite auf Verlangen neu, bleibt kein Tag in der Schulzeit, der heute nicht dasteht", () => {
        // Der 4.11. liegt in den Ferien und der 23.12. direkt davor: Dass sie ausfallen, folgt manchmal nur aus der Anzahl
        const known = { until, except: ["2026-11-04", "2026-12-02", "2026-12-23"] };
        const line = "7.10.2026 bis 27.1.2027";
        const reread = nextIn({ isReread: true });
        expect(next(line, known, said({ until }))).toEqual(kept(known));
        expect(reread(line, known, said({ until }))).toEqual(kept({ until, except: ["2026-11-04", "2026-12-23"] }));
        expect(reread(`${line}, am 2.12. kein Kurs`, known, said({ until }))).toEqual(kept(known));
      });

      it("kannte sie nur das Ende, zählt eine Anzahl, die mit dem Beginn dasteht; das Ende nur, wenn es dazu passt", () => {
        const known = { until };
        expect(next("ab 7.10.2026, 13 Einheiten", known, said({ count: 13 }))).toEqual(kept(COURSE));
        for (const count of [10, 20])
          expect(next(`ab 7.10.2026, ${count} Einheiten`, known, said({ count }))).toEqual(kept({ count }));
        // Ohne Beginn ist es vielleicht nur der Rest, oder sie gilt fürs ganze Jahr
        for (const count of [10, 20])
          for (const others of [[], ["Yoga ab 7.10.2026, donnerstags 9:00 Uhr"]])
            expect(next(`${count} Einheiten`, known, said({ count }), "2026-11-30", ...others)).toEqual(kept(known));
        // Zwischen dem, was ohne und mit freien Tagen möglich ist, bleibt offen, was ausfällt
        expect(next("ab 7.10.2026, 16 Einheiten", known, said({ count: 16 }))).toEqual(kept(known));
      });

      it("nennt sein Text alles selbst, zählt von der Antwort nur eine Anzahl, die dasteht", () => {
        expect(next("7.10.2026 bis 27.1.2027, 13 Einheiten", COURSE, said({ count: 20 }))).toEqual(kept(COURSE));
        // Der Beginn liegt nur im genannten Zeitraum, und neben der neuen Anzahl steht noch eine
        const text = "5.10.2026 bis 29.1.2027, 14 Einheiten, davon 3 Einheiten im Wasser";
        const span = { from: "2026-10-05", until: "2027-01-29" };
        expect(next(text, COURSE, said({ count: 14 }))).toEqual(
          kept({ ...span, count: 14, skipHolidays, except: ["2026-12-23", "2026-12-30", "2027-01-06"] }),
        );
      });

      it("auch wenn die Antwort die Wochentage anders ordnet", () => {
        const twice = { ...COURSE, weekdays: ["WE" as const, "TH" as const], count: 26 };
        const weekdays = ["TH" as const, "WE" as const];
        expect(next(line, twice, said({ weekdays }))).toEqual(kept({ ...twice, weekdays }));
      });

      it("auch in einem Kurs, den die Antwort für neu hält", () => {
        const schedule = { ...rule, from: "2026-12-02" };
        const read = (text: string) => {
          const event = { ...pekip, format: "kurs" as const, schedule: { ...rule, ...COURSE } };
          const reading = { ...firstReading([...HEAD, "PEKiP mittwochs 10:00–11:30 Uhr", text]), events: [event] };
          const events = [newOffer("PEKiP", "3-4", { format: "kurs", schedule })];
          const horizon = { from: "2026-11-30", to: "2027-11-30" };
          return compose([answer({ events })], reading, { ...ctx, freeDays, horizon }).offers[0]?.event.schedule;
        };
        expect(read(line)).toEqual({ ...rule, ...COURSE });
        const held = { ...rule, until, skipHolidays, except: without("2026-12-30") };
        expect(read("ab 7.10.2026, auch am 30.12.")).toEqual(held);
      });

      it.each<[string, string, Rule]>([
        ["an einem anderen Wochentag", "ab 7.10.2026", { weekdays: ["TH"] }],
        ["mit neuem Beginn", "Neu ab 2.12.2026", { from: "2026-12-02", start: "09:45" }],
        ["nach seinem Ende", "Einstieg möglich", { from: "2027-02-03", start: "09:45" }],
        ["schon vorher", "Einstieg möglich", { from: "2026-09-30", start: "09:45" }],
      ])("%s ist es eine andere Reihe", (_, text, over) => {
        const { schedule } = next(text, COURSE, said(over));
        for (const field of ["until", "count", "except"]) expect(schedule).not.toHaveProperty(field);
      });

      it("nennt sie dazu weder Ende noch Anzahl und haben beide einen Termin gemeinsam, gelten die bekannten", () => {
        expect(next("Neu ab 2.12.2026", COURSE, said({ from: "2026-12-02" }))).toEqual(kept(COURSE));
        expect(next("Einstieg möglich", COURSE, said({ from: "2026-09-30" }))).toEqual(kept(COURSE));
      });

      it.each<[string, Rule, Rule?]>([
        ["2.12.2026 bis 31.3.2027", { until: "2027-03-31" }],
        ["2.12.2026 bis 31.3.2027, 18 Einheiten", { until: "2027-03-31", count: 18 }, { skipHolidays: false }],
        ["ab 2.12.2026, 13 Einheiten", { count: 13 }],
        ["2.12.2026 bis 27.1.2027, 9 Einheiten", { until, count: 9 }, { skipHolidays: false }],
      ])("„%s“ ist der nächste Durchgang: Was im vorigen ausfiel, zählt nicht", (text, over, fitted) => {
        const rest = { from: "2026-12-02", ...over };
        expect(next(text, COURSE, said(rest))).toEqual(kept({ ...rest, ...fitted }));
        // auch wenn die Antwort sie aus dem bekannten Stand übernimmt
        expect(next(text, COURSE, said({ ...rest, except })).schedule).toEqual({ ...rule, ...rest, ...fitted });
      });

      it("auch der Beginn, wenn die letzte Lesung nur die Anzahl kannte und am nächsten Termin ein anderer beginnt", () => {
        const total = { count: 13, except: ["2026-12-30"] };
        const reply = said({ from: "2026-12-02", count: 13 });
        for (const text of ["Einstieg möglich", "13 Einheiten"])
          expect(next(text, total, reply, undefined, "Babymassage ab 2.12.2026")).toEqual(kept(total));
      });
    });

    it("was die Seite heute zu Ausfällen sagt, kommt dazu", () => {
      const reply = changed("3-4", { schedule: { ...rule, from: "2026-12-02", except: ["2026-12-09", "2026-12-30"] } });
      const open = { until: "2027-01-27" };
      const off = { ...open, except: ["2026-12-09", "2026-12-30"] };
      expect(next("Am 9.12. und 30.12. entfällt der Kurs", open, reply)).toEqual(kept(off));
    });

    it("und was sie heute über alle Ferien sagt, gilt vor", () => {
      const reply = changed("3-4", { schedule: { ...rule, from: "2026-12-02", skipHolidays: false } });
      const until = "2027-01-27";
      const said = "Der Kurs findet auch in den Schulferien statt";
      expect(next(said, { until, skipHolidays: true }, reply)).toEqual(kept({ until, skipHolidays: false }));
    });

    it("nur dass er in allen Ferien pausiert, braucht heute einen Beleg, wenn es nicht aus der Anzahl folgt", () => {
      const line = "Einstieg jederzeit möglich";
      expect(next(line, { until: "2027-01-27", skipHolidays: true })).toEqual(
        kept({ until: "2027-01-27" }, "unbelegt"),
      );
      expect(next(line, { count: 13, skipHolidays: true })).toEqual(kept({ count: 13 }, "unbelegt"));
      expect(next("nicht in den Schulferien", { until: "2027-01-27", skipHolidays: true })).toEqual(
        kept({ until: "2027-01-27", skipHolidays: true }),
      );
    });

    it("stehen Beginn, Ende und Anzahl da, entscheidet allein der Text; fehlt eins davon, bleibt ein bekannter Ausfall", () => {
      const before = { ...COURSE, count: 14, except: OFF.slice(0, 3) };
      // Bei 14 Einheiten in 17 Wochen fällt am ehesten die Zeit um Weihnachten aus
      const christmas = ["2026-12-23", "2026-12-30", "2027-01-06"];
      for (const line of ["7.10.2026 bis 27.1.2027, 14 Einheiten", "ab 7.10.2026, 14 Einheiten, letztes Mal am 27.1."])
        expect(next(line, before), line).toEqual(kept({ ...before, except: christmas }));
      for (const line of [
        "7.10.2026 bis 27.1.2027",
        "7.10.2026 bis 27.1.2027, 1 Einheit dauert 90 Min.",
        "ab 7.10.2026, letztes Mal am 27.1.",
        "ab 7.10.2026, 14 Einheiten",
        "bis 27.1.2027, 14 Einheiten",
      ])
        expect(next(line, before), line).toEqual(kept(before));
      // auch zu einem neuen Ende, gleich, wie es dasteht; auf einer Detailseite hat es oft eine eigene Zeile
      const until = "2027-01-20";
      for (const [lines, line] of [
        ["3-4", "7.10.2026 bis 20.1.2027, 13 Einheiten"],
        ["3-4", "ab 7.10.2026, 13 Einheiten, letztes Mal am 20.1."],
        ["3-6", "7.10.2026\n20.1.2027\n13 Einheiten"],
      ] as const) {
        const reply = changed(lines, { schedule: { ...rule, until, count: 13 } });
        expect(next(line, COURSE, reply), line).toEqual(kept({ ...COURSE, until, except: christmas }));
      }
      // Lässt die Antwort ein Ende weg, das nicht als Zeitraum dasteht, kann auch der Code es nicht lesen
      const reply = changed("3-4", { schedule: { ...rule, count: 13 } });
      expect(next("ab 7.10.2026, 13 Einheiten, letztes Mal am 27.1.", COURSE, reply)).toEqual(kept(COURSE));
    });

    it("auch ein Ende, das nur als Zeitraum dasteht und das die Antwort weglässt", () => {
      const reply = changed("3-4", { schedule: { ...rule, count: 14 } });
      const read = { until: "2027-01-20", count: 14, skipHolidays: false, except: ["2026-12-30", "2027-01-06"] };
      expect(next("7.10.2026 bis 20.1.2027, 14 Einheiten", COURSE, reply)).toEqual(kept(read));
    });

    it("sagt er heute einen anderen Tag ab und meldet die Antwort nichts, entscheidet die Anzahl, die dasteht", () => {
      const line = "7.10.2026 bis 27.1.2027, 12 Einheiten, am 25.11. kein Kurs";
      const both = { ...COURSE, count: 12, except: [...OFF, "2026-11-11", "2026-11-25"].sort() };
      expect(next(line, both)).toEqual(kept({ ...both, except: [...OFF, "2026-11-25"].sort() }));
    });

    it("beginnt er anders, ist es der nächste Durchgang, und nichts Bekanntes zählt", () => {
      const all = { from: "2026-10-14", until: "2027-02-03", count: 17 };
      const reply = changed("3-4", { schedule: { ...rule, ...all } });
      expect(next("14.10.2026 bis 3.2.2027, 17 Einheiten", COURSE, reply)).toEqual(
        kept({ ...all, skipHolidays: false }),
      );
    });

    it("nennt er nur ein neues Ende, gilt das, und die Ausfälle bleiben", () => {
      const { count: _, ...open } = COURSE;
      const until = "2027-01-20";
      const reply = changed("3-4", { schedule: { ...COURSE, until } });
      for (const line of ["ab 7.10.2026, letztes Mal am 20.1.", "7.10.2026 bis 20.1.2027"])
        expect(next(line, COURSE, reply), line).toEqual(kept({ ...open, until }));
    });

    it("bei einer Wochengruppe zählt nur, was heute dasteht", () => {
      const schedule = { ...treff.schedule, until: "2027-01-28" } as RawEvent["schedule"];
      const event = { ...treff, schedule: { ...schedule, except: ["2026-12-31"] } as RawEvent["schedule"] };
      const reading = { ...firstReading(BEFORE), events: [event], asked: new Set([0]) };
      const free = { ...ctx, freeDays: { "2026-12-31": "Weihnachtsferien" } };
      const r = compose([answer({ known: { 0: same("6-7") } })], reading, free);
      expect(r.offers[0]?.event.schedule).toEqual(schedule);
    });
  });

  it("aus einem Kurs ohne belegten Beginn wird eine Wochengruppe", () => {
    const schedule = { ...pekip.schedule, from: "2026-10-05" } as RawEvent["schedule"];
    const kurs = newOffer("PEKiP", "3-4", { format: "kurs", schedule });
    const read = (page: readonly string[], over = {}) =>
      run(firstReading(page), answer({ events: [{ ...kurs, ...over }] })).offers[0]?.event;
    expect(read(BEFORE)).toMatchObject({ format: "regelmaessig", schedule });
    // steht der Beginn da, bleibt es ein Kurs
    const stated = { schedule: { ...schedule, from: "2026-10-14", until: "2026-12-16" } };
    expect(read([...BEFORE, "14.10. bis 16.12.2026"], stated)).toMatchObject({ format: "kurs", ...stated });
  });

  it("ein Angebot erst ab 3 Jahren gehört nicht dazu, auch wenn das Modell es aufnimmt oder schon kennt", () => {
    const age = { minMonths: 36, maxMonths: 36 };
    const reading = followUp(BEFORE, BEFORE, [{ event: { ...pekip, age }, at: [[3, 4]] }]);
    const r = run(reading, answer({ events: [newOffer("Krabbeltreff", "6-7", { ...treff, age })] }));
    expect(r.offers).toEqual([]);
    expect([...r.reasons]).toEqual([3, 4, 6, 7].map((n) => [n, "ab-3"]));
    expect(r.notes).toEqual(["events.0 („Krabbeltreff“): erst ab 3 Jahren, entfällt"]);
    const young = { minMonths: 18, maxMonths: 36 };
    expect(
      run(firstReading(BEFORE), answer({ events: [newOffer("PEKiP", "3-4", { age: young })] })).offers,
    ).toHaveLength(1);
  });

  it("findet es an einem Ort statt, den der Katalog nicht kennt, entfällt es: Am Hauptort stünde es falsch", () => {
    const page = [...BEFORE.slice(0, 4), "Geleitsgasse 4, 90762 Fürth", ...BEFORE.slice(5)];
    const events = [newOffer("PEKiP", "3-5"), newOffer("Krabbeltreff", "6-7", treff)];
    const r = run(firstReading(page), answer({ events }));
    expect(placed(r)).toEqual([["Krabbeltreff", "6,7"]]);
    expect([...r.reasons]).toEqual([3, 4, 5].map((n) => [n, "fremd"]));
    expect(r.notes).toEqual(["events.0 („PEKiP“): Postleitzahl 90762 gehört zu keinem Ort im Katalog, entfällt"]);
  });

  it("die Hausanschrift des Anbieters ist kein Spielort: Es bleibt, was den bekannten Ort nennt (Plan 0082)", () => {
    const venues = [{ id: "treff", name: "Pavillon", address: "Winterstraße 22, 90431 Nürnberg" }];
    const show = (place: string) => [
      place,
      "PEKiP",
      "mittwochs 10 bis 11.30 Uhr",
      "Familientreff",
      "Marktplatz 1, 90402 Nürnberg",
    ];
    const events = [
      newOffer("PEKiP", "3-7", { venueId: "treff" }),
      newOffer("PEKiP groß", "8-12", { venueId: "treff" }),
    ];
    const reading = firstReading([...HEAD, ...show("Pavillon"), ...show("Großes Haus")]);
    const r = compose([answer({ events })], reading, { ...ctx, venues });
    expect(placed(r)).toEqual([["PEKiP", "3,4,5,6,7"]]);
    expect(r.notes).toEqual(["events.1 („PEKiP groß“): Postleitzahl 90402 gehört zu keinem Ort im Katalog, entfällt"]);
  });

  describe("wer ein bekanntes Angebot bestätigt, hat seinen Ort nicht verglichen", () => {
    const venues = [
      { id: "familientreff-beispiel-haus", name: "Familientreff", address: "Winterstraße 22, 90431 Nürnberg" },
      { id: "halle", name: "Turnhalle Nord", address: "Sommerweg 3, 90431 Nürnberg" },
      { id: "park", name: "Parkwiese", address: "Seeufer, Nürnberg" },
    ];
    const before = [placeBefore("K1", "PEKiP", [3, 4, 5])];
    const read = (line: string, reply: KnownReply | undefined, known = [pekip], over: Partial<ComposeContext> = {}) => {
      const page = { ...firstReading([...BEFORE.slice(0, 4), line]), events: known, asked: new Set([0]) };
      const events = reply ? [] : [newOffer("PEKiP", "3-5")];
      const said = answer({ events, ...(reply ? { known: { 0: reply } } : {}) });
      const r = compose([{ ...said, before }], page, { ...ctx, venues, ...over });
      return [r.offers[0]?.event.venueId, ...r.notes];
    };

    it("nennen seine Zeilen genau einen anderen, gilt der", () => {
      const note = "K1 („PEKiP“): Ort nach seinen Zeilen halle statt familientreff-beispiel-haus";
      expect(read("Turnhalle Nord", same("3-5"))).toEqual(["halle", note]);
      expect(read("Sommerweg 3", changed("3-5", { price: "9 €" }))).toEqual(["halle", note]);
    });

    it("steht auch die eigene Straße da, kein Ort oder zwei andere, bleibt er", () => {
      for (const line of ["Winterstr. 22, bei Regen Turnhalle Nord", "im großen Saal", "Turnhalle Nord oder Parkwiese"])
        expect(read(line, same("3-5")), line).toEqual(["familientreff-beispiel-haus"]);
    });

    it("nennen sie auch den eigenen beim Namen, entscheiden die Zeilen mit Tag und Uhrzeit", () => {
      const at = (slot: string, line = "Anmeldung beim Familientreff") => {
        const page = { ...firstReading([...HEAD, "PEKiP", slot, line]), events: [pekip], asked: new Set([0]) };
        const said = { ...answer({ known: { 0: same("3-5") } }), before };
        const [offer] = compose([said], page, { ...ctx, venues }).offers;
        expect(offer?.isPlaced).toBe(offer?.event.venueId === "halle" ? true : undefined);
        return offer?.event.venueId;
      };
      const slot = "mittwochs 10 bis 11.30 Uhr";
      expect(at(`${slot}, Turnhalle Nord`)).toBe("halle");
      expect(at(slot, "Familientreff und Turnhalle Nord")).toBe("familientreff-beispiel-haus");
      // Eine Zeile nennt ihn, eine nicht: Dann gilt er vielleicht nur fürs Büro oder für einen Termin
      for (const line of ["Anmeldung: Turnhalle Nord, Mo–Fr 10–12 Uhr", "Mi 14.10.2026, 10 Uhr: Turnhalle Nord"]) {
        expect(at(`${slot}, Familientreff`, line), line).toBe("familientreff-beispiel-haus");
        expect(at(`${slot} im Haus`, `Familientreff. ${line}`), line).toBe("familientreff-beispiel-haus");
      }
    });

    it("in einer Sammelzeile gehört der Ort vielleicht zu dem Angebot, das dort steht", () => {
      const slots = ["Für Babys ab 3 Monaten", "Mittwoch: 10 Uhr PEKiP, 11.30 Uhr Turnen in der Turnhalle Nord"];
      const now = [...HEAD, "PEKiP im Familientreff", ...slots];
      const later = { ...pekip.schedule, start: "11:30", end: "12:30" } as RawEvent["schedule"];
      const venueAfter = (reading: Reading, said: Parameters<typeof answer>[0] = {}) => {
        const reply = answer({ ...said, known: { 0: same("3-5"), ...said.known } });
        const asked = { ...reply, before: [placeBefore("K1", "PEKiP", [3, 4, 5])] };
        const r = compose([asked], reading, { ...ctx, venues });
        expect(r.errors).toEqual([]);
        return r.offers.find((o) => o.event.title === "PEKiP")?.event.venueId;
      };
      const beside = (venueId: string) => {
        const turnen = rawEvent("Turnen", { venueId, schedule: later });
        const both = { ...firstReading(now), events: [pekip, turnen], asked: new Set([0, 1]) };
        const alone = { ...firstReading(now), events: [pekip], asked: new Set([0]) };
        const last = [
          { event: pekip, at: [[3, 5]] },
          { event: turnen, at: [[5, 5]] },
        ] as const;
        const unchanged = followUp([...HEAD, "PEKiP", ...slots], now, last);
        expect(unchanged.since?.comparison.states[1]?.kind).toBe("unveraendert");
        return [
          venueAfter(both, { known: { 1: same("5") } }),
          venueAfter(alone, { events: [newOffer("Turnen", "5", turnen)] }),
          venueAfter(unchanged),
          // Diese Antwort setzt es erst um und schweigt zu dem hier
          venueAfter(both, { known: { 1: changed("5", { venueId: "halle" }) } }),
        ];
      };
      const haus = "familientreff-beispiel-haus";
      expect(beside("halle")).toEqual([haus, haus, haus, haus]);
      expect(beside(haus)).toEqual(["halle", "halle", "halle", haus]);
    });

    it("lässt die Antwort die Zeile mit einem der Orte weg, ist nichts entschieden", () => {
      const at = (...lines: string[]) => {
        const page = { ...firstReading([...HEAD, "PEKiP", ...lines]), events: [pekip], asked: new Set([0]) };
        const said = { ...answer({ known: { 0: same("3-4") } }), before };
        return compose([said], page, { ...ctx, venues }).offers[0]?.event.venueId;
      };
      expect(at("Turnhalle Nord", "mittwochs 10 bis 11.30 Uhr")).toBe("halle");
      expect(at("Turnhalle Nord", "Familientreff")).toBe("familientreff-beispiel-haus");
      expect(at("mittwochs 10 bis 11.30 Uhr", "Turnhalle Nord")).toBe("familientreff-beispiel-haus");
    });

    it("auch die eigene Detailseite zählt", () => {
      const at = (text: string) =>
        read("Bis bald!", same("3-5"), [pekip], { details: `## Seite 2: ${TEST_PAGE} (html)\n${text}` });
      expect(at("Turnhalle Nord")[0]).toBe("halle");
      expect(at("Turnhalle Nord, Winterstraße 22")[0]).toBe("familientreff-beispiel-haus");
      // Steht auch der eigene beim Namen da, zählt ihre Zeile mit Tag und Uhrzeit
      const page = { ...firstReading([...HEAD, "PEKiP im Familientreff"]), events: [pekip], asked: new Set([0]) };
      const said = { ...answer({ known: { 0: same("3") } }), before: [placeBefore("K1", "PEKiP", [3])] };
      const details = `## Seite 2: ${TEST_PAGE} (html)\nmittwochs 10 bis 11.30 Uhr, Turnhalle Nord`;
      expect(compose([said], page, { ...ctx, venues, details }).offers[0]?.event.venueId).toBe("halle");
    });

    it("hat das Modell davon nie erfahren, setzt der Code nichts", () => {
      const page = { ...firstReading([...BEFORE.slice(0, 4), "Turnhalle Nord"]), events: [pekip], asked: new Set([0]) };
      const lines = [3, 4, 5];
      const others = [placeBefore("K2", "Krabbeltreff", lines), placeBefore("K1", "PEKiP", lines, { isAsked: false })];
      for (const other of [undefined, ...others]) {
        const said = { ...answer({ known: { 0: same("3-5") } }), ...(other ? { before: [other] } : {}) };
        const r = compose([said], page, { ...ctx, venues });
        expect(r.offers[0]?.event.venueId).toBe("familientreff-beispiel-haus");
      }
    });

    it("steht dort schon eine Gruppe mit demselben Titel, bleibt er: Der Build könnte beide nicht unterscheiden", () => {
      const twin = rawEvent("PEKiP", { venueId: "halle" });
      expect(read("Turnhalle Nord", same("3-5"), [pekip, twin])[0]).toBe("familientreff-beispiel-haus");
      // auch eine, die erst diese Antwort so nennt: eine neue, oder eine bekannte mit neuem Titel
      const page = { ...firstReading([...BEFORE.slice(0, 4), "Turnhalle Nord"]), events: [pekip], asked: new Set([0]) };
      const venueAfter = (said: ReadAnswer, events = [pekip]) =>
        compose([{ ...said, before }], { ...page, events }, { ...ctx, venues }).offers[0]?.event.venueId;
      const fresh = newOffer("PEKiP", "4", { venueId: "halle" });
      expect(venueAfter(answer({ events: [fresh], known: { 0: same("3-5") } }))).toBe("familientreff-beispiel-haus");
      const other = rawEvent("Babygruppe", { venueId: "halle" });
      const renamed = answer({ known: { 0: same("3-5"), 1: changed("4", { title: "PEKiP" }) } });
      expect(venueAfter(renamed, [pekip, other])).toBe("familientreff-beispiel-haus");
      const own = answer({ known: { 0: changed("3-5", { title: "Babygruppe" }) } });
      expect(venueAfter(own, [pekip, other])).toBe("familientreff-beispiel-haus");
    });

    it("mit dem Ort geht nicht verloren, was die letzte Lesung über das Ende wusste", () => {
      const kurs = rawEvent("PEKiP", {
        format: "kurs",
        schedule: {
          kind: "weekly",
          weekdays: ["WE"],
          start: "10:00",
          end: "11:30",
          from: "2026-10-07",
          until: "2026-12-16",
        },
      });
      const page = { ...firstReading([...BEFORE.slice(0, 4), "Turnhalle Nord"]), events: [kurs], asked: new Set([0]) };
      const { schedule: old } = kurs;
      const { until: _, ...schedule } = old.kind === "weekly" ? old : { ...old, until: undefined };
      const said = answer({
        known: { 0: changed("3-5", { schedule: schedule as RawEvent["schedule"], venueId: "halle" }) },
      });
      expect(compose([said], page, { ...ctx, venues }).offers[0]?.event).toMatchObject({
        venueId: "halle",
        format: "kurs",
        schedule: { until: "2026-12-16" },
      });
    });

    it("nennt die Antwort selbst einen, gilt der, auch bei einem neuen Angebot", () => {
      expect(read("Turnhalle Nord", changed("3-5", { venueId: "park" }))).toEqual(["park"]);
      expect(read("Turnhalle Nord", undefined)).toEqual(["familientreff-beispiel-haus"]);
    });
  });

  it("findet es nur alle zwei Wochen statt, muss ein Tag dastehen: Sonst läge jeder Termin womöglich daneben", () => {
    const { schedule } = pekip;
    const rule = schedule.kind === "weekly" ? { ...schedule, interval: 2, from: "2026-10-07" } : schedule;
    const read = (line: string) => {
      const page = [...HEAD, "PEKiP", line, "Krabbeltreff", "donnerstags 15 Uhr"];
      const events = [newOffer("PEKiP", "3-4", { schedule: rule }), newOffer("Krabbeltreff", "5-6", treff)];
      return run(firstReading(page), answer({ events }));
    };
    const unknown = read("alle zwei Wochen mittwochs 10 bis 11.30 Uhr");
    expect(placed(unknown)).toEqual([["Krabbeltreff", "5,6"]]);
    expect([...unknown.reasons]).toEqual([3, 4].map((n) => [n, "ohne-termin"]));
    expect(unknown.notes).toEqual([
      "events.0 („PEKiP“): findet nicht jede Woche statt, und in welchen, steht nicht da, entfällt",
    ]);
    const shifted = read("alle zwei Wochen mittwochs 10 bis 11.30 Uhr, wieder am 14.10.");
    expect(shifted.offers[0]?.event.schedule).toMatchObject({ interval: 2, from: "2026-10-14" });
    // An einem Tag, an dem es ausfällt, findet es nicht statt; am letzten vor einer Pause schon
    for (const off of ["am 14.10. geschlossen", "am 14.10. kein Treff", "Vom 5.10. bis 16.10. findet es nicht statt"])
      expect(placed(read(`alle zwei Wochen mittwochs 10 bis 11.30 Uhr, ${off}`)), off).toHaveLength(1);
    const last = read("alle zwei Wochen mittwochs 10 bis 11.30 Uhr, letzter Termin vor der Pause: 28. Oktober 2026");
    expect(last.offers[0]?.event.schedule).toMatchObject({ interval: 2, from: "2026-10-28" });
  });

  it("den Rhythmus eines bekannten Angebots merkt sich der Bestand, auch wenn die Seite den Starttag streicht", () => {
    const { schedule } = pekip;
    const rule = schedule.kind === "weekly" ? { ...schedule, interval: 2, from: "2026-10-14" } : schedule;
    const line = "alle zwei Wochen mittwochs 10 bis 11.30 Uhr";
    const read = (before: string, now: string) => {
      const known = [{ event: { ...pekip, schedule: rule }, at: [[3, 4]] }] as const;
      const reading = followUp([...HEAD, "PEKiP", before], [...HEAD, "PEKiP", now], known);
      return run(reading, answer({ known: { 0: same("3-4") } })).offers[0]?.event.schedule;
    };
    expect(read(`${line}, ab 14.10.`, line)).toEqual(rule);
    // Eine neue Angabe geht vor, aber nur, wenn sich dort etwas geändert hat
    expect(read(`${line}, ab 14.10.`, `${line}, wieder am 21.10.`)).toEqual({ ...rule, from: "2026-10-21" });
    expect(read(`${line}, wieder am 21.10.`, `${line}, wieder am 21.10.`)).toEqual(rule);
    // Wann es nach einer Pause weitergeht, ist eine Angabe, die Pause selbst nicht
    const resumed = "Nach der Herbstpause geht es am 11.11.2026 weiter.";
    expect(read(`${line}, ab 14.10.`, `${line}. ${resumed}`)).toEqual(rule);
    expect(read(`${line}, ab 14.10.`, `${line}. ${resumed.replace("11.11.", "18.11.")}`)).toEqual({
      ...rule,
      from: "2026-11-18",
    });
    const off = "Vom 19.10. bis 30.10. findet die Gruppe nicht statt.";
    expect(read(`${line}, ab 14.10.`, `${line}. ${off}`)).toEqual(rule);
  });

  it("weg und unbeantwortet sind dasselbe: Der Ablauf fragt noch einmal oder lässt es fallen", () => {
    const now = [...HEAD, "Unsere Kurse", "montags 9 Uhr"];
    const reading = followUp(BEFORE, now, KNOWN);
    expect(run(reading, answer({ known: { 0: GONE } }))).toMatchObject({ offers: [], missing: [0, 1] });
  });

  it("ein Angebot ohne Termin ab heute entfällt, seine Zeilen gelten als vorbei", () => {
    const over = rawEvent("Lesefest", {
      format: "einmalig",
      schedule: { kind: "dates", dates: [{ start: "2026-10-01T10:00" }] },
    });
    const page = [...HEAD, "Lesefest", "Do 1.10. 10 Uhr", "Krabbeltreff", "donnerstags 15 Uhr"];
    const reading = followUp(page, page, [
      { event: over, at: [[3, 4]] },
      { event: treff, at: [[5, 6]] },
    ]);
    const r = run(reading, answer({}));
    expect(placed(r)).toEqual([["Krabbeltreff", "5,6"]]);
    expect([...r.reasons]).toEqual([
      [3, "vorbei"],
      [4, "vorbei"],
    ]);
  });
});

describe("compose: Antworten, die der Code nicht glaubt", () => {
  const now = [...BEFORE, "Ab Januar kosten alle Kurse 99 €."];
  const reading = followUp(BEFORE, now, KNOWN);

  it("ein unverändertes Angebot ändert nur, was eine neue Zeile belegt; sie gehört ab jetzt zu ihm", () => {
    const r = run(reading, answer({ known: { 0: changed("3-4, 9", { price: "99 €" }) } }));
    expect(r.offers[0]).toMatchObject({ event: { title: "PEKiP", price: "99 €" }, lines: [3, 4, 9] });
    expect(r.offers[0]?.answer).toBe("bekannt");
    // Nennt die Antwort auch alte Zeilen anderer Angebote, kommen die nicht dazu
    const more = run(reading, answer({ known: { 0: changed("3-7, 9", { price: "99 €" }) } }));
    expect(more.offers[0]?.lines).toEqual([3, 4, 9]);

    const without = run(reading, answer({ known: { 0: changed("3-4", { price: "99 €" }) } }));
    expect(without.offers[0]).toMatchObject({ event: { price: "96 €" }, answer: undefined });
    expect(without.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);
  });

  it("es fällt nur weg, wenn eine neue Zeile etwas absagt", () => {
    const quiet = run(reading, answer({ known: { 0: GONE } }));
    expect(placed(quiet)).toEqual([
      ["PEKiP", "3,4"],
      ["Krabbeltreff", "6,7"],
    ]);
    expect(quiet.notes).toEqual(["K1 („PEKiP“): Antwort ohne neue Zeile, bleibt wie bisher"]);

    const cancelled = run(reading, answer({ known: { 0: GONE }, reasons: { 9: "abgesagt" } }));
    expect(placed(cancelled)).toEqual([["Krabbeltreff", "6,7"]]);
    expect(cancelled.notes).toEqual(["K1 („PEKiP“): abgesagt"]);
  });

  it("eine Verwechslung zählt nicht: Die Zeilen gehören einem anderen Angebot, das unverändert dasteht", () => {
    const gone = [...HEAD, "Krabbeltreff", "donnerstags 15 Uhr", "Bis bald!", "Neu im Januar: freitags 9 Uhr"];
    const afterwards = followUp(BEFORE, gone, KNOWN);
    const wrong = answer({ known: { 0: same("3-4") }, events: [newOffer("Treff für Krabbelkinder", "3-4")] });
    const r = run(afterwards, wrong);
    expect(placed(r)).toEqual([["Krabbeltreff", "3,4"]]);
    expect(r.missing).toEqual([0]);
    expect(r.notes).toEqual([
      "K1 („PEKiP“): Antwort nennt nur Zeilen anderer Angebote, zählt nicht",
      "events.0 („Treff für Krabbelkinder“): steht nur in Zeilen bekannter Angebote, entfällt",
    ]);
  });
});

describe("compose: Die Seite streicht den heutigen Termin schon am Morgen", () => {
  const days = (...starts: string[]): RawEvent["schedule"] => ({
    kind: "dates",
    dates: starts.map((start) => ({ start: `2026-${start}` })),
  });
  const PAGE = [...HEAD, "Offener Treff", "28.9., 5.10. und 12.10., 10 Uhr", "Bis bald!"];
  const now = PAGE.map((l) => (l.startsWith("28.9.") ? "12.10. und 19.10., 10 Uhr" : l));
  const event = rawEvent("Offener Treff", { schedule: days("09-28T10:00", "10-05T10:00", "10-12T10:00") });
  const datesAfter = (schedule: RawEvent["schedule"]) => {
    const reading = followUp(PAGE, now, [{ event, at: [[3, 4]] }]);
    return run(reading, answer({ known: { 0: changed("3-4", { schedule }) } })).offers[0]?.event.schedule;
  };

  it("was bis heute bekannt war, bleibt an derselben Terminliste", () => {
    const all = days("09-28T10:00", "10-05T10:00", "10-12T10:00", "10-19T10:00");
    expect(datesAfter(days("10-12T10:00", "10-19T10:00"))).toEqual(all);
  });

  it("ohne gemeinsamen Termin ist es eine andere Liste, und was danach fehlt, ist abgesagt", () => {
    expect(datesAfter(days("10-12T11:00"))).toEqual(days("10-12T11:00"));
    const next = days("10-05T10:00", "10-12T10:00", "10-19T10:00");
    const reading = followUp(PAGE, now, [{ event: { ...event, schedule: next }, at: [[3, 4]] }]);
    const r = run(reading, answer({ known: { 0: changed("3-4", { schedule: days("10-19T10:00") }) } }));
    expect(r.offers[0]?.event.schedule).toEqual(days("10-05T10:00", "10-19T10:00"));
  });

  it("welche bekannten Termine nach heute der Antwort fehlen, steht für die Rückfrage dabei", () => {
    const omittedBy = (schedule: RawEvent["schedule"]) =>
      run(followUp(PAGE, now, [{ event, at: [[3, 4]] }]), answer({ known: { 0: changed("3-4", { schedule }) } }))
        .offers[0]?.omitted;
    expect(omittedBy(days("10-19T10:00"))).toEqual(["2026-10-12T10:00"]);
    // Eine andere Uhrzeit ist eine Änderung, und der heutige fehlt manchmal schon am Morgen
    expect(omittedBy(days("10-12T11:00", "10-19T10:00"))).toBeUndefined();
  });
});

describe("compose: Antworten aus mehreren Teilen", () => {
  const PAGE = [...HEAD, "Osterwerkstatt", "mittwochs 10 Uhr", "Osterwerkstatt mit Papa", "mittwochs 13 Uhr", "Ende"];
  const mama = rawEvent("Osterwerkstatt");
  const papa = rawEvent("Osterwerkstatt mit Papa");
  const at13 = { schedule: { ...mama.schedule, start: "13:00", end: "14:30" } as RawEvent["schedule"] };

  it("Folgelesung: Der Nachbar im anderen Teil ist unverändert, seine Uhrzeit zählt nicht", () => {
    const now = PAGE.map((l) => (l === "Osterwerkstatt" ? "Osterwerkstatt (neu)" : l));
    const reading = followUp(PAGE, now, [
      { event: mama, at: [[3, 4]] },
      { event: papa, at: [[5, 6]] },
    ]);
    const r = run(reading, answer({ known: { 0: same("3-4") } }), answer({ known: { 0: changed("5-6", at13) } }));
    expect(placed(r)).toEqual([
      ["Osterwerkstatt", "3,4"],
      ["Osterwerkstatt mit Papa", "5,6"],
    ]);
    expect(r.offers[0]?.event.schedule).toEqual(mama.schedule);
    expect(r.notes).toEqual(["K1 („Osterwerkstatt“): Antwort nennt nur Zeilen anderer Angebote, zählt nicht"]);
  });

  it("ganze Seite: Auch der bekannte oder neue Nachbar nennt seine Zeilen selbst", () => {
    const reading = { ...firstReading(PAGE), events: [mama, papa], asked: new Set([0, 1]) };
    const first = answer({ known: { 0: same("3-4") } });
    const known = run(reading, first, answer({ known: { 0: changed("5-6", at13), 1: same("5-6") } }));
    expect(known.offers.map((o) => o.lines.join(","))).toEqual(["3,4", "5,6"]);
    const second = answer({ known: { 0: changed("5-6", at13) }, events: [newOffer("Papatag", "5-6", at13)] });
    const fresh = run({ ...reading, events: [mama], asked: new Set([0]) }, first, second);
    expect(placed(fresh)).toEqual([
      ["Osterwerkstatt", "3,4"],
      ["Papatag", "5,6"],
    ]);
  });

  it("verteilt sich ein Angebot auf zwei Teile, zählen beide", () => {
    const reading = { ...firstReading(PAGE), events: [mama], asked: new Set([0]) };
    const r = run(
      reading,
      answer({ known: { 0: same("3") } }),
      answer({ known: { 0: changed("4", { price: "5 €" }) } }),
    );
    expect(placed(r)).toEqual([["Osterwerkstatt", "3,4"]]);
    expect(r.offers[0]?.event.price).toBe("5 €");
  });
});

describe("compose: Seitenverzeichnis, jede Zeile ist die Adresse einer Detailseite (Plan 0097)", () => {
  const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `https://beispiel.de/veranstaltungen/baer-${n}/`) as [
    string,
    string,
    string,
  ];
  const at = (url: string, day: number, more = "") =>
    `## Seite 2: ${url} (html)\nDer Bär, ab 2 Jahren, ${day}. Januar 2027, 10 Uhr${more}`;
  const details = [at(ONE, 9), at(TWO, 10), at(THREE, 16)].join("\n\n");
  const on = (...days: number[]): Partial<RawEvent> => ({
    format: "einmalig",
    schedule: { kind: "dates", dates: days.map((day) => ({ start: `2027-01-${String(day).padStart(2, "0")}T10:00` })) },
  });
  const listed = firstReading([...HEAD, ONE, TWO, THREE]);
  const context = (absent: Partial<ComposeContext["absent"]> = {}, text = details): ComposeContext => ({
    ...ctx,
    details: text,
    absent: { unknown: [], gone: [], ...absent },
  });
  const fresh = (lines: string, over: Partial<RawEvent> = {}) =>
    answer({ events: [newOffer("Der Bär", lines, { ...on(9), ...over })] });
  /** Bekannt ist „Der Bär“ am 9. mit dieser Adresse */
  const knowing = (url: string) => ({
    ...listed,
    events: [rawEvent("Der Bär", { url, ...on(9) })],
    asked: new Set([0]),
  });
  const shown = (r: ReturnType<typeof compose>) =>
    r.offers.map((o) => [o.event.url, formatRanges(toRanges(o.lines)), o.event.schedule]);

  it("ein Angebot verlinkt die Seite seiner Zeile, was immer die Antwort nennt, nie das Verzeichnis", () => {
    for (const url of [ONE, TWO, TEST_PAGE])
      expect(compose([fresh("3", { url })], listed, context()).offers[0]?.event.url, url).toBe(ONE);
  });

  it("gibt es seine Seite nicht mehr, entfällt es", () => {
    expect(compose([fresh("3")], listed, context({ gone: [ONE] })).offers).toEqual([]);
  });

  it.each([
    ["mehreren Seiten", "3-5", "seine Zeilen nennen 3 Seiten"],
    ["keiner Seite", "1-2", "seine Zeilen nennen 0 Seiten"],
  ])("ein neues Angebot mit %s ist ungültig", (_name, lines, message) => {
    const r = compose([fresh(lines)], listed, context());
    expect([r.offers, r.errors]).toEqual([[], [expect.stringContaining(message)]]);
  });

  it.each(["3-4", "4"])("ein bekanntes auf einer fremden Seite auch: Zeilen %s", (lines) => {
    for (const reply of [same(lines), changed(lines, on(9, 10))])
      expect(compose([answer({ known: { 0: reply } })], knowing(ONE), context()).errors[0]).toMatch(
        /^K1 .*: seine Seite steht in Zeile 3, nicht in 4; jede andere Seite ist ein eigenes Angebot$/,
      );
    // „Weg“ nennt keine Zeilen
    expect(compose([answer({ known: { 0: gone } })], knowing(ONE), context()).errors).toEqual([]);
  });

  it("fehlt seine Seite nur heute, bleibt es wörtlich, was immer die Antwort sagt", () => {
    const text = [at(TWO, 10), at(THREE, 16)].join("\n\n");
    for (const reply of [gone, same("3"), changed("3", on(10))]) {
      const r = compose([answer({ known: { 0: reply } })], knowing(ONE), context({ unknown: [ONE] }, text));
      expect(shown(r)).toEqual([[ONE, "3", on(9).schedule]]);
      expect(r.missing).toEqual([]);
    }
  });

  describe("steht seine Adresse nicht mehr da", () => {
    const OLD = "https://beispiel.de/veranstaltungen/baer-alt/";
    const text = [at(ONE, 10), at(TWO, 16)].join("\n\n");
    const run = (reply: KnownReply, vacant?: readonly number[]) =>
      compose(
        [answer({ known: { 0: reply } })],
        { ...knowing(OLD), ...(vacant ? { vacant } : {}) },
        context({ unknown: [THREE] }, text),
      );

    it("und fehlt die Seite einer neuen, ist es vielleicht dort: Es bleibt", () => {
      for (const reply of [gone, same("5"), changed("5", on(16))])
        expect(shown(run(reply, [5]))).toEqual([[OLD, "5", on(9).schedule]]);
    });

    it("und findet es sich auf einer anderen Seite, zieht es dorthin", () => {
      expect(shown(run(changed("3", on(10)), [5]))).toEqual([[ONE, "3", on(10).schedule]]);
    });

    it("und kann es auf keiner fehlenden stehen, ist es weg", () => {
      expect(run(gone)).toMatchObject({ offers: [], missing: [0] });
    });

    it("und meint die Antwort die Zeile eines anderen, ist es nicht gefunden: Es bleibt", () => {
      const events = [rawEvent("Der Bär", { url: OLD, ...on(9) }), rawEvent("Der Bär", { url: ONE, ...on(10) })];
      const states: OfferState[] = [{ kind: "offen" }, { kind: "unveraendert", lines: [3] }];
      const since = { comparison: { states, fresh: new Set([4]), remains: new Set<number>() }, reasons: new Map() };
      const reading = { ...listed, events, asked: new Set([0]), vacant: [5], since };
      const r = compose([answer({ known: { 0: same("3") } })], reading, context({ unknown: [THREE] }, text));
      expect(shown(r)).toEqual([
        [OLD, "5", on(9).schedule],
        [ONE, "3", on(10).schedule],
      ]);
    });

    it.each(["", "\n"])(
      "und finden es zwei Teile auf je einer Seite, ist es die mit seinem Termin, die andere ein neues Angebot",
      (gap) => {
        const parts = [changed("3", on(10)), changed("4", on(9))].map((r) => answer({ known: { 0: r } }));
        const r = compose(
          parts,
          { ...knowing(OLD), events: [rawEvent("Der Bär", { url: OLD, openEnd: true, ...on(9) })] },
          context({}, [at(ONE, 10), at(TWO, 9)].join("\n\n").replaceAll(", 10 Uhr", `,${gap} 10 Uhr`)),
        );
        expect(r.errors).toEqual([]);
        expect(r.found).toEqual([0]);
        expect(r.offers[1]?.event).not.toHaveProperty("openEnd");
        expect(r.offers.map((o) => [o.answer, o.event.url, o.event.schedule])).toEqual([
          ["bekannt", TWO, on(9).schedule],
          ["neu", ONE, on(10).schedule],
        ]);
      },
    );

    it("… und sagt eine davon einen Tag, den ihre Seite nicht nennt, fällt der Widerspruch auf", () => {
      const parts = [same("3"), same("4")].map((r) => answer({ known: { 0: r } }));
      expect(compose(parts, knowing(OLD), context({}, text)).errors).toEqual([
        expect.stringContaining("seine Zeilen nennen 2 Seiten"),
      ]);
    });
  });

  it("nennen zwei Teile dasselbe Stück an verschiedenen Tagen, bleiben es zwei Angebote", () => {
    // Als `regelmaessig` gälte derselbe Titel am selben Ort sonst als dasselbe Angebot
    const often = { format: "regelmaessig" } as const;
    const r = compose([fresh("3", often), fresh("4", { ...on(10), ...often })], listed, context());
    expect(shown(r)).toEqual([
      [ONE, "3", on(9).schedule],
      [TWO, "4", on(10).schedule],
    ]);
  });

  it("die Anschrift auf seiner Seite zählt: Liegt sie außerhalb des Gebiets, entfällt es", () => {
    const away = at(ONE, 9, "\nGastspiel: Hauptstraße 5, 91301 Forchheim");
    expect(compose([fresh("3")], listed, context({}, away))).toMatchObject({ offers: [], errors: [] });
    expect(compose([fresh("3")], listed, context()).offers).toHaveLength(1);
  });
});

describe("compose: neue Angebote", () => {
  it("Anbieter und Seite setzt der Code", () => {
    const { offers } = run(firstReading(BEFORE), answer({ events: [newOffer("PEKiP", "3-4")] }));
    expect(offers).toEqual([{ event: rawEvent("PEKiP"), lines: [3, 4], label: "events.0 („PEKiP“)", answer: "neu" }]);
  });

  it("in einer Kursliste sagt der Aufbau, welche Ampel gilt, auch bei Bekanntem ohne Antwort (Plan 0081)", () => {
    const FREE = "[Status: Anmeldung möglich]";
    const WAIT = "[Status: Warteliste]";
    // Titel, Datum, Uhrzeit, Raum: Die eigene Ampel steht näher als die nächste
    const list = [
      ...HEAD,
      ...[WAIT, "PEKiP", "14.10.2026, mittwochs 10 bis 11.30 Uhr", "Raum 1", "Kurs 17"],
      ...[FREE, "Krabbeltreff", "15.10.2026, donnerstags 15 Uhr"],
    ];
    const wrong = { availability: { status: "frei", note: "Anmeldung möglich" } } as Partial<RawEvent>;
    const fresh = run(firstReading(list), answer({ events: [newOffer("PEKiP", "4-8", wrong)] }));
    expect(fresh.offers[0]).toMatchObject({
      event: { availability: { status: "warteliste" } },
      lines: [3, 4, 5, 6, 7],
    });
    expect(fresh.offers[0]?.event.availability).not.toHaveProperty("note");
    expect(fresh.notes).toEqual(["events.0 („PEKiP“): nach seiner Ampel warteliste statt frei"]);

    const known = [{ event: { ...pekip, ...wrong }, at: [[4, 8]] }] as const;
    const kept = run(followUp(list, [...list, "Bis bald!"], known), answer({}));
    expect(kept.offers[0]?.event).toEqual({ ...pekip, availability: { status: "warteliste" } });
    expect(kept.offers[0]?.lines).toEqual([3, 4, 5, 6, 7]);

    // Fehlt heute die Kursseite, stand es vielleicht dort
    const url = "https://example.org/pekip";
    const absent = { unknown: [url], gone: [] };
    const blind = compose([answer({ events: [newOffer("PEKiP", "4-8", { ...wrong, url })] })], firstReading(list), {
      ...ctx,
      absent,
    });
    expect(blind.offers[0]?.event.availability).toEqual(wrong.availability);
  });

  it("ohne Seite über der Fundstelle gibt es keine Quelle: ein Fehler mit Namen, kein Absturz", () => {
    const reading = { ...firstReading(BEFORE), layout: { pageUrls: [], candidates: 0 } };
    const r = run(reading, answer({ events: [newOffer("PEKiP", "3-4")] }));
    expect(r.offers).toEqual([]);
    expect(r.errors).toEqual([expect.stringMatching(/^events\.0 \(„PEKiP“\)\.sourceUrl: /)]);
  });

  it("zu einem Kurs ohne Ende zählt nur der belegte Beginn", () => {
    const kurs = { format: "kurs", schedule: { ...pekip.schedule, from: "2026-10-14" } } as Partial<RawEvent>;
    const events = [newOffer("PEKiP", "3-4", kurs)];
    const stated = compose([answer({ events })], firstReading(BEFORE), { ...ctx, details: "Beginn: 14.10.2026" });
    expect(stated.offers[0]?.event).toMatchObject({
      openEnd: true,
      schedule: { dates: [{ start: "2026-10-14T10:00" }] },
    });
    expect(stated.notes).toEqual(["events.0 („PEKiP“): belegt ist nur der Beginn am 2026-10-14"]);
    const unstated = run(firstReading(BEFORE), answer({ events }));
    expect(unstated.offers[0]?.event.format).toBe("regelmaessig");
  });

  it("dasselbe Angebot aus zwei Teilen steht einmal da, mit den Zeilen beider", () => {
    const [a, b] = ["3-4", "7"].map((lines) => answer({ events: [newOffer("PEKiP", lines)] }));
    if (!a || !b) throw new Error("zwei Antworten erwartet");
    const r = run(firstReading(BEFORE), a, b);
    expect(placed(r)).toEqual([["PEKiP", "3,4,7"]]);
    expect(r.notes).toEqual(["Teil 2: „PEKiP“ entfällt, gleich „PEKiP“ aus Teil 1"]);
  });

  it("nennen zwei Teile dasselbe Feld eines bekannten Angebots, gilt der erste", () => {
    const reading = { ...firstReading(BEFORE), events: [pekip], asked: new Set([0]) };
    const first = answer({ known: { 0: changed("3", { price: "99 €" }) } });
    const second = answer({ known: { 0: changed("4", { price: "98 €", cost: "kostenpflichtig" }) } });
    const r = run(reading, first, second);
    expect(r.offers[0]).toMatchObject({ event: { price: "99 €", cost: "kostenpflichtig" }, lines: [3, 4] });
  });

  it("nennt jeder Teil andere Tage eines bekannten Angebots, zählen alle, die in seinem Text stehen", () => {
    const page = [...HEAD, "Väter 14.10.2026, 10 Uhr", "Yoga", "Väter 18.11.2026, 10 Uhr", "Väter 16.12.2026, 10 Uhr"];
    const dates = (...days: string[]): RawEvent["schedule"] => ({
      kind: "dates",
      dates: days.map((d) => ({ start: `${d}T10:00` })),
    });
    const [oct, nov, dec, jan] = ["2026-10-14", "2026-11-18", "2026-12-16", "2027-01-13"] as const;
    const event = rawEvent("Väter", { format: "regelmaessig", schedule: dates(oct, jan) });
    const reading = { ...firstReading(page), events: [event], asked: new Set([0]) };
    const schedule = (first: KnownReply, second: KnownReply) =>
      run(reading, answer({ known: { 0: first } }), answer({ known: { 0: second } })).offers[0]?.event.schedule;
    const second = changed("5-6", { schedule: dates(nov, dec) });
    expect(schedule(changed("3", { schedule: dates(oct) }), second)).toEqual(dates(oct, nov, dec));
    // „Gleich“ steht für die bekannten; der Tag im Januar steht nicht mehr da
    expect(schedule(same("3"), second)).toEqual(dates(oct, nov, dec));
    // Nennt ein Teil einen Rhythmus, gilt wie bisher der erste
    const weekly = { ...treff.schedule, from: oct } as RawEvent["schedule"];
    expect(schedule(changed("3", { schedule: dates(oct) }), changed("5-6", { schedule: weekly }))).toEqual(dates(oct));
  });

  describe("halten zwei Teile je einen Kurs für dasselbe bekannte Angebot", () => {
    const entry = (day: string, nr: number) => ["Yoga mit Baby", `ab ${day}`, `Nr. ${nr}`];
    const page = [...HEAD, ...entry("14.10.2026", 21), ...entry("13.1.2027", 22)];
    const dates = (...days: string[]): RawEvent["schedule"] => ({
      kind: "dates",
      dates: days.map((d) => ({ start: `${d}T10:00` })),
    });
    const [start, second, third, last] = ["2026-10-14", "2026-10-21", "2027-01-13", "2027-01-20"] as const;
    const [autumn, winter] = [dates(start, second), dates(third, last)];
    const course = (nr: number, ...days: string[]) =>
      `## Seite ${nr}: ${TEST_PAGE}?kurs=${nr} (html)\nYoga mit Baby\nNr. ${nr}\n${days.join(", ")}, je 10 Uhr`;
    const details = [course(21, "14.10.2026", "21.10.2026"), course(22, "13.1.2027", "20.1.2027")].join("\n\n");
    const both = rawEvent("Yoga mit Baby", {
      format: "kurs",
      url: `${TEST_PAGE}?kurs=22`,
      schedule: dates(start, third, last),
    });
    const split = (
      replies: readonly KnownReply[],
      { event = {}, text = details, today = ctx.horizon.from, absent = ctx.absent, more = {} as Partial<Reading> } = {},
    ) =>
      compose(
        replies.map((reply) => answer({ known: { 0: reply } })),
        { ...firstReading(page), events: [{ ...both, ...event }], asked: new Set([0]), ...more },
        { ...ctx, details: text, absent, horizon: { ...ctx.horizon, from: today } },
      );
    const shown = (r: ReturnType<typeof compose>) =>
      r.offers.map(({ answer: a, event: e }) => [a, e.url.slice(-2), e.schedule]);
    const startOf = ({ schedule: s }: RawEvent) => (s.kind === "dates" ? s.dates[0]?.start.slice(0, 10) : s.from);
    const first = changed("3-5", { schedule: autumn });
    const other = changed("6-8", { schedule: winter });

    it("und hat jeder seine eigene Seite, sind es zwei, auch wenn nur die Seite die Uhrzeit nennt", () => {
      expect(shown(split([first, other]))).toEqual([
        ["bekannt", "21", autumn],
        ["neu", "22", winter],
      ]);
    });

    it("bestätigt ein Teil nur den alten Stand, zählen davon die Termine seines Kurses", () => {
      expect(shown(split([same("3-5"), other]))).toEqual([
        ["bekannt", "21", dates(start)],
        ["neu", "22", winter],
      ]);
      expect(shown(split([first, same("6-8")]))).toEqual([
        ["bekannt", "21", autumn],
        ["neu", "22", winter],
      ]);
    });

    it("bekannt ist der mit dem nächsten Termin, wie im Build", () => {
      const running = [changed("3-5", { schedule: autumn }), other];
      expect(shown(split(running, { today: "2026-10-16" }))).toEqual([
        ["bekannt", "22", winter],
        ["neu", "21", autumn],
      ]);
    });

    it("keiner behält ein altes „Ende unbekannt“", () => {
      const r = split([first, other], { event: { openEnd: true, schedule: dates(start) } });
      expect(r.offers.map((o) => o.event.openEnd)).toEqual([undefined, undefined]);
    });

    it("fehlt heute die Seite eines anderen Kurses, behält jeder seine", () => {
      const absent = { unknown: [`${TEST_PAGE}?kurs=23`], gone: [] };
      expect(shown(split([first, other], { absent })).map(([, url]) => url)).toEqual(["21", "22"]);
    });

    it("meint eine Antwort nur die Zeilen eines anderen, ist es kein zweiter Kurs", () => {
      const outdoor = { ...both, title: "Fitness im Park", schedule: winter };
      const events = [{ ...both, schedule: autumn }, outdoor];
      const r = compose(
        [answer({ known: { 0: first } }), answer({ known: { 0: other, 1: same("6-8") } })],
        { ...firstReading(page), events, asked: new Set([0, 1]) },
        { ...ctx, details },
      );
      expect(placed(r)).toEqual([
        ["Yoga mit Baby", "3,4,5"],
        ["Fitness im Park", "6,7,8"],
      ]);
    });

    it("ohne eigene Seiten und als Gruppe bleibt es eines, mit den Terminen beider", () => {
      expect(shown(split([first, other], { text: "" })).map(([a]) => a)).toEqual(["bekannt"]);
      const group = split([first, other], { event: { format: "regelmaessig" } });
      expect(shown(group)).toEqual([["bekannt", "22", dates(start, third, last)]]);
    });

    it("nennt eine Antwort auch die Termine des anderen Kurses, bekommt sie keiner doppelt", () => {
      const all = { schedule: dates(start, second, third, last) };
      const apart = [
        ["bekannt", "21", autumn],
        ["neu", "22", winter],
      ];
      expect(shown(split([changed("3-5", all), other]))).toEqual(apart);
      expect(shown(split([first, changed("6-8", all)]))).toEqual(apart);
    });

    it("hat ein Teil den zweiten Kurs selbst als neu erkannt, gibt das bekannte dessen Termine ab", () => {
      const found = newOffer("Yoga mit Baby", "6-8", { format: "kurs", venueId: both.venueId, schedule: winter });
      const reading = { ...firstReading(page), events: [both], asked: new Set([0]) };
      const r = compose([answer({ known: { 0: same("3-5") } }), answer({ events: [found] })], reading, {
        ...ctx,
        details,
      });
      expect(shown(r)).toEqual([
        ["bekannt", "21", dates(start)],
        ["neu", "22", winter],
      ]);
    });

    it("fehlt die Seite eines dritten, bleibt sein Termin am bekannten", () => {
      const event = { schedule: dates(start, third, last, "2027-03-10") };
      const three = { ...firstReading([...page, ...entry("10.3.2027", 23)]), events: [{ ...both, ...event }] };
      const r = split([first, other, same("9-11")], { event, more: three });
      expect(shown(r)).toEqual([
        ["bekannt", "21", dates(start, second, "2027-03-10")],
        ["neu", "22", winter],
      ]);
    });

    it("nennt seine Seite nur den Zeitraum, behält jeder alle Termine darin", () => {
      const weeks = [start, second, "2026-10-28", "2026-11-04"];
      const text = [course(21, "14.10.2026 bis 11.11.2026"), course(22, "13.1.2027 bis 10.2.2027")].join("\n\n");
      const event = { schedule: dates(...weeks, third, last, "2027-01-27") };
      expect(shown(split([same("3-5"), same("6-8")], { event, text }))).toEqual([
        ["bekannt", "21", dates(...weeks)],
        ["neu", "22", dates(third, last, "2027-01-27")],
      ]);
    });

    it("nennen zwei Teile denselben neuen Kurs, steht er einmal da, mit den Terminen beider", () => {
      const begin = changed("6-8", { schedule: dates(third) });
      expect(shown(split([first, same("6-8"), begin]))).toEqual([
        ["bekannt", "21", autumn],
        ["neu", "22", winter],
      ]);
    });

    it("gelesen ist von jedem nur der Beginn: Ohne bekanntes Ende sind es trotzdem zwei", () => {
      const event: Partial<RawEvent> = { openEnd: true, schedule: dates(start, third) };
      expect(shown(split([same("3-5"), same("6-8")], { event })).map(([a, url]) => [a, url])).toEqual([
        ["bekannt", "21"],
        ["neu", "22"],
      ]);
    });

    it("ein Parallelkurs zu anderer Uhrzeit nimmt ihm keinen Termin", () => {
      const days = ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"];
      const list = [...HEAD, ...entry("11.1.2027", 21), ...entry("11.1.2027", 22)];
      // Ohne Schlusspunkt liest der Code dort nur den letzten Tag
      const text = [21, 22].map((nr) => course(nr, "11.01, 18.01, 25.01, 01.02.2027")).join("\n\n");
      const later: RawEvent["schedule"] = { kind: "dates", dates: days.map((d) => ({ start: `${d}T11:30` })) };
      const found = newOffer("Yoga mit Baby", "6-8", { format: "kurs", venueId: both.venueId, schedule: later });
      const event = { ...both, url: `${TEST_PAGE}?kurs=21`, schedule: dates(...days) };
      const r = compose(
        [answer({ known: { 0: same("3-5") } }), answer({ events: [found] })],
        { ...firstReading(list), events: [event], asked: new Set([0]) },
        { ...ctx, details: text },
      );
      expect(shown(r)[0]).toEqual(["bekannt", "21", dates(...days)]);
    });

    it("halten beide Teile den bekannten für ihren, bleibt er der mit seiner Uhrzeit, samt allen Terminen", () => {
      const days = ["2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"];
      const { lines } = firstReading([...HEAD, ...entry("4.1.2027", 21), ...entry("4.1.2027", 22)]);
      const german = (day: string) => day.split("-").map(Number).reverse().join(".");
      const text = [course(21, "11.01, 18.01, 25.01, 01.02.2027"), course(22, ...days.map(german))].join("\n\n");
      const later: RawEvent["schedule"] = { kind: "dates", dates: days.map((d) => ({ start: `${d}T11:30` })) };
      const event = { schedule: dates(...days) };
      expect(
        shown(split([same("3-5"), changed("6-8", { schedule: later })], { event, text, more: { lines } })),
      ).toEqual([
        ["bekannt", "21", dates(...days)],
        ["neu", "22", later],
      ]);
    });

    it("nennen beide Seiten nur das Kursjahr, zählt, was die Antwort ausdrücklich nennt", () => {
      const text = [21, 22].map((nr) => course(nr, "Kursjahr 01.09.2026 – 31.08.2027")).join("\n\n");
      expect(shown(split([same("3-5"), other], { text }))).toEqual([
        ["bekannt", "21", dates(start)],
        ["neu", "22", winter],
      ]);
    });

    it("nennt keine Seite den nächsten Termin deutlicher, entscheidet der bekannte Link", () => {
      const text = [21, 22].map((nr) => course(nr, "Kursjahr 01.09.2026 – 31.08.2027")).join("\n\n");
      const event = { url: `${TEST_PAGE}?kurs=22`, schedule: dates(second, third, last) };
      expect(shown(split([same("3-5"), same("6-8")], { event, text }))).toEqual([["bekannt", "22", event.schedule]]);
    });

    it("als neu erkannt zählt auch, wessen Titel nur einen anderen Beginn nennt", () => {
      const found = newOffer("Yoga mit Baby, ab 13.01.27", "6-8", {
        format: "kurs",
        venueId: both.venueId,
        schedule: winter,
      });
      const more = {
        ...firstReading(page),
        events: [{ ...both, title: "Yoga mit Baby, ab 14.10.26" }],
        asked: new Set([0]),
      };
      const r = compose([answer({ known: { 0: same("3-5") } }), answer({ events: [found] })], more, {
        ...ctx,
        details,
      });
      expect(shown(r)).toEqual([
        ["bekannt", "21", dates(start)],
        ["neu", "22", winter],
      ]);
    });

    it("was keine Seite nennt, bleibt am bekannten, auch wenn der andere es wiederholt", () => {
      const days = [start, second, "2026-10-28"];
      const schedule = dates(...days, third, last);
      const text = [course(21, "14.10, 21.10, 28.10.2026"), course(22, "13.1.2027", "20.1.2027")].join("\n\n");
      expect(shown(split([same("3-5"), changed("6-8", { schedule })], { event: { schedule }, text }))).toEqual([
        ["bekannt", "21", dates(...days)],
        ["neu", "22", winter],
      ]);
    });

    it.each(["Kursjahr 01.09.2026 – 31.08.2027", "Folgekurs ab 13.1.2027"])(
      "nennt auch seine Seite die Tage des anderen („%s“), steht keiner doppelt da",
      (note) => {
        const text = [course(21, "14.10.2026", note), course(22, "13.1.2027", "20.1.2027", note)].join("\n\n");
        expect(shown(split([same("3-5"), other], { text }))).toEqual([
          ["bekannt", "21", dates(start)],
          ["neu", "22", winter],
        ]);
      },
    );

    it("wiederholt eine Stelle ohne eigene Seite die Termine des anderen, kommen sie nicht zurück", () => {
      const list = [...page, "Nächste Termine", "Yoga mit Baby 13.1.2027, 20.1.2027"];
      const again = changed("9-10", { schedule: winter });
      const more = { ...firstReading(list), events: [both], asked: new Set([0]) };
      expect(shown(split([first, other, again], { more }))).toEqual([
        ["bekannt", "21", autumn],
        ["neu", "22", winter],
      ]);
    });

    it("das ID-Erbe bleibt am bekannten", () => {
      const r = split([first, other], { event: { keepIds: { "2026-10-14T10:00:00+02:00": "aaaaaaaa" } } });
      expect(r.offers.map((o) => o.event.keepIds !== undefined)).toEqual([true, false]);
    });

    it("eine Wochenregel gehört zu dem Kurs, der an ihrem ersten Tag beginnt", () => {
      const weekly = (from: string, until: string): RawEvent["schedule"] => ({
        kind: "weekly",
        weekdays: ["WE"],
        start: "10:00",
        from,
        until,
      });
      const [a, b] = [weekly(start, second), weekly(third, last)];
      const r = split([same("3-5"), changed("6-8", { schedule: b })], { event: { schedule: a } });
      expect(r.offers.map((o) => [o.answer, o.event.url.slice(-2), startOf(o.event)])).toEqual([
        ["bekannt", "21", start],
        ["neu", "22", third],
      ]);
    });

    it("steht es unverändert da, bleibt es wörtlich", () => {
      const reading = followUp(page, page, [{ event: both, at: [[3, 8]] }]);
      const r = compose([answer({ known: { 0: same("3-5") } }), answer({ known: { 0: same("6-8") } })], reading, {
        ...ctx,
        details,
      });
      expect(r.offers.map((o) => o.event)).toEqual([both]);
    });

    // Eine Reihe hat je Termin eine Seite, und jede nennt nur ihren
    const once = () =>
      split([changed("3-5", { schedule: dates(start) }), changed("6-8", { schedule: dates(third) })], {
        event: { schedule: dates(start, third) },
        text: [course(21, "14.10.2026"), course(22, "13.1.2027")].join("\n\n"),
      });

    it("der Bericht nennt die Trennung, und auch, wenn sie unterbleibt", () => {
      expect(split([first, other]).notes.join()).toMatch(/Durchgänge getrennt, bleibt .*kurs=21, .*kurs=22/);
      expect(once().notes.join()).toContain("mit je einem Termin, bleibt ein Angebot");
    });

    it("mit je einem Termin sind es Termine einer Reihe", () => {
      expect(once().offers).toHaveLength(1);
    });

    it("nennen beide Antworten nur den Beginn, die Seiten aber alle Termine, sind es trotzdem zwei Kurse", () => {
      const begins = [changed("3-5", { schedule: dates(start) }), changed("6-8", { schedule: dates(third) })];
      const r = split(begins);
      expect(r.offers.map((o) => o.event.url?.slice(-2))).toEqual(["21", "22"]);
      expect(shown(r)[1]).toEqual(["neu", "22", winter]);
    });
  });

  it("eine Zeile gehört zu einem Angebot oder hat einen Grund, nie beides", () => {
    const r = run(
      firstReading(BEFORE),
      answer({ events: [newOffer("PEKiP", "3-4")], reasons: { 4: "ab-3", 7: "fremd" } }),
    );
    expect([...r.reasons]).toEqual([[7, "fremd"]]);
  });
});

describe("compose: Reihen aus Kalendern", () => {
  const entry = (day: string, id: number) => ({
    SUMMARY: "Krabbelgruppe",
    DTSTART: `2026${day}T100000`,
    DTEND: `2026${day}T113000`,
    URL: `https://kalender.example/termin-${id}`,
  });
  const page = (days: ReadonlyArray<[string, number]>) => [
    `## Seite 1: ${TEST_PAGE} (ical)`,
    "## ICAL",
    ...icalSeries(days.map(([day, id]) => entry(day, id))).split("\n"),
  ];
  const DAYS: Array<[string, number]> = [
    ["1007", 11],
    ["1014", 12],
    ["1021", 13],
  ];

  it("die Termine liest Code aus den Zeilen, auch wenn die Antwort andere nennt", () => {
    const schedule = { kind: "dates" as const, dates: [{ start: "2026-10-07T10:00" }] };
    const url = "https://kalender.example/termin-11";
    const { offers } = run(
      firstReading(page(DAYS)),
      answer({ events: [newOffer("Krabbelgruppe", "3-6", { schedule, url })] }),
    );
    expect(offers[0]?.event).toMatchObject({
      url,
      sourceUrl: TEST_PAGE,
      schedule: {
        dates: [
          { start: "2026-10-07T10:00", end: "2026-10-07T11:30" },
          { start: "2026-10-14T10:00", end: "2026-10-14T11:30" },
          { start: "2026-10-21T10:00", end: "2026-10-21T11:30" },
        ],
      },
    });
  });

  const datesOf = (days: typeof DAYS) =>
    days
      .map(([day]) => `2026-${day.slice(0, 2)}-${day.slice(2)}`)
      .map((d) => ({ start: `${d}T10:00`, end: `${d}T11:30` }));

  it("bekommt die Reihe einen neuen Termin, bleiben die bis heute, die der Kalender schon weglässt", () => {
    const event = rawEvent("Krabbelgruppe", { schedule: { kind: "dates", dates: datesOf(DAYS) } });
    const now: typeof DAYS = [...DAYS.slice(1), ["1028", 14]];
    const reading = followUp(page(DAYS), page(now), [{ event, at: [[3, 6]] }]);
    const horizon = { from: "2026-10-07", to: "2027-10-07" };
    const r = compose([answer({ known: { 0: changed("3-6", {}) } })], reading, { ...ctx, horizon });
    expect(r.offers[0]?.event.schedule).toEqual({ kind: "dates", dates: datesOf([...DAYS, ["1028", 14]]) });
  });

  it("der Link rückt mit dem ersten Termin weiter, auch wenn sonst nichts neu ist", () => {
    const dates = datesOf(DAYS);
    const event = rawEvent("Krabbelgruppe", {
      schedule: { kind: "dates", dates },
      url: "https://kalender.example/termin-11",
    });
    const reading = followUp(page(DAYS), page(DAYS.slice(1)), [{ event, at: [[3, 6]] }], {
      past: new Set(
        followUp(page(DAYS), page(DAYS), [])
          .lines.slice(3, 4)
          .map((l) => l.key),
      ),
    });
    const later = compose([answer({})], reading, { ...ctx, horizon: { from: "2026-10-08", to: "2027-10-08" } });
    expect(later.offers[0]).toMatchObject({
      answer: undefined,
      event: { title: "Krabbelgruppe", url: "https://kalender.example/termin-12", schedule: { dates } },
    });
  });

  /** Lesung eines Sammelkalenders mit einem Kandidaten: Zeile 2 nennt die Angaben, ab Zeile 3 stehen die Termine */
  const listing = (description = "", starts = ["2026-10-07T10:00"]): Reading => {
    const candidate = candidateSeries({
      source: "stadt-vk",
      sourceId: "1",
      title: "Krabbelgruppe",
      description,
      detailUrl: "https://kalender.example/kandidat/1",
      cancelled: false,
      soldOut: false,
      waitlist: false,
      weekly: true,
      occurrences: starts.map((start) => ({ start })),
    });
    return {
      ...firstReading(["## Kandidaten (1)", ...candidate.split("\n")]),
      layout: { pageUrls: [], candidates: 1 },
    };
  };

  it("bei einem Kandidaten kommen Herkunft und Kalender aus seinem Kopf", () => {
    const { offers } = run(listing(), answer({ events: [newOffer("Krabbelgruppe", "2-3")] }));
    expect(offers[0]?.event).toMatchObject({ sourceUrl: "https://kalender.example/kandidat/1", via: "stadt-vk" });
  });

  describe("der Sammelkalender nennt nur den ersten Tag, das Ende steht in den Angaben", () => {
    const TEXT = "Yoga mit Baby. Sieben Mittwoche bis 18. November.";
    const schedule: RawEvent["schedule"] = {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      from: "2026-10-07",
      count: 7,
    };
    const course: Partial<RawEvent> = { format: "kurs", schedule };
    const found = (reading: Reading, said: ReadAnswer) => run(reading, said).offers[0]?.event.schedule;
    const fresh = answer({ events: [newOffer("Yoga mit Baby", "2-3", course)] });
    const listed = (...days: string[]) => ({ kind: "dates", dates: days.map((d) => ({ start: `${d}T10:00` })) });

    it("dann gilt die gelesene Regel, auch wenn sie später nur noch bestätigt wird", () => {
      expect(found(listing(TEXT), fresh)).toEqual(schedule);
      const known = { ...listing(TEXT), events: [rawEvent("Yoga mit Baby", course)], asked: new Set([0]) };
      expect(found(known, answer({ known: { 0: same("2-3") } }))).toEqual(schedule);
    });

    it("steht das Ende nicht da, gilt nur der genannte Tag", () => {
      expect(found(listing("Yoga mit Baby, immer mittwochs."), fresh)).toEqual(listed("2026-10-07"));
    });

    it("nennt er mehrere Tage oder einen, den die Regel nicht trifft, gilt die Liste", () => {
      const two = ["2026-10-07", "2026-10-21"];
      const { events } = fresh;
      const both = { ...fresh, events: events.map((e) => ({ ...e, lines: [2, 3, 4] })) };
      expect(found(listing(TEXT, [`${two[0]}T10:00`, `${two[1]}T10:00`]), both)).toEqual(listed(...two));
      expect(found(listing(TEXT, ["2026-10-08T10:00"]), fresh)).toEqual(listed("2026-10-08"));
    });
  });
});

describe("compose: Dauer und Schuljahr (Plan 0079)", () => {
  const freeDays = { "2027-08-02": "Sommerferien", "2027-08-03": "Sommerferien", "2028-07-31": "Sommerferien" };
  const horizon = { from: "2026-10-05", to: "2027-10-05" };
  const long = (reading: Reading, a: ReadAnswer, over: Partial<ComposeContext> = {}) =>
    compose([a], reading, { ...ctx, freeDays, horizon, ...over });
  const rule = (over: object) =>
    ({ kind: "weekly", weekdays: ["MO"], start: "15:00", from: "2026-10-05", ...over }) as RawEvent["schedule"];
  const scheduleOf = (r: ReturnType<typeof compose>) => r.offers[0]?.event.schedule;

  describe("Dauer", () => {
    const page = [...HEAD, "Babytanz", "montags 15 Uhr, 50 Minuten", "Bis bald!"];
    const said = (lines: string, over: object = {}) =>
      answer({ events: [newOffer("Babytanz", lines, { schedule: rule(over) })] });

    it("fehlt das Ende, folgt es aus der Dauer; ein genanntes bleibt", () => {
      expect(scheduleOf(long(firstReading(page), said("3-4")))).toMatchObject({ end: "15:50" });
      expect(scheduleOf(long(firstReading(page), said("3-4", { end: "16:00" })))).toMatchObject({ end: "16:00" });
    });

    it("auch von der Detailseite", () => {
      const url = "https://example.org/kurs/1";
      const bare = [...HEAD, "Babytanz", "montags 15 Uhr"];
      const details = `## Seite 2: ${url} (html)\n## TEXT\nBabytanz montags 15 Uhr\nDauer: 45 Min.`;
      const a = answer({ events: [newOffer("Babytanz", "3-4", { url, schedule: rule({}) })] });
      expect(scheduleOf(long(firstReading(bare), a, { details }))).toMatchObject({ end: "15:45" });
    });
  });

  describe("Schuljahr", () => {
    const page = (head: string) => [...HEAD, head, "Eltern-Kind-Kurs", "montags 15 bis 15.45 Uhr", "Bis bald!"];
    const kurs = (format: "kurs" | "regelmaessig") =>
      answer({ events: [newOffer("Eltern-Kind-Kurs", "3-5", { format, schedule: rule({ end: "15:45" }) })] });

    it.each(["regelmaessig", "kurs"] as const)(
      "als „%s“ gelesen: Schluss vor den Sommerferien, ohne Einwand",
      (format) => {
        const reading = firstReading(page("Eltern-Kind-Kurse 26/27"));
        const r = long(reading, kurs(format));
        expect(r.offers[0]).toMatchObject({
          event: { format: "regelmaessig", schedule: { until: "2027-08-01" } },
          isEndDerived: true,
        });
        const complaints = complaintsOf({ ...ctx, ...r, gone: [], rows: [], page: reading.lines });
        expect(complaints.filter((c) => c.includes("nennen nicht"))).toEqual([]);
      },
    );

    it("steht es nur anderswo auf der Seite, gilt es nicht", () => {
      const reading = firstReading([...page("Eltern-Kind-Kurse"), "Anmeldung für das Schuljahr 2026/27"]);
      expect(scheduleOf(long(reading, kurs("regelmaessig")))).not.toHaveProperty("until");
    });

    it.each([
      ["Eltern-Kind-Kurse 27/28", "2028-07-30"],
      ["Eltern-Kind-Kurse", undefined],
    ])("Folgelesung mit „%s“: Ende %s", (head, until) => {
      const event = rawEvent("Eltern-Kind-Kurs", { schedule: rule({ end: "15:45", until: "2027-08-01" }) });
      const reading = followUp(page("Eltern-Kind-Kurse 26/27"), page(head), [{ event, at: [[3, 5]] }]);
      // auch als Kurs gelesen: Das abgeleitete Ende kennt die letzte Lesung nicht
      for (const reply of [same("3-5"), changed("3-5", { format: "kurs" })]) {
        const r = long(reading, answer({ known: { 0: reply } }));
        expect(r.offers[0]?.event).toMatchObject({ format: "regelmaessig", schedule: { start: "15:00" } });
        expect((scheduleOf(r) as { until?: string }).until).toBe(until);
      }
    });
  });
});
