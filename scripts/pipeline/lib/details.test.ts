import { describe, expect, it } from "vitest";
import {
  changedPages,
  type DetailPages,
  detailKeys,
  detailLinks,
  detailNews,
  detailOf,
  detailsAt,
  loadDetails,
  placeDetails,
  shownIn,
  vacantRows,
  withDetailSize,
  withDetails,
  withoutGone,
} from "./details.ts";
import { type FetchedProvider, MAX_INPUT_CHARS, type PageOutcome, statusReason } from "./fetch.ts";
import { linesOf, type OfferState } from "./passages.ts";
import { PART_MAX_CHARS, type SplitRow, splitRows } from "./split.ts";
import { firstReading, rawEvent, TEST_PAGE } from "./test-events.ts";

const HOME = "https://example.org/";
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
const goOn = () => true;

/** `answers` beantwortet die Detailseiten */
async function load(urls: string[], answers: (url: string) => PageOutcome) {
  const fetched: string[] = [];
  const fetchDetail = async (url: string) => {
    fetched.push(url);
    return answers(url);
  };
  const details = await loadDetails(unit, urls, fetchDetail, goOn);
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
    expect(r).toMatchObject({ missing: [], gone: [], notes: [], problems: [] });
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

  it("holt jede, auch bei einer langen Liste (Plan 0087, E1)", async () => {
    const urls = Array.from({ length: 130 }, (_, i) => `https://example.org/kurs?id=${i}`);
    const r = await load(urls, page);
    expect(r.fetched).toEqual(urls);
    expect(r).toMatchObject({ missing: [], notes: [] });
  });

  it("laufen zwei hintereinander in die Zeitüberschreitung, holt sie keine weitere, und die übrigen fehlen nur heute", async () => {
    const urls = [0, 1, 2, 3, 4, 5].map((i) => `https://example.org/kurs?id=${i}`);
    const failing = (reason: string, ...n: number[]) =>
      load(urls, (u) => (n.some((i) => u === urls[i]) ? { ...down(u, "voruebergehend"), reason } : page(u)));
    const r = await failing("Zeitüberschreitung", 1, 2);
    expect(r.fetched).toEqual(urls.slice(0, 3));
    expect(r.missing).toEqual(urls.slice(1));
    expect(r.notes.at(-1)).toBe(`Detailseite ${urls[5]} fehlt (nicht geholt, die Seiten davor antworteten nicht)`);
    // Eine Seite dazwischen heißt: Er hängt nicht
    expect((await failing("Zeitüberschreitung", 0, 2, 4)).fetched).toEqual(urls);
    // Weist eine Firewall schon die Verbindung ab, steht nur deren Code im Grund
    expect((await failing("fetch failed (UND_ERR_CONNECT_TIMEOUT)", 0, 1)).fetched).toHaveLength(2);
    expect((await failing("fetch failed (ETIMEDOUT)", 0, 1)).fetched).toHaveLength(2);
    // Ein überlasteter Server antwortet, nur spät
    expect((await failing(statusReason(503, 15_000), 0, 1)).fetched).toHaveLength(2);
    // Schnelle Absagen halten nichts auf, sonst fehlten jede Nacht dieselben hinteren Kurse
    expect((await failing(statusReason(500, 900), 0, 1, 2, 3)).fetched).toEqual(urls);
  });

  it("muss der Lauf enden, holt sie keine weitere und liefert nichts Halbes", async () => {
    const fetched: string[] = [];
    const fetchDetail = async (url: string) => {
      fetched.push(url);
      return page(url);
    };
    expect(await loadDetails(unit, [ONE, TWO, THREE], fetchDetail, () => fetched.length < 2)).toBeUndefined();
    expect(fetched).toEqual([ONE, TWO]);
  });
});

describe("Detailseiten je Aufruf (Plan 0087, E2)", () => {
  const section = (n: number, url: string, ...lines: string[]) => [`## Seite ${n}: ${url} (html)`, ...lines].join("\n");
  const LINES = [
    "## Seite 1: x (html)",
    "Babymassage",
    "Mi 10 Uhr",
    "V1",
    "Babymassage",
    "Fr 10 Uhr",
    "V2",
    "Impressum",
  ];
  const FIRST = section(2, ONE, "Babymassage", "V1", "bis 5.5.", "Impressum");
  const SECOND = section(3, TWO, "Babymassage", "V2", "bis 7.7.", "Impressum");
  const list = (over = {}) => ({ ...firstReading(LINES), ...over });
  const at = (details: string[], shown: number[], over = {}) =>
    detailsAt(placeDetails(details.join("\n\n"), list(over)), shown);

  it("dorthin, wo eine Zeile steht, die nur diese Seite hat; was alle haben, sagt nichts", () => {
    expect(at([FIRST, SECOND], [2, 3, 4])).toMatch(
      /^Die folgenden Seiten .*\n\n## Seite 2: .*\nBabymassage\nV1\n.*\nImpressum$/,
    );
    expect(at([FIRST, SECOND], [5, 6, 7])).toContain("bis 7.7.");
    expect(at([FIRST, SECOND], [5, 6, 7])).not.toContain("bis 5.5.");
    expect(at([FIRST, SECOND], [2, 8])).toBe("");
    for (const text of [FIRST, SECOND]) expect(at([FIRST, SECOND], [4, 7])).toContain(text);
  });

  it("steht die Zeile mehrmals auf der Liste, an jede Stelle", () => {
    for (const row of [2, 5]) expect(at([FIRST, section(3, TWO, "V2")], [row])).toContain("bis 5.5.");
  });

  it("teilt sie nichts Eigenes mit der Liste, geht sie überall mit", () => {
    const other = section(3, TWO, "Rückbildung", "bis 7.7.");
    for (const row of [1, 4, 6]) expect(at([FIRST, other], [row])).toContain("bis 7.7.");
  });

  it("und dorthin, wo ein bekanntes Angebot steht, das sie verlinkt; ist unklar wo, überallhin", () => {
    const events = [rawEvent("Babymassage", { url: ONE })];
    const since = (state: OfferState) => ({
      events,
      asked: new Set([0]),
      since: {
        comparison: { states: [state], fresh: new Set<number>(), remains: new Set<number>() },
        reasons: new Map(),
      },
    });
    expect(at([FIRST, SECOND], [6], since({ kind: "offen", lines: [6] }))).toContain("bis 5.5.");
    expect(at([FIRST, SECOND], [8], since({ kind: "offen" }))).toContain("bis 5.5.");
    expect(at([FIRST, SECOND], [8], since({ kind: "unveraendert", lines: [2, 3, 4] }))).toBe("");
  });

  it("nicht dorthin, wo nur derselbe Tag oder dieselbe Uhrzeit steht", () => {
    const other = section(3, TWO, "Rückbildung", "Fr 10 Uhr", "bis 7.7.");
    for (const row of [1, 4, 6]) expect(at([FIRST, other], [row])).toContain("bis 7.7.");
  });

  it("beim Aufteilen zählt jede einmal, bei ihrer ersten gezeigten Zeile; ohne Stelle überall ein wenig (E3)", () => {
    const rows: Array<SplitRow & { n: number; isSummary?: true }> = LINES.map((text, i) => ({
      n: i + 1,
      text,
      ...(i === 0 ? {} : { shown: text }),
      ...(i === 1 ? { isSummary: true } : {}),
    }));
    const extras = (...details: string[]) =>
      withDetailSize(rows, placeDetails(details.join("\n\n"), list()), PART_MAX_CHARS).map((r) => r.extra ?? 0);
    expect(extras(FIRST, SECOND)).toEqual([0, 0, 0, 1_600, 0, 0, 1_600, 0]);
    expect(extras(section(3, TWO, "Rückbildung")).map(Math.round)).toEqual([0, 0, 267, 267, 267, 267, 267, 267]);
  });

  it("eine riesige Detailseite reißt die übrigen Kurse nicht auseinander", async () => {
    const names = Array.from({ length: 12 }, (_, i) => `Kurs ${"abcdefghijkl"[i]}`);
    const rows = names.flatMap((name, i) =>
      [name, "Montag", "10:00 Uhr", "Raum 1", "Tickets"].map((text, k) => ({
        n: i * 5 + k + 1,
        text,
        shown: text,
      })),
    );
    const lines = linesOf(rows.map((r) => r.text).join("\n"));
    const detail = (name: string, i: number) =>
      `## Seite ${i + 2}: ${TEST_PAGE}?kurs=${i} (html)\n${name}\n${"Bitte eine Decke mitbringen.\n".repeat(name === "Kurs f" ? 10_000 : 800)}`;
    const placed = placeDetails(names.map(detail).join("\n\n"), { lines, events: [], asked: new Set() });
    const { parts, notes } = splitRows(withDetailSize(rows, placed, 25_000), 25_000, { pageUrls: [], candidates: 0 });
    expect(notes).toEqual([]);
    for (const part of parts) expect(part.length % 5).toBe(0);
    // und jeder Teil passt mit seinen Detailseiten in eine Frage
    const lengths = parts.map((part) => detailsAt(placed, shownIn(part)).length);
    expect(Math.max(...lengths)).toBeLessThan(MAX_INPUT_CHARS);
  });
});

describe("Detailseiten seit der letzten Lesung (Plan 0071, E14)", () => {
  /** `texts`: Text je Adresse, `undefined` heißt nur heute nicht da */
  const today = (texts: Record<string, string | undefined>): DetailPages => ({
    text: "…",
    pages: Object.entries(texts).flatMap(([url, text]) => (text === undefined ? [] : [{ url, text }])),
    missing: Object.entries(texts).flatMap(([url, text]) => (text === undefined ? [url] : [])),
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
  const news = (texts: Record<string, string | undefined>) => detailNews(first, today(texts), offers);

  it("gleich oder nur heute nicht da: nichts Neues", () => {
    expect(news({ [ONE]: COURSE, [TWO]: ADULTS })).toEqual(QUIET);
    expect(news({ [ONE]: undefined, [TWO]: undefined })).toEqual(QUIET);
    expect(news({ [ONE]: COURSE, [TWO]: undefined })).toEqual(QUIET);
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
      gone: [THREE],
      notes: [],
      problems: [],
    };
    const linkOf = (url: string, before = {}) => withoutGone([rawEvent("Kurs", { url })], before, today, HOME)[0]?.url;
    const BOOKING = "https://buchung.example/42";
    for (const url of [ONE, TWO, BOOKING]) expect([linkOf(url), linkOf(url, { [ONE]: "a" })]).toEqual([url, url]);
    expect(linkOf(THREE)).toBe(TEST_PAGE);
    // Die Liste nennt sie nicht mehr
    expect(linkOf(BOOKING, { [BOOKING]: "a" })).toBe(TEST_PAGE);
    // Ein Seitenverzeichnis hilft Eltern nicht, dann lieber die Website des Anbieters (Plan 0097)
    const sitemap = "https://example.org/wp-sitemap-1.xml";
    const listed = [THREE, sitemap, ONE].map((url) => ({ ...rawEvent("Kurs", { url }), sourceUrl: sitemap }));
    expect(withoutGone(listed, {}, today, HOME).map((e) => e.url)).toEqual([HOME, HOME, ONE]);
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
    const details = { text: "Details", pages, missing: [], gone: [], notes: [], problems: [] };
    expect(withDetails(fetched, { [list.id]: details }).units).toEqual([{ ...list, detailText: "Details" }, other]);
    expect(withDetails(fetched, { [list.id]: { ...details, text: "", pages: [] } }).units).toEqual([list, other]);
    expect(withDetails(fetched, undefined)).toBe(fetched);
  });
});

describe("placeDetails: Seitenverzeichnis (Plan 0097)", () => {
  it("jede Seite gehört nur zu der Zeile mit ihrer Adresse, auch bei gleichem Text", () => {
    const reading = firstReading(["## Seite 1", "## TEXT", ONE, LIST, TWO]);
    const text = [ONE, TWO].map((url, i) => `## Seite ${i + 2}: ${url} (html)\nDer Bär\nSaal ${i}`).join("\n\n");
    const placed = placeDetails(text, reading);
    expect(placed.map(({ at, sure }) => [[...at], [...sure]])).toEqual([
      [[3], [3]],
      [[5], [5]],
    ]);
    // Ein Teil bekommt nur die Seiten zu seinen Zeilen
    expect(detailsAt(placed, [5])).toContain(TWO);
    expect(detailsAt(placed, [5])).not.toContain(ONE);
  });

  it("auf einer gewöhnlichen Liste sagt eine gedruckte Adresse nichts darüber, wo der Kurs steht", () => {
    const reading = firstReading(["## Seite 1", "## TEXT", ONE, "Der Bär", "Saal 0"]);
    const text = `## Seite 2: ${ONE} (html)\nDer Bär\nSaal 0`;
    expect(placeDetails(text, reading).map(({ at }) => [...at])).toEqual([[4, 5]]);
  });
});

describe("vacantRows: Wohin kann ein Angebot umgezogen sein, dessen Adresse nicht mehr dasteht (Plan 0097)?", () => {
  it("auf eine Seite, die heute fehlt, die noch niemand sah und die kein Angebot hat", () => {
    const rows = ["## Seite 1", ONE, TWO, THREE, LIST];
    const today: DetailPages = {
      text: "",
      pages: [],
      missing: [ONE, TWO, THREE],
      gone: [LIST],
      notes: [],
      problems: [],
    };
    expect(vacantRows(rows, [], {}, today)).toEqual([2, 3, 4]);
    expect(vacantRows(rows, [{ url: ONE }], {}, today)).toEqual([3, 4]);
    // TWO las der Lauf schon, THREE fehlte auch da
    const before = detailKeys({ ...today, pages: [{ url: TWO, text: "ab 3" }], missing: [THREE] }, [], undefined, true);
    expect(vacantRows(rows, [{ url: ONE }], before, today)).toEqual([4]);
  });
});

describe("changedPages: Was ist auf den Seiten eines Seitenverzeichnisses anders als bei der Lesung (Plan 0097)?", () => {
  const today = (texts: Record<string, string>, over: Partial<DetailPages> = {}): DetailPages => ({
    text: "",
    pages: Object.entries(texts).map(([url, text]) => ({ url, text })),
    missing: [],
    gone: [],
    notes: [],
    problems: [],
    ...over,
  });
  const before = detailKeys(
    today({ [ONE]: "Der Bär\nAb 3 Jahren" }, { missing: [TWO], gone: [LIST] }),
    [],
    undefined,
    true,
  );
  const changed = (pages: DetailPages) => [...changedPages(before, pages)];

  it("jede geänderte Zeile zählt, auch auf einer Seite ohne Angebot und ohne Tag oder Uhrzeit", () => {
    expect(changed(today({ [ONE]: "Der Bär\nAb 3 Jahren" }))).toEqual([]);
    expect(changed(today({ [ONE]: "Der Bär\nAb 2 Jahren" }))).toEqual([ONE]);
  });

  it("eine Seite, die bei der Lesung fehlte, ist wieder da, oder eine kam dazu", () => {
    expect(changed(today({ [TWO]: "Text" }))).toEqual([TWO]);
    expect(changed(today({ [`${ONE}neu/`]: "Text" }))).toEqual([`${ONE}neu/`]);
    expect(changed(today({ [LIST]: "Text" }))).toEqual([LIST]);
  });

  it("nicht mehr zu haben zählt einmal, nur heute gestört nie", () => {
    expect(changed(today({}, { gone: [ONE, LIST] }))).toEqual([ONE]);
    expect(changed(today({}, { missing: [ONE, TWO] }))).toEqual([]);
  });
});
