import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { shortId } from "../../../src/domain/ids.ts";
import { type Offer, type Provider, ProvidersFile } from "../../../src/domain/schema.ts";
import type { Candidate } from "./candidate.ts";
import {
  type Adopted,
  type AssessEntry,
  aggregatorFinds,
  assessResponseSchema,
  catalogId,
  coveredByCalendar,
  directoryFinds,
  dryRunCatalogIssues,
  entryFromAssessment,
  type Find,
  findsFromSearch,
  hiddenEval,
  hideProviders,
  newProviderCommitMessage,
  newProvidersIssue,
  parseAssessment,
  possibleDuplicate,
  postpone,
  prefilter,
  proveYield,
  type RegionReport,
  renderDiscoverReport,
  reservedIds,
  samePageOwner,
  searchMessage,
  searchResponseSchema,
} from "./discover.ts";
import { DiscoverState, emptyState } from "./discover-state.ts";
import { normalizeUrl, sameSite } from "./url.ts";

const catalog: Provider[] = ProvidersFile.parse(
  parse(readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8")),
);
const today = "2026-10-11";
const find = (over: Partial<Find> = {}): Find => ({
  name: "Krabbelzwerge Gostenhof",
  url: "https://krabbelzwerge.example.net/kurse",
  warum: "Krabbelgruppe für 0–3",
  quelle: "suche:Krabbelgruppe",
  ...over,
});

describe("normalizeUrl", () => {
  it("ohne Schema, www, Schlusspunkt-Slash, Fragment und Tracking", () => {
    expect(normalizeUrl("https://www.Example.org/Kurse/?utm_source=x&b=2&a=1#oben")).toBe("example.org/Kurse?a=1&b=2");
    expect(normalizeUrl("http://example.org")).toBe("example.org");
  });
  it("keine http-URL oder interne Adresse: undefined", () => {
    expect(normalizeUrl("http://127.0.0.1/x")).toBeUndefined();
    expect(normalizeUrl("http://localhost:8080/")).toBeUndefined();
    expect(normalizeUrl("http://[::1]/")).toBeUndefined();
    expect(normalizeUrl("mailto:a@b.de")).toBeUndefined();
    expect(normalizeUrl("kein Link")).toBeUndefined();
  });
});

describe("prefilter (E7.3)", () => {
  it("Gemeinden teilen sich den Kalender: gleicher Kirchenname ist dort keine Dublette", () => {
    const calendar = "https://www.evangelische-termine.de";
    const [parish] = catalog.flatMap((p) => (p.role === "anbieter" ? [p] : []));
    if (!parish) throw new Error("Fixture ohne Anbieter");
    const known = { ...parish, name: "Ev. St. Beispiel", url: `${calendar}/ical?vid=1` };
    const twin = find({ name: "St. Beispiel", url: `${calendar}/veranstaltungen?vid=2` });
    const same = find({ name: "Gemeinde Beispiel", url: `${calendar}/veranstaltungen?vid=1&itemsPerPage=10000` });
    const r = prefilter([twin, same], { catalog: [known], state: emptyState("fuerth"), today });
    expect(r.keep).toEqual([twin]);
    expect(r.dropped).toEqual([{ find: same, grund: expect.stringContaining(known.id), bekannt: true }]);
  });

  it("lässt unbekannte durch und fasst gleiche URLs im Lauf zusammen", () => {
    const r = prefilter([find(), find({ url: "https://krabbelzwerge.example.net/kurse/", quelle: "x" })], {
      catalog,
      state: emptyState("nuernberg"),
      today,
    });
    expect(r.keep).toHaveLength(1);
    expect(r.dropped).toEqual([]);
  });

  it("verwirft eine URL, die normalisiert im Katalog steht (auch Programmseiten)", () => {
    const r = prefilter([find({ url: "http://www.example.org/familientreff/programm/" })], {
      catalog,
      state: emptyState("nuernberg"),
      today,
    });
    expect(r.keep).toEqual([]);
    expect(r.dropped[0]?.grund).toMatch(/Katalog.*familientreff-beispiel/);
  });

  it("verwirft bei gleichem Host UND ähnlichem Namen, nicht bei gleichem Host allein", () => {
    const ctx = { catalog, state: emptyState("nuernberg"), today };
    const twin = prefilter([find({ name: "Familientreff Beispielhof", url: "https://example.org/neu" })], ctx);
    expect(twin.dropped[0]?.grund).toMatch(/Host und Name.*familientreff-beispiel/);
    const other = prefilter([find({ name: "Krabbelgruppe Sonnenschein", url: "https://example.org/sonne" })], ctx);
    expect(other.keep).toHaveLength(1);
    // Kopf des Katalognamens ohne Zusatz, ohne Leerzeichen: „MusikschuleBeispiel Süd“ ~ „Musikschule Beispiel (fiktiv)“
    const head = prefilter([find({ name: "MusikschuleBeispiel – Süd", url: "https://example.org/ms" })], ctx);
    expect(head.dropped[0]?.grund).toMatch(/musikschule-beispiel/);
  });

  it("verwirft abgelehnte URL und abgelehnten Host", () => {
    const state = DiscoverState.parse({
      region: "nuernberg",
      abgelehnt: [
        { url: "https://krabbelzwerge.example.net/kurse", grund: "Vermittler", datum: "2026-09-01" },
        { host: "spam.example.net", grund: "Werbung", datum: "2026-09-01" },
      ],
      zurueckgestellt: [],
    });
    const r = prefilter([find(), find({ url: "https://kurse.spam.example.net/x", name: "Spam" })], {
      catalog,
      state,
      today,
    });
    expect(r.keep).toEqual([]);
    expect(r.dropped.map((d) => d.grund)).toEqual(["abgelehnt: Vermittler", "abgelehnt: Werbung"]);
  });

  it("abgelehnt aus einer anderen Region gilt auch hier; die Regionen überlappen (Plan 0036, E4)", () => {
    const fremd = DiscoverState.parse({
      region: "nuernberg",
      abgelehnt: [{ host: "spam.example.net", grund: "Werbung", datum: "2026-09-01" }],
      zurueckgestellt: [],
    });
    const r = prefilter([find({ url: "https://kurse.spam.example.net/x", name: "Spam" })], {
      catalog,
      state: emptyState("fuerth"),
      abgelehnt: fremd.abgelehnt,
      today,
    });
    expect(r.keep).toEqual([]);
    expect(r.dropped.map((d) => d.grund)).toEqual(["abgelehnt: Werbung"]);
  });

  it("zurückgestellt bis zur Wiedervorlage, danach wieder dabei", () => {
    const state = postpone(emptyState("nuernberg"), find(), "kein Angebot für 0–3", "2026-08-01");
    expect(state.zurueckgestellt[0]?.wiedervorlage).toBe("2026-09-26");
    const early = prefilter([find()], { catalog, state, today: "2026-09-25" });
    expect(early.dropped[0]?.grund).toMatch(/zurückgestellt bis 2026-09-26/);
    expect(prefilter([find()], { catalog, state, today: "2026-09-26" }).keep).toHaveLength(1);
  });

  it("verwirft Seiten sozialer Netzwerke und ungültige URLs", () => {
    const r = prefilter([find({ url: "https://www.facebook.com/krabbel" }), find({ url: "javascript:void(0)" })], {
      catalog,
      state: emptyState("nuernberg"),
      today,
    });
    expect(r.keep).toEqual([]);
    expect(r.dropped).toHaveLength(2);
  });

  it("ausgesetzter Klärfall fällt bis aussetzenBis weg; bekannte tragen `bekannt` (Plan 0050, E5)", () => {
    const k = {
      url: find().url,
      name: "K",
      grund: "g",
      seit: today,
      zuletzt: today,
      anzahl: 3,
      aussetzenBis: "2026-11-15",
    };
    const state = { ...emptyState("nuernberg"), klaerfaelle: [k] };
    expect(prefilter([find()], { catalog, state, today }).dropped[0]?.grund).toBe("Klärfall ausgesetzt bis 2026-11-15");
    expect(prefilter([find()], { catalog, state, today: "2026-11-15" }).keep).toHaveLength(1);
    const p = catalog.find((x) => x.role === "anbieter");
    const known = prefilter([find({ url: p?.url ?? "" })], { catalog, state, today });
    expect(known.dropped[0]).toMatchObject({ bekannt: true });
  });
});

describe("postpone", () => {
  it("ersetzt einen älteren Eintrag derselben URL", () => {
    const once = postpone(emptyState("nuernberg"), find(), "a", "2026-08-01");
    const twice = postpone(once, find({ url: "https://krabbelzwerge.example.net/kurse/" }), "b", "2026-10-11");
    expect(twice.zurueckgestellt).toHaveLength(1);
    expect(twice.zurueckgestellt[0]).toMatchObject({ grund: "b", datum: "2026-10-11" });
  });
});

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  source: "frankenkids",
  sourceId: "1",
  title: "Babymassage für Eltern mit Baby",
  description: "",
  organizer: "Hebammenpraxis Morgenrot",
  organizerUrl: "https://morgenrot.example.net",
  address: "Irgendwo 5, 90443 Nürnberg",
  detailUrl: "https://frankenkids.example.net/e/1",
  cancelled: false,
  soldOut: false,
  waitlist: false,
  weekly: false,
  occurrences: [{ start: "2026-10-20T10:00" }],
  ...over,
});

describe("aggregatorFinds (E7.1)", () => {
  const home = { region: "nuernberg", isHome: true } as const;

  it("jede Region bekommt ihre Funde, was keine Postleitzahl nennt, die Region des Kalenders", () => {
    const { address: _, ...bare } = candidate();
    const at = (name: string, where: { address?: string; town?: string } = {}) => ({
      ...bare,
      organizerUrl: `https://${name}.example.net`,
      organizer: name,
      ...where,
    });
    const all = [
      at("stadt", { address: "Irgendwo 5, 90443 Nürnberg" }),
      at("land", { town: "90579 Langenzenn" }),
      // Straße ohne Postleitzahl: Dann entscheidet der Sitz
      at("strasse", { address: "Hauptstraße 1", town: "90579 Langenzenn" }),
      at("ohne"),
    ];
    const names = (o: Parameters<typeof aggregatorFinds>[2]) =>
      aggregatorFinds(all, catalog, o).finds.map((f) => f.name);
    expect(names(home)).toEqual(["stadt", "ohne"]);
    expect(names({ region: "fuerth", isHome: false })).toEqual(["land", "strasse"]);
    const street = aggregatorFinds(all, catalog, { region: "fuerth", isHome: false }).finds[1];
    expect(street?.warum).toMatch(/Hauptstraße 1 90579 Langenzenn$/);
  });

  it("Veranstalter ohne Katalog-Treffer mit eigener Website und Babybezug; die Begründung nennt Ort und Anschrift", () => {
    const there = { location: "Gemeindehaus" };
    const r = aggregatorFinds([candidate(there), candidate({ ...there, sourceId: "2" })], catalog, home);
    expect(r.finds).toEqual([
      {
        name: "Hebammenpraxis Morgenrot",
        url: "https://morgenrot.example.net",
        warum:
          "Termin „Babymassage für Eltern mit Baby“ im Sammelkalender frankenkids, Gemeindehaus, Irgendwo 5, 90443 Nürnberg",
        quelle: "sammelkalender:frankenkids",
      },
    ]);
  });

  it("ohne Website oder ohne Babybezug kein Kandidat", () => {
    const { organizerUrl: _, ...noUrl } = candidate();
    expect(aggregatorFinds([noUrl, candidate({ title: "Lesung für Erwachsene" })], catalog, home).finds).toEqual([]);
  });

  it("Gemeinde ohne eigene Website: ihre Seite im Kalender; eine bekannte gibt keinen Hinweis", () => {
    const { organizerUrl: _, ...noUrl } = candidate({ source: "evtermine", organizerId: "821" });
    const calendarPage = "https://www.evangelische-termine.de/veranstaltungen?vid=821&itemsPerPage=10000";
    const urls = (c: Candidate) => aggregatorFinds([c], catalog, home).finds.map((f) => f.url);
    expect(urls(noUrl)).toEqual([calendarPage]);
    // keine brauchbare Adresse: ohne Schema, leer oder nur in einem Netzwerk
    for (const organizerUrl of ["www.gemeinde.example.net", "http://", "https://www.facebook.com/gemeinde"])
      expect(urls({ ...noUrl, organizerUrl })).toEqual([calendarPage]);
    expect(urls({ ...noUrl, organizerUrl: "https://gemeinde.example.net/" })).toEqual([
      "https://gemeinde.example.net/",
    ]);
    const known = {
      ...noUrl,
      organizer: "Familientreff Beispielhof (fiktiv)",
      address: "Beispielstraße 1, 90402 Nürnberg",
    };
    expect(aggregatorFinds([known], catalog, home)).toEqual({ finds: [], hints: [] });
  });

  it("bekannter Anbieter mit unbekannter Seite auf seinem Host: Hinweis ohne Aktion", () => {
    const known = candidate({
      organizer: "Familientreff Beispielhof (fiktiv)",
      organizerUrl: "https://example.org/familientreff/herbst",
      address: "Beispielstraße 1, 90402 Nürnberg",
    });
    // die Startseite des bekannten Hosts ist kein Hinweis
    const start = { ...known, sourceId: "9", organizerUrl: "https://www.example.org/" };
    const r = aggregatorFinds([known, start], catalog, home);
    expect(r.finds).toEqual([]);
    expect(r.hints).toEqual([
      "familientreff-beispiel: neue Programmseite? https://example.org/familientreff/herbst (aus frankenkids)",
    ]);
  });
});

describe("coveredByCalendar (Plan 0101, Nachtrag 1)", () => {
  const calendar = catalog.find((p) => p.role === "aggregator");
  const [parish] = catalog.flatMap((p) => (p.role === "anbieter" && p.region === "nuernberg" ? [p] : []));
  if (!calendar || !parish) throw new Error("Fixture unvollständig");
  const withCalendar: Provider[] = [{ ...calendar, adapter: "evtermine" }];
  const pages = (...urls: string[]) => ({
    ...parish,
    programme: urls.map((url) => ({ url, kind: "html" as const, use: "termine" as const })),
  });
  const own = "https://www.evangelische-termine.de/veranstaltungen?vid=821&itemsPerPage=10000";

  const event = candidate({ source: "evtermine", organizerId: "821", address: parish.venues[0]?.address ?? "" });

  it("nur im Kalender der Gemeinden: Die Termine holt der Adapter", () => {
    expect(coveredByCalendar(pages(own), withCalendar, [event]).coveredBy).toBe(calendar.id);
  });
  it("auch wenn ein Termin keinen Ort des Eintrags findet; ohne Termine oder mit geteilter vid liest er die Seite", () => {
    const second = {
      id: "zweites-haus",
      name: "Zweites Haus",
      address: "Weitweg 7, 90402 Nürnberg",
      geo: { lat: 49.4, lon: 11 },
    };
    const two = { ...pages(own), venues: [...parish.venues, second] };
    expect(coveredByCalendar(two, withCalendar, [event]).coveredBy).toBe(calendar.id);
    const lost = { ...event, address: "Unbekannter Weg 3, 90402 Nürnberg" };
    expect(coveredByCalendar(two, withCalendar, [event, lost]).coveredBy).toBe(calendar.id);
    expect(coveredByCalendar(two, withCalendar, [])).toBe(two);
    const shared = [...withCalendar, { ...two, id: "zweiter-eintrag" }];
    expect(coveredByCalendar(two, shared, [lost])).toBe(two);
  });
  it("mit eigener Terminseite, ohne Kalender im Netz oder in einem anderen Netz: unverändert", () => {
    const both = pages(own, "https://gemeinde.example.net/gruppen");
    expect(coveredByCalendar(both, withCalendar, [event])).toBe(both);
    const alone = pages(own);
    expect(coveredByCalendar(alone, [calendar], [event])).toBe(alone);
    const elsewhere = { ...alone, region: "duesseldorf" as const };
    expect(coveredByCalendar(elsewhere, withCalendar, [event])).toBe(elsewhere);
  });
});

describe("directoryFinds (E7.1)", () => {
  const dir = catalog.find((p) => p.role === "aggregator");
  it("externe Links eines Verzeichnisses, ohne eigene Seiten und Netzwerke", () => {
    if (!dir) throw new Error("Fixture ohne Sammelkalender");
    const host = new URL(dir.url).host;
    const r = directoryFinds(dir, [
      { label: "Pfarrei St. Beispiel", url: "https://st-beispiel.example.net/" },
      { label: "Impressum", url: `https://${host}/impressum` },
      { label: "Instagram", url: "https://instagram.com/x" },
      { label: "ab", url: "https://kurz.example.net" },
      { label: "Ticketshop", url: "https://tickets.example.com/" },
      { label: "Familienzentrum", url: `https://sub.${host}/familien` },
    ]);
    expect(r).toEqual([
      {
        name: "Pfarrei St. Beispiel",
        url: "https://st-beispiel.example.net/",
        warum: `Eintrag im Verzeichnis ${dir.name}`,
        quelle: `verzeichnis:${dir.id}`,
      },
    ]);
  });

  it("ein Link, der nur seine Adresse nennt, und Häuser ohne das Wort Familie (Plan 0101)", () => {
    if (!dir) throw new Error("Fixture ohne Sammelkalender");
    const labels = (links: Array<[string, string]>) =>
      directoryFinds(
        dir,
        links.map(([label, url]) => ({ label, url })),
      ).map((f) => f.name);
    const named: Array<[string, string]> = [
      ["anna-beispiel.example", "https://www.anna-beispiel.example/angebote/"],
      ["www.b.example.net/mit-kind", "https://b.example.net/mit-kind/"],
      ["Stadtteilladen Musterviertel", "https://viertel.example.net/"],
      ["Spielraumzeit", "https://spielraum.example.net/"],
    ];
    expect(labels(named)).toEqual(named.map(([label]) => label));
    expect(
      labels([
        ["Datenschutz", "https://c.example.net/"],
        ["d.example.net", "https://e.example.net/"],
      ]),
    ).toEqual([]);
  });
});

describe("sameSite", () => {
  it("gleicher Host oder Subdomain, nicht Nachbarn beim selben Hoster, nie intern", () => {
    expect(sameSite("https://www.a.example.net/x", "https://a.example.net/")).toBe(true);
    expect(sameSite("https://info.a.example.net/", "https://www.a.example.net/")).toBe(true);
    expect(sameSite("https://a.jimdofree.com/", "https://b.jimdofree.com/")).toBe(false);
    expect(sameSite("http://127.0.0.1/", "http://127.0.0.1/")).toBe(false);
  });
});

describe("dryRunCatalogIssues (G1/G2 im Trockenlauf)", () => {
  const first = catalog.find((p) => p.role === "anbieter");
  if (first?.role !== "anbieter") throw new Error("Fixture ohne Anbieter");
  const entry = { ...first, id: "neu-anbieter", publicId: shortId("neu-anbieter", 0) };
  const neu = { ...entry, venues: [] };
  it("nur die aufgenommenen neu und ein gültiger Katalog: keine Befunde", () => {
    const venues = entry.venues.map((v) => ({ ...v, id: `neu-${v.id}` }));
    expect(dryRunCatalogIssues(catalog, [...catalog, { ...entry, venues }], ["neu-anbieter"], today)).toEqual([]);
  });
  it("G2: fehlender oder geänderter Eintrag", () => {
    expect(dryRunCatalogIssues(catalog, catalog, ["neu-anbieter"], today)).toEqual([
      "G2: neue Katalogeinträge keine, erwartet neu-anbieter",
    ]);
    const changed = [{ ...catalog[0], name: "anders" }, ...catalog.slice(1)];
    expect(dryRunCatalogIssues(catalog, changed, [], today)[0]).toMatch(/^G2: .*geändert/);
  });
  it("G1: ungültiger neuer Eintrag (Anbieter ohne Ort)", () => {
    expect(dryRunCatalogIssues(catalog, [...catalog, neu], ["neu-anbieter"], today)[0]).toMatch(/^G1 \(Katalog\)/);
  });
});

describe("Nachrichten an das Modell", () => {
  it("Suche nennt Begriff mit Region und das Gebiet (Plan 0050, S2c)", () => {
    expect(searchMessage("PEKiP", "nuernberg")).toBe(
      "Suchbegriff: PEKiP Nürnberg\nRegion: Nürnberg (Gebiet: Stadt Nürnberg)",
    );
    expect(searchMessage("PEKiP", "fuerth")).toMatch(
      /^Suchbegriff: PEKiP Fürth\nRegion: Fürth \(Gebiet: Stadt Fürth und /,
    );
  });
});

describe("parseAssessment", () => {
  it("verwerfen, aufnehmen mit Eintrag, aufnehmen ohne Eintrag ist ungültig", () => {
    expect(parseAssessment({ entscheidung: "verwerfen", grund: "ab 3" })).toEqual({ kind: "verwerfen", grund: "ab 3" });
    expect(parseAssessment({ entscheidung: "aufnehmen", grund: "g", eintrag: assessed })).toEqual({
      kind: "aufnehmen",
      grund: "g",
      entry: assessed,
    });
    expect(parseAssessment({ entscheidung: "aufnehmen", grund: "g" })).toEqual({ kind: "ungueltig" });
    expect(parseAssessment("Text")).toEqual({ kind: "ungueltig" });
  });
  it("Antwortschemata ohne $schema (CLI 2.1.296)", () => {
    expect(assessResponseSchema()).not.toHaveProperty("$schema");
    expect(searchResponseSchema()).toHaveProperty("properties.kandidaten");
  });
});

describe("findsFromSearch (E7.2)", () => {
  it("nimmt gültige Treffer, verwirft Rest", () => {
    const r = findsFromSearch(
      {
        kandidaten: [
          { name: "Krabbelzwerge", url: "https://krabbelzwerge.example.net", warum: "Kurse ab 0" },
          { name: "kaputt", url: "keine-url", warum: "x" },
        ],
      },
      "Krabbelgruppe",
    );
    expect(r).toEqual({
      ok: true,
      finds: [
        {
          name: "Krabbelzwerge",
          url: "https://krabbelzwerge.example.net",
          warum: "Kurse ab 0",
          quelle: "suche:Krabbelgruppe",
        },
      ],
    });
  });
  it("falsche Form: ungültig", () => {
    expect(findsFromSearch({ foo: 1 }, "PEKiP").ok).toBe(false);
  });
});

describe("catalogId (E7.7)", () => {
  it("kebab aus dem Namen, Suffix bei Kollision", () => {
    expect(catalogId("Krabbelzwerge Gostenhof e.V.", catalog)).toBe("krabbelzwerge-gostenhof-e-v");
    expect(catalogId("Familientreff Beispiel", catalog)).toBe("familientreff-beispiel-2");
  });
  it("nie in der Form einer publicId (8 Zeichen ohne Bindestrich)", () => {
    expect(catalogId("Kinderzz", catalog)).toBe("kinderzz-anbieter");
  });
  it("zurückgenommene IDs gelten als belegt", () => {
    expect(catalogId("Krabbelzwerge", catalog, new Set(["krabbelzwerge", "krabbelzwerge-2"]))).toBe("krabbelzwerge-3");
  });
});

describe("reservedIds (Rücknahme, E7)", () => {
  it("Katalog-IDs und publicIds aus `abgelehnt` aller Regionen", () => {
    const state = DiscoverState.parse({
      region: "nuernberg",
      abgelehnt: [
        { id: "krabbelzwerge-gostenhof", publicId: "abcd1234", grund: "zurückgenommen", datum: today },
        { host: "spam.example.net", grund: "Werbung", datum: today },
      ],
      zurueckgestellt: [],
    });
    const r = reservedIds([state]);
    expect([...r.ids]).toEqual(["krabbelzwerge-gostenhof"]);
    expect([...r.publicIds]).toEqual(["abcd1234"]);
  });
  it("Eintrag nur mit Grund ist ungültig", () => {
    expect(
      DiscoverState.safeParse({ region: "nuernberg", abgelehnt: [{ grund: "x", datum: today }], zurueckgestellt: [] })
        .success,
    ).toBe(false);
  });
});

const assessed: AssessEntry = {
  name: "Krabbelzwerge Gostenhof",
  url: "https://krabbelzwerge.example.net/",
  age: { minMonths: 0, maxMonths: 36 },
  programme: [
    { url: "https://krabbelzwerge.example.net/kurse", kind: "html", use: "termine" },
    { url: "https://boese.example.com/termine", kind: "html", use: "termine" },
  ],
  venues: [{ name: "Gemeindehaus Gostenhof", address: "Kernstraße 3, 90429 Nürnberg" }],
  availability: "unbekannt",
};

describe("entryFromAssessment (E7.4, E7.7)", () => {
  const ctx = {
    find: find(),
    grund: "Krabbelgruppe mit Terminen",
    region: "nuernberg" as const,
    catalog,
    today,
    geos: [{ lat: 49.449, lon: 11.06, district: "Gostenhof", municipality: "Nürnberg" }],
    allowedUrls: ["https://krabbelzwerge.example.net/kurse", "https://krabbelzwerge.example.net/"],
  };

  it("vergibt IDs, publicId, Region, verified; Programmseiten nur aus der abgerufenen Seite", () => {
    const r = entryFromAssessment(assessed, ctx);
    if (!r.ok) throw new Error(r.grund);
    const e = r.entry;
    expect(e.id).toBe("krabbelzwerge-gostenhof");
    expect(e.publicId).toBe(shortId("krabbelzwerge-gostenhof", 0));
    expect(e.region).toBe("nuernberg");
    expect(e.verified).toBe(today);
    expect(e.programme).toEqual([{ url: "https://krabbelzwerge.example.net/kurse", kind: "html", use: "termine" }]);
    expect(e.venues).toEqual([
      {
        id: "krabbelzwerge-gostenhof",
        name: "Gemeindehaus Gostenhof",
        address: "Kernstraße 3, 90429 Nürnberg",
        district: "Gostenhof",
        geo: { lat: 49.449, lon: 11.06 },
      },
    ]);
    expect(e.availability).toEqual({ shown: "unbekannt" });
    expect(e.notes?.[0]).toMatch(/Entdeckt 2026-10-11 über suche:Krabbelgruppe/);
    expect(r.notes).toEqual([
      "Programmseite nicht auf der abgerufenen Seite verlinkt: https://boese.example.com/termine",
    ]);
  });

  it("eine zurückgenommene ID samt publicId wird nicht neu vergeben", () => {
    const old = shortId("krabbelzwerge-gostenhof", 0);
    const r = entryFromAssessment(assessed, {
      ...ctx,
      reserved: {
        ids: new Set(["krabbelzwerge-gostenhof"]),
        publicIds: new Set([old, shortId("krabbelzwerge-gostenhof-2", 0)]),
      },
    });
    if (!r.ok) throw new Error(r.grund);
    expect(r.entry.id).toBe("krabbelzwerge-gostenhof-2");
    expect(r.entry.publicId).toBe(shortId("krabbelzwerge-gostenhof-2", 1));
    expect(r.entry.venues[0]?.id).toBe("krabbelzwerge-gostenhof-2");
  });

  it("IDs parallel geprüfter Kandidaten (taken) gelten als belegt, ihre Seiten nicht als bekannt (Plan 0050, E4.3)", () => {
    const first = entryFromAssessment(assessed, ctx);
    if (!first.ok) throw new Error(first.grund);
    const second = entryFromAssessment(assessed, { ...ctx, taken: [first.entry] });
    if (!second.ok) throw new Error(second.grund);
    expect(second.entry.id).toBe("krabbelzwerge-gostenhof-2");
    expect(second.entry.publicId).not.toBe(first.entry.publicId);
    expect(second.entry.venues[0]?.id).toBe("krabbelzwerge-gostenhof-2");
  });

  it("beliebig viele Programmseiten und Orte (Plan 0102, Stufe 3)", () => {
    const many = {
      entscheidung: "aufnehmen",
      grund: "g",
      eintrag: {
        ...assessed,
        programme: Array.from({ length: 60 }, (_, i) => ({
          url: `https://k.example.net/${i}`,
          kind: "html",
          use: "termine",
        })),
        venues: Array.from({ length: 60 }, (_, i) => ({ name: `Ort ${i}`, address: `Weg ${i + 1}, 90429 Nürnberg` })),
      },
    };
    expect(parseAssessment(many).kind).toBe("aufnehmen");
  });

  it("zweiter Ort bekommt eine eigene, freie Orts-ID", () => {
    const two = {
      ...assessed,
      venues: [...assessed.venues, { name: "Turnhalle", address: "Turnweg 1, 90429 Nürnberg" }],
    };
    const r = entryFromAssessment(two, {
      ...ctx,
      geos: [...ctx.geos, { lat: 49.45, lon: 11.05, municipality: "Nürnberg" }],
    });
    expect(r.ok && r.entry.venues.map((v) => v.id)).toEqual(["krabbelzwerge-gostenhof", "krabbelzwerge-gostenhof-2"]);
  });

  it("ohne erlaubte Terminseite: verworfen", () => {
    const r = entryFromAssessment(assessed, { ...ctx, allowedUrls: [] });
    expect(r).toEqual({ ok: false, grund: "keine abrufbare Terminseite (use: termine)" });
  });

  it("Programmseite eines bekannten Anbieters: Klärfall „Dublette von …?“ (Plan 0050, E4.6)", () => {
    const known = {
      ...assessed,
      programme: [{ url: "https://example.org/bibliothek/termine", kind: "html" as const, use: "termine" as const }],
    };
    const r = entryFromAssessment(known, { ...ctx, allowedUrls: ["https://example.org/bibliothek/termine"] });
    expect(r).toEqual({
      ok: false,
      grund: "Dublette von stadtbibliothek-beispiel? (gleiche Programmseite)",
      klaerfall: true,
      dublette: true,
    });
  });

  it("einziger Ort außerhalb der Region: verworfen, der Grund nennt die Adresse", () => {
    const r = entryFromAssessment(assessed, { ...ctx, geos: [{ lat: 48.1, lon: 11.5 }] });
    expect(r).toEqual({
      ok: false,
      grund: "kein Ort in der Region Nürnberg (außerhalb: Kernstraße 3, 90429 Nürnberg)",
    });
  });

  it("Orte außerhalb der Region werden weggelassen, mit Hinweis (wie „musikfuechse nur Nürnberg“)", () => {
    const two = {
      ...assessed,
      venues: [{ name: "Bad Roth", address: "Badstraße 1, 91154 Roth" }, ...assessed.venues],
    };
    const r = entryFromAssessment(two, { ...ctx, geos: [{ lat: 49.24, lon: 11.09 }, ...ctx.geos] });
    if (!r.ok) throw new Error(r.grund);
    expect(r.entry.venues.map((v) => v.name)).toEqual(["Gemeindehaus Gostenhof"]);
    expect(r.entry.venues[0]?.id).toBe("krabbelzwerge-gostenhof");
    expect(r.notes).toContain("Ort außerhalb der Region weggelassen: Bad Roth, Badstraße 1, 91154 Roth");
    // der Extraktor erfährt es über den Hint jeder Terminseite, sonst landeten Roth-Termine am Nürnberger Ort
    expect(r.entry.programme.map((g) => g.hint)).toEqual(["Termine an Bad Roth weglassen (Ort nicht im Eintrag)"]);
  });

  describe("Orte ohne Treffer (Plan 0050, E5)", () => {
    const three = {
      ...assessed,
      venues: [
        ...assessed.venues,
        { name: "Turnhalle Süd", address: "Turnhalle Süd, Nürnberg" },
        { name: "Bad Roth", address: "Badstraße 1, 91154 Roth" },
      ],
    };
    const inside = { lat: 49.449, lon: 11.06, municipality: "Nürnberg" };
    const outside = { lat: 49.24, lon: 11.09 };

    it("ein Ort ohne Treffer fällt weg; Hinweis, und der hint nennt nur die weggelassenen", () => {
      const r = entryFromAssessment(three, { ...ctx, geos: [inside, null, outside] });
      if (!r.ok) throw new Error(r.grund);
      expect(r.entry.venues.map((v) => v.name)).toEqual(["Gemeindehaus Gostenhof"]);
      expect(r.notes).toContain("Ort ohne Treffer im Geocoder weggelassen: Turnhalle Süd, Turnhalle Süd, Nürnberg");
      expect(r.entry.programme[0]?.hint).toBe("Termine an Turnhalle Süd, Bad Roth weglassen (Ort nicht im Eintrag)");
    });

    it("hint über 200 Zeichen: Klärfall statt stiller Kürzung", () => {
      const long = (i: number) => ({
        name: `Sehr lange Bezeichnung einer Turnhalle Nummer ${i} im Stadtteil`,
        address: "x, Nürnberg",
      });
      const many = { ...assessed, venues: [...assessed.venues, long(1), long(2), long(3), long(4)] };
      const r = entryFromAssessment(many, { ...ctx, geos: [inside, null, null, null, null] });
      expect(r).toMatchObject({ ok: false, klaerfall: true, grund: expect.stringMatching(/hint/) });
    });

    it("kein Ort mit Treffer: Klärfall", () => {
      expect(entryFromAssessment(assessed, { ...ctx, geos: [null] })).toMatchObject({ ok: false, klaerfall: true });
    });

    it("einige außerhalb, die übrigen ohne Treffer: Klärfall", () => {
      const two = {
        ...assessed,
        venues: [...assessed.venues, { name: "Bad Roth", address: "Badstraße 1, 91154 Roth" }],
      };
      expect(entryFromAssessment(two, { ...ctx, geos: [null, outside] })).toMatchObject({ ok: false, klaerfall: true });
    });

    it("alle außerhalb: verworfen (kein Klärfall)", () => {
      const r = entryFromAssessment(assessed, { ...ctx, geos: [outside] });
      expect(r.ok).toBe(false);
      expect(r).not.toHaveProperty("klaerfall");
    });
  });

  describe("Gebiet der Region (Plan 0050, S2c)", () => {
    // in NUERNBERG_BBOX, aber Gemeinde Erlangen (Eval-Lauf 2: vhs Erlangen für Nürnberg aufgenommen)
    const erlangen = { lat: 49.596, lon: 11.004, municipality: "Erlangen", county: "Erlangen" };
    const vhs = { ...assessed, venues: [{ name: "vhs", address: "Friedrichstraße 19, 91054 Erlangen" }] };

    it("Prüffall vhs-Erlangen: einziger Ort in Erlangen, für Nürnberg verworfen, kein Klärfall", () => {
      expect(entryFromAssessment(vhs, { ...ctx, geos: [erlangen] })).toEqual({
        ok: false,
        grund: "kein Ort in der Region Nürnberg (außerhalb: Friedrichstraße 19, 91054 Erlangen (Erlangen))",
      });
    });

    it("Erlangen neben Nürnberg: Erlangen fällt mit Hinweis samt Gemeinde weg", () => {
      const two = { ...assessed, venues: [...assessed.venues, ...vhs.venues] };
      const r = entryFromAssessment(two, { ...ctx, geos: [...ctx.geos, erlangen] });
      if (!r.ok) throw new Error(r.grund);
      expect(r.entry.venues.map((v) => v.name)).toEqual(["Gemeindehaus Gostenhof"]);
      expect(r.notes).toContain(
        "Ort außerhalb der Region weggelassen: vhs, Friedrichstraße 19, 91054 Erlangen (Erlangen)",
      );
    });

    it("Gemeinde unbekannt: Ort fällt mit Hinweis weg; alle unbekannt (auch Koordinaten): Klärfall", () => {
      const two = { ...assessed, venues: [...assessed.venues, { name: "Halle", address: "49.45, 11.07" }] };
      const unknown = { lat: 49.45, lon: 11.07, municipality: null };
      const r = entryFromAssessment(two, { ...ctx, geos: [...ctx.geos, unknown] });
      if (!r.ok) throw new Error(r.grund);
      expect(r.notes).toContain("Ort mit unbekannter Gemeinde weggelassen: Halle, 49.45, 11.07");
      expect(entryFromAssessment(assessed, { ...ctx, geos: [unknown] })).toMatchObject({ ok: false, klaerfall: true });
      expect(entryFromAssessment(assessed, { ...ctx, geos: [{ lat: 49.45, lon: 11.07 }] })).toMatchObject({
        klaerfall: true,
      });
    });

    it("Katalog-Ort: zählt in der eigenen Region, in einer anderen als draußen", () => {
      const at = (catalogRegion: "fuerth" | "nuernberg") => [{ lat: 49.449, lon: 11.06, catalogRegion }];
      expect(entryFromAssessment(assessed, { ...ctx, geos: at("nuernberg") }).ok).toBe(true);
      const r = entryFromAssessment(assessed, { ...ctx, geos: at("fuerth") });
      expect(r).toMatchObject({ ok: false, grund: expect.stringMatching(/^kein Ort in der Region Nürnberg/) });
      expect(r).not.toHaveProperty("klaerfall");
    });

    describe("Region des Eintrags (S3-Korrekturen, K3; N4)", () => {
      // Katalog musikfuechse: Kraftshof (Nürnberg, außerhalb der Fürther bbox) und Poppenreuth (Fürth)
      const kraftshof = { lat: 49.512, lon: 11.047, municipality: "Nürnberg" };
      const poppenreuth = { lat: 49.4819, lon: 11.0147, municipality: "Fürth", county: "Fürth" };
      const two = {
        ...assessed,
        venues: [
          { name: "Mutherstudio", address: "Kraftshofer Hauptstraße 181, 90427 Nürnberg" },
          { name: "Pfarrscheune", address: "Poppenreuther Straße 134, 90765 Fürth" },
        ],
      };

      it("unter Fürth gefunden, Orte in Nürnberg und Fürth: Region Nürnberg mit beiden Orten", () => {
        const r = entryFromAssessment(two, { ...ctx, region: "fuerth", geos: [kraftshof, poppenreuth] });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.region).toBe("nuernberg");
        expect(r.entry.venues.map((v) => v.name)).toEqual(["Mutherstudio", "Pfarrscheune"]);
        expect(r.entry.programme.some((g) => g.hint)).toBe(false);
        expect(r.notes).toContain(
          "Region Nürnberg statt Fürth (Orte in der bbox von Nürnberg: Mutherstudio, Pfarrscheune)",
        );
      });

      it("unter Nürnberg gefunden, Orte nur in Fürth: Region Fürth", () => {
        const one = {
          ...assessed,
          venues: [{ name: "Pfarrscheune", address: "Poppenreuther Straße 134, 90765 Fürth" }],
        };
        const r = entryFromAssessment(one, { ...ctx, geos: [poppenreuth] });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.region).toBe("fuerth");
      });

      it("Nürnberg bleibt bei Gleichstand die Region des Laufs; Erlangen zählt nirgends", () => {
        const erlangen = { lat: 49.596, lon: 11.004, municipality: "Erlangen", county: "Erlangen" };
        const r = entryFromAssessment(two, { ...ctx, geos: [kraftshof, poppenreuth] });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.region).toBe("nuernberg");
        expect(r.entry.venues).toHaveLength(2);
        const vhs = { ...assessed, venues: [{ name: "vhs", address: "Friedrichstraße 19, 91054 Erlangen" }] };
        expect(entryFromAssessment(vhs, { ...ctx, region: "fuerth", geos: [erlangen] })).toMatchObject({
          ok: false,
          grund: expect.stringMatching(/^kein Ort in der Region Fürth/),
        });
      });

      it("mehr Orte in Düsseldorf als in Nürnberg: Der Eintrag bleibt im Netz des Laufs (Plan 0078)", () => {
        const duesseldorf = { lat: 51.226, lon: 6.773, municipality: "Düsseldorf" };
        const three = {
          ...assessed,
          venues: [
            { name: "Mutherstudio", address: "Kraftshofer Hauptstraße 181, 90427 Nürnberg" },
            { name: "Altstadt", address: "Marktplatz 2, 40213 Düsseldorf" },
            { name: "Bilk", address: "Bilker Allee 1, 40219 Düsseldorf" },
          ],
        };
        const r = entryFromAssessment(three, { ...ctx, geos: [kraftshof, duesseldorf, duesseldorf] });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.region).toBe("nuernberg");
        expect(r.entry.venues.map((v) => v.name)).toEqual(["Mutherstudio"]);
      });

      it("Landkreis Fürth außerhalb aller bboxen (Cadolzburg-West): außerhalb der Region, verworfen", () => {
        const west = { lat: 49.457, lon: 10.8476, municipality: "Cadolzburg", county: "Landkreis Fürth" };
        const r = entryFromAssessment(assessed, { ...ctx, region: "fuerth", geos: [west] });
        expect(r).toMatchObject({ ok: false, grund: expect.stringMatching(/^kein Ort in der Region Fürth/) });
        expect(r).not.toHaveProperty("klaerfall");
      });
    });

    describe("Städte der Terminseiten ohne Ort (S3-Korrekturen, K4)", () => {
      const termin = "https://krabbelzwerge.example.net/kurse";
      it("die fehlende Stadt geht in den hint der Terminseiten und in die Hinweise", () => {
        const r = entryFromAssessment(assessed, {
          ...ctx,
          pageTexts: new Map([
            [
              normalizeUrl(termin) ?? termin,
              "Dienstags: Gemeindehaus, 90429 Nürnberg\nDonnerstags: Pfarrsaal, 91126 Schwabach",
            ],
          ]),
        });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.programme.find((g) => g.url === termin)?.hint).toBe(
          "Termine an Orten in Schwabach weglassen (Ort nicht im Eintrag)",
        );
        expect(r.notes).toContain(`Terminseiten nennen Städte ohne Ort im Eintrag: Schwabach`);
      });

      it("Adresse ohne Stadt: die Gemeinde des Treffers zählt, kein hint (Review 8, M2)", () => {
        const ohneStadt = { ...assessed, venues: [{ name: "Gemeindehaus", address: "Gemeindehaus St. Paul" }] };
        const r = entryFromAssessment(ohneStadt, {
          ...ctx,
          pageTexts: new Map([[normalizeUrl(termin) ?? termin, "Gemeindehaus St. Paul, 90429 Nürnberg"]]),
        });
        if (!r.ok) throw new Error(r.grund);
        expect(r.entry.programme.find((g) => g.url === termin)?.hint).toBeUndefined();
        expect(r.notes.join()).not.toMatch(/Städte ohne Ort/);
      });

      it("Stadtteil und Adresse des Treffers zählen: „90453 Katzwang“ ohne hint (Arch-Review 3, Minor 3)", () => {
        const kirche = { ...assessed, venues: [{ name: "Gemeindehaus", address: "Gemeindehaus" }] };
        const geo = { lat: 49.37, lon: 11.05, municipality: "Nürnberg", district: "Katzwang" };
        for (const g of [geo, { ...geo, district: undefined, display: "Kirchweg 1, 90453 Nürnberg" }]) {
          const r = entryFromAssessment(kirche, {
            ...ctx,
            geos: [g],
            pageTexts: new Map([[normalizeUrl(termin) ?? termin, "Pfarrsaal, 90453 Katzwang"]]),
          });
          if (!r.ok) throw new Error(r.grund);
          expect(r.entry.programme.find((x) => x.url === termin)?.hint).toBeUndefined();
        }
      });

      it("zu viele Städte: hint über 200 Zeichen, Klärfall", () => {
        const towns = Array.from(
          { length: 12 },
          (_, i) => `9${1000 + i} Ortschaftsname${String.fromCharCode(97 + i)}hausen`,
        );
        const r = entryFromAssessment(assessed, {
          ...ctx,
          pageTexts: new Map([[normalizeUrl(termin) ?? termin, towns.join(", ")]]),
        });
        expect(r).toMatchObject({ ok: false, klaerfall: true });
      });
    });

    it("Fürth: Ort im Landkreis (Seukendorf) bleibt", () => {
      const seukendorf = { lat: 49.488, lon: 10.88, municipality: "Seukendorf", county: "Landkreis Fürth" };
      const r = entryFromAssessment(assessed, { ...ctx, region: "fuerth", geos: [seukendorf] });
      expect(r.ok).toBe(true);
    });
  });
});

describe("possibleDuplicate (Plan 0050, E4.6)", () => {
  const venue = (lat: number, lon: number) => ({ id: "v", name: "Ort", address: "a", geo: { lat, lon } });
  const known = catalog.find((p) => p.role === "anbieter" && p.venues.length > 0);
  if (!known || known.role !== "anbieter") throw new Error("Fixture ohne Anbieter mit Ort");
  const at = known.venues[0]?.geo ?? { lat: 0, lon: 0 };

  it("ähnlicher Anbietername und Ort ≤ 100 m: Dublette", () => {
    expect(possibleDuplicate({ name: known.name, venues: [venue(at.lat + 0.0005, at.lon)] }, catalog)).toBe(
      `Dublette von ${known.id}? (ähnlicher Name, Ort ≤ 100 m)`,
    );
  });

  it("Gastanbieter mit anderem Namen am selben Ort: keine Dublette", () => {
    expect(possibleDuplicate({ name: "Zirkus Purzelbaum", venues: [venue(at.lat, at.lon)] }, catalog)).toBeUndefined();
  });

  it("ähnlicher Name, aber weit weg: keine Dublette", () => {
    expect(possibleDuplicate({ name: known.name, venues: [venue(at.lat + 0.05, at.lon)] }, catalog)).toBeUndefined();
  });
});

describe("samePageOwner (Plan 0050, E4.6; Arch-Review S3, M1)", () => {
  const known = catalog.find((p) => p.programme.length > 0);
  const page = known?.programme[0]?.url ?? "";
  it("eine Programmseite eines Katalog-Anbieters, auch mit anderer Schreibweise: dessen ID", () => {
    const variant = page.endsWith("/") ? page.slice(0, -1) : `${page}/`;
    expect(samePageOwner({ programme: [{ url: "https://neu.example.net/kurse" }, { url: variant }] }, catalog)).toBe(
      known?.id,
    );
  });
  it("im Kalender der Gemeinden zählt die Gemeinde, nicht der Pfad", () => {
    const calendar = "https://www.evangelische-termine.de";
    const parish = { ...known, programme: [{ url: `${calendar}/ical?vid=566`, kind: "ical", use: "termine" }] };
    const own = (vid: number) => ({
      programme: [{ url: `${calendar}/veranstaltungen?vid=${vid}&itemsPerPage=10000` }],
    });
    expect(samePageOwner(own(566), [parish as Provider])).toBe(known?.id);
    expect(samePageOwner(own(567), [parish as Provider])).toBeUndefined();
  });
  it("nur fremde Seiten: keine Dublette", () => {
    expect(samePageOwner({ programme: [{ url: "https://neu.example.net/kurse" }] }, catalog)).toBeUndefined();
  });
});

const offer = (over: Partial<Offer> = {}): Offer => ({
  id: "abcdefgh",
  providerId: "krabbelzwerge-gostenhof",
  venueId: "krabbelzwerge-gostenhof",
  title: "Krabbelgruppe",
  summary: "Spielen",
  category: "krabbel-spielgruppen",
  topics: ["krabbelgruppe"],
  format: "regelmaessig",
  registration: "ohne-anmeldung",
  cost: "kostenlos",
  sessions: [{ start: "2026-10-20T10:00:00+02:00", end: "2026-10-20T11:30:00+02:00" }],
  availability: { status: "ohne-anmeldung", checkedAt: "2026-10-11T04:30:00+02:00" },
  url: "https://krabbelzwerge.example.net/kurse",
  sourceUrl: "https://krabbelzwerge.example.net/kurse",
  ...over,
});

describe("proveYield (E7.6)", () => {
  const now = "2026-10-11T06:00:00+02:00";
  const id = "krabbelzwerge-gostenhof";
  it("ein gültiges Angebot 0–3 mit künftigem Termin und Babybezug im Text", () => {
    const r = proveYield([offer()], id, "Krabbelgruppe für Babys", now);
    expect(r.ok && r.first.title).toBe("Krabbelgruppe");
  });
  it("erstes Angebot ist der früheste künftige Termin, nicht ein vergangener", () => {
    const running = offer({
      title: "Laufender Kurs",
      sessions: [
        { start: "2026-10-01T10:00:00+02:00", end: "2026-10-01T11:00:00+02:00" },
        { start: "2026-10-22T10:00:00+02:00", end: "2026-10-22T11:00:00+02:00" },
      ],
    });
    const r = proveYield([running, offer()], id, "Krabbelgruppe", now);
    expect(r.ok && [r.first.title, r.start]).toEqual(["Krabbelgruppe", "2026-10-20T10:00:00+02:00"]);
  });

  it("nur vergangene Termine: kein Ertrag", () => {
    const past = offer({ sessions: [{ start: "2026-10-01T10:00:00+02:00", end: "2026-10-01T11:00:00+02:00" }] });
    expect(proveYield([past], id, "Krabbelgruppe", now)).toEqual({
      ok: false,
      grund: "kein Angebot für 0–3 Jahre mit künftigem Termin",
    });
  });
  it("Angebot eines anderen Anbieters zählt nicht", () => {
    expect(proveYield([offer({ providerId: "x" })], id, "Krabbelgruppe", now).ok).toBe(false);
  });
  it("ohne Babybezug im abgerufenen Text (isRelevant): kein Ertrag", () => {
    expect(proveYield([offer()], id, "Yoga für Erwachsene", now)).toEqual({
      ok: false,
      grund: "kein Baby- oder Kleinkindbezug im abgerufenen Text",
    });
  });
  it("proveYield mit zerlegtem Wort (Plan 0049, Nachtrag 4, D)", () => {
    expect(proveYield([offer()], id, "Kurs zur Rü\nckbildung", now).ok).toBe(true);
  });
});

describe("Bericht und Commit-Text (E7.8 G4, E10)", () => {
  const adopted = {
    id: "krabbelzwerge-gostenhof",
    name: "Krabbelzwerge Gostenhof",
    region: "nuernberg" as const,
    find: find(),
    grund: "Krabbelgruppe mit Terminen",
    first: {
      title: "Krabbelgruppe",
      start: "2026-10-20T10:00:00+02:00",
      url: "https://krabbelzwerge.example.net/kurse",
    },
  };

  it("Commit-Text nennt ID, Region, Fund-URL, Grund und erstes Angebot", () => {
    const m = newProviderCommitMessage(adopted);
    expect(m.split("\n")[0]).toBe("data: neuer Anbieter krabbelzwerge-gostenhof (nuernberg)");
    expect(m).toMatch(/Fund-URL: https:\/\/krabbelzwerge\.example\.net\/kurse/);
    expect(m).toMatch(/Grund: Krabbelgruppe mit Terminen/);
    expect(m).toMatch(/Erstes Angebot: Krabbelgruppe am 20\.10\.2026/);
    expect(m).not.toMatch(/Hinweis:/);
    const withNote = newProviderCommitMessage({
      ...adopted,
      notes: ["Ort außerhalb der Region weggelassen: Bad Roth"],
    });
    expect(withNote).toMatch(/\nHinweis: Ort außerhalb der Region weggelassen: Bad Roth\n/);
  });

  it("Trockenlauf: „würde aufnehmen“ und „verworfen“ mit Grund", () => {
    const md = renderDiscoverReport({
      date: today,
      dryRun: true,
      durationMs: 60_000,
      regions: [
        {
          region: "nuernberg",
          finds: 3,
          dropped: [{ find: find({ name: "Alt" }), grund: "steht im Katalog (x)" }],
          adopted: [adopted],
          rejected: [{ find: find({ name: "Yoga" }), grund: "nur Erwachsene" }],
          klaerfaelle: [{ find: find({ name: "Turnzwerge" }), grund: "Geocoder ohne Treffer für Halle, Nürnberg" }],
          hints: ["a: Quelle fehlerhaft seit 2026-09-20 (HTTP 404)"],
        },
      ],
      calls: [],
      budgetHit: false,
      geocoder: { requests: 12, waitMs: 180_000 },
    });
    expect(md).toContain("- Geocoder: 12 Anfragen an Nominatim, 3 Min. Wartezeit");
    expect(md).toContain("## Klärfälle (Trockenlauf: nicht im Zustand)");
    expect(md).toContain("| Turnzwerge |");
    expect(md).toMatch(/# Entdecken 2026-10-11 \(Trockenlauf\)/);
    expect(md).toMatch(/## Würde aufnehmen/);
    expect(md).toMatch(/krabbelzwerge-gostenhof/);
    expect(md).toMatch(/## Verworfen[\s\S]*Yoga[\s\S]*nur Erwachsene/);
    expect(md).toMatch(/Hinweise ohne Aktion[\s\S]*HTTP 404/);
    expect(md).toMatch(/Kosten/);
  });
});

describe("Entdecken-Eval: ausgeblendete Anbieter (Plan 0032, E9)", () => {
  const text = readFileSync(new URL("../../../tests/fixtures/providers.yaml", import.meta.url), "utf8");

  it("hideProviders nimmt Anbieter aus Katalog und Text", () => {
    const h = hideProviders(catalog, text, ["turnverein-beispiel", "musikschule-beispiel"]);
    expect(h.hidden.map((p) => p.id)).toEqual(["musikschule-beispiel", "turnverein-beispiel"]);
    expect(h.catalog.map((p) => p.id)).not.toContain("turnverein-beispiel");
    expect(h.catalog).toHaveLength(catalog.length - 2);
    expect(ProvidersFile.parse(parse(h.text)).map((p) => p.id)).toEqual(h.catalog.map((p) => p.id));
  });

  it("hideProviders: nur bekannte Anbieter, keine Sammelkalender", () => {
    expect(() => hideProviders(catalog, text, ["gibts-nicht"])).toThrow(/gibts-nicht/);
    expect(() => hideProviders(catalog, text, ["sammelkalender-beispiel"])).toThrow(/kein Anbieter/);
  });

  it("hiddenEval: aufgenommen vor verworfen vor Vorfilter, Rest nicht gefunden; Fremde zählen extra", () => {
    const hidden = catalog.filter((p) =>
      [
        "turnverein-beispiel",
        "musikschule-beispiel",
        "theater-beispiel",
        "familientreff-beispiel",
        "stadtbibliothek-beispiel",
        "gemeinde-beispiel",
      ].includes(p.id),
    );
    const adopted = (name: string, url: string, id: string) => ({
      id,
      name,
      region: "nuernberg" as const,
      find: find({ name, url }),
      grund: "passt",
      first: { title: "Kurs", start: "2026-10-20T10:00:00+02:00", url },
    });
    const e = hiddenEval(hidden, [
      {
        region: "nuernberg",
        finds: 5,
        // Host und ähnlicher Name genügen (Fund-URL ist eine Unterseite)
        adopted: [
          adopted("Turnverein Beispiel", "https://example.org/turnverein/kinder", "turnverein-beispiel"),
          adopted("Krabbelzwerge", "https://krabbelzwerge.example.net/", "krabbelzwerge"),
          // Fund unter einem Allerweltsnamen (Verzeichnis-Link), der Eintrag trägt den Namen
          {
            ...adopted("Kleines Theater Beispiel", "https://example.org/theater/start", "kleines-theater-beispiel"),
            find: find({ name: "Kinder & Familie", url: "https://example.org/theater/start" }),
          },
        ],
        rejected: [
          {
            find: find({ name: "Musikschule Beispiel", url: "https://example.org/musikschule" }),
            grund: "ohne Adresse",
          },
          { find: find({ name: "Turnverein", url: "https://example.org/turnverein" }), grund: "doppelt" },
        ],
        // verworfen geht vor Klärfall; ein Klärfall zählt als gefunden (Plan 0050, E5)
        klaerfaelle: [
          { find: find({ name: "Musikschule Beispiel", url: "https://example.org/musikschule" }), grund: "Netz" },
          { find: find({ name: "Gemeinde", url: "https://example.org/gemeinde" }), grund: "Geocoder ohne Treffer" },
        ],
        dropped: [
          { find: find({ name: "Theater", url: "https://example.org/theater" }), grund: "Host und Name wie x" },
          { find: find({ name: "Bibliothek Beispiel", url: "https://example.org/bibliothek" }), grund: "abgelehnt" },
        ],
        unassessed: [find({ name: "Familientreff Beispielhof", url: "https://example.org/familientreff/kurse" })],
        hints: [],
      },
    ]);
    expect(e.outcomes.map((o) => [o.id, o.ergebnis])).toEqual([
      ["familientreff-beispiel", "nicht bewertet"],
      ["gemeinde-beispiel", "klärfall"],
      ["musikschule-beispiel", "verworfen"],
      ["stadtbibliothek-beispiel", "vorfilter"],
      ["theater-beispiel", "aufgenommen"],
      ["turnverein-beispiel", "aufgenommen"],
    ]);
    expect(e.outcomes.find((o) => o.id === "musikschule-beispiel")).toMatchObject({
      grund: "ohne Adresse",
      url: "https://example.org/musikschule",
    });
    expect(e.extra.map((a) => a.id)).toEqual(["krabbelzwerge"]);

    const md = renderDiscoverReport({
      date: today,
      dryRun: true,
      durationMs: 60_000,
      regions: [],
      calls: [],
      budgetHit: false,
      hidden: e,
    });
    // „gefunden“: von einer Quelle geliefert, gleich was danach geschah (auch Vorfilter, nicht bewertet)
    expect(md).toMatch(/## Eval: ausgeblendete Anbieter \(2 von 6 wiedergefunden, 6 gefunden\)/);
    expect(md).toMatch(
      /\| musikschule-beispiel \| {2}\| verworfen \| vorfilter \| suche \| {2}\| https:\/\/example\.org\/musikschule \| ohne Adresse \|/,
    );
    expect(md).toMatch(/Zusätzlich aufgenommen \(nicht ausgeblendet\): 1[\s\S]*krabbelzwerge/);
  });

  describe("Plan 0050, E6: Zuordnung 1:1, Stufen, Quellen, Urteile", () => {
    const hidden = catalog.filter((p) =>
      ["turnverein-beispiel", "musikschule-beispiel", "theater-beispiel", "familientreff-beispiel"].includes(p.id),
    );
    const adopted = (id: string, name: string, url: string, over: Partial<Adopted> = {}): Adopted => ({
      id,
      name,
      region: "nuernberg",
      find: find({ name, url }),
      grund: "passt",
      first: { title: "Kurs", start: "2026-10-20T10:00:00+02:00", url },
      ...over,
    });
    const report = (over: Partial<RegionReport> = {}): RegionReport => ({
      region: "nuernberg",
      finds: 9,
      // alle auf example.org wie Gemeinden auf stadtkirche-nuernberg.de: der Host allein ordnet nicht zu
      adopted: [
        adopted("tv-2", "Turnverein Beispiel", "https://example.org/turnverein/baby"),
        adopted("tv-1", "Turnverein Beispiel", "https://example.org/turnverein"),
        adopted("ms", "Musikschule Beispiel", "https://example.org/musikschule/kurse"),
        // andere Website, aber ähnlicher Name und Ort ≤ 100 m
        adopted("th", "Kleines Theater Beispiel", "https://theater-beispiel.example.net/", {
          orte: [{ lat: 49.4498, lon: 11.0603 }],
        }),
        adopted("krabbel", "Krabbelzwerge", "https://krabbelzwerge.example.net/"),
        adopted("baby", "Babytreff", "https://babytreff.example.net/"),
      ],
      rejected: [
        {
          find: find({ name: "Musikschule Beispiel", url: "https://example.org/musikschule" }),
          grund: "kein Ertrag",
          stufe: "orte",
        },
      ],
      klaerfaelle: [],
      dropped: [
        {
          find: find({ name: "Familientreff", url: "https://example.org/familientreff", quelle: "verzeichnis:v" }),
          grund: "x",
        },
      ],
      unassessed: [find({ name: "Familientreff Beispielhof", url: "https://example.org/familientreff/kurse" })],
      hints: [],
      ...over,
    });

    it("ordnet 1:1 zu (URL vor Host und Name vor Ortsnähe); zweite Aufnahme ist doppelt, Urteile gelten", () => {
      const e = hiddenEval(hidden, [report()], {
        alt: new Set(["turnverein-beispiel"]),
        urteile: { [normalizeUrl("https://krabbelzwerge.example.net/") ?? ""]: { urteil: "falsch", datum: today } },
      });
      expect(e.outcomes.map((o) => [o.id, o.ergebnis, o.adoptedId, o.stufe, o.quellen])).toEqual([
        ["familientreff-beispiel", "nicht bewertet", undefined, "vorfilter", ["suche", "verzeichnis"]],
        ["musikschule-beispiel", "aufgenommen", "ms", "beweis", ["suche"]],
        ["theater-beispiel", "aufgenommen", "th", "beweis", ["suche"]],
        ["turnverein-beispiel", "aufgenommen", "tv-1", "beweis", ["suche"]],
      ]);
      expect(e.outcomes.find((o) => o.id === "turnverein-beispiel")?.alt).toBe(true);
      expect(e.doppelt.map((a) => a.id)).toEqual(["tv-2"]);
      expect(e.extra.map((a) => [a.id, a.urteil?.urteil])).toEqual([
        ["krabbel", "falsch"],
        ["baby", undefined],
      ]);
    });

    it("gleicher Host und gleicher Ort genügen, auch bei anderem Namen und anderer Geocodierung (vhs-fuerth, Lauf 2)", () => {
      const bib = catalog.filter((p) => p.id === "stadtbibliothek-beispiel");
      const e = hiddenEval(bib, [
        report({
          adopted: [
            // „Volkshochschule Fürth gGmbH“ gegen „vhs Fürth“: Name nicht ähnlich, Nominatim 300 m neben dem Katalog
            adopted("stadtbuecherei", "Stadtbücherei gGmbH", "https://example.org/kinderbuecherei", {
              orte: [{ lat: 49.4525, lon: 11.0812, adresse: "Lesegasse 3, 90403 Nürnberg" }],
            }),
            // gleicher Host, anderer Ort: keine Zuordnung (geteilte Website)
            adopted("andere", "Gemeinde Nord", "https://example.org/gemeinde-nord", {
              orte: [{ lat: 49.47, lon: 11.1, adresse: "Nordring 1, 90409 Nürnberg" }],
            }),
          ],
          rejected: [],
          dropped: [],
          unassessed: [],
        }),
      ]);
      expect(e.outcomes.map((o) => [o.id, o.ergebnis, o.adoptedId])).toEqual([
        ["stadtbibliothek-beispiel", "aufgenommen", "stadtbuecherei"],
      ]);
      expect(e.extra.map((a) => a.id)).toEqual(["andere"]);
    });

    it("Klärfall mit anderem Namen: gleicher Host und gleicher Ort ordnen zu, anderer Ort nicht (S3-Korrekturen, K6)", () => {
      const bib = catalog.filter((p) => p.id === "stadtbibliothek-beispiel");
      const klaer = (url: string, lat: number, adresse: string) => ({
        find: find({ name: "Kinderbücherei gGmbH", url }),
        grund: "Programmseite nicht abrufbar",
        stufe: "orte" as const,
        orte: [{ lat, lon: 11.0812, adresse }],
      });
      const at = hiddenEval(bib, [
        report({
          adopted: [],
          rejected: [],
          dropped: [],
          unassessed: [],
          klaerfaelle: [klaer("https://example.org/kinderbuecherei", 49.4525, "Lesegasse 3, 90403 Nürnberg")],
        }),
      ]);
      expect(at.outcomes.map((o) => [o.id, o.ergebnis])).toEqual([["stadtbibliothek-beispiel", "klärfall"]]);
      const elsewhere = hiddenEval(bib, [
        report({
          adopted: [],
          rejected: [],
          dropped: [],
          unassessed: [],
          klaerfaelle: [klaer("https://example.org/kinderbuecherei", 49.47, "Nordring 1, 90409 Nürnberg")],
        }),
      ]);
      expect(elsewhere.outcomes.map((o) => o.ergebnis)).toEqual(["nicht gefunden"]);
    });

    it("Bericht: Kennzahlen je Stufe, falsch und unbeurteilt, Gültigkeit und Zeile für results.md", () => {
      const e = hiddenEval(hidden, [report()], {
        urteile: { [normalizeUrl("https://krabbelzwerge.example.net/") ?? ""]: { urteil: "falsch", datum: today } },
      });
      const base = {
        date: today,
        dryRun: true,
        durationMs: 61 * 60_000,
        regions: [report()],
        calls: [],
        budgetHit: false,
        modelle: "Suche/Bewerten opus/high, Beweis opus/high",
        hidden: e,
      };
      const md = renderDiscoverReport(base);
      expect(md).toMatch(/\| Ertragsbeweis \| 3 \| 0 \| 3 \|/);
      expect(md).toMatch(/Falsch aufgenommen: 2 \(1 doppelt, 1 nach Urteil\), 1 unbeurteilt/);
      expect(md).toMatch(/Lauf gültig: ja/);
      expect(md).toMatch(/\| 2026-10-11 \| Suche\/Bewerten opus\/high, Beweis opus\/high \| ja \| 4 \(0\/4\) \|/);
      expect(renderDiscoverReport({ ...base, brake: "tokens" })).toMatch(/Lauf gültig: nein \(Bremse tokens\)/);
    });
  });
});

describe("newProvidersIssue (E7.10)", () => {
  it("ein Eintrag je neuem Anbieter mit Commit-Link, andere Commits zählen nicht", () => {
    const message = newProviderCommitMessage({
      id: "krabbelzwerge-gostenhof",
      name: "Krabbelzwerge Gostenhof",
      region: "nuernberg",
      find: find(),
      grund: "g",
      first: { title: "Krabbelgruppe", start: "2026-10-20T10:00:00+02:00", url: "https://k.example.net" },
    });
    const issue = newProvidersIssue(
      [
        { sha: "abc123", message },
        { sha: "def456", message: "data: Entdecken 2026-10-11 (nuernberg)" },
      ],
      { repoUrl: "https://github.com/x/y", date: today },
    );
    expect(issue?.title).toBe("Neue Anbieter 2026-10-11");
    expect(issue?.body).toMatch(
      /- \[krabbelzwerge-gostenhof\]\(https:\/\/github\.com\/x\/y\/commit\/abc123\) \(nuernberg\): Krabbelzwerge Gostenhof – Fund-URL https:\/\/krabbelzwerge\.example\.net\/kurse/,
    );
    expect(issue?.body).not.toMatch(/def456/);
  });

  it("Zeilenumbrüche aus Modelltext täuschen keine Felder vor, @ erwähnt niemanden", () => {
    const message = newProviderCommitMessage({
      id: "x-anbieter",
      name: "Böse\nFund-URL: https://falsch.example.net @jemand",
      region: "nuernberg",
      find: find(),
      grund: "g\nmehr",
      first: { title: "T", start: "2026-10-20T10:00:00+02:00", url: "https://k.example.net" },
    });
    expect(message.split("\n").filter((l) => l.startsWith("Fund-URL: "))).toHaveLength(1);
    const body = newProvidersIssue([{ sha: "a", message }], { repoUrl: "u", date: today })?.body ?? "";
    expect(body).toMatch(/Fund-URL https:\/\/krabbelzwerge\.example\.net\/kurse/);
    expect(body).not.toMatch(/@jemand/);
  });

  it("ohne neuen Anbieter kein Issue", () => {
    expect(
      newProvidersIssue([{ sha: "a", message: "data: Entdecken" }], { repoUrl: "u", date: today }),
    ).toBeUndefined();
  });
});
