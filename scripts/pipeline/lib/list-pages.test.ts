import { describe, expect, it } from "vitest";
import type { PageOutcome } from "./fetch.ts";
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
    reserved: 0,
    maxInput: 350_000,
    today: "2027-01-04",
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

  it("Grenzen: 40 Seiten und der Platz der Eingabe sind Störungen, eine gewollte Grenze ist ein Ende", async () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      text: textOf(course(`Kurs ${i} ${"x".repeat(i)}`, "11.01.2027")),
    }));
    const all = await follow(many);
    expect([all.end, all.asked.length]).toEqual([[40, "gestoert", "Liste hat mehr als 40 Seiten"], 39]);
    const three = await follow(many, { maxPages: 3 });
    expect([three.end, three.asked]).toEqual([
      [3, "ende", undefined],
      [2, 3],
    ]);
    const big = { text: textOf(course("Groß", "14.01.2027"), "y".repeat(900)) };
    expect((await follow([A, big], { maxInput: 1000, reserved: 100 })).end).toEqual([
      1,
      "gestoert",
      "Liste hat mehr als 900 Zeichen",
    ]);
  });
});
