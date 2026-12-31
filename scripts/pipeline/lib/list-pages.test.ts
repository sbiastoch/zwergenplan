import { describe, expect, it } from "vitest";
import { addDays, isoWeekday } from "../../../src/domain/time.ts";
import type { ListEnd, PageOutcome } from "./fetch.ts";
import { followList } from "./list-pages.ts";

const LIST = "https://verein.example.org/kurse";
const at = (n: number) => (n === 1 ? LIST : `${LIST}?page=${n}`);
const FOOT = ["Verein Beispiel e. V.", "Hauptstraße 1", "90402 Nürnberg", "Impressum", "Datenschutz", "Kontakt"];
const textOf = (...own: string[]) => ["Unsere Kurse", ...own, ...FOOT].join("\n");
const course = (name: string, day: string) => `${name}: ${day}, 10:00 Uhr`;

type Ok = Extract<PageOutcome, { ok: true }>;
type Page = Partial<Ok> | { fails: string; klasse?: "dauerhaft" | "gesperrt" | "voruebergehend" };

/** Eine Liste aus `pages`; jede führt zur nächsten, außer sie sagt es anders */
async function follow(pages: Page[], over: Partial<Parameters<typeof followList>[0]> = {}) {
  const asked: number[] = [];
  const outcome = (n: number): PageOutcome => {
    const p = pages[n - 1] ?? {};
    const base = { url: at(n), art: "html" as const, ms: 1 };
    if ("fails" in p) return { ...base, ok: false, reason: p.fails, klasse: p.klasse ?? "voruebergehend" };
    const list = n < pages.length ? { list: { next: at(n + 1) } } : {};
    return { ...base, ok: true, text: textOf(), ...list, ...p };
  };
  const first = outcome(1);
  if (!first.ok) throw new Error("Seite 1 fehlt");
  const r = await followList({
    first,
    catalog: [],
    today: "2027-01-04",
    until: "2028-01-04",
    fetchPage: async (_url, n) => {
      asked.push(n);
      return outcome(n);
    },
    ...over,
  });
  return { ...r, asked, end: [r.ended.pages, r.ended.end, r.ended.reason] };
}
const A = { text: textOf(course("Turnen", "11.01.2027"), course("Tanzen", "20.02.2027")) };
const B = { text: textOf(course("Singen", "12.01.2027")) };
const C = { text: textOf(course("Malen", "13.01.2027")) };
const EMPTY = { text: textOf("Derzeit nichts weiter") };
const ARCHIVE = [
  { text: textOf(course("Fest", "01.12.2026"), course("Basar", "20.11.2026")) },
  { text: textOf(course("Markt", "01.10.2026"), course("Lauf", "20.09.2026")) },
];

describe("followList (Plan 0073, E2 und E3)", () => {
  it("Texte und Detail-Links stehen hintereinander, jede Folgeseite unter ihrer Überschrift", async () => {
    const r = await follow([{ ...A, details: ["x", "y"] }, { ...B, details: ["y", "z"] }, C]);
    expect(r.text).toBe(`${A.text}\n\n## Seite 2 der Liste\n${B.text}\n\n## Seite 3 der Liste\n${C.text}`);
    expect([r.details, r.end]).toEqual([
      ["x", "y", "z"],
      [3, "ende", undefined],
    ]);
    expect(r.more.map((m) => [m.url, m.ok])).toEqual([
      [at(2), true],
      [at(3), true],
    ]);
  });

  it("eine Seite allein ist zu Ende", async () => {
    const r = await follow([A]);
    expect([r.end, r.text, r.asked]).toEqual([[1, "ende", undefined], A.text, []]);
  });

  it("die Seitenzahl steht im Pfad: eine Weiterleitung ohne Sprachkürzel gehört dazu, eine andere Liste nicht", async () => {
    const first = { ...A, url: "https://verein.example.org/de/kurse/1/7", list: { next: at(2) } };
    const landed = (finalUrl: string) => ({ ...B, finalUrl: `https://verein.example.org${finalUrl}` });
    expect((await follow([first, landed("/kurse/2/7")])).end).toEqual([2, "ende", undefined]);
    for (const other of ["/kurse/3/7", "/kurse/2/8", "/termine/2/7"])
      expect((await follow([first, landed(other)])).end).toEqual([
        1,
        "gestoert",
        "Seite 2 der Liste: führt woanders hin",
      ]);
  });

  it("die nächste steht selbst im Katalog: zu Ende, ohne sie zu holen", async () => {
    const r = await follow([A, B], { catalog: [at(2)] });
    expect([r.end, r.asked]).toEqual([[1, "ende", undefined], []]);
  });

  it("leer: zwei in Folge beenden sie; geht es hinter einer weiter, gehört sie dazu", async () => {
    expect((await follow([A, EMPTY, { text: textOf("Auch hier nichts") }, C])).end).toEqual([
      1,
      "unklar",
      "Seite 2 der Liste: leer, danach leer",
    ]);
    const through = await follow([A, EMPTY, C]);
    expect([through.end, through.text.includes("Derzeit nichts weiter")]).toEqual([[3, "ende", undefined], true]);
    expect((await follow([A, EMPTY])).end).toEqual([1, "unklar", "Seite 2 der Liste: leer"]);
  });

  it("Archiv: zwei Seiten in Folge, auch gemischt mit einer leeren", async () => {
    const newest = { text: textOf(course("Neu", "20.01.2027"), course("Alt", "02.12.2026")) };
    const [one = {}, two = {}] = ARCHIVE;
    expect((await follow([newest, one, two, C])).end).toEqual([
      1,
      "unklar",
      "Seite 2 der Liste: archiv, danach archiv",
    ]);
    expect((await follow([newest, EMPTY, one, C])).end[1]).toBe("unklar");
    expect((await follow([newest, one, C])).end).toEqual([3, "ende", undefined]);
  });

  it("schon gelesen: dieselbe Adresse, oder derselbe Inhalt unter einer anderen Nummer", async () => {
    expect((await follow([A, { ...B, list: { next: LIST } }])).end).toEqual([
      2,
      "unklar",
      "Seite 3 der Liste: schon gelesen",
    ]);
    const again = { text: `Seite 3\n${A.text}\n1 2 3` };
    expect((await follow([A, B, again, C])).end).toEqual([2, "unklar", "Seite 3 der Liste: schon gelesen"]);
    // Nur Tag oder Uhrzeit sind anders: eine neue Seite, auch wenn jede Zeile mit Buchstaben gleich ist
    const table = (date: string) => ({ text: textOf("Babyschwimmen", "Freitag", date, "15:00") });
    expect((await follow([table("15.01.2027"), table("12.02.2027"), table("12.03.2027")])).end).toEqual([
      3,
      "ende",
      undefined,
    ]);
  });

  it.each<[string, Page, string, string]>([
    ["HTTP 503", { fails: "HTTP 503" }, "gestoert", "HTTP 503"],
    ["HTTP 404", { fails: "HTTP 404", klasse: "dauerhaft" }, "gestoert", "HTTP 404"],
    ["robots.txt", { fails: "robots.txt verbietet", klasse: "gesperrt" }, "gesperrt", "robots.txt verbietet"],
    ["Weiterleitung", { ...B, finalUrl: "https://verein.example.org/start" }, "gestoert", "führt woanders hin"],
    ["fremder Host", { ...B, finalUrl: "https://andere.example.org/kurse" }, "gestoert", "führt woanders hin"],
  ])("gestört: %s", async (_, page, end, reason) => {
    const r = await follow([A, page, C]);
    expect(r.end).toEqual([1, end, `Seite 2 der Liste: ${reason}`]);
    expect(r.more.at(-1)).toMatchObject({ url: at(2), ok: false });
  });

  it("was auf einer leeren Seite stand, nennt nur der Bericht, nicht der Zustand", async () => {
    const r = await follow([A, { fails: "Seite ohne Text („Bitte JavaScript einschalten“)" }]);
    expect(r.end[2]).toBe("Seite 2 der Liste: Seite ohne Text");
    expect(r.more[0]?.reason).toContain("JavaScript");
  });

  it("scheitert die Seite hinter einer leeren, endet die Liste davor und gilt als gestört", async () => {
    expect((await follow([A, EMPTY, { fails: "HTTP 503" }])).end).toEqual([
      1,
      "gestoert",
      "Seite 3 der Liste: HTTP 503",
    ]);
  });

  it("die Leiste geht weiter, aber der Code findet den Weg nicht", async () => {
    expect((await follow([{ ...A, list: { more: true } }])).end).toEqual([
      1,
      "ohne-weg",
      "Es gibt weitere Seiten, der Code findet sie nicht",
    ]);
  });

  it("jede Seite wird gelesen, egal wie viele und wie lang; eine gewollte Grenze ist ein Ende (Plan 0102, E6)", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      text: textOf(course(`Kurs ${i} ${"x".repeat(9000)}`, "11.01.2027")),
    }));
    const all = await follow(many);
    expect([all.end, all.asked.length]).toEqual([[60, "ende", undefined], 59]);
    expect(all.text).toContain("Kurs 59");
    const three = await follow(many, { maxPages: 3 });
    expect([three.end, three.asked]).toEqual([
      [3, "ende", undefined],
      [2, 3],
    ]);
  });

  it("erst Seite 50 nennt einen neuen Kurs, davor nur neue Tage bekannter: gefunden", async () => {
    const day = (i: number) => new Date(Date.UTC(2027, 0, 11 + i)).toISOString().slice(0, 10);
    const pages = Array.from({ length: 50 }, (_, i) => ({
      text: textOf("Babyschwimmen", day(i), "10:00 Uhr", ...(i === 49 ? ["PEKiP", day(i), "11:00 Uhr"] : [])),
    }));
    const r = await follow(pages);
    expect([r.end, r.text.includes("PEKiP")]).toEqual([[50, "ende", undefined], true]);
  });

  describe("was gelesen ist, geht an das Modell, auch wenn die Seite nach dem Ende aussieht", () => {
    const cells = (...courses: string[][]) => ({ text: ["Kurse", ...courses.flat()].join("\n") });
    const pekip = ["PEKiP", "Montag", "9:00 Uhr", "FZ Süd"];
    const massage = ["Babymassage", "Montag", "10:30 Uhr", "FZ Süd"];
    const group = ["Krabbelgruppe", "Dienstag", "15:00 Uhr", "FZ Süd"];

    it("ein neuer Kurs aus lauter bekannten Werten auf der letzten Seite", async () => {
      const r = await follow([cells(pekip, massage, group), cells(["PEKiP", "Montag", "10:30 Uhr", "FZ Süd"])]);
      expect([r.end, r.text.includes("PEKiP\nMontag\n10:30 Uhr")]).toEqual([[2, "ende", undefined], true]);
    });

    it("Kurse, die sich nur in Nummer oder Alter unterscheiden, sind neu", async () => {
      const page = (n: number) => cells(["Miniclub", `Kurs Nr. ${n}`, `${n}–${n + 1} Monate`, "Montag", "9:00 Uhr"]);
      expect((await follow([1, 2, 3, 4, 5].map(page))).end).toEqual([5, "ende", undefined]);
    });

    it("Seiten mit nur Bekanntem: Zwei hintereinander beenden das Blättern, ihr Text zählt", async () => {
      const all = cells(pekip, massage, group, pekip);
      const [one, two] = [
        { text: [...massage, ...group].join("\n") },
        { text: [...group, ...pekip.slice(0, 3)].join("\n") },
      ];
      expect((await follow([all, one, two, C])).end).toEqual([
        3,
        "unklar",
        "Seite 2 der Liste: nichts Neues, danach nichts Neues",
      ]);
      expect((await follow([all, one])).end).toEqual([2, "ende", undefined]);
    });

    it("ein fernes Gültigkeitsdatum an Wochengruppen sagt nichts über das Ende", async () => {
      const page = (name: string) => ({ text: textOf(name, "Freitag, 15 Uhr", "gültig bis 31.12.2028") });
      const names = ["Krabbelgruppe", "Miniclub", "Musikgarten", "Babytreff"];
      expect((await follow(names.map(page))).end).toEqual([4, "ende", undefined]);
    });
  });

  describe("Kalender, die sich ohne Ende weiterblättern lassen, enden trotzdem (Plan 0102, E6)", () => {
    const DAYS = ["2026-01-04", "2027-01-04", "2027-01-20", "2027-03-01", "2027-06-01", "2027-09-15", "2027-12-28"];
    const plus = (day: string, n: number) => addDays(day, n);
    const calendar = (today: string, textAt: (n: number) => string) => {
      const at = (n: number): Ok => ({
        url: `${LIST}?page=${n}`,
        art: "html",
        ok: true,
        ms: 1,
        text: textAt(n),
        list: { next: `${LIST}?page=${n + 1}` },
      });
      return followList({
        first: at(1),
        catalog: [],
        today,
        until: plus(today, 366),
        fetchPage: async (_, n) => {
          if (n > 200) throw new Error("blättert ohne Ende");
          return at(n);
        },
      });
    };
    const german = (day: string) => `${day.slice(8)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
    const short = (day: string) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;
    /** Die Tage des n-ten Monats ab heute, die auf einen dieser Wochentage (1 = Montag) fallen */
    const inMonth = (today: string, n: number, weekdays: readonly number[]) => {
      const first = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2 + n, 1));
      return Array.from({ length: 31 }, (_, i) => new Date(first.getTime() + i * 86_400_000))
        .filter((d) => d.getUTCMonth() === first.getUTCMonth())
        .map((d) => d.toISOString().slice(0, 10))
        .filter((d) => weekdays.includes(isoWeekday(d)));
    };
    /** Endet er hinter dem Horizont, ohne zu früh aufzuhören? */
    const expectReadTo = (r: { ended: ListEnd; text: string }, last: string, most: number, end = "unklar") => {
      expect(r.ended).toMatchObject({ end, isOpenEnded: true });
      expect(r.text).toContain(last);
      expect(r.ended.pages).toBeLessThanOrEqual(most);
    };

    it.each(DAYS)(
      "mit Jahr, je Woche ein Blatt, mit Rechenzeit und nächstem Termin im Fuß (heute %s)",
      async (today) => {
        const r = await calendar(today, (n) =>
          [
            textOf(course("Turnen", german(plus(today, 7 * (n - 1))))),
            `Nächster Termin: ${german(plus(today, 7))}`,
            `Erzeugt in ${n} ms`,
          ].join("\n"),
        );
        expectReadTo(r, german(plus(today, 364)), 55, "ende");
      },
    );

    it.each(DAYS)("ohne Jahr, je Woche ein Blatt (heute %s)", async (today) => {
      const r = await calendar(today, (n) => {
        const day = plus(today, 7 * (n - 1));
        const extra = n === 40 ? ["Lichterfest", short(day), "17:00 Uhr"] : [];
        return textOf("Turnen", short(day), "10:00 Uhr", ...extra, `Erzeugt in ${n} ms`);
      });
      expectReadTo(r, "Lichterfest", 55);
      expect(r.ended.pages).toBeGreaterThanOrEqual(54);
    });

    it.each(DAYS)("ohne Jahr, je Monat ein Blatt, zwei Wochentage und eine Sommerpause (heute %s)", async (today) => {
      const r = await calendar(today, (n) => {
        const days = inMonth(today, n, [1, 4]).filter((d) => d.slice(5) < "07-05" || d.slice(5) > "09-10");
        const rows = days.flatMap((d) =>
          isoWeekday(d) === 1 ? ["Mo", short(d), "Turnen", "10:00 Uhr"] : ["Do", short(d), "PEKiP", "9:30 Uhr"],
        );
        const extra = n === 11 ? ["Sonderkurs", short(inMonth(today, n, [2])[0] ?? ""), "17:00 Uhr"] : [];
        return textOf(...rows, ...extra);
      });
      expectReadTo(r, "Sonderkurs", 24);
    });

    it("ein neuer Kurs hinter dem Horizont: Der Lauf liest weiter, bis auch er sich wiederholt", async () => {
      const r = await calendar("2027-01-04", (n) => {
        const day = plus("2027-01-04", 7 * (n - 1));
        return textOf("Turnen", short(day), "10:00 Uhr", ...(n > 53 ? ["Krabbelgruppe", short(day), "9:00 Uhr"] : []));
      });
      expectReadTo(r, "Krabbelgruppe", 108);
    });

    it("hinter dem Horizont kommen nur noch leere Blätter: auch das ist ein Ende", async () => {
      const today = "2027-01-04";
      const r = await calendar(today, (n) =>
        n > 54 ? textOf("Keine Termine") : textOf(course("Turnen", german(plus(today, 7 * (n - 1))))),
      );
      expect(r.ended).toEqual({ pages: 54, end: "ende", isOpenEnded: true });
    });

    it("leere Blätter in den Ferien beenden ihn nicht, ein halbes Jahr ohne Termin schon", async () => {
      const today = "2027-01-04";
      const weekly = (isOpen: (n: number) => boolean) =>
        calendar(today, (n) =>
          isOpen(n) ? textOf(course("Turnen", german(plus(today, 7 * (n - 1))))) : textOf("Keine Termine"),
        );
      expect((await weekly((n) => n < 25 || n > 34)).ended).toMatchObject({ end: "ende", isOpenEnded: true });
      const over = await weekly((n) => n < 25);
      expect([over.ended.pages, over.ended.end, over.more.length]).toEqual([24, "unklar", 50]);
      // Gibt der Server hinter dem Ende immer die letzte Seite aus, ist das keine Pause
      const last = await calendar(today, (n) => textOf(course("Turnen", german(plus(today, 7 * Math.min(n - 1, 9))))));
      expect(last.ended).toEqual({ pages: 10, end: "unklar", reason: "Seite 11 der Liste: schon gelesen" });
      // Zwei Seiten sagen noch nichts über den Abstand
      expect((await follow([A, EMPTY, { text: textOf("Auch hier nichts") }, C])).ended.end).toBe("unklar");
    });

    it("eine Liste ohne weitere Seite ist zu Ende, auch wenn die letzte hinter dem Horizont liegt", async () => {
      const r = await follow([
        { text: textOf(course("Turnen", "20.12.2027")) },
        { text: textOf(course("Turnen", "05.02.2028")) },
      ]);
      expect(r.ended).toEqual({ pages: 2, end: "ende" });
    });

    it("nur mit Wochentagen: sofort, auch wenn die Seite ihre Rechenzeit nennt", async () => {
      const r = await calendar("2027-01-04", () => textOf("Turnen", "Freitag", "10:00 Uhr"));
      expect(r.ended).toEqual({ pages: 1, end: "unklar", reason: "Seite 2 der Liste: schon gelesen" });
      const noisy = await calendar("2027-01-04", (n) => textOf(`Erzeugt in ${n} ms`, "Turnen", "Freitag", "10:00 Uhr"));
      expect(noisy.ended).toEqual({
        pages: 3,
        end: "unklar",
        reason: "Seite 2 der Liste: nichts Neues, danach nichts Neues",
      });
    });

    describe.each(DAYS)("Listen ohne Jahr, nach Gruppen sortiert, sind keine Kalender (heute %s)", (today) => {
      const MONTHS = [
        "5.1.",
        "2.2.",
        "2.3.",
        "6.4.",
        "4.5.",
        "1.6.",
        "6.7.",
        "3.8.",
        "7.9.",
        "5.10.",
        "2.11.",
        "7.12.",
      ];
      const until = plus(today, 366);
      const row = (...cells: string[]) => cells.join("\n");
      it.each<[string, string[][]]>([
        ["Orte", [["Krabbelgruppe Süd"], ["Krabbelgruppe Nord"], ["Krabbelgruppe West"]]],
        ["Nummern", [["Miniclub 1"], ["Miniclub 2"], ["Miniclub 3"]]],
        [
          "Alter",
          [
            ["Musik", "6–12 Monate"],
            ["Musik", "12–18 Monate"],
            ["Musik", "18–24 Monate"],
          ],
        ],
        ["Wochentage", [["PEKiP Montag 9 Uhr"], ["PEKiP Dienstag 9 Uhr"], ["PEKiP Freitag 9 Uhr"]]],
        [
          "Werte in eigenen Zeilen",
          [
            ["PEKiP", "Montag", "FZ Süd"],
            ["Turnen", "Montag", "FZ Nord"],
            ["PEKiP", "Montag", "FZ Nord"],
          ],
        ],
      ])("%s", async (_, groups) => {
        const rows = groups.flatMap((g) => MONTHS.map((day) => row(...g, day, "10:00 Uhr")));
        // ein Kurs je Seite, dann drei: Der nächste Abschnitt beginnt mitten auf einer Seite
        for (const [size, skip] of [
          [1, 0],
          [3, 2],
          [2, 1],
        ] as const) {
          const left = rows.slice(skip);
          const pages = Array.from({ length: Math.ceil(left.length / size) }, (_, i) => ({
            text: textOf(...left.slice(i * size, (i + 1) * size)),
          }));
          const r = await follow(pages, { today, until });
          // Am 1. März gilt der „7.12.“ auf der letzten Seite als vorbei
          expect(r.ended.pages).toBeGreaterThanOrEqual(pages.length - 1);
          expect(r.ended.reason ?? "").not.toContain("zu spät");
        }
      });
    });
  });
});
