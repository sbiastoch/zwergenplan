import { describe, expect, it } from "vitest";
import { detailLinks, MAX_DETAILS, MAX_DETAILS_MS, withDetails } from "./details.ts";
import type { ExtractInput, ExtractOutcome, Extractor } from "./extract.ts";
import { MAX_INPUT_CHARS, type PageOutcome } from "./fetch.ts";
import type { RawEvent } from "./raw.ts";

const LIST = "https://example.org/kurse/";
const ONE = "https://example.org/kurs?id=1";
const TWO = "https://example.org/kurs?id=2";
const page = (url: string, over: Partial<Extract<PageOutcome, { ok: true }>> = {}): PageOutcome => ({
  url,
  art: "html",
  ok: true,
  text: `Text ${url}`,
  ms: 1,
  ...over,
});
const REASON = { dauerhaft: "HTTP 404", gesperrt: "robots.txt", voruebergehend: "Zeitüberschreitung" };
const down = (url: string, klasse: keyof typeof REASON): PageOutcome => ({
  url,
  art: "html",
  ok: false,
  reason: REASON[klasse],
  ms: 1,
  klasse,
});
const event = (title: string, sourceUrl: string, over: Partial<RawEvent> = {}) =>
  ({ title, sourceUrl, ...over }) as RawEvent;
const input = {
  pageUrls: [LIST],
  text: `## Seite 1: ${LIST} (html)\nListe`,
  allowedUrls: [LIST],
} as unknown as ExtractInput;

/** Ein Aufruf über `withDetails`; `answers` beantwortet die Detailseiten, `outcome` das Modell */
function setup(urls: string[], answers: (url: string) => PageOutcome, outcome?: ExtractOutcome) {
  const fetched: string[] = [];
  const seen: ExtractInput[] = [];
  const model: Extractor = async (i) => {
    seen.push(i);
    return { outcome: outcome ?? { kind: "ok", events: [], model: "haiku" }, calls: [] };
  };
  const unit = { pages: [{ url: LIST, text: "Liste" }], text: input.text };
  const { extractor, missing, attached } = withDetails(model, unit, urls, async (url) => {
    fetched.push(url);
    return answers(url);
  });
  return { extractor, missing, attached, fetched, seen };
}
const live = new AbortController().signal;

describe("detailLinks", () => {
  const html = `<a href="/kurs?id=2">Zwei</a><a href="/kurs?id=1#anmeldung">Eins</a><a href="${ONE}">Mehr</a>
    <a href="/kontakt">Kontakt</a><a href="https://anderswo.example/kurs?id=3">Fremd</a>`;

  it("nur Adressen mit dem Anfang aus dem Katalog, ohne Fragment, jede einmal, in der Reihenfolge der Seite", () => {
    expect(detailLinks(html, LIST, "https://example.org/kurs?id=")).toEqual([TWO, ONE]);
  });

  it("die Liste selbst ist keine Detailseite", () => {
    const own = `<a href="${LIST}">Kurse</a><a href="${LIST}#oben">Oben</a><a href="${LIST}baby">Babys</a>`;
    expect(detailLinks(own, LIST, LIST)).toEqual([`${LIST}baby`]);
  });
});

describe("withDetails (Plan 0070, E2)", () => {
  it("gibt die Detailseiten hinter der Liste mit und erlaubt sie als Herkunft", async () => {
    const { extractor, attached, seen } = setup([ONE, TWO], (u) =>
      page(u, u === TWO ? { finalUrl: `${TWO}&x=1` } : {}),
    );
    expect(attached()).toBeUndefined();
    const r = await extractor(input, live);
    expect(r.outcome).toEqual({ kind: "ok", events: [], model: "haiku" });
    expect(seen[0]?.text).toBe(input.text);
    const [intro, ...sections] = seen[0]?.attached?.split("\n\n") ?? [];
    expect(intro).toMatch(/^Die folgenden Seiten beschreiben Kurse von Seite 1 genauer\. Erfasse jeden Kurs einmal\./);
    // Platzstand von einer Seite, die nicht jede Nacht geholt wird, trüge sonst das Datum von heute
    expect(intro).toMatch(/ Ob noch Plätze frei sind, gilt nur nach Seite 1\.$/);
    expect(sections).toEqual([`## Seite 2: ${ONE} (html)\nText ${ONE}`, `## Seite 3: ${TWO} (html)\nText ${TWO}`]);
    expect(seen[0]?.allowedUrls).toEqual([LIST, ONE, TWO, `${TWO}&x=1`]);
    // dasselbe für den Richter des ID-Gates, die Adressen in der Reihenfolge des Texts
    const pages = [ONE, TWO].map((url) => ({ url, text: `Text ${url}` }));
    expect(attached()).toEqual({ text: seen[0]?.attached, pages });
  });

  it("Herkunft der Events bleibt die Terminseite, die übrigen Felder bleiben", async () => {
    const events = [event("Detail", `${ONE}#top`), event("Liste", LIST), event("Weiter", `${TWO}&x=1`)];
    const { extractor } = setup([ONE, TWO], (u) => page(u, u === TWO ? { finalUrl: `${TWO}&x=1` } : {}), {
      kind: "ok",
      events,
      model: "haiku",
      warnings: ["Hinweis"],
    });
    const { outcome } = await extractor(input, live);
    expect(outcome).toEqual({
      kind: "ok",
      events: events.map((e) => ({ ...e, sourceUrl: LIST })),
      model: "haiku",
      warnings: ["Hinweis"],
    });
  });

  it("holt die Seiten einmal, auch für die Frage, was fehlt, und den zweiten Versuch", async () => {
    const { extractor, missing, attached, fetched, seen } = setup([ONE], page);
    expect(await missing(live)).toEqual([]);
    expect(attached()?.pages).toEqual([{ url: ONE, text: `Text ${ONE}` }]);
    await extractor(input, live);
    await extractor({ ...input, strong: true }, live);
    expect(fetched).toEqual([ONE]);
    expect(seen.map((s) => s.attached)).toEqual([seen[0]?.attached, seen[0]?.attached]);
  });

  it("eine Seite, die es nicht mehr gibt, fehlt mit Hinweis", async () => {
    const { extractor, missing, seen } = setup([ONE, TWO], (u) => (u === ONE ? down(u, "dauerhaft") : page(u)));
    const { outcome } = await extractor(input, live);
    expect(outcome).toMatchObject({ kind: "ok", warnings: [`Detailseite ${ONE} fehlt (HTTP 404)`] });
    expect(outcome).not.toHaveProperty("detailsFailing");
    expect(await missing(live)).toEqual([]);
    expect(seen[0]?.attached?.split("\n\n").slice(1)).toEqual([`## Seite 2: ${TWO} (html)\nText ${TWO}`]);
  });

  it.each<[string, PageOutcome, string]>([
    ["gestörte", down(ONE, "voruebergehend"), "Zeitüberschreitung"],
    ["leere", page(ONE, { text: " \n" }), "leer"],
  ])("eine %s Seite hält die übrigen nicht auf, fehlt aber nur heute", async (_, first, reason) => {
    const { extractor, missing, seen } = setup([ONE, TWO], (u) => (u === ONE ? first : page(u)));
    const { outcome } = await extractor(input, live);
    const note = `Detailseite ${ONE} fehlt (${reason})`;
    expect(outcome).toMatchObject({ kind: "ok", warnings: [note], detailsFailing: note });
    expect(await missing(live)).toEqual([ONE]);
    expect(seen[0]?.attached?.split("\n\n").slice(1)).toEqual([`## Seite 2: ${TWO} (html)\nText ${TWO}`]);
  });

  it("eine per robots.txt gesperrte bleibt es: gemeldet, aber nicht nur heute weg", async () => {
    const { extractor, missing } = setup([ONE, TWO], (u) => (u === ONE ? down(u, "gesperrt") : page(u)));
    const note = `Detailseite ${ONE} fehlt (robots.txt)`;
    expect((await extractor(input, live)).outcome).toMatchObject({ warnings: [note], detailsFailing: note });
    expect(await missing(live)).toEqual([]);
  });

  it("bleibt ein Kurs ohne Ende, erfährt es der Wächter, auch wenn die Liste keine Detailseite verlinkt", async () => {
    const events = [
      event("Offen", LIST, { openEnd: true }),
      event("Klar", LIST),
      event("Auch", ONE, { openEnd: true }),
    ];
    const outcome: ExtractOutcome = { kind: "ok", events, model: "haiku" };
    const first = "Kurs ohne Ende trotz Detailseiten: „Offen“";
    const none = setup([], page, { ...outcome, events: events.slice(0, 2) });
    const r = await none.extractor(input, live);
    expect(r.outcome).toMatchObject({ detailsFailing: first });
    expect(await none.missing(live)).toEqual([]);
    expect(r.outcome).not.toHaveProperty("warnings");
    expect(none.seen[0]).not.toHaveProperty("attached");
    const some = await setup([ONE], page, outcome).extractor(input, live);
    expect(some.outcome).toMatchObject({ detailsFailing: `${first} – und 1 weitere` });
    // ohne solche Kurse gibt es nichts zu melden
    const fine = await setup([], page, { ...outcome, events: events.slice(1, 2) }).extractor(input, live);
    expect(fine.outcome).toEqual({ ...outcome, events: events.slice(1, 2) });
  });

  it("fehlen alle, bleibt es bei der Liste", async () => {
    const { extractor, missing, attached, seen } = setup([ONE, TWO], (u) => down(u, "voruebergehend"));
    const detailsFailing = `Detailseite ${ONE} fehlt (Zeitüberschreitung) – und 1 weitere`;
    expect((await extractor(input, live)).outcome).toMatchObject({ kind: "ok", detailsFailing });
    expect(await missing(live)).toEqual([ONE, TWO]);
    expect(seen[0]).not.toHaveProperty("attached");
    expect(attached()).toBeUndefined();
  });

  it("über der Obergrenze: die ersten, mit Hinweis", async () => {
    const urls = Array.from({ length: MAX_DETAILS + 2 }, (_, i) => `https://example.org/kurs?id=${i}`);
    const { extractor, fetched } = setup(urls, page);
    const { outcome } = await extractor(input, live);
    expect(fetched).toEqual(urls.slice(0, MAX_DETAILS));
    expect(outcome).toMatchObject({ warnings: ["2 von 22 Detailseiten nicht gelesen (höchstens 20)"] });
  });

  it("dauert es zu lange, holt sie keine weitere, und die übrigen fehlen nur heute", async () => {
    const slow = (u: string) => page(u, { ms: MAX_DETAILS_MS / 2 });
    const three = "https://example.org/kurs?id=3";
    const { extractor, missing, fetched, seen } = setup([ONE, TWO, three], slow);
    expect(await missing(live)).toEqual([three]);
    expect(fetched).toEqual([ONE, TWO]);
    const reason = `Detailseite ${three} fehlt (nicht geholt, die Seiten davor brauchten zu lange)`;
    expect((await extractor(input, live)).outcome).toMatchObject({ warnings: [reason], detailsFailing: reason });
    expect(seen[0]?.attached).toContain(`Text ${TWO}`);
  });

  it("zu groß: nie gekürzt, sondern gescheitert", async () => {
    const { extractor, missing, seen } = setup([ONE], (u) => page(u, { text: "x".repeat(MAX_INPUT_CHARS) }));
    expect(await missing(live)).toEqual([]);
    expect((await extractor(input, live)).outcome).toEqual({
      kind: "fehler",
      reason: "Eingabe mit Detailseiten zu groß",
    });
    expect(seen).toEqual([]);
  });

  it("abgebrochener Lauf: kein Abruf", async () => {
    const { extractor, fetched } = setup([ONE], page);
    expect((await extractor(input, AbortSignal.abort())).outcome.kind).toBe("fehler");
    expect(fetched).toEqual([]);
  });

  it("Fehler und Abbruch des Modells gehen durch", async () => {
    const outcome: ExtractOutcome = { kind: "abort", abort: "limit" };
    expect((await setup([ONE], page, outcome).extractor(input, live)).outcome).toEqual(outcome);
  });
});
