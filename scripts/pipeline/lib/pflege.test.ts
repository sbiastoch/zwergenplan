import { describe, expect, it } from "vitest";
import { shortId } from "../../../src/domain/ids.ts";
import type { Anbieter, Provider } from "../../../src/domain/schema.ts";
import { loadFixtures } from "../../../src/domain/test-fixtures.ts";
import { chainsOf, neighborIds, termineHints, twinsOf } from "./admission-input.ts";
import type { DiscoverState, PflegeErgebnis, Seite } from "./discover-state.ts";
import { resumeOf } from "./exploration.ts";
import {
  careOrder,
  careParticipants,
  comparisonRaws,
  decidingPage,
  durableUnitIds,
  explorationAfter,
  hasLessUnread,
  hasNextStage,
  inRest,
  type Judged,
  listPages,
  markVerworfen,
  nextDateFirst,
  nextState,
  openExploration,
  outcomeOf,
  pflegeAmpel,
  pflegeIssue,
  pflegeReport,
  pflegeStateMessage,
  programmeCommitMessage,
  readCourses,
  rejectedUrls,
  seiteKey,
  sharedOffer,
  simulateNight,
  standOf,
  unreadOf,
  waitingOf,
  withCandidate,
} from "./pflege.ts";
import { type ProviderRaw, RawEvent, type UnitState } from "./raw.ts";
import { normalizeUrl } from "./url.ts";
import { asRead } from "./wording.ts";

const TODAY = "2026-10-06";
const NOW = "2026-10-06T03:00:00+02:00";
const P = "familientreff-beispiel";
const VENUE = "familientreff-beispiel-haus";
const URL_A = "https://example.org/familientreff/programm";
const URL_B = "https://example.org/familientreff/kurse";
const URL_C = "https://example.org/familientreff/neu";
const A = `seite:${URL_A}`;
const B = `seite:${URL_B}`;
const C = `seite:${URL_C}`;

const { providers } = loadFixtures();
/** Fixture-Katalog, der Familientreff mit zweiter Programmseite B */
const catalog: Provider[] = providers.map((p) =>
  p.id === P && p.role === "anbieter"
    ? { ...p, programme: [...p.programme, { url: URL_B, kind: "html", use: "termine" }] }
    : p,
);
const anbieter = (id: string, list: readonly Provider[] = catalog): Anbieter => {
  const p = list.find((x): x is Anbieter => x.id === id && x.role === "anbieter");
  if (!p) throw new Error(`Fixture ${id} fehlt`);
  return p;
};
const familientreff = anbieter(P);
const homeVenue = familientreff.venues[0];
if (!homeVenue) throw new Error("Fixture-Ort fehlt");
type Programm = Anbieter["programme"][number];
const page = (url: string, over: Partial<Programm> = {}): Programm => ({ url, kind: "html", use: "termine", ...over });
const withPages = (programme: Programm[]): Anbieter => ({ ...familientreff, programme });
/** Nachbar in 30 m mit eigenem Ort (wie hebanne-schulz bei der FamilienBox) */
const near: Anbieter = {
  ...anbieter("musikschule-beispiel"),
  id: "hebamme-beispiel",
  publicId: shortId("hebamme-beispiel"),
  programme: [page("https://example.org/hebamme/kurse")],
  venues: [{ ...homeVenue, id: "hebamme-beispiel-raum", geo: { lat: 49.4524, lon: 11.0768 } }],
};

const event = (over: Partial<RawEvent> = {}): RawEvent =>
  RawEvent.parse({
    providerId: P,
    venueId: VENUE,
    title: "Offener Krabbeltreff",
    summary: "Spielen und Austausch für Familien mit Babys.",
    category: "krabbel-spielgruppen",
    topics: ["krabbelgruppe"],
    format: "regelmaessig",
    registration: "ohne-anmeldung",
    cost: "kostenlos",
    url: "https://example.org/familientreff/krabbeltreff",
    sourceUrl: URL_A,
    availability: { status: "ohne-anmeldung" },
    schedule: {
      kind: "weekly",
      weekdays: ["WE"],
      start: "10:00",
      end: "11:30",
      from: "2026-10-07",
      until: "2026-11-25",
      skipHolidays: false,
    },
    ...over,
  });
const babymassage = (sourceUrl = URL_C) =>
  event({
    title: "Babymassage am Freitag",
    category: "babykurse",
    topics: ["babymassage"],
    registration: "mit-anmeldung",
    sourceUrl,
    url: sourceUrl,
    schedule: {
      kind: "weekly",
      weekdays: ["FR"],
      start: "15:00",
      end: "16:00",
      from: "2026-10-09",
      until: "2026-11-27",
      skipHolidays: false,
    },
  });

const unit = (events: RawEvent[], over: Partial<UnitState> = {}): UnitState => ({
  events,
  inputHash: "h",
  model: "haiku",
  status: events.length > 0 ? "ok" : "keine-termine",
  checkedAt: NOW,
  changedAt: NOW,
  ...over,
});
const raw = (units: Record<string, UnitState>): ProviderRaw => ({ version: 2, units });
/** Einheit, deren Seite seit `since` dauerhaft scheitert (Plan 0048, E8) */
const failing = (events: RawEvent[], since: string): UnitState =>
  unit(events, {
    status: "fehler",
    reason: "HTTP 404",
    klasse: "dauerhaft",
    klasseSince: since,
    failingSince: since,
  });

/** Beweis für Seite C: Katalog mit C als letzter Seite, Einheit C mit `events`, simulierter Nachtlauf */
const proveC = (raws: Readonly<Record<string, ProviderRaw>>, events: RawEvent[], list = catalog) => {
  const entry = withCandidate(anbieter(P, list), { url: URL_C, kind: "html", use: "termine" });
  return simulateNight({
    comparison: comparisonRaws(raws, list, TODAY),
    catalog: list,
    entry,
    unitId: C,
    unit: unit(events),
    previous: undefined,
    today: TODAY,
    freeDays: {},
    now: NOW,
  });
};

describe("outcomeOf: Ergebnis aus den Urteilen (Plan 0098, P4)", () => {
  const judged = (...kinds: Array<Judged["kind"] | "offen">): Judged[] =>
    kinds.map((k) => ({ title: "x", ...(k === "offen" ? { kind: "unklar", open: true } : { kind: k }) }));
  it.each([
    [["falsch", "neu", "unklar"], "anhaengen"],
    [["neu", "offen"], "anhaengen"],
    [["vorhanden", "offen"], "fehler"],
    [["vorhanden", "unklar"], "unklar"],
    [["widerspruch"], "unklar"],
    [["vorhanden", "falsch"], "deckungsgleich"],
    [["fremd", "unpassend"], "fremder-anbieter"],
    [["falsch", "unpassend"], "ohne-ertrag"],
  ] as Array<[Array<Judged["kind"] | "offen">, string]>)("%j → %s", (kinds, ergebnis) => {
    expect(outcomeOf(judged(...kinds)).ergebnis).toBe(ergebnis);
  });
});

describe("simulateNight: Beweis bei bestehenden Einheiten (B1, M6)", () => {
  it("drei Einheiten im Stand, Kandidat mit neuem Angebot → die Angebote des Kandidaten sind nur seine neuen", () => {
    const three = raw({
      [A]: unit([event()]),
      [B]: unit([event({ title: "Familienfrühstück", sourceUrl: URL_B })]),
      kandidaten: unit([event({ title: "Elterncafé", sourceUrl: URL_A })]),
    });
    const r = proveC({ [P]: three }, [babymassage(), event({ sourceUrl: URL_C })]);
    expect(r.errors).toEqual([]);
    expect(r.candidate.map((o) => o.title)).toEqual(["Babymassage am Freitag"]);
    expect(r.own.map((o) => o.title).sort()).toEqual(["Elterncafé", "Familienfrühstück", "Offener Krabbeltreff"]);
  });

  it("Termine nur aus der Einheit kandidaten stehen im Bestand", () => {
    const r = proveC({ [P]: raw({ [A]: unit([]), kandidaten: unit([babymassage(URL_A)]) }) }, [babymassage()]);
    expect(r.own.map((o) => o.title)).toContain("Babymassage am Freitag");
  });

  it("Ersatzseite einer Einheit mit dauerhaft seit zwei Kalendertagen: Ihre Angebote zählen nicht zum Bestand", () => {
    const raws = {
      [P]: raw({ [A]: unit([event()]), [B]: failing([babymassage(URL_B)], "2026-10-04T03:00:00+02:00") }),
    };
    expect(durableUnitIds(familientreff, raws[P], TODAY)).toEqual([B]);
    const r = proveC(raws, [babymassage()]);
    expect(r.own.map((o) => o.title)).not.toContain("Babymassage am Freitag");
    expect(r.candidate.map((o) => o.title)).toEqual(["Babymassage am Freitag"]);
  });

  it("zweite Fassung einer vorübergehend oder erst seit gestern ausgefallenen Seite: Ihre Angebote zählen weiter", () => {
    for (const since of ["2026-10-05T03:00:00+02:00"]) {
      const raws = { [P]: raw({ [A]: unit([event()]), [B]: failing([babymassage(URL_B)], since) }) };
      expect(durableUnitIds(familientreff, raws[P], TODAY)).toEqual([]);
      const r = proveC(raws, [babymassage()]);
      expect(r.own.map((o) => o.title)).toContain("Babymassage am Freitag");
    }
    const flaky = unit([babymassage(URL_B)], { status: "fehler", klasse: "voruebergehend", klasseSince: NOW });
    const r = proveC({ [P]: raw({ [A]: unit([event()]), [B]: flaky }) }, [babymassage()]);
    expect(r.own.map((o) => o.title)).toContain("Babymassage am Freitag");
  });

  it("mit --katalog ohne die entfernte Seite (Einheiten außerhalb des wirksamen Katalogs zählen nicht)", () => {
    const copy = catalog.map((p) => (p.id === P ? withPages([page(URL_A)]) : p));
    const raws = { [P]: raw({ [A]: unit([event()]), [B]: unit([babymassage(URL_B)]) }) };
    const r = proveC(raws, [babymassage()], copy);
    expect(r.own.map((o) => o.title)).not.toContain("Babymassage am Freitag");
    expect(r.candidate.map((o) => o.title)).toEqual(["Babymassage am Freitag"]);
  });
});

describe("Stand, Nachbarn, Hinweise", () => {
  it("standOf ändert sich, wenn eine Einheit dauerhaft wird, nicht bei vorübergehenden Fehlern", () => {
    const ok = raw({ [A]: unit([event()]), [B]: unit([]) });
    const flaky = raw({
      [A]: unit([event()]),
      [B]: unit([], { status: "fehler", klasse: "voruebergehend", klasseSince: NOW }),
    });
    const gone = raw({ [A]: unit([event()]), [B]: failing([], "2026-10-01T03:00:00+02:00") });
    expect(standOf(familientreff, flaky, TODAY)).toBe(standOf(familientreff, ok, TODAY));
    expect(standOf(familientreff, gone, TODAY)).not.toBe(standOf(familientreff, ok, TODAY));
  });

  it("neighborIds: andere Anbieter mit einem Ort in höchstens 100 m", () => {
    expect([...neighborIds(familientreff, [...catalog, near])]).toEqual(["hebamme-beispiel"]);
  });

  it("twinsOf: gleicher Titel und Beginn bei anderen, außer beide Orte liegen bekannt auseinander", () => {
    const AT = "https://example.org/hebamme/kurse";
    const [theirs] = simulateNight({
      comparison: {
        [near.id]: raw({
          [`seite:${AT}`]: unit([{ ...babymassage(AT), providerId: near.id, venueId: "hebamme-beispiel-raum" }]),
        }),
      },
      catalog: [familientreff, near],
      entry: familientreff,
      unitId: C,
      unit: unit([event()]),
      previous: undefined,
      today: TODAY,
      freeDays: {},
      now: NOW,
      neighbors: new Set([near.id]),
    }).neighbors;
    if (!theirs) throw new Error("Angebot fehlt");
    const far = { lat: 49.5, lon: 11.2 };
    const seen = (e: RawEvent, here?: typeof far, there?: typeof far) =>
      twinsOf({
        providerId: P,
        event: { ...e, venueId: "hier" },
        offers: [theirs, { ...theirs, id: "eigenes", providerId: P }].map(asRead),
        venues: [
          { id: "hier", ...(here ? { geo: here } : {}) },
          { id: theirs.venueId, ...(there ? { geo: there } : {}) },
        ],
        window: { from: TODAY, to: "2026-12-31", freeDays: {} },
      }).map((x) => x.id);
    const course = babymassage();
    expect(seen(course)).toEqual([theirs.id]);
    expect(seen(course, homeVenue.geo)).toEqual([theirs.id]);
    expect(seen(course, undefined, far)).toEqual([theirs.id]);
    expect(seen(course, far, far)).toEqual([theirs.id]);
    expect(seen(course, homeVenue.geo, far)).toEqual([]);
    expect(seen({ ...course, title: "Babymassage (Kurs 2)" })).toEqual([theirs.id]);
    expect(seen({ ...course, title: "Musikgarten" })).toEqual([]);
    expect(seen({ ...event(), title: course.title })).toEqual([]);
  });

  it("chainsOf: Wer denselben Kurs vor dem Richter hat, ist über alle Ecken in einer Kette", () => {
    const at = (title: string) => ({ ...babymassage(), title, venueId: "ohne-lage" });
    // a–b–c, d–e und erst danach b–e; f und g sind allein
    const asked = new Map([
      ["b", [at("Musikgarten"), at("Babymassage"), at("Turnzwerge")]],
      ["a", [at("Musikgarten")]],
      ["d", [at("Singkreis")]],
      ["e", [at("Singkreis"), at("Turnzwerge")]],
      ["c", [at("Babymassage")]],
      ["f", [at("Matschbande")]],
      ["g", []],
    ]);
    const chains = chainsOf({ asked, venues: [], window: { from: TODAY, to: "2026-12-31", freeDays: {} } });
    expect(new Set(["a", "b", "c", "d", "e"].map((id) => chains.get(id))).size).toBe(1);
    expect(new Set(["a", "f", "g"].map((id) => chains.get(id))).size).toBe(3);
  });

  it("simulateNight mit Nachbar: Seine Angebote stehen getrennt daneben", () => {
    const list = [...catalog, near];
    const theirs = {
      ...babymassage("https://example.org/hebamme/kurse"),
      providerId: near.id,
      venueId: "hebamme-beispiel-raum",
    };
    const raws = {
      [P]: raw({ [A]: unit([event()]) }),
      [near.id]: raw({ "seite:https://example.org/hebamme/kurse": unit([theirs]) }),
    };
    const entry = withCandidate(anbieter(P, list), page(URL_C));
    const r = simulateNight({
      comparison: comparisonRaws(raws, list, TODAY),
      catalog: list,
      entry,
      unitId: C,
      unit: unit([babymassage()]),
      previous: undefined,
      today: TODAY,
      freeDays: {},
      now: NOW,
      neighbors: neighborIds(entry, list),
    });
    expect(r.errors).toEqual([]);
    expect(r.neighbors.map((o) => o.providerId)).toEqual([near.id]);
  });

  it("listPages: Folgelink „weiter“ oder ?page=2 → Liste blättert", () => {
    expect(listPages([{ label: "Weiter »", url: "https://example.org/a?page=2" }])).toBe(true);
    expect(listPages([{ label: "Nächste Seite", url: "https://example.org/a/2" }])).toBe(true);
    expect(listPages([{ label: "Kurse", url: "https://example.org/kurse" }])).toBe(false);
    expect(listPages([{ label: "Weiterlesen", url: "https://example.org/blog/eintrag" }])).toBe(false);
  });

  it("termineHints: Hinweise der Terminseiten, ohne Dubletten und ohne Beilagen", () => {
    const hinted = withPages([
      page(URL_A, { hint: "nur Kurse mit Baby" }),
      page(URL_B, { hint: "nur Kurse mit Baby" }),
      page(URL_C, { use: "verfuegbarkeit", hint: "Plätze" }),
    ]);
    expect(termineHints(hinted)).toEqual(["nur Kurse mit Baby"]);
    expect(termineHints(familientreff)).toEqual([]);
  });
});

describe("careParticipants (Plan 0101)", () => {
  const skipped: Anbieter = {
    ...near,
    id: "pausiert-beispiel",
    skipCrawl: { reason: "Saisonpause", since: "2026-09-01" },
  };
  const covered: Anbieter = { ...near, id: "gedeckt-beispiel", coveredBy: "kalender-beispiel" };
  const list = [familientreff, near, skipped, covered];

  it("nur gelesene Anbieter; einen neuen prüft die Pflege erst nach seinem ersten Nachtlauf", () => {
    const raws = { [P]: raw({ [A]: unit([event()]) }) };
    expect(careParticipants(list, raws)).toEqual({ ids: [P], unread: [near.id] });
  });

  it("eine leere Lesung zählt als gelesen, ein Zustand ohne Einheit und eine gestörte erste Nacht nicht", () => {
    const raws = { [P]: raw({ [A]: unit([]) }), [near.id]: raw({}) };
    expect(careParticipants(list, raws)).toEqual({ ids: [P], unread: [near.id] });
    const { inputHash: _, ...failed } = unit([], { status: "fehler", reason: "HTTP 503" });
    const broken = (klasse?: "dauerhaft") => ({ [P]: raw({ [A]: { ...failed, ...(klasse ? { klasse } : {}) } }) });
    expect(careParticipants([familientreff], broken())).toEqual({ ids: [], unread: [P] });
    expect(careParticipants([familientreff], broken("dauerhaft"))).toEqual({ ids: [P], unread: [] });
  });
});

describe("Reihenfolge und Ruhezeit (E4, E5)", () => {
  it("dauerhaft vor gepflegt, nie gepflegt vorn, bei Gleichstand Angefangenes, dann nach ID", () => {
    const provider = (id: string, over = {}) => ({ id, isUnfinished: false, durable: false, ...over });
    const order = careOrder(
      [
        provider("d"),
        provider("c"),
        provider("b", { durable: true }),
        provider("a"),
        provider("e"),
        provider("f", { isUnfinished: true }),
        provider("g"),
      ],
      [
        { anbieter: "a", datum: "2026-10-01" },
        { anbieter: "b", datum: "2026-10-05" },
        { anbieter: "e", datum: "2026-09-01" },
        { anbieter: "f", datum: "2026-10-01" },
        { anbieter: "g", datum: "2026-09-30" },
      ],
    );
    expect(order).toEqual(["b", "c", "d", "e", "g", "f", "a"]);
  });

  it("drei Läufe mit Budget für je zwei von sechs Anbietern: jeder ist einmal dran", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    let state: Pick<DiscoverState, "seiten" | "gepflegt" | "erkundung"> = { seiten: [], gepflegt: [], erkundung: [] };
    const seen: string[] = [];
    ["2026-10-07", "2026-10-14", "2026-10-21"].forEach((day) => {
      const done = careOrder(
        ids.map((id) => ({ id, isUnfinished: false, durable: false })),
        state.gepflegt,
      ).slice(0, 2);
      seen.push(...done);
      state = nextState(state, { cared: done, unfinished: [], checked: [], seen: new Map(), today: day });
    });
    expect(seen.sort()).toEqual(ids);
  });

  const seite = (over: Partial<Seite> = {}): Seite => ({
    url: URL_C,
    anbieter: P,
    geprueft: "2026-09-01",
    ergebnis: "deckungsgleich",
    stand: "s1",
    ...over,
  });

  it("Ruhezeit hält 8 Wochen, entfällt bei geändertem Stand, in Gruppe 1 und nach fehler", () => {
    expect(inRest(seite(), { stand: "s1", durable: false, today: "2026-10-26" })).toBe(true);
    expect(inRest(seite(), { stand: "s1", durable: false, today: "2026-10-27" })).toBe(false);
    expect(inRest(seite(), { stand: "s2", durable: false, today: "2026-10-01" })).toBe(false);
    expect(inRest(seite(), { stand: "s1", durable: true, today: "2026-10-01" })).toBe(false);
    // `anhaengen` ruht nicht, `unklar` nur 4 Wochen (Plan 0098, P4a)
    expect(inRest(seite({ ergebnis: "anhaengen" }), { stand: "s1", durable: false, today: "2026-09-02" })).toBe(false);
    expect(inRest(seite({ ergebnis: "unklar" }), { stand: "s1", durable: false, today: "2026-09-28" })).toBe(true);
    expect(inRest(seite({ ergebnis: "unklar" }), { stand: "s1", durable: false, today: "2026-09-29" })).toBe(false);
    expect(inRest(seite({ ergebnis: "fehler" }), { stand: "s1", durable: false, today: "2026-09-02" })).toBe(false);
    expect(inRest(undefined, { stand: "s1", durable: false, today: "2026-10-01" })).toBe(false);
  });

  it("was eine frühere Etappe prüfte, ruht trotz neuen Stands, außer es soll wiederkommen (Plan 0104, E10)", () => {
    const now = (over: Partial<Seite>, since = TODAY) =>
      inRest(seite({ geprueft: TODAY, ...over }), { stand: "s2", durable: true, today: TODAY, since });
    expect(now({ ergebnis: "deckungsgleich" })).toBe(true);
    // ein gescheiterter Beweis kommt erst beim nächsten Termin wieder, sonst kostete er in jeder Etappe Modellaufrufe
    expect(now({ ergebnis: "fehler" })).toBe(true);
    expect(now({ ergebnis: "anhaengen" })).toBe(false);
    // vor der ersten Etappe geprüft: wie sonst
    expect(now({ geprueft: "2026-10-05" })).toBe(false);
  });

  it("nextState: geprüfte Seiten ersetzen alte; abgelaufene, nicht mehr gesehene eines gepflegten Anbieters entfallen", () => {
    const old = [
      seite({ url: "https://example.org/familientreff/alt", geprueft: "2026-07-01" }),
      seite({ url: "https://example.org/familientreff/gesehen", geprueft: "2026-07-01" }),
      seite({ url: "https://example.org/familientreff/ruhe", geprueft: "2026-10-01" }),
      seite({ url: "https://example.org/andere", anbieter: "musikschule-beispiel", geprueft: "2026-07-01" }),
      seite({ url: URL_C, geprueft: "2026-07-01" }),
    ];
    const checked = [seite({ url: URL_C, geprueft: TODAY, ergebnis: "ohne-ertrag" })];
    const next = nextState(
      { seiten: old, gepflegt: [{ anbieter: P, datum: "2026-07-01" }], erkundung: [] },
      {
        cared: [P],
        unfinished: [],
        checked,
        seen: new Map([[P, new Set(["https://example.org/familientreff/gesehen"])]]),
        today: TODAY,
      },
    );
    expect(next.seiten.map((s) => s.url).sort()).toEqual([
      "https://example.org/andere",
      "https://example.org/familientreff/gesehen",
      URL_C,
      "https://example.org/familientreff/ruhe",
    ]);
    expect(next.seiten.find((s) => s.url === URL_C)?.ergebnis).toBe("ohne-ertrag");
    expect(next.gepflegt).toEqual([{ anbieter: P, datum: TODAY }]);
  });

  it("abgelehnte URL nie wieder: über die Dateien aller Regionen, kanonisch verglichen", () => {
    const rejected = rejectedUrls([
      { abgelehnt: [{ url: `${URL_C}?utm_source=x`, anbieter: P, grund: "fremd", datum: "2026-10-01" }] },
      { abgelehnt: [{ host: "example.com", grund: "Vermittler", datum: "2026-10-01" }] },
    ]);
    expect(rejected(`${URL_C}/`)).toBe(true);
    expect(rejected(URL_B)).toBe(false);
  });
});

describe("pflegeReport (E5)", () => {
  it("nennt je Anbieter Abrufe, Kandidaten und Ergebnis, Hinweise, Summen und die Liste „würde anhängen“", () => {
    const md = pflegeReport({
      date: TODAY,
      modus: "trocken",
      modell: "haiku/high",
      dauerMin: 3,
      abort: undefined,
      kosten: "2 Aufrufe, 0,10 $",
      rows: [
        {
          id: P,
          fetches: 7,
          startAbrufe: 14,
          gesperrt: [],
          ersatzFuer: [URL_B],
          kandidaten: [
            {
              url: URL_C,
              kind: "html",
              browser: false,
              future: 5,
              ergebnis: "anhaengen",
              neu: [{ title: "Babymassage @team\nam Freitag", first: "2026-10-09T15:00:00+02:00" }],
              hinweise: ["Liste blättert"],
            },
            { url: URL_A, kind: "html", browser: false, future: 3, ergebnis: "ruhe", neu: [], hinweise: [] },
          ],
        },
        {
          id: "musikschule-beispiel",
          fetches: 3,
          startAbrufe: 1,
          gesperrt: ["https://example.org/x"],
          offen: 12,
          mitEntschieden: [{ url: "https://example.org/b/kurs/x/271-2518", grund: "nachtlauf" }],
          beendet: ["langsam.example.org: HTTP 429"],
          kandidaten: [],
        },
      ],
    });
    expect(md).toContain("# Pflege 2026-10-06 (trocken)");
    expect(md).toContain(`${P}: 7 Abrufe (+ 14 Startseiten), 2 Kandidaten`);
    expect(md).toContain("2 Anbieter, 10 Abrufe (+ 15 Startseiten), 3 Min.");
    expect(md).toContain("Ersatz für https://example.org/familientreff/kurse");
    expect(md).toContain("Liste blättert");
    expect(md).toMatch(/## Würde anhängen \(1\)/);
    // fremder Text einzeilig und ohne Erwähnung
    expect(md).toContain("Babymassage (at)team am Freitag");
    expect(md).toContain("robots.txt gesperrt: https://example.org/x");
    expect(md).toContain("- keine weiteren Anfragen an langsam.example.org: HTTP 429");
    expect(md).toContain("- noch 12 Adressen offen");
    expect(md).toContain("- 1 weitere Adressen zeigen nur, was schon geprüft ist oder der Nachtlauf schon liest");
  });
});

describe("pflegeReport live (S2)", () => {
  it("Überschrift „Angehängt“, Hinweise zum Lauf", () => {
    const md = pflegeReport({
      date: TODAY,
      modus: "live",
      modell: "haiku/high",
      dauerMin: 1,
      abort: undefined,
      kosten: "–",
      hinweise: ["2 Websites noch nicht zu Ende erkundet"],
      rows: [{ id: P, fetches: 1, startAbrufe: 1, gesperrt: [], kandidaten: [] }],
    });
    expect(md).toContain("# Pflege 2026-10-06 (live)");
    expect(md).toContain("## Angehängt (0)");
    expect(md).toContain("- 2 Websites noch nicht zu Ende erkundet");
  });
});

describe("Angefangene Erkundung (Plan 0102, E3)", () => {
  const leftOver = (over: Partial<Parameters<typeof explorationAfter>[0]> = {}) =>
    explorationAfter({
      before: undefined,
      anbieter: P,
      crawl: { open: [{ url: URL_B, score: 3 }], visited: ["https://example.org/a"] },
      overviews: ["https://example.org/kurse"],
      unproven: [URL_C],
      failed: [],
      today: TODAY,
      ...over,
    });

  it("merkt sich Kandidaten ohne Beweis vor dem übrigen Offenen und fügt Besuchtes dem Früheren hinzu", () => {
    const first = leftOver();
    expect(first).toMatchObject({
      anbieter: P,
      seit: TODAY,
      offen: [
        { url: URL_C, score: 99 },
        { url: "https://example.org/kurse", score: 97 },
        { url: URL_B, score: 3 },
      ],
    });
    const second = leftOver({
      before: first,
      crawl: {
        open: [{ url: URL_B, score: 3 }],
        visited: ["https://example.org/a", "https://example.org/b"],
      },
      overviews: [],
      unproven: [],
      failed: [URL_A],
      today: "2026-10-13",
    });
    expect(second?.seit).toBe(TODAY);
    // die Übersicht holt jeder Termin wieder, ein neuer Kurs stünde dort
    expect(second?.offen.map((x) => x.url)).toEqual([URL_A, "https://example.org/kurse", URL_B]);
    expect(second?.besucht).toHaveLength(16);
    if (!second) throw new Error("fehlt");
    const { isVisited, open } = resumeOf(second);
    expect(open).toEqual(second.offen);
    expect(["a", "b", "c"].map((x) => isVisited(`https://example.org/${x}`))).toEqual([true, true, false]);
  });

  it("kam der Lauf überall hin, beginnt der nächste von vorn, auch wenn ein Beweis scheiterte", () => {
    expect(leftOver({ crawl: { open: [], visited: [] }, unproven: [], failed: [URL_C] })).toBeUndefined();
  });

  it("ist die Website zu Ende gelesen und fehlen nur Beweise, kommen sie zuerst; neu liest sie erst die nächste Woche", () => {
    const e = leftOver({
      before: leftOver(),
      crawl: { open: [], visited: ["https://example.org/a"] },
      today: "2026-10-13",
    });
    // die acht Wochen zählen weiter, sonst liefe ein Kandidat, der nie mehr kommt, nicht ab
    expect(e).toMatchObject({ anbieter: P, seit: TODAY, offen: [{ url: URL_C, score: 99 }] });
    if (!e) throw new Error("fehlt");
    const state = { erkundung: [e] };
    const isRead = (isAgain: boolean) => {
      const open = openExploration(state, P, { today: "2026-10-20", isAgain, starts: [] });
      if (!open) throw new Error("fehlt");
      expect(open.offen).toEqual(e.offen);
      return resumeOf(open).isVisited("https://example.org/a");
    };
    // eine Stunde später nicht noch einmal (Plan 0104, E10)
    expect([isRead(true), isRead(false)]).toEqual([true, false]);
  });

  it("wartende Kandidaten, die sich nur in der Sortierung unterscheiden, sind einer (Plan 0102, Nachtrag)", () => {
    const offen = ["kurse", "kurse?orderby=ort", "musik?orderby=nr&orderbyasc=1"].map((x) => ({
      url: `https://example.org/${x}`,
      score: 99,
    }));
    expect(waitingOf({ anbieter: P, seit: TODAY, offen, besucht: "" })).toEqual([
      "https://example.org/kurse",
      "https://example.org/musik",
    ]);
  });

  it("Übersichten, die sich nur in der Sortierung unterscheiden, sind eine, und jeder Termin holt sie wieder", () => {
    const url = (x: string) => `https://example.org/${x}`;
    const offen = [
      { url: url("kurse?orderby=ort"), score: 97 },
      { url: url("kurse?orderby=nr&orderbyasc=1"), score: 97 },
      { url: url("neu?orderby=ort"), score: 20 },
    ];
    const state = { erkundung: [{ anbieter: P, seit: TODAY, offen, besucht: "" }] };
    const open = openExploration(state, P, { today: TODAY, isAgain: false, starts: [] });
    expect(open?.offen).toEqual([
      { url: url("kurse"), score: 98 },
      { url: url("neu"), score: 20 },
    ]);
  });

  it("je Reihe der nächste Termin zuerst, dann der letzte, vergangene am Ende, alles andere an seinem Platz (Nachtrag 6)", () => {
    const urls = [
      "treff-2026-09-04",
      "kurs/271-2518",
      "treff-2026-11-13",
      "treff-2026-11-20",
      "tanz-2026-12-04",
      "treff-2026-10-02",
      "liste",
      "treff-2026-11-06",
      "tanz-2026-11-27",
    ].map((path) => `https://example.org/${path}`);
    const sorted = nextDateFirst(urls, (url) => sharedOffer(url, TODAY));
    expect(sorted.map((url) => url.replace("https://example.org/", ""))).toEqual([
      "kurs/271-2518",
      "treff-2026-11-06",
      "treff-2026-11-20",
      "tanz-2026-11-27",
      "liste",
      "treff-2026-11-13",
      "tanz-2026-12-04",
      "treff-2026-10-02",
      "treff-2026-09-04",
    ]);
  });

  it("welche Seite über die übrigen zum selben Angebot entscheidet (Nachtrag 6)", () => {
    for (const kind of ["kurs", "reihe", "vorbei"] as const) {
      const by = (...results: PflegeErgebnis[]) =>
        decidingPage(
          kind,
          results.map((ergebnis, i) => ({ ergebnis, i })),
        )?.i;
      expect(by("deckungsgleich")).toBe(0);
      expect(by("ohne-ertrag")).toBeUndefined();
      expect(by("fehler", "fehler", "ohne-ertrag")).toBeUndefined();
      expect(by("unklar", "fehler", "ohne-ertrag")).toBe(2);
      // nicht die zuletzt geprüfte, sondern die mit dem bekannten Angebot
      expect(by("deckungsgleich", "fehler")).toBe(0);
      expect(by("deckungsgleich", "ohne-ertrag")).toBe(0);
      // ein neuer Termin sagt noch nichts über die übrigen Tage
      expect(by("anhaengen")).toBe(kind === "kurs" ? 0 : undefined);
      expect(by("budget")).toBe(kind === "kurs" ? 0 : undefined);
    }
  });

  describe("welche Kurse der Nachtlauf liest, und zu welchen die App ein Angebot zeigt (Nachtrag 6)", () => {
    const list = "https://example.org/liste";
    const at = (nr: string) => `https://example.org/a/kurs/x/${nr}`;
    const page = (url: string, over: object = {}) => ({ url, kind: "html" as const, use: "termine" as const, ...over });
    const read = (...nrs: string[]) => ({
      read: { whole: "", excerpt: "", lines: "", at: [], details: Object.fromEntries(nrs.map((nr) => [at(nr), "a"])) },
    });
    const ofCourse = (nr: string, over: Partial<RawEvent> = {}) => event({ url: at(nr), sourceUrl: list, ...over });
    const coursesOf = (programme: Anbieter["programme"], units: Record<string, UnitState>, broken: string[] = []) =>
      Object.fromEntries([...readCourses({ programme }, { units }, broken)].map(([k, v]) => [k.split(" ")[1], v]));

    it("von Liste, Kursseite und eigener Programmseite; eine dauerhaft gescheiterte und eine Info-Seite zählen nicht", () => {
      const units = {
        [`seite:${list}`]: unit([ofCourse("271-1001")], read("271-1001", "271-1002")),
        [`seite:${at("271-1003")}`]: unit([event({ sourceUrl: at("271-1003") })]),
      };
      const own = [page(list), page(at("271-1003")), page(at("271-1004")), page(at("271-1005"), { use: "info" })];
      expect(coursesOf(own, units)).toEqual({
        "271-1001": true,
        "271-1002": false,
        "271-1003": true,
        "271-1004": false,
      });
      expect(coursesOf(own, units, [`seite:${list}`])).toEqual({ "271-1003": true, "271-1004": false });
    });

    it("was der Aufnahme-Richter zurückhielt, zeigt die App nicht", () => {
      const kinds = ["neu", "vorhanden", "unklar", "falsch", "unpassend", "widerspruch"] as const;
      const nrs = kinds.map((_, i) => `271-100${i}`);
      const events = kinds.map((kind, i) => ofCourse(nrs[i] ?? "", { verdict: { kind, on: TODAY } }));
      const units = { [`seite:${list}`]: unit(events, read(...nrs)) };
      const shown = Object.entries(coursesOf([page(list, { auto: TODAY })], units)).filter(([, isShown]) => isShown);
      expect(shown.map(([nr]) => nr)).toEqual(["271-1000"]);
    });

    it("ein vermisstes Angebot steht weiter in der App; ein Kurs, den die Liste nur verlinkt, ist nicht gelesen", () => {
      const kept = [{ event: ofCourse("271-1001"), since: NOW, last: TODAY, nights: 1, unclear: 0 }];
      const units = { [`seite:${list}`]: unit([ofCourse("271-1002")], { ...read("271-1001"), kept }) };
      expect(coursesOf([page(list)], units)).toEqual({ "271-1001": true });
    });
  });

  it("ein anderer Wochentag ist eine andere Gruppe (Nachtrag 6)", () => {
    const key = (day: string) => sharedOffer(`https://example.org/krabbelgruppe-${day}`, TODAY)?.key;
    expect(key("2026-11-05")).toBe(key("2026-11-12"));
    expect(key("2026-11-05")).not.toBe(key("2026-11-10"));
  });

  it("eine Ruhe oder Ablehnung unter der sortierten Adresse gilt für die Liste", () => {
    const sorted = "https://example.org/kurse?kat=40&sort_field=ort&sort_order=asc";
    expect(seiteKey(sorted)).toBe(seiteKey("https://example.org/kurse?kat=40"));
    const grund = { grund: "Dublette", datum: TODAY };
    expect(rejectedUrls([{ abgelehnt: [{ url: sorted, ...grund }] }])("https://example.org/kurse?kat=40")).toBe(true);
    const course = rejectedUrls([{ abgelehnt: [{ url: "https://example.org/baby/kurs/x/271-P1250", ...grund }] }]);
    expect(course("https://example.org/suche/kurs/x/271-P1250")).toBe(true);
    expect(course("https://example.org/suche/kurs/x/271-P1251")).toBe(false);
  });

  it("gelesene Übersichten holt erst der nächste Termin wieder, ungelesene schon die nächste Etappe (Plan 0104, E10)", () => {
    const [read, unread] = ["https://example.org/kurse", "https://example.org/termine"];
    const visited = [normalizeUrl(read) ?? ""];
    const before = {
      anbieter: P,
      seit: TODAY,
      offen: [read, unread].map((url) => ({ url, score: 98 })),
      besucht: "",
    };
    const e = leftOver({ before, crawl: { open: [{ url: unread, score: 98 }], visited }, overviews: [] });
    if (!e) throw new Error("fehlt");
    const open = (isAgain: boolean) => {
      const x = openExploration({ erkundung: [e] }, P, { today: "2026-10-13", isAgain, starts: [] });
      if (!x) throw new Error("fehlt");
      expect(waitingOf(x)).toEqual([URL_C]);
      return unreadOf(x).offen.map((y) => y.url);
    };
    expect([open(true), open(false)]).toEqual([[unread], [unread, read]]);
    // gelesene Übersichten und Kandidaten halten eine Etappe nicht für erfolglos, aus der weniger Ungelesenes blieb
    expect(e.offen).toHaveLength(before.offen.length + 1);
    expect([hasLessUnread(before, e), hasLessUnread(e, e), hasLessUnread(e, undefined)]).toEqual([true, false, true]);
    // auch die Etappe danach weiß noch, welche schon gelesen ist
    const later = leftOver({ before: e, crawl: { open: [{ url: URL_B, score: 3 }], visited: [] }, overviews: [] });
    expect(later?.offen.map((x) => [x.url, x.score])).toEqual([
      [URL_C, 99],
      [unread, 98],
      [read, 97],
      [URL_B, 3],
    ]);
  });

  it("sind außer Beweisen nur Startseiten und Übersichten offen, liest der nächste Termin die Website neu", () => {
    const at = (url: string, score: number) => {
      const offen = [
        { url: URL_C, score: 99 },
        { url: "https://example.org/kurse", score: 97 },
        { url, score },
      ];
      const erkundung = [{ anbieter: P, seit: TODAY, offen, besucht: "0123abcd" }];
      return openExploration({ erkundung }, P, { today: "2026-10-13", isAgain: false, starts: [URL_A] })?.besucht;
    };
    expect([at(URL_A, 0), at(URL_A, -1), at(URL_B, -1)]).toEqual(["", "", "0123abcd"]);
  });

  it("gilt acht Wochen; ein gepflegter Anbieter ohne neuen Eintrag verliert ihn", () => {
    const e = leftOver();
    if (!e) throw new Error("fehlt");
    const state = { seiten: [], gepflegt: [], erkundung: [e] };
    const at = (id: string, today: string) => openExploration(state, id, { today, isAgain: true, starts: [] });
    expect(at(P, "2026-11-30")).toEqual(e);
    expect(at(P, "2026-12-01")).toBeUndefined();
    expect(at("andere", TODAY)).toBeUndefined();
    const next = (cared: string[], today: string) =>
      nextState(state, { cared, unfinished: [], checked: [], seen: new Map(), today }).erkundung;
    expect([next([], TODAY), next([], "2026-12-01"), next([P], TODAY)]).toEqual([[e], [], []]);
    // nicht dran, weil der Host schon beendet war: ein Eintrag, der neue
    const renewed = { ...e, offen: [{ url: URL_C, score: 99 }] };
    const run = { cared: [], unfinished: [renewed], checked: [], seen: new Map(), today: TODAY };
    expect(nextState(state, run).erkundung).toEqual([renewed]);
  });
});

describe("pflegeAmpel (Plan 0098, P5)", () => {
  const ampel = (abort: string | undefined, datum = "2026-09-15", weiter = false) =>
    pflegeAmpel({ abort, participants: ["a", "neu"], gepflegt: [{ anbieter: "a", datum }], today: TODAY, weiter });

  it("zu wenig Zeit oder Kontingent ist in Ordnung, solange jeder in den letzten 21 Tagen dran war", () => {
    for (const abort of ["zeit", "limit"]) {
      expect(ampel(abort)).toBe("gruen");
      expect(ampel(abort, "2026-09-14")).toBe("rot");
    }
    const other = { abort: "zeit", participants: ["b"], gepflegt: [{ anbieter: "a", datum: "2026-01-01" }] };
    expect(pflegeAmpel({ ...other, today: TODAY, weiter: false })).toBe("gruen");
  });
  it("auch ein Lauf bis zum Ende ist rot, wenn ein Anbieter über 21 Tage nicht dran war", () => {
    expect(ampel(undefined)).toBe("gruen");
    expect(ampel(undefined, "2026-09-14")).toBe("rot");
  });
  it("jedes andere vorzeitige Ende ist rot", () => {
    for (const abort of ["abgebrochen", "auth"]) expect(ampel(abort)).toBe("rot");
  });
  it("folgt noch eine Etappe, urteilt erst die letzte (Plan 0104, E10)", () => {
    expect(ampel("zeit", "2026-09-14", true)).toBe("gruen");
    expect(ampel("auth", "2026-09-14", true)).toBe("rot");
  });
});

describe("hasNextStage (Plan 0104, E10)", () => {
  const next = (over: Partial<Parameters<typeof hasNextStage>[0]> = {}) =>
    hasNextStage({ abort: undefined, isShort: true, isAhead: true, since: TODAY, today: TODAY, ...over });

  it("ja, wenn nur die Zeit fehlte und der Lauf vorankam", () => {
    expect(next()).toBe(true);
    expect(next({ abort: "zeit" })).toBe(true);
    expect(next({ isShort: false })).toBe(false);
    expect(next({ isAhead: false })).toBe(false);
  });
  it("nein bei jedem anderen Ende", () => {
    for (const abort of ["limit", "auth", "abgebrochen"]) expect(next({ abort })).toBe(false);
  });
  it("nach sieben Tagen macht der nächste Termin weiter", () => {
    expect([next({ today: "2026-10-12" }), next({ today: "2026-10-13" })]).toEqual([true, false]);
  });
});

describe("Commit-Text und Issue „Pflege“ (E3, E5, G4)", () => {
  const message = programmeCommitMessage({
    id: P,
    pages: [
      {
        page: page(URL_C, { render: "browser" }),
        neu: [{ title: "Babymassage @team\nam Freitag", first: "2026-10-09T15:00:00+02:00" }],
        urteile: [
          { title: "Babymassage @team\nam Freitag", kind: "neu", reason: "steht\nda" },
          { title: "Yoga", kind: "unpassend" },
        ],
        hinweise: ["Liste blättert"],
      },
      { page: page(`${URL_C}.ics`, { kind: "ical" }), neu: [], hinweise: [] },
    ],
    ersatz: [{ url: URL_B, hint: "nur Kurse am Vormittag" }, { url: URL_A }],
  });

  it("Betreff mit Anbieter und Zahl, je Seite URL, Art, neue Angebote, Hinweise; Ersatz mit hint", () => {
    expect(message.split("\n")).toEqual([
      `data: Programmseite für ${P} (2)`,
      "",
      `Seite: ${URL_C} (html, Browser)`,
      "Neu: „Babymassage (at)team am Freitag“ ab 09.10.2026",
      "Urteil: neu: „Babymassage (at)team am Freitag“ – steht da",
      "Urteil: unpassend: „Yoga“",
      "Hinweis: Liste blättert",
      `Seite: ${URL_C}.ics (ical)`,
      `Ersatz für: ${URL_B} (hint: nur Kurse am Vormittag)`,
      `Ersatz für: ${URL_A}`,
      "",
      "Plan 0049, E3 (pnpm pipeline pflege)",
    ]);
  });

  it("Issue aus den Commits: nur Pflege-Commits, Links, Weg zurück; ohne Anhang kein Issue", () => {
    const issue = pflegeIssue(
      [
        { sha: "abc", message },
        { sha: "def", message: pflegeStateMessage(TODAY, 2) },
        { sha: "fff", message: "data: neuer Anbieter x (nuernberg)\n\nName: X" },
      ],
      { repoUrl: "https://github.com/o/r", date: TODAY },
    );
    expect(issue?.title).toBe("Pflege 2026-10-06: 2 Seiten angehängt");
    expect(issue?.body).toContain(`- [${P}](https://github.com/o/r/commit/abc): ${URL_C} (html, Browser)`);
    expect(issue?.body).toContain("  - Neu: „Babymassage (at)team am Freitag“ ab 09.10.2026");
    expect(issue?.body).toContain("  - Urteil: unpassend: „Yoga“");
    expect(issue?.body).toContain(`  - Ersatz für: ${URL_B} (hint: nur Kurse am Vormittag)`);
    expect(issue?.body).toContain(`- [${P}](https://github.com/o/r/commit/abc): ${URL_C}.ics (ical)`);
    expect(issue?.body).not.toMatch(/von Hand/);
    expect(issue?.body).toMatch(/git revert.*abgelehnt.*"anbieter".*nightly --build-only/s);
    expect(issue?.body).not.toContain("neuer Anbieter");
    expect(
      pflegeIssue([{ sha: "def", message: "data: Pflege 2026-10-06 (0 Seiten angehängt)" }], {
        repoUrl: "r",
        date: TODAY,
      }),
    ).toBeUndefined();
    const one = programmeCommitMessage({ id: P, pages: [{ page: page(URL_C), neu: [], hinweise: [] }], ersatz: [] });
    expect(pflegeIssue([{ sha: "a", message: one }], { repoUrl: "r", date: TODAY })?.title).toBe(
      "Pflege 2026-10-06: 1 Seite angehängt",
    );
  });

  it("200 Seiten passen in ein Issue: Was nicht mehr hineingeht, zählt es", () => {
    const urteile = Array.from({ length: 5 }, () => ({
      title: "Krabbelgruppe",
      kind: "neu" as const,
      reason: "x".repeat(150),
    }));
    const pages = Array.from({ length: 200 }, (_, i) => ({
      page: page(`${URL_C}/${i}`),
      neu: [],
      hinweise: [],
      urteile,
    }));
    const long = programmeCommitMessage({ id: P, pages, ersatz: [] });
    const issue = pflegeIssue([{ sha: "abc", message: long }], { repoUrl: "https://github.com/o/r", date: TODAY });
    expect(issue?.title).toContain("200 Seiten");
    expect(issue?.body.length).toBeLessThan(65_536);
    const listed = issue?.body.match(/^- \[/gm)?.length ?? 0;
    expect(issue?.body).toContain(`- und ${200 - listed} weitere, siehe Commits`);
  });

  it("Webtext im Issue: Zeilenumbruch und @ auch dann entschärft, wenn der Commit-Text sie trüge", () => {
    const forged = `data: Programmseite für ${P} (1)\n\nSeite: ${URL_C} (html)\nNeu: „x @boss“ ab 09.10.2026`;
    const body = pflegeIssue([{ sha: "a", message: forged }], { repoUrl: "r", date: TODAY })?.body ?? "";
    expect(body).toContain("„x (at)boss“");
    expect(body).not.toContain("@");
  });
});

describe("markVerworfen (katalog-budget, E3)", () => {
  it("setzt die verworfenen Seiten des Anbieters auf budget oder fehler, andere bleiben", () => {
    const seite = (url: string, anbieter = P): Seite => ({
      url,
      anbieter,
      geprueft: TODAY,
      ergebnis: "anhaengen",
      stand: "s",
    });
    const erkundung = [{ anbieter: P, seit: TODAY, offen: [{ url: URL_B, score: 1 }], besucht: "" }];
    const state = { seiten: [seite(URL_C), seite(URL_B), seite(URL_C, "musikschule-beispiel")], erkundung };
    const again = markVerworfen(state, { seiten: [{ anbieter: P, url: URL_C }], ergebnis: "fehler", grund: "Build" });
    expect(again.erkundung[0]?.offen.map((x) => x.url)).toEqual([URL_C, URL_B]);
    const out = markVerworfen(state, {
      seiten: [{ anbieter: P, url: `${URL_C}?utm_source=x` }],
      ergebnis: "budget",
      grund: "Budget: Daten (site.json) über 250 kB",
    });
    expect(out.erkundung).toEqual(erkundung);
    expect(out.seiten.map((x) => [x.url, x.anbieter, x.ergebnis, x.grund])).toEqual([
      [URL_C, P, "budget", "Budget: Daten (site.json) über 250 kB"],
      [URL_B, P, "anhaengen", undefined],
      [URL_C, "musikschule-beispiel", "anhaengen", undefined],
    ]);
  });
});
