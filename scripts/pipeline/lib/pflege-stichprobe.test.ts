import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, Offer, Provider, Session } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { AnhaengenFile, PflegeLauf } from "./pflege.ts";
import {
  coveredBy,
  drawSample,
  Gemessen,
  gegenprobe,
  linkCheckStarts,
  linkedFrom,
  markNeu,
  measuredUrls,
  mergeGemessen,
  type PoolPage,
  recognizable,
  renderStichprobe,
  Stichprobe,
  samplePool,
  scoreZiel1,
  serializeGemessen,
} from "./pflege-stichprobe.ts";
import { type ProviderRaw, RawEvent, type UnitState } from "./raw.ts";
import { normalizeUrl } from "./url.ts";

/** Ziel 1 neu messen (Plan 0049, Nachtrag 3, Schritt C) */
const TODAY = "2026-10-06";
const NOW = "2026-10-06T03:00:00+02:00";

const { providers } = loadFixtures();
const base = providers.find((p): p is Anbieter => p.id === "familientreff-beispiel" && p.role === "anbieter");
if (!base?.venues[0]) throw new Error("Fixture familientreff-beispiel fehlt");
const venue = base.venues[0];
type Programm = Anbieter["programme"][number];
const page = (url: string, over: Partial<Programm> = {}): Programm => ({ url, kind: "html", use: "termine", ...over });

let lat = 49.3;
/** Anbieter auf eigenem Host, je etwa 1 km auseinander (keine Nachbarn) */
const mk = (id: string, host: string, pages: Programm[], over: Partial<Anbieter> = {}): Anbieter => {
  lat += 0.01;
  return {
    ...base,
    id,
    publicId: shortId(id),
    name: `${id} (fiktiv)`,
    url: `https://${host}/verein`,
    venues: [{ ...venue, id: `${id}-ort`, geo: { lat, lon: 11.0 } }],
    programme: pages,
    ...over,
  };
};

const TITLES = [
  "Babymassage",
  "Krabbelgruppe",
  "Eltern-Kind-Turnen",
  "Babyschwimmen",
  "PEKiP",
  "Musikgarten",
  "Stillcafé",
  "Spielgruppe Zwerge",
  "Tragetuchberatung",
  "Kinderyoga",
  "Pikler-Spielraum",
  "Babysingen",
  "Bewegungsbaustelle",
];
const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
let n = 0;
/** ein wöchentliches Angebot mit eigenem Titel, Tag und Uhrzeit */
const event = (providerId: string, url: string, title = TITLES[n % TITLES.length] ?? "Kurs") => {
  const i = n++;
  return RawEvent.parse({
    providerId,
    venueId: `${providerId}-ort`,
    title,
    summary: "Für Familien mit Babys.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url,
    sourceUrl: url,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: [DAYS[i % 7]],
      start: `${String(8 + (i % 10)).padStart(2, "0")}:15`,
      end: `${String(9 + (i % 10)).padStart(2, "0")}:00`,
      from: "2026-10-07",
      until: "2026-11-25",
      skipHolidays: false,
    },
  });
};
const unit = (events: RawEvent[], over: Partial<UnitState> = {}): UnitState => ({
  events,
  inputHash: "h",
  model: "haiku",
  status: events.length > 0 ? "ok" : "keine-termine",
  checkedAt: NOW,
  changedAt: NOW,
  ...over,
});
const unitId = (g: Programm) => `seite:${g.url}`;
/** Rohdaten: je Seite eine Einheit mit einem eigenen Angebot, außer `over` sagt anderes */
const rawOf = (p: Anbieter, over: Record<string, UnitState> = {}): ProviderRaw => ({
  version: 2,
  units: Object.fromEntries(
    p.programme
      .filter((g) => !g.blocked && g.use === "termine")
      .map((g) => [unitId(g), over[g.url] ?? unit([event(p.id, g.url)])] as const),
  ),
});

const KIKUDOO = "https://www.kikudoo.com/mix-kurse";
const kinderhaus = mk("kinderhaus-test", "kinderhaus.example", [
  page("https://kinderhaus.example/kurse"),
  page("https://kinderhaus.example/krabbeln"),
]);
const einzeln = mk("einzeln-test", "einzeln.example", [page("https://einzeln.example/kurse")]);
const ortsHinweis = mk("orts-test", "orts.example", [
  page("https://orts.example/kurse", { hint: "nur Termine an der Hauptstraße" }),
  page("https://orts.example/treff"),
]);
/** Hinweis an einer Terminseite: Seit Schritt G (Nachtrag 6) berichtet die Pflege nur, wiederfinden kann sie nichts */
const terminHinweis = mk("hinweis-test", "hinweis.example", [
  page("https://hinweis.example/kurse", { hint: "nur Kurse mit Baby; Rückbildung ist ohne Kind" }),
  page("https://hinweis.example/treff"),
]);
const gedeckt = mk(
  "gedeckt-test",
  "gedeckt.example",
  [page("https://gedeckt.example/a"), page("https://gedeckt.example/b")],
  {
    coveredBy: "sammelkalender-beispiel",
  },
);
const ausgelassen = mk(
  "ausgelassen-test",
  "ausgelassen.example",
  [page("https://ausgelassen.example/a"), page("https://ausgelassen.example/b")],
  {
    skipCrawl: { reason: "Test", since: "2026-10-01" },
  },
);
const mix = mk("mix-test", "mix.example", [
  page("https://mix.example/kurse"),
  page("https://mix.example/gruppen"),
  page("https://frankenkids.de/mix"),
  page("https://mix.example/kontakt"),
  page("https://mix.example/gesperrt", { blocked: { reason: "Login", since: "2026-10-01" } }),
  page("https://mix.example/api", { kind: "json-api", request: { method: "POST", body: '{"a":1}' } }),
  page("https://fremd.example/mix"),
  page("https://mix.example/verein"),
  page("https://mix.example/"),
  page("https://mix.example/alt"),
  page("https://mix.example/kalender?von={von}&bis={bis}"),
  page(KIKUDOO),
]);
const druck = mk("druck-test", "druck.example", [
  page("https://druck.example/kurse"),
  page("https://druck.example/kurse-druck"),
  page("https://druck.example/treff"),
]);
const course = event(druck.id, "https://druck.example/kurse", "Babymassage am Morgen");

const catalog: Provider[] = [
  ...providers,
  kinderhaus,
  einzeln,
  ortsHinweis,
  terminHinweis,
  gedeckt,
  ausgelassen,
  mix,
  druck,
];
const raws: Record<string, ProviderRaw> = {
  [kinderhaus.id]: rawOf(kinderhaus),
  [einzeln.id]: rawOf(einzeln),
  [ortsHinweis.id]: rawOf(ortsHinweis),
  [terminHinweis.id]: rawOf(terminHinweis),
  [gedeckt.id]: rawOf(gedeckt),
  [ausgelassen.id]: rawOf(ausgelassen),
  [mix.id]: rawOf(mix, {
    "https://mix.example/alt": unit([event(mix.id, "https://mix.example/alt")], {
      status: "fehler",
      reason: "HTTP 404",
      klasse: "dauerhaft",
      klasseSince: "2026-10-05",
      failingSince: "2026-10-05",
    }),
  }),
  // die Druckansicht trägt dieselben Kurse wie /kurse: beide sind abgedeckt, nur /treff bleibt
  [druck.id]: rawOf(druck, {
    "https://druck.example/kurse": unit([course]),
    "https://druck.example/kurse-druck": unit([{ ...course, sourceUrl: "https://druck.example/kurse-druck" }]),
  }),
};
const pool = (linked: Record<string, ReadonlySet<string>> = {}) =>
  samplePool({ catalog, raws, previous: undefined, today: TODAY, freeDays: {}, now: NOW, linked });
const urls = (list: readonly PoolPage[]) => list.map((p) => `${p.anbieter} ${p.url}`).sort();

describe("samplePool: erreichbare, nicht abgedeckte Seiten (Nachtrag 3, Schritt C)", () => {
  const all = pool();

  it("eigene Terminseiten sind im Pool, obwohl der volle Katalog sie kennt (Review, M2)", () => {
    expect(urls(all.filter((p) => p.anbieter === kinderhaus.id))).toEqual([
      "kinderhaus-test https://kinderhaus.example/krabbeln",
      "kinderhaus-test https://kinderhaus.example/kurse",
    ]);
    const kurse = all.find((p) => p.url === "https://kinderhaus.example/kurse");
    expect(kurse?.einheit).toBe("seite:https://kinderhaus.example/kurse");
    expect(kurse?.erwartet.map((o) => o.providerId)).toEqual([kinderhaus.id]);
  });

  it("auch mit Hinweis an einer Terminseite; ohne Anbieter mit weniger als zwei, ohne coveredBy und skipCrawl", () => {
    const ids = new Set(all.map((p) => p.anbieter));
    for (const p of [einzeln, gedeckt, ausgelassen]) expect(ids.has(p.id)).toBe(false);
    for (const p of [ortsHinweis, terminHinweis]) expect(ids.has(p.id)).toBe(true);
  });

  it("Sammelkalender, Kontakt, blocked, request, Platzhalter, Fremdhost, url, Wurzel, dauerhaft fallen weg (M3)", () => {
    expect(urls(all.filter((p) => p.anbieter === mix.id))).toEqual([
      "mix-test https://mix.example/gruppen",
      "mix-test https://mix.example/kurse",
    ]);
  });

  it("eine abgedeckte Seite (Druckansicht derselben Kurse) fällt weg", () => {
    expect(urls(all.filter((p) => p.anbieter === druck.id))).toEqual(["druck-test https://druck.example/treff"]);
  });

  it("eine Plattform-Seite nur, wenn eine eigene Startseite sie verlinkt (M4)", () => {
    const links = new Set([normalizeUrl(KIKUDOO) ?? ""]);
    expect(urls(pool({ [mix.id]: links }).filter((p) => p.anbieter === mix.id))).toContain(`mix-test ${KIKUDOO}`);
    // verlinkt nur von einem anderen Anbieter: nicht erreichbar
    expect(urls(pool({ [kinderhaus.id]: links }).filter((p) => p.anbieter === mix.id))).not.toContain(
      `mix-test ${KIKUDOO}`,
    );
  });

  it("linkCheckStarts: eigene Startseiten nur der Anbieter mit Plattform-Seiten; linkedFrom sammelt Links und iframes", () => {
    const starts = linkCheckStarts(catalog);
    expect(Object.keys(starts)).toEqual([mix.id]);
    expect(starts[mix.id]).toContain("https://mix.example/verein");
    expect(starts[mix.id]).not.toContain(KIKUDOO);
    const got = linkedFrom([
      {
        ok: true,
        url: "https://mix.example/verein",
        finalUrl: "https://mix.example/verein",
        contentType: "text/html",
        browser: false,
        page: {
          jsonLd: [],
          feeds: [],
          text: "",
          links: [{ label: "Kurse", url: `${KIKUDOO}?utm_source=x` }],
          jsRendered: false,
        },
        html: '<iframe src="https://booking.example/widget"></iframe>',
        cost: 1,
      },
      { ok: false, url: "https://mix.example/", reason: "HTTP 500", cost: 1 },
    ]);
    expect(got.has(normalizeUrl(KIKUDOO) ?? "")).toBe(true);
    expect(got.has(normalizeUrl("https://booking.example/widget") ?? "")).toBe(true);
  });
});

describe("drawSample: Seed, eine Seite je Anbieter", () => {
  const many: PoolPage[] = Array.from({ length: 30 }, (_, i) => ({
    anbieter: `a-${String(i).padStart(2, "0")}`,
    url: `https://a${i}.example/${i % 2 ? "x" : "y"}`,
    einheit: `seite:https://a${i}.example/x`,
    erwartet: [],
  })).flatMap((p) => [p, { ...p, url: `${p.url}-2` }]);

  it("gleicher Seed gibt dieselbe Stichprobe, unabhängig von der Reihenfolge des Pools", () => {
    const a = drawSample(many, 49);
    expect(a).toHaveLength(10);
    expect(drawSample([...many].reverse(), 49)).toEqual(a);
    expect(drawSample(many, 50)).not.toEqual(a);
  });

  it("eine Seite je Anbieter; weniger Anbieter als n gibt alle", () => {
    const a = drawSample(many, 49);
    expect(new Set(a.map((p) => p.anbieter)).size).toBe(10);
    expect(drawSample(many.slice(0, 6), 1, 10)).toHaveLength(3);
  });
});

describe("scoreZiel1: wiedergefunden oder Ursache", () => {
  const offer = (id: string, title: string, start: string): Offer => ({
    id,
    providerId: "p",
    venueId: "p-ort",
    title,
    summary: "Für Babys.",
    category: "treffs-cafes",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    sessions: [{ start, end: start }],
    availability: { status: "ohne-anmeldung", checkedAt: NOW },
    url: "https://p.example/",
    sourceUrl: "https://p.example/kurse",
  });
  const A = offer("a1", "Babymassage", "2026-10-07T10:00:00+02:00");
  const B = offer("b1", "Krabbelgruppe", "2026-10-08T10:00:00+02:00");
  const C = offer("c1", "PEKiP", "2026-10-09T10:00:00+02:00");
  const D = offer("d1", "Musikgarten", "2026-10-10T10:00:00+02:00");
  const gezogen = (anbieter: string, url: string, erwartet: Offer[] = [A, B, C, D]) => ({
    anbieter,
    url,
    einheit: `seite:${url}`,
    erwartet,
  });
  const sample = {
    seed: 49,
    sha: "abc1234",
    datum: TODAY,
    pool: { anbieter: 12, seiten: 30 },
    gezogen: [
      gezogen("url", "https://url.example/kurse"),
      gezogen("haelfte", "https://haelfte.example/kurse"),
      gezogen("weniger", "https://weniger.example/kurse"),
      gezogen("beweis", "https://beweis.example/kurse"),
      gezogen("robots", "https://robots.example/kurse"),
      gezogen("wartet", "https://wartet.example/kurse"),
      gezogen("signal", "https://signal.example/kurse"),
      gezogen("budget", "https://budget.example/kurse"),
      gezogen("offen", "https://offen.example/kurse"),
      gezogen("fehlt", "https://fehlt.example/kurse"),
    ],
  };
  const seite = (url: string, kandidat: boolean, grund: string) => ({
    url,
    tiefe: 1,
    start: false,
    ok: true,
    kosten: 1,
    kandidat,
    grund,
  });
  const row = (id: string, over: Partial<PflegeLauf["anbieter"][number]> = {}): PflegeLauf["anbieter"][number] => ({
    id,
    fetches: 12,
    startAbrufe: 2,
    gesperrt: [],
    kandidaten: [],
    seiten: [],
    ...over,
  });
  const lauf: PflegeLauf = {
    datum: "2026-10-07",
    modell: "haiku/high",
    dauerMin: 23,
    kosten: { aufrufe: 14, usd: 0.21 },
    anbieter: [
      row("url"),
      row("haelfte"),
      row("weniger"),
      row("beweis", { kandidaten: [{ url: "https://beweis.example/kurse", ergebnis: "ohne-ertrag", grund: "x" }] }),
      row("robots", { gesperrt: ["https://robots.example/kurse"] }),
      row("wartet", { seiten: [seite("https://wartet.example/kurse", true, "3 künftige Daten")] }),
      row("signal", { seiten: [seite("https://signal.example/kurse", false, "kein Terminsignal")] }),
      row("budget", { fetches: 30, offen: 12 }),
      row("offen", { fetches: 9 }),
    ],
  };
  const append: AnhaengenFile = [
    { anbieter: "url", page: { url: "https://url.example/kurse?utm_source=nl" }, neu: [] },
    // die Hälfte des Erwarteten über eine andere Seite: wiedergefunden
    { anbieter: "haelfte", page: { url: "https://haelfte.example/alle-kurse" }, neu: [A, B] },
    // eine weniger als die Hälfte: nicht
    { anbieter: "weniger", page: { url: "https://weniger.example/alle-kurse" }, neu: [A] },
    // fremder Anbieter zählt nicht
    { anbieter: "url", page: { url: "https://offen.example/kurse" }, neu: [A, B, C, D] },
  ];
  const r = scoreZiel1(sample, lauf, append, "123456");
  const by = Object.fromEntries(r.zeilen.map((z) => [z.anbieter, z] as const));

  it("Treffer über die kanonische URL (mit utm_*) und über die Angebote (Hälfte abgedeckt, eine weniger nicht)", () => {
    expect(by["url"]?.wiedergefunden).toBe(true);
    expect(by["haelfte"]?.wiedergefunden).toBe(true);
    expect(by["weniger"]).toMatchObject({ wiedergefunden: false, ursache: "nicht erreicht" });
    expect(r.treffer).toBe(2);
  });

  it("jede Ursache einzeln, in der festen Reihenfolge", () => {
    expect(by["beweis"]?.ursache).toBe("Beweis: ohne-ertrag");
    expect(by["robots"]?.ursache).toBe("robots.txt");
    expect(by["wartet"]?.ursache).toBe("Beweis nicht gelaufen");
    expect(by["signal"]?.ursache).toBe("Signal: kein Terminsignal");
    expect(by["budget"]?.ursache).toBe("Zeit reichte nicht");
    expect(by["offen"]?.ursache).toBe("nicht erreicht");
    expect(by["fehlt"]?.ursache).toBe("nicht gelaufen");
  });

  it("Weiterleitung, Abruffehler, Kandidat ohne Beweis, Fehler der Erkundung (Arch-Review A–C, Minor 2)", () => {
    const zu = "https://zu.example/kurse";
    const ziel = "https://zu.example/programm/kurse";
    const cases = {
      ...sample,
      gezogen: [
        gezogen("weiter", zu),
        gezogen("weiter-signal", "https://ws.example/kurse"),
        gezogen("abruf", "https://abruf.example/kurse"),
        gezogen("ohne-beweis", "https://ob.example/kurse"),
        gezogen("kaputt", "https://kaputt.example/kurse"),
        gezogen("reihe", "https://reihe.example/treff-2026-11-13/"),
      ],
    };
    const redirected = { ...seite(zu, true, "5 künftige Daten"), finalUrl: ziel };
    const r2 = scoreZiel1(
      cases,
      {
        ...lauf,
        anbieter: [
          // Kandidaten tragen die URL nach der Weiterleitung (finalUrl)
          row("weiter", { seiten: [redirected], kandidaten: [{ url: ziel, ergebnis: "deckungsgleich" }] }),
          row("weiter-signal", {
            seiten: [
              { ...seite("https://ws.example/kurse", false, "kein Terminsignal"), finalUrl: "https://ws.example/k" },
            ],
          }),
          row("abruf", { seiten: [{ ...seite("https://abruf.example/kurse", false, "HTTP 404"), ok: false }] }),
          // Kandidat, aber kein Beweis (Zeitbudget davor)
          row("ohne-beweis", { seiten: [seite("https://ob.example/kurse", true, "3 künftige Daten")] }),
          row("kaputt", { fetches: 0, startAbrufe: 0, fehler: "DNS-Fehler" }),
          // ein anderer Termin derselben Reihe entschied (Plan 0101, Nachtrag 6)
          row("reihe", {
            seiten: [seite("https://reihe.example/treff-2026-11-13/", true, "3 künftige Daten")],
            kandidaten: [{ url: "https://reihe.example/treff-2026-11-06/", ergebnis: "deckungsgleich" }],
            mitEntschieden: [
              {
                url: "https://reihe.example/treff-2026-11-13/",
                grund: "geprueft",
                durch: "https://reihe.example/treff-2026-11-06/",
              },
            ],
          }),
        ],
      },
      [],
      "1",
    );
    expect(Object.fromEntries(r2.zeilen.map((z) => [z.anbieter, z.ursache]))).toEqual({
      weiter: "Beweis: deckungsgleich",
      "weiter-signal": "Signal: kein Terminsignal",
      abruf: "Abruf: HTTP 404",
      "ohne-beweis": "Beweis nicht gelaufen",
      kaputt: "Erkundung: DNS-Fehler",
      reihe: "Beweis: deckungsgleich (über https://reihe.example/treff-2026-11-06/)",
    });
  });

  it("Ergebniszeile für evals/results.md: Datum aus der Stichprobe, Abrufe gezählt (+ Startseiten)", () => {
    expect(r.ergebnisZeile).toBe(
      "| 2026-10-06 | 123456 | 49 | abc1234 | 2/10; mit (b) 2/10 | 4 | – | 123 (+ 18) | 23 Min. |",
    );
    expect(r.markdown).toContain(r.ergebnisZeile);
    expect(r.markdown).toContain("| fehlt | https://fehlt.example/kurse | – | nein | nein | nicht gelaufen |");
  });

  it("nicht erkennbar zählt nicht zu n; wiedergefunden trotz nicht erkennbar zählt (Nachtrag 4, Messregel)", () => {
    const s = {
      ...sample,
      gezogen: sample.gezogen.map((g) =>
        g.anbieter === "signal" || g.anbieter === "url" ? { ...g, erkennbar: false } : g,
      ),
    };
    const m = scoreZiel1(s, lauf, append, "1");
    const z = Object.fromEntries(m.zeilen.map((x) => [x.anbieter, x] as const));
    expect(z["signal"]).toMatchObject({
      zaehlt: false,
      ursache: "nicht erkennbar (ohne Kleinkindbezug im eigenen Text)",
    });
    expect(z["url"]).toMatchObject({ zaehlt: true, wiedergefunden: true });
    expect([m.treffer, m.n]).toEqual([2, 9]);
    expect(m.markdown).toContain("# Ziel 1, Seed 49: 2 von 9 wiedergefunden (1 nicht erkennbar)");
  });

  it("n < 8 ist ungültig, nicht verfehlt", () => {
    const few = { ...sample, gezogen: sample.gezogen.map((g, i) => (i < 3 ? { ...g, erkennbar: false } : g)) };
    const m = scoreZiel1(few, lauf, [], "1");
    expect(m.n).toBe(7);
    expect(m.urteil).toBe("ungültig (n < 8)");
    expect(m.markdown).toContain(
      "Ziel 1 in diesem Lauf (Regel Nachtrag 4, nur Messwert): ungültig (n < 8); mit (b): ungültig (n < 8)",
    );
    expect(r.urteil).toBe("verfehlt");
    const all = scoreZiel1(
      sample,
      lauf,
      sample.gezogen.map((g) => ({ anbieter: g.anbieter, page: { url: g.url }, neu: [] })),
      "1",
    );
    expect(all.urteil).toBe("erreicht");
  });

  it("recognizable: gescheiterter Abruf gilt als erkennbar", () => {
    const ok = (text: string) => ({
      ok: true as const,
      url: "u",
      finalUrl: "u",
      contentType: "text/html",
      browser: false,
      page: { jsonLd: [], feeds: [], text, links: [], jsRendered: false },
      html: "",
      cost: 1,
    });
    const got = recognizable(
      [{ url: "a" }, { url: "b" }, { url: "c" }, { url: "d" }],
      [ok("Rü\nckbildung"), ok("Yoga für alle"), { ok: false, url: "c", reason: "HTTP 404", cost: 1 }],
    );
    expect(got.map((g) => g.erkennbar)).toEqual([true, false, true, true]);
  });

  it("recognizable: gezogene Blätter- oder Formularseite ist nicht erkennbar, Ursache genannt (Nachtrag 5)", () => {
    const ok = {
      ok: true as const,
      url: "u",
      finalUrl: "u",
      contentType: "text/html",
      browser: false,
      page: { jsonLd: [], feeds: [], text: "Krabbelgruppe für Babys", links: [], jsRendered: false },
      html: "",
      cost: 1,
    };
    const got = recognizable(
      [
        { url: "https://s.example/kurse?page=2" },
        { url: "https://s.example/kursanmeldung/?Kurse_submit" },
        { url: "https://s.example/kurse?page=1" },
      ],
      [ok, { ok: false, url: "u", reason: "HTTP 404", cost: 1 }, ok],
    );
    expect(got.map((g) => g.erkennbar)).toEqual([false, false, true]);
    const blaetter = "https://signal.example/kurse?page=2";
    const s = {
      ...sample,
      gezogen: sample.gezogen.map((g) => (g.anbieter === "signal" ? { ...g, url: blaetter, erkennbar: false } : g)),
    };
    const z = scoreZiel1(s, lauf, append, "1").zeilen.find((x) => x.anbieter === "signal");
    expect(z).toMatchObject({ zaehlt: false, ursache: "nicht erkennbar (Blätter- oder Formularseite)" });
  });

  it("recognizable und Ursache folgen der Weiterleitung auf eine Blätterseite (Arch-Review N5-1, Minor 3)", () => {
    const page = { jsonLd: [], feeds: [], text: "Krabbelgruppe für Babys", links: [], jsRendered: false };
    const weiter = (finalUrl: string) => ({
      ok: true as const,
      url: "https://s.example/kurse",
      finalUrl,
      contentType: "text/html",
      browser: false,
      page,
      html: "",
      cost: 1,
    });
    const got = recognizable(
      [{ url: "https://s.example/kurse" }, { url: "https://s.example/kurse" }],
      [weiter("https://s.example/kurse?page=3"), weiter("https://s.example/kurse/")],
    );
    expect(got.map((g) => g.erkennbar)).toEqual([false, true]);
    // in ziel1.md steht die Ursache auch, wenn nur lauf.json die Weiterleitung kennt
    const s = {
      ...sample,
      gezogen: sample.gezogen.map((g) => (g.anbieter === "signal" ? { ...g, erkennbar: false } : g)),
    };
    const l = {
      ...lauf,
      anbieter: lauf.anbieter.map((a) =>
        a.id === "signal"
          ? row("signal", {
              seiten: [
                {
                  ...seite("https://signal.example/kurse", false, "Blätterseite"),
                  finalUrl: "https://signal.example/k?page=2",
                },
              ],
            })
          : a,
      ),
    };
    expect(scoreZiel1(s, l, append, "1").zeilen.find((x) => x.anbieter === "signal")?.ursache).toBe(
      "nicht erkennbar (Blätter- oder Formularseite)",
    );
  });

  it("Ursache aus dem Ausschluss ohne Präfix ‚Signal:‘ (Arch-Review N5-1, Minor 3)", () => {
    const cases = {
      ...sample,
      gezogen: [gezogen("blaettern", "https://b.example/kurse"), gezogen("zwilling", "https://z.example/x.html")],
    };
    const r3 = scoreZiel1(
      cases,
      {
        ...lauf,
        anbieter: [
          row("blaettern", {
            seiten: [
              {
                ...seite("https://b.example/kurse", false, "Blätterseite (Signal: 3 künftige Daten)"),
                finalUrl: "https://b.example/kurse?page=2",
              },
            ],
          }),
          row("zwilling", {
            seiten: [seite("https://z.example/x.html", false, "doppelt (gleicher Text wie https://z.example/y.html)")],
          }),
        ],
      },
      [],
      "1",
    );
    expect(Object.fromEntries(r3.zeilen.map((z) => [z.anbieter, z.ursache]))).toEqual({
      blaettern: "Blätterseite (Signal: 3 künftige Daten)",
      zwilling: "doppelt (gleicher Text wie https://z.example/y.html)",
    });
  });

  it("Ergebniszeile x/n (k nicht erkennbar)", () => {
    const s = {
      ...sample,
      gezogen: sample.gezogen.map((g) => (g.anbieter === "signal" ? { ...g, erkennbar: false } : g)),
    };
    expect(scoreZiel1(s, lauf, append, "123456").ergebnisZeile).toContain("| 2/9 (1 nicht erkennbar); mit (b) 2/9 |");
  });

  it("stichprobe.json ohne erkennbar gilt als erkennbar", () => {
    const old = { ...sample, gezogen: sample.gezogen.map((g) => ({ ...g, erwartet: [] })) };
    const parsed = Stichprobe.parse(JSON.parse(JSON.stringify(old)));
    expect(parsed.gezogen[0]?.erkennbar).toBeUndefined();
    expect(scoreZiel1(parsed, lauf, append, "1").n).toBe(10);
  });

  it("Beweis erreicht: b von n, davon wiedergefunden y (Nachtrag 4, Minor 10)", () => {
    const withProof: PflegeLauf = {
      ...lauf,
      anbieter: lauf.anbieter.map((x) =>
        x.id === "url"
          ? { ...x, kandidaten: [{ url: "https://url.example/kurse", ergebnis: "anhaengen" }] }
          : x.id === "wartet"
            ? { ...x, kandidaten: [{ url: "https://wartet.example/kurse", ergebnis: "ruhe" }] }
            : x,
      ),
    };
    expect(scoreZiel1(sample, withProof, append, "1").markdown).toContain(
      "Beweis erreicht: 2 von 10; davon wiedergefunden 1",
    );
  });

  it("Ziel 1 nach (a) und mit (b): zweiterVersuch anhaengen zählt nur in der zweiten Wertung (Nachtrag 4, Schritt E)", () => {
    const shadow: AnhaengenFile = [
      ...append,
      { anbieter: "beweis", page: { url: "https://beweis.example/kurse" }, neu: [], schatten: true },
    ];
    const m = scoreZiel1(sample, lauf, shadow, "1");
    const z = m.zeilen.find((x) => x.anbieter === "beweis");
    expect(z).toMatchObject({ wiedergefunden: false, wiedergefundenMitB: true, ursache: "Beweis: ohne-ertrag" });
    expect(m.treffer).toBe(2);
    expect(m.ergebnisZeile).toContain("| 2/10; mit (b) 3/10 | 4 |");
  });

  it("Schatteneintrag mit anderer URL trifft nur über coversHalf, und nur mit (b) (Nachtrag 4, Schritt E, Runde 3 Major 2)", () => {
    const other = (neu: Offer[]): AnhaengenFile => [
      { anbieter: "weniger", page: { url: "https://weniger.example/druck" }, neu, schatten: true },
    ];
    const half = scoreZiel1(sample, lauf, other([A, B]), "1").zeilen.find((x) => x.anbieter === "weniger");
    expect(half).toMatchObject({ wiedergefunden: false, wiedergefundenMitB: true });
    const less = scoreZiel1(sample, lauf, other([A]), "1").zeilen.find((x) => x.anbieter === "weniger");
    expect(less).toMatchObject({ wiedergefunden: false, wiedergefundenMitB: false });
  });

  it("Schreibfehler: ziel1.md nennt ihn in der Zeile Ziel 1 (Runde 3, Minor 7)", () => {
    expect(r.render({ schreibfehler: "EACCES" })).toContain(
      "Ziel 1 in diesem Lauf (Regel Nachtrag 4, nur Messwert): verfehlt; mit (b): verfehlt; gemessen.json nicht geschrieben: EACCES",
    );
  });

  it("stichprobe.md nennt Seed, Pool und je gezogene Seite das Erwartete", () => {
    const md = renderStichprobe(sample);
    expect(md).toContain("# Stichprobe Ziel 1, Seed 49");
    expect(md).toContain("Pool 12 Anbieter mit 30 Seiten; gezogen 10.");
    expect(md).toContain(
      "- url: https://url.example/kurse (4 erwartet: Babymassage, Krabbelgruppe, PEKiP, Musikgarten)",
    );
  });
});

describe("meiden und gemessen.json (Plan 0049, Nachtrag 4)", () => {
  const pool: PoolPage[] = ["a", "b", "c"].flatMap((id) =>
    [1, 2].map((i) => ({ anbieter: id, url: `https://${id}.example/s${i}`, einheit: `seite:${id}${i}`, erwartet: [] })),
  );
  const file = (urls: string[], abgestimmt: string[] = []): Gemessen => ({
    seiten: urls.map((url) => ({
      anbieter: new URL(url).hostname.split(".")[0] ?? "",
      url,
      lauf: "1",
      seed: 49,
      neu: false,
      wiedergefunden: false,
    })),
    abgestimmt,
  });

  it("meiden: gemiedene URLs kommen nur, wenn ein Anbieter keine andere Seite hat (Nachtrag 4, B1)", () => {
    const before = drawSample(pool, 7, 3);
    const avoid = measuredUrls(file(before.map((p) => p.url)));
    const after = drawSample(pool, 7, 3, avoid);
    expect(after.map((p) => p.anbieter)).toEqual(before.map((p) => p.anbieter));
    expect(after.every((p) => !avoid.has(p.url))).toBe(true);
    // ein Anbieter ohne andere Seite: dann doch eine gemiedene
    const both = measuredUrls(file(["https://a.example/s1", "https://a.example/s2"]));
    expect(drawSample(pool, 7, 3, both).find((p) => p.anbieter === "a")).toBeDefined();
    // ohne meiden wie bisher
    expect(drawSample(pool, 7, 3, new Set())).toEqual(before);
  });

  it("neu gegen die Datei im Repo, auch ohne meiden (Nachtrag 4, Minor 8)", () => {
    const g = file(["https://www.a.example/s1/?utm_source=x"]);
    expect(markNeu([{ url: "https://a.example/s1" }, { url: "https://a.example/s2" }], g).map((x) => x.neu)).toEqual([
      false,
      true,
    ]);
  });

  /** Messlauf auf `p` mit Seed: gezogen, neu markiert, gewertet, fortgeschrieben (wie pflege-stichprobe + pflege-ziel1) */
  const measure = (p: PoolPage[], seed: number, g: Gemessen, found: (url: string) => boolean, runId: string) => {
    const gezogen = markNeu(drawSample(p, seed, 3, measuredUrls(g)), g);
    const sample: Stichprobe = { seed, sha: "x", datum: TODAY, pool: { anbieter: 3, seiten: p.length }, gezogen };
    const lauf: PflegeLauf = { datum: TODAY, modell: "m", dauerMin: 1, kosten: { aufrufe: 0, usd: 0 }, anbieter: [] };
    const append: AnhaengenFile = gezogen
      .filter((x) => found(x.url))
      .map((x) => ({ anbieter: x.anbieter, page: { url: x.url }, neu: [] }));
    const r = scoreZiel1(sample, lauf, append, runId);
    return { gezogen, merged: mergeGemessen(g, sample, r.zeilen, runId) };
  };

  it("zwei verkettete Läufe: Lauf 3 schreibt gemessen.json, Lauf 4 meidet dessen Seiten, der Pool von Lauf 4 ist anders sortiert und um eine Seite verändert; keine Seite doppelt als neu, kumulierte Gegenprobe über beide, getrennt abgestimmt/sonst (Nachtrag 4, B1, M1)", () => {
    const start = file([], ["a"]);
    const run3 = measure(pool, 51, start, () => true, "r3");
    expect(run3.gezogen.every((x) => x.neu)).toBe(true);
    const pool4 = [...pool]
      .reverse()
      .concat({ anbieter: "c", url: "https://c.example/s3", einheit: "seite:c3", erwartet: [] });
    const run4 = measure(pool4, 52, run3.merged, (u) => !u.includes("b.example"), "r4");
    const urls = run4.merged.seiten.map((s) => normalizeUrl(s.url));
    expect(new Set(urls).size).toBe(urls.length);
    expect(run4.merged.seiten.filter((s) => s.lauf === "r4").every((s) => s.neu)).toBe(true);
    expect(run4.merged.seiten).toHaveLength(6);
    const [a, b] = gegenprobe(run4.merged);
    expect(a).toBe(
      "Gegenprobe nach (a): 5 von 6 (abgestimmt 2/2, sonst 3/4); hält (mindestens 5); Befund: „sonst“ unter 80 %",
    );
    expect(b).toMatch(/^Gegenprobe mit \(b\): 5 von 6/);
  });

  it("gemessen.json: ohne Doppelte nach normalizeUrl, älterer Eintrag bleibt; Schema `Gemessen`", () => {
    const g = file(["https://a.example/s1"]);
    const sample: Stichprobe = {
      seed: 52,
      sha: "x",
      datum: TODAY,
      pool: { anbieter: 2, seiten: 2 },
      gezogen: [
        { anbieter: "a", url: "https://www.a.example/s1?utm_source=nl", einheit: "e", erwartet: [], erkennbar: true },
        { anbieter: "b", url: "https://b.example/s1", einheit: "e", erwartet: [], erkennbar: false },
      ],
    };
    const zeile = (anbieter: string) => ({
      anbieter,
      url: "",
      wiedergefunden: true,
      wiedergefundenMitB: true,
      zaehlt: true,
      bewiesen: true,
    });
    const merged = Gemessen.parse(mergeGemessen(g, sample, [zeile("a"), zeile("b")], "r9"));
    expect(merged.seiten).toEqual([
      g.seiten[0],
      {
        anbieter: "b",
        url: "https://b.example/s1",
        lauf: "r9",
        seed: 52,
        neu: true,
        erkennbar: false,
        wiedergefunden: true,
        wiedergefundenMitB: true,
      },
    ]);
  });

  const repoText = readFileSync(new URL("../../../evals/pflege-ziel1-gemessen.json", import.meta.url), "utf8");

  it("die Datei im Repo besteht das Schema, hat mindestens 15 Seiten, und die 15 analysierten URLs stehen mit `neu: false` darin", () => {
    const g = Gemessen.parse(JSON.parse(repoText));
    expect(g.seiten.length).toBeGreaterThanOrEqual(15);
    const analysed = [
      "https://www.kvnuernberg-stadt.brk.de/kurse-termine/kursangebote/kurse-fuer-eltern-und-kinder/prager-eltern-kind-programm-pekip.html",
      "https://www.sanktmarkus-nuernberg.de/familiencafe/",
      "https://www.fbs-nuernberg.de/kursprogramm/kreativ-musik/",
      "https://www.happy-bellies.de/kopie-von-laufamholz",
      "https://www.hebammeeva.de/babymassage",
      "https://www.nuernberg.de/internet/kuf_kultur/kindertheaterreihe_februar.html",
      "https://musication.de/kinder-musik/musikgarten/",
      "https://mutherstudio.com/mamababyyoga",
      "https://studioherzschlag.de/angebot/herzzeit/",
      "https://zoff-harmonie.de/programm/gemeinsam-mit-kindern-entdecken-und-erleben/angebote-in-der-natur",
      "https://www.bindungsorientierte-familienbegleitung.de/yoga-mama-baby",
      "https://www.muetterzentrum-fuerth.de/kurse-kopie.html",
      "https://post-sv.de/sport/postis-kinderwelt/postis-kindersport/",
      "https://buchung.schwimmschule-ohana.de/iframe/?module=courses&location=9697&layout-index=3&submodule=show&ia=show&id=20290",
      "https://studioherzschlag.de/angebot/bewegungsnest/",
    ];
    for (const url of analysed) expect(g.seiten.find((s) => s.url === url)?.neu, url).toBe(false);
  });

  it("gemessen.json ist im Format von Biome (Runde 3, Minor 7)", () => {
    // die Datei im Repo besteht `biome check`; dieselbe Ausgabe schreibt pflege-ziel1
    expect(serializeGemessen(Gemessen.parse(JSON.parse(repoText)))).toBe(repoText);
  });

  it("nicht erkennbare Seiten zählen nicht; unter 5 Seiten zählt sie noch nicht", () => {
    const g: Gemessen = {
      abgestimmt: [],
      seiten: [
        ...file([
          "https://a.example/1",
          "https://a.example/2",
          "https://a.example/3",
          "https://a.example/4",
        ]).seiten.map((s) => ({ ...s, neu: true, wiedergefunden: true })),
        ...file(["https://b.example/1"]).seiten.map((s) => ({ ...s, neu: true, erkennbar: false })),
        ...file(["https://c.example/1"]).seiten.map((s) => ({ ...s, neu: false })),
      ],
    };
    expect(gegenprobe(g)[0]).toBe(
      "Gegenprobe nach (a): 4 von 4 (abgestimmt 0/0, sonst 4/4); zählt noch nicht (unter 5 Seiten)",
    );
  });

  it("nach (a) und mit (b) getrennt; ohne wiedergefundenMitB gilt wiedergefunden (Runde 3, Major 2)", () => {
    const urls = Array.from({ length: 5 }, (_, i) => `https://a.example/${i}`);
    const g: Gemessen = {
      abgestimmt: ["a"],
      seiten: file(urls).seiten.map((s, i) => ({
        ...s,
        neu: true,
        wiedergefunden: i < 3,
        ...(i === 3 ? { wiedergefundenMitB: true } : {}),
      })),
    };
    expect(gegenprobe(g)).toEqual([
      "Gegenprobe nach (a): 3 von 5 (abgestimmt 3/5, sonst 0/0); hält nicht (mindestens 4)",
      "Gegenprobe mit (b): 4 von 5 (abgestimmt 4/5, sonst 0/0); hält (mindestens 4)",
    ]);
  });
});

describe("Pool und Nachtrag 5 (Plan 0049)", () => {
  it("Pool unverändert: eine Katalog-Terminseite mit ?page=2 bleibt im Pool (Nachtrag 5)", () => {
    const blaettern = mk("blaettern-test", "blaettern.example", [
      page("https://blaettern.example/kalender?cat=familien"),
      page("https://blaettern.example/kalender?cat=familien&page=2"),
    ]);
    const got = samplePool({
      catalog: [...providers, blaettern],
      raws: { [blaettern.id]: rawOf(blaettern) },
      previous: undefined,
      today: TODAY,
      freeDays: {},
      now: NOW,
      linked: {},
    });
    expect(urls(got.filter((p) => p.anbieter === blaettern.id))).toEqual([
      "blaettern-test https://blaettern.example/kalender?cat=familien",
      "blaettern-test https://blaettern.example/kalender?cat=familien&page=2",
    ]);
  });
});

const session = (start: string, end = start): Session => ({ start, end });
const offer = (id: string, over: Partial<Offer> = {}): Offer => ({
  id,
  providerId: base.id,
  venueId: venue.id,
  title: `Angebot ${id}`,
  summary: "Für Babys.",
  category: "treffs-cafes",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  sessions: [session("2026-10-07T10:00:00+02:00", "2026-10-07T11:30:00+02:00")],
  availability: { status: "ohne-anmeldung", checkedAt: NOW },
  url: "https://example.org/familientreff",
  sourceUrl: "https://example.org/familientreff/programm",
  ...over,
});
const weekly = (dates: string[], time = "10:00") => dates.map((d) => session(`${d}T${time}:00+02:00`));

describe("coveredBy: abgedeckt (Plan 0049, E2)", () => {
  const overview = offer("a1", {
    title: "Krabbelgruppe Mäusenest",
    sessions: weekly(["2026-10-07", "2026-10-14", "2026-10-21", "2026-10-28"]),
  });

  it("Teaser mit dem nächsten Termin: gleicher erster künftiger Beginn", () => {
    const teaser = offer("t", { title: "Krabbelgruppe Mäusenest", sessions: weekly(["2026-10-07"]) });
    expect(coveredBy(teaser, [overview], TODAY)?.id).toBe("a1");
  });

  it("Druckansicht mit umformuliertem Titel: ähnlicher Kerntitel und mindestens 50 % gleiche Beginnzeiten", () => {
    const print = offer("d", {
      title: "Mäusenest – Krabbelgruppe",
      sessions: weekly(["2026-10-14", "2026-10-21", "2026-11-04"]),
    });
    expect(coveredBy(print, [overview], TODAY)?.id).toBe("a1");
  });

  it("Detailseite eines Kurses der Übersicht: gleicher Wochentag und gleiche Uhrzeit", () => {
    const detail = offer("k", { title: "Krabbelgruppe Mäusenest", sessions: weekly(["2026-11-11", "2026-11-18"]) });
    expect(coveredBy(detail, [overview], TODAY)?.id).toBe("a1");
  });

  it("anderer Titel oder andere Zeit: nicht abgedeckt; vergangene Termine zählen nicht", () => {
    const other = offer("x", { title: "Babymassage", sessions: weekly(["2026-10-07"]) });
    expect(coveredBy(other, [overview], TODAY)).toBeUndefined();
    const later = offer("y", { title: "Krabbelgruppe Mäusenest", sessions: weekly(["2026-11-12"], "16:00") });
    expect(coveredBy(later, [overview], TODAY)).toBeUndefined();
    const past = offer("p", {
      title: "Krabbelgruppe Mäusenest",
      sessions: weekly(["2026-09-30", "2026-10-08"], "16:00"),
    });
    const pastOverview = offer("q", { title: "Krabbelgruppe Mäusenest", sessions: weekly(["2026-09-30"], "16:00") });
    expect(coveredBy(past, [pastOverview], TODAY)).toBeUndefined();
  });

  it("gleicher Wochentag, gleiche Minute, andere Stunde ist nicht abgedeckt", () => {
    const wed = ["2026-10-07", "2026-10-14", "2026-10-21"];
    const igel = offer("i", { title: "Krabbelgruppe Igel", sessions: wed.map((d) => session(`${d}T09:00:00+02:00`)) });
    const maeuse = offer("m", {
      title: "Krabbelgruppe Mäuse",
      sessions: ["2026-11-11", "2026-11-18"].map((d) => session(`${d}T15:00:00+01:00`)),
    });
    expect(coveredBy(maeuse, [igel], TODAY)).toBeUndefined();
    // gleiche Stunde bleibt abgedeckt (Detailseite eines Kurses der Übersicht)
    const detail = offer("d", { title: "Krabbelgruppe Igel", sessions: [session("2026-11-11T09:00:00+01:00")] });
    expect(coveredBy(detail, [igel], TODAY)?.id).toBe("i");
  });
});
