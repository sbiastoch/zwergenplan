import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, Offer, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import type { AnhaengenFile, PflegeLauf } from "./pflege.ts";
import {
  drawSample,
  linkCheckStarts,
  linkedFrom,
  type PoolPage,
  renderStichprobe,
  samplePool,
  scoreZiel1,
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

const catalog: Provider[] = [...providers, kinderhaus, einzeln, ortsHinweis, gedeckt, ausgelassen, mix, druck];
const raws: Record<string, ProviderRaw> = {
  [kinderhaus.id]: rawOf(kinderhaus),
  [einzeln.id]: rawOf(einzeln),
  [ortsHinweis.id]: rawOf(ortsHinweis),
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

  it("ohne Orts-hint, ohne Anbieter mit weniger als zwei Terminseiten, ohne coveredBy und skipCrawl", () => {
    const ids = new Set(all.map((p) => p.anbieter));
    for (const p of [einzeln, ortsHinweis, gedeckt, ausgelassen]) expect(ids.has(p.id)).toBe(false);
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
      gezogen("grenze", "https://grenze.example/kurse"),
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
      row("grenze", { seiten: [seite("https://grenze.example/kurse", false, "Grenze 5 Kandidaten")] }),
      row("signal", { seiten: [seite("https://signal.example/kurse", false, "kein Terminsignal")] }),
      row("budget", { fetches: 30 }),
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
    expect(by["grenze"]?.ursache).toBe("Grenze 5 Kandidaten");
    expect(by["signal"]?.ursache).toBe("Signal: kein Terminsignal");
    expect(by["budget"]?.ursache).toBe("Budget");
    expect(by["offen"]?.ursache).toBe("nicht erreicht");
    expect(by["fehlt"]?.ursache).toBe("nicht gelaufen");
  });

  it("Weiterleitung, Abruffehler, Kandidat ohne Beweis, Budget überzogen, Fehler der Erkundung (Arch-Review A–C, Minor 2)", () => {
    const zu = "https://zu.example/kurse";
    const ziel = "https://zu.example/programm/kurse";
    const cases = {
      ...sample,
      gezogen: [
        gezogen("weiter", zu),
        gezogen("weiter-signal", "https://ws.example/kurse"),
        gezogen("abruf", "https://abruf.example/kurse"),
        gezogen("ohne-beweis", "https://ob.example/kurse"),
        gezogen("ueberzogen", "https://ue.example/kurse"),
        gezogen("kaputt", "https://kaputt.example/kurse"),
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
          // Kandidat, aber kein Beweis (Bremse oder Zeitbudget davor)
          row("ohne-beweis", { seiten: [seite("https://ob.example/kurse", true, "3 künftige Daten")] }),
          // eine Weiterleitung zuletzt überzieht das Budget
          row("ueberzogen", { fetches: 31 }),
          row("kaputt", { fetches: 0, startAbrufe: 0, fehler: "DNS-Fehler" }),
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
      ueberzogen: "Budget",
      kaputt: "Erkundung: DNS-Fehler",
    });
  });

  it("Ergebniszeile für evals/results.md: Datum aus der Stichprobe, Abrufe gezählt (+ Startseiten)", () => {
    expect(r.ergebnisZeile).toBe("| 2026-10-06 | 123456 | 49 | abc1234 | 2/10 | 4 | – | 123 (+ 18) | 23 Min. |");
    expect(r.markdown).toContain(r.ergebnisZeile);
    expect(r.markdown).toContain("| fehlt | https://fehlt.example/kurse | nein | nicht gelaufen |");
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
