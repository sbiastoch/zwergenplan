import { describe, expect, it } from "vitest";
import {
  type DetailPages,
  detailKeys,
  detailLinks,
  detailNews,
  detailOf,
  loadDetails,
  MAX_DETAILS,
  MAX_DETAILS_MS,
  withDetails,
  withoutGone,
} from "./details.ts";
import type { FetchedProvider, PageOutcome } from "./fetch.ts";
import { rawEvent, TEST_PAGE } from "./test-events.ts";

const LIST = "https://example.org/kurse/";
const ONE = "https://example.org/kurs?id=1";
const TWO = "https://example.org/kurs?id=2";
const THREE = "https://example.org/kurs?id=3";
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
const unit = { pages: [{ url: LIST, text: "Liste" }] };
const live = new AbortController().signal;

/** `answers` beantwortet die Detailseiten */
async function load(urls: string[], answers: (url: string) => PageOutcome) {
  const fetched: string[] = [];
  const fetchDetail = async (url: string) => {
    fetched.push(url);
    return answers(url);
  };
  const details = await loadDetails(unit, urls, fetchDetail, live);
  if (!details) throw new Error("Abbruch unerwartet");
  return { ...details, fetched };
}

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

describe("loadDetails (Plan 0070, E2)", () => {
  it("setzt die Detailseiten hinter die Liste, die Adressen in der Reihenfolge des Texts", async () => {
    const r = await load([ONE, TWO], (u) => page(u, u === TWO ? { finalUrl: `${TWO}&x=1` } : {}));
    const [intro, ...sections] = r.text.split("\n\n");
    expect(intro).toMatch(/^Die folgenden Seiten beschreiben Kurse der Liste genauer\. Erfasse jeden Kurs einmal\./);
    expect(sections).toEqual([`## Seite 2: ${ONE} (html)\nText ${ONE}`, `## Seite 3: ${TWO} (html)\nText ${TWO}`]);
    expect(r.pages).toEqual([ONE, TWO].map((url) => ({ url, text: `Text ${url}` })));
    expect(r).toMatchObject({ missing: [], skipped: [], gone: [], notes: [], problems: [] });
  });

  it("eine Seite, die es nicht mehr gibt, fehlt mit Hinweis", async () => {
    const r = await load([ONE, TWO], (u) => (u === ONE ? down(u, "dauerhaft") : page(u)));
    expect(r).toMatchObject({ missing: [], gone: [ONE], notes: [`Detailseite ${ONE} fehlt (HTTP 404)`], problems: [] });
    expect(r.text.split("\n\n").slice(1)).toEqual([`## Seite 2: ${TWO} (html)\nText ${TWO}`]);
  });

  it("eine gestörte Seite hält die übrigen nicht auf, fehlt aber nur heute", async () => {
    const r = await load([ONE, TWO], (u) => (u === ONE ? down(u, "voruebergehend") : page(u)));
    const note = `Detailseite ${ONE} fehlt (Zeitüberschreitung)`;
    expect(r).toMatchObject({ missing: [ONE], gone: [], notes: [note], problems: [note] });
    expect(r.text.split("\n\n").slice(1)).toEqual([`## Seite 2: ${TWO} (html)\nText ${TWO}`]);
  });

  it("eine per robots.txt gesperrte bleibt es: gemeldet, aber nicht nur heute weg", async () => {
    const r = await load([ONE, TWO], (u) => (u === ONE ? down(u, "gesperrt") : page(u)));
    const note = `Detailseite ${ONE} fehlt (robots.txt)`;
    expect(r).toMatchObject({ missing: [], gone: [ONE], notes: [note], problems: [note] });
  });

  it("fehlen alle, gibt es nichts mitzugeben", async () => {
    expect(await load([ONE, TWO], (u) => down(u, "voruebergehend"))).toMatchObject({ text: "", missing: [ONE, TWO] });
  });

  it("über der Obergrenze: die ersten, mit Hinweis", async () => {
    const urls = Array.from({ length: MAX_DETAILS + 2 }, (_, i) => `https://example.org/kurs?id=${i}`);
    const r = await load(urls, page);
    expect(r.fetched).toEqual(urls.slice(0, MAX_DETAILS));
    expect(r).toMatchObject({
      skipped: urls.slice(MAX_DETAILS),
      missing: [],
      notes: ["2 von 22 Detailseiten nicht gelesen (höchstens 20)"],
      problems: [],
    });
  });

  it("dauert es zu lange, holt sie keine weitere, und die übrigen fehlen nur heute", async () => {
    const r = await load([ONE, TWO, THREE], (u) => page(u, { ms: MAX_DETAILS_MS / 2 }));
    expect(r.fetched).toEqual([ONE, TWO]);
    const reason = `Detailseite ${THREE} fehlt (nicht geholt, die Seiten davor brauchten zu lange)`;
    expect(r).toMatchObject({ missing: [THREE], notes: [reason], problems: [reason] });
    expect(r.text).toContain(`Text ${TWO}`);
  });

  it("abgebrochener Lauf: kein Abruf", async () => {
    let fetched = 0;
    const fetchDetail = async (url: string) => {
      fetched++;
      return page(url);
    };
    expect(await loadDetails(unit, [ONE], fetchDetail, AbortSignal.abort())).toBeUndefined();
    expect(fetched).toBe(0);
  });
});

describe("Detailseiten seit der letzten Lesung (Plan 0071, E14)", () => {
  /** `texts`: Text je Adresse, `undefined` heißt nur heute nicht da */
  const today = (texts: Record<string, string | undefined>, skipped: string[] = []): DetailPages => ({
    text: "…",
    pages: Object.entries(texts).flatMap(([url, text]) => (text === undefined ? [] : [{ url, text }])),
    missing: Object.entries(texts).flatMap(([url, text]) => (text === undefined ? [url] : [])),
    skipped,
    gone: [],
    notes: [],
    problems: [],
  });
  const COURSE = "Babyschwimmen\nFr 15.01.2027 10:00 bis 12.02.2027\nNoch 3 Plätze frei";
  const ADULTS = "Kraulen für Erwachsene\nDi 12.01.2027 19:00\nNoch 5 Plätze frei";
  const offered = (url: string, format: "kurs" | "regelmaessig" = "kurs", from = "2027-01-15") =>
    rawEvent("Babyschwimmen", { url, format, schedule: { kind: "weekly", weekdays: ["FR"], start: "10:00", from } });
  const offers = [offered(LIST, "regelmaessig"), offered(ONE)];
  const first = detailKeys(today({ [ONE]: COURSE, [TWO]: ADULTS }), offers, undefined);
  const QUIET = { recheck: new Set(), unowned: false, added: undefined };
  const news = (texts: Record<string, string | undefined>, skipped?: string[]) =>
    detailNews(first, today(texts, skipped), offers);

  it("gleich oder nur heute nicht da: nichts Neues", () => {
    expect(news({ [ONE]: COURSE, [TWO]: ADULTS })).toEqual(QUIET);
    expect(news({ [ONE]: undefined, [TWO]: undefined })).toEqual(QUIET);
    expect(news({ [ONE]: COURSE }, [TWO])).toEqual(QUIET);
  });

  it("ändert sich die Seite eines Angebots, ist es zu prüfen, auch wenn sie nicht mehr verlinkt ist", () => {
    const full = COURSE.replace("Noch 3 Plätze frei", "Ausgebucht");
    expect(news({ [ONE]: full, [TWO]: ADULTS })).toEqual({ ...QUIET, recheck: new Set([1]) });
    expect(news({ [TWO]: ADULTS })).toEqual({ ...QUIET, recheck: new Set([1]) });
  });

  it("bei einer Seite ohne Angebot zählen nur Tage und Uhrzeiten, und ob sie noch da ist, ist egal", () => {
    expect(news({ [ONE]: COURSE, [TWO]: ADULTS.replace("5", "4") })).toEqual(QUIET);
    expect(news({ [ONE]: COURSE, [TWO]: ADULTS.replace("12.01.", "19.01.") })).toEqual({ ...QUIET, unowned: true });
    expect(news({ [ONE]: COURSE })).toEqual(QUIET);
  });

  it("eine Seite, die die letzte Lesung nicht kannte, wer sie verlinkt, und jeder Kurs ohne eigene", () => {
    const texts = { [ONE]: COURSE, [TWO]: ADULTS, [THREE]: "Neu" };
    expect(news(texts)).toEqual({ ...QUIET, added: new Set() });
    // Eine Gruppe verlinkt zu Recht die Liste, und eine gestörte Seite ist trotzdem seine
    const more = [...offers, offered(LIST), offered("https://buchung.example/42"), offered(TWO), offered(THREE)];
    const down = { ...texts, [TWO]: undefined };
    expect(detailNews(first, today(down), more)).toEqual({ ...QUIET, added: new Set([2, 3, 5]) });
  });

  it("gab es eine verlinkte Seite nicht, liest der Lauf die Liste ganz, sobald sich daran etwas ändert", () => {
    const gone = { ...today({ [ONE]: COURSE }), gone: [TWO] };
    const keys = detailKeys(gone, offers, undefined);
    expect(keys).toEqual({ ...first, [TWO]: "weg" });
    for (const still of [gone, today({ [ONE]: COURSE, [TWO]: undefined })])
      expect(detailNews(keys, still, offers)).toEqual(QUIET);
    // Sie ist da, oder die Liste nennt sie nicht mehr: Vielleicht hat das Angebot jetzt eine andere
    for (const later of [today({ [ONE]: COURSE, [TWO]: ADULTS }), today({ [ONE]: COURSE })])
      expect(detailNews(keys, later, offers)).toEqual({ ...QUIET, unowned: true });
  });

  it("fehlte eine Seite und steht ihr Angebot unverändert da, gilt ihr alter Eintrag weiter", () => {
    const quiet = detailKeys(today({ [ONE]: undefined, [TWO]: ADULTS }), offers, { keys: first, stood: offers });
    expect(quiet).toEqual(first);
    // ohne die Seite gelesen: Sobald sie da ist, fragt der Lauf nach dem Angebot
    for (const before of [undefined, { keys: first, stood: offers.slice(0, 1) }]) {
      const keys = detailKeys(today({ [ONE]: undefined, [TWO]: ADULTS }), offers, before);
      expect(keys).toEqual({ ...first, [ONE]: "fehlt" });
      expect(detailNews(keys, today({ [ONE]: undefined, [TWO]: ADULTS }), offers)).toEqual(QUIET);
      expect(detailNews(keys, today({ [ONE]: COURSE, [TWO]: ADULTS }), offers).recheck).toEqual(new Set([1]));
    }
  });

  describe("wurde ein Kurs ohne eigene Seite gelesen, ist die fehlende vielleicht seine", () => {
    const texts = { [ONE]: COURSE, [TWO]: undefined };
    /** `stood` steht unverändert da, `read` hat die Lesung angesehen */
    const keysWith = (stood: typeof offers, ...read: typeof offers) =>
      detailKeys(today(texts), [...stood, ...read], { keys: first, stood });
    const BOOKING = "https://buchung.example/42";

    it.each([
      ["wieder da", { ...texts, [TWO]: ADULTS }],
      ["nicht mehr verlinkt", { [ONE]: COURSE }],
    ])("ist sie %s, liest der Lauf einmal neu", (_, later) => {
      for (const url of [LIST, BOOKING]) {
        const read = [...offers, offered(url)];
        const keys = keysWith(offers, offered(url));
        expect(keys).toEqual({ ...first, [TWO]: "fehlt" });
        expect(detailNews(keys, today(texts), read)).toEqual(QUIET);
        expect(detailNews(keys, today(later), read)).toEqual({ ...QUIET, unowned: true });
        const settled = detailKeys(today(later), read, undefined);
        expect(detailNews(settled, today(later), read)).toEqual(QUIET);
      }
    });

    it("sonst nicht: Er stand schon so da, er hat eine Seite, es ist kein Kurs, oder ein anderer verlinkt sie", () => {
      expect(keysWith([...offers, offered(LIST)])).toEqual(first);
      expect(keysWith(offers, offered(ONE))).toEqual(first);
      expect(keysWith(offers, offered(LIST, "regelmaessig"))).toEqual(first);
      expect(keysWith([...offers, offered(TWO)], offered(LIST))).toEqual(first);
    });

    it("ein abgelaufener Kurs, der noch dasteht, verdeckt keinen neuen, und entfällt er, ist nichts zu fragen", () => {
      const stood = [...offers, offered(LIST, "kurs", "2026-10-02")];
      const keysAfter = (...read: typeof offers) =>
        detailKeys(today(texts), [...offers, ...read], { keys: first, stood });
      expect(keysAfter(offered(LIST))).toEqual({ ...first, [TWO]: "fehlt" });
      expect(keysAfter()).toEqual(first);
    });

    it("fällt der weg, der sie verlinkt, ist sie wieder offen", () => {
      const keys = detailKeys(today(texts), [offered(LIST)], { keys: first, stood: [offered(TWO)] });
      expect(keys[TWO]).toBe("fehlt");
    });
  });
});

describe("withoutGone", () => {
  it("gibt es seine Seite nicht mehr, oder gab es sie nie, verlinkt ein Angebot die Terminseite", () => {
    const today: DetailPages = {
      text: "…",
      pages: [{ url: ONE, text: "Eins" }],
      missing: [TWO],
      skipped: [],
      gone: [THREE],
      notes: [],
      problems: [],
    };
    const linkOf = (url: string, before = {}) => withoutGone([rawEvent("Kurs", { url })], before, today)[0]?.url;
    const BOOKING = "https://buchung.example/42";
    for (const url of [ONE, TWO, BOOKING]) expect([linkOf(url), linkOf(url, { [ONE]: "a" })]).toEqual([url, url]);
    expect(linkOf(THREE)).toBe(TEST_PAGE);
    // Die Liste nennt sie nicht mehr
    expect(linkOf(BOOKING, { [BOOKING]: "a" })).toBe(TEST_PAGE);
  });
});

describe("detailOf", () => {
  it("die Seite, die ein Angebot verlinkt; fehlt sie heute, keine andere", () => {
    const [a, b] = [ONE, TWO].map((url, i) => `## Seite ${i + 2}: ${url} (html)\n## TEXT\nSeite ${i}`);
    const text = ["Vorwort", a, b].join("\n\n");
    expect(detailOf(text, TWO)).toBe(b);
    expect(detailOf(text, ONE)).toBe(`${a}\n\n`);
    expect(detailOf(text, LIST)).toBeUndefined();
  });
});

describe("withDetails", () => {
  it("gibt dem Richter je Einheit die Seiten mit, die das Modell sah", () => {
    const list = { id: `seite:${LIST}`, text: "Liste", pages: unit.pages };
    const other = { ...list, id: "seite:https://example.org/andere/" };
    const fetched = { units: [list, other] } as unknown as FetchedProvider;
    const pages = [{ url: ONE, text: "Eins" }];
    const details = { text: "Details", pages, missing: [], skipped: [], gone: [], notes: [], problems: [] };
    expect(withDetails(fetched, { [list.id]: details }).units).toEqual([
      { ...list, text: "Liste\n\nDetails", pages: [...unit.pages, ...pages] },
      other,
    ]);
    expect(withDetails(fetched, { [list.id]: { ...details, text: "", pages: [] } }).units).toEqual([list, other]);
    expect(withDetails(fetched, undefined)).toBe(fetched);
  });
});
