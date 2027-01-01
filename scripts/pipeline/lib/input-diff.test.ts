import { describe, expect, it } from "vitest";
import type { Candidate } from "./candidate.ts";
import { type DetailPages, loadDetails } from "./details.ts";
import { type FetchedProvider, type FetchedUnit, type PageOutcome, UnitTexts } from "./fetch.ts";
import { diffInputs, InputFile, inputFile, renderInputDiff } from "./input-diff.ts";
import type { FactFetch } from "./page-search.ts";
import type { UnitState } from "./raw.ts";
import { KANDIDATEN } from "./units.ts";

const LIST = "https://example.org/kurse";
const SEITE = `seite:${LIST}`;
const text = (...rows: string[]) => [`## Seite 1: ${LIST} (html)`, "## TEXT", ...rows].join("\n");
const ROWS = ["Babymassage", "Dienstag, 12.01.2027, 10:00 Uhr", "PEKiP", "Mittwoch, 13.01.2027, 9:30 Uhr"];

const seite = (over: Partial<FetchedUnit> = {}): FetchedUnit => ({
  id: SEITE,
  status: "ok",
  pages: [{ url: LIST, text: ROWS.join("\n") }],
  candidates: [],
  text: text(...ROWS),
  ...over,
});
const none: FetchedUnit = { id: KANDIDATEN, status: "leer", pages: [], candidates: [], text: "" };
const candidate = (title: string, over: Partial<Candidate> = {}): Candidate => ({
  source: "evtermine",
  sourceId: title,
  title,
  description: "",
  detailUrl: `https://example.org/${title}`,
  cancelled: false,
  soldOut: false,
  waitlist: false,
  weekly: false,
  occurrences: [{ start: "2027-01-12T10:00:00+01:00" }],
  ...over,
});
const kandidaten = (...candidates: Candidate[]): FetchedUnit => ({
  ...none,
  status: "ok",
  candidates,
  text: [`## Kandidaten (${candidates.length})`, ...candidates.map((c) => c.title)].join("\n"),
});

type Side = Partial<Pick<FetchedProvider, "adapterIssues" | "beilagen" | "via" | "ownAdapter">> & {
  units?: FetchedUnit[];
  details?: DetailPages;
  /** Quellen der Einheit `kandidaten` im Vorzustand; ohne gab es sie dort nicht */
  sources?: UnitState["sources"];
  /** gemerkte Seiten des Schritts „Lücken“; eine Zahl ist ein Fehlerstatus */
  facts?: Record<string, string | number>;
};
const fact = (url: string, page: string | number): { page: { url: string }; result: FactFetch } => ({
  page: { url },
  result:
    typeof page === "string"
      ? { ok: true, url, kind: "html", text: page, links: [] }
      : { ok: false, url, reason: `HTTP ${page}`, klasse: "voruebergehend" },
});
/** Abruf eines Anbieters, wie `fetch --details` ihn schreibt und `abruf-vergleich` ihn liest */
const side = ({ units = [seite(), none], details, sources, facts = {}, ...over }: Side = {}): InputFile =>
  InputFile.parse(
    JSON.parse(
      JSON.stringify(
        inputFile({
          inputs: { verein: { units, via: "seiten", adapterIssues: {}, beilagen: {}, ...over } },
          details: details ? { verein: { [SEITE]: details } } : {},
          raws: sources
            ? { verein: { units: { [KANDIDATEN]: { events: [], status: "ok", checkedAt: "2027-01-03", sources } } } }
            : {},
          facts: new Map([["verein", Object.entries(facts).map(([url, page]) => fact(url, page))]]),
        }),
      ),
    ),
  );
const kindOf = (old: InputFile, now: InputFile) => diffInputs(old, now).units.map((u) => u.kind);
const notesOf = (old: InputFile, now: InputFile) =>
  diffInputs(old, now).units.flatMap((u) => u.findings.map((f) => `${f.kind}: ${f.note}`));
const withText = (...rows: string[]) => side({ units: [seite({ text: text(...rows) }), none] });

const D1 = "https://example.org/kurse/1";
const D2 = "https://example.org/kurse/2";
/** Kursseiten, geholt wie im Lauf; eine Zahl ist ein Fehlerstatus */
async function details(pages: Record<string, string | number>): Promise<DetailPages> {
  const fetchOne = async (url: string): Promise<PageOutcome> => {
    const page = pages[url];
    return typeof page === "string"
      ? { url, art: "html", ok: true, text: page, ms: 1 }
      : {
          url,
          art: "html",
          ok: false,
          reason: `HTTP ${page}`,
          ms: 1,
          klasse: page === 404 ? "dauerhaft" : "voruebergehend",
        };
  };
  const loaded = await loadDetails(seite(), Object.keys(pages), fetchOne, () => true);
  if (!loaded) throw new Error("nicht geladen");
  return loaded;
}

describe("diffInputs (Plan 0104, E11)", () => {
  it("gleich: derselbe Abruf zweimal; die leere Einheit der Kandidaten zählt nicht mit", async () => {
    const same = { details: await details({ [D1]: "10 Termine, 90 €", [D2]: 404 }) };
    const d = diffInputs(side(same), side(same));
    expect(d).toEqual({
      counts: { gleich: 1, mehr: 0, anders: 0, fehlt: 0 },
      units: [],
      only: [],
      reread: [],
      dropped: [],
      calendars: [],
    });
    expect(renderInputDiff(d)).toContain("Alle 1 Einheiten sind gleich.");
  });

  it("mehr: alle alten Zeilen stehen noch da, vorn, hinten oder dazwischen kamen neue dazu", () => {
    const more = withText("Neu", ROWS[0] ?? "", "Mit Anmeldung", ...ROWS.slice(1), "Zum Schluss");
    const d = diffInputs(side(), more);
    expect(d.units).toEqual([
      {
        provider: "verein",
        unit: SEITE,
        kind: "mehr",
        findings: [{ kind: "mehr", note: "Seite: 3 Zeilen mehr", line: "Neu" }],
      },
    ]);
    expect([d.only, d.reread]).toEqual([["verein"], []]);
    // umgekehrt fehlen Zeilen
    expect(kindOf(more, side())).toEqual(["anders"]);
  });

  it.each([
    ["eine Zeile fehlt", ROWS.slice(1)],
    ["eine lautet anders", ROWS.with(1, "Dienstag, 12.01.2027, 11:00 Uhr")],
    ["zwei sind vertauscht", [ROWS[2], ROWS[1], ROWS[0], ROWS[3]]],
    ["eine von zwei gleichen fehlt, eine neue kam dazu", [...ROWS.slice(0, 3), "Neu"]],
  ])("anders: %s", (_, rows) => {
    const d = diffInputs(withText(...ROWS, ROWS[3] ?? ""), withText(...rows.map(String), ROWS[3] ?? ""));
    expect(d.units.map((u) => u.kind)).toEqual(["anders"]);
    expect([d.only, d.reread]).toEqual([["verein"], ["verein"]]);
  });

  it("anders, auch wenn der Nachtlauf es für unverändert hielte, und wenn nur er es anders sieht", () => {
    const at = (time: string) => withText(...ROWS, `Jetzt ist es ${time}`);
    expect(notesOf(at("10:00:03"), at("10:00:07"))).toEqual([
      "anders: Seite: nur Flüchtiges, etwa eine Sitzungsnummer",
    ]);
    const old = side();
    const unit = old["verein"]?.[SEITE];
    if (!unit) throw new Error("Einheit fehlt");
    const rekeyed = { verein: { [SEITE]: { ...unit, keys: unit.keys.toUpperCase() } } };
    expect(notesOf(old, rekeyed)).toContain("anders: Seite: gleicher Text, andere Prüfsummen");
  });

  it("fehlt: nur in einer Fassung vorhanden, als Einheit oder als Anbieter", () => {
    const other = side({ units: [seite({ id: "seite:https://example.org/neu" }), none] });
    expect(notesOf(side(), other)).toEqual(["fehlt: nur alte Fassung", "fehlt: nur neue Fassung"]);
    const gone = diffInputs(side(), {});
    expect(gone).toMatchObject({ counts: { fehlt: 2 }, only: [], reread: [], dropped: ["verein"] });
    expect(renderInputDiff(gone)).toContain("nicht im Schattenlauf: `verein`");
    expect(diffInputs({}, side())).toMatchObject({ only: ["verein"], dropped: [] });
  });

  it("fehlt: eine gestörte Seite ist nie gleich, auch wenn beide Fassungen denselben Fehler sehen", () => {
    const broken = side({ units: [seite({ status: "fehler", reason: "HTTP 503", text: "", pages: [] }), none] });
    expect(notesOf(side(), broken)).toEqual(["fehlt: neue Fassung gestört: HTTP 503"]);
    expect(notesOf(broken, side())).toEqual(["fehlt: alte Fassung gestört: HTTP 503"]);
    expect(notesOf(broken, broken)).toEqual(["fehlt: in beiden Fassungen gestört: HTTP 503"]);
    expect(diffInputs(broken, broken)).toMatchObject({ only: ["verein"], reread: [] });
    // auch mit verschiedenen Gründen ein Befund, damit die Eichung ihn erkennt
    const late = side({
      units: [seite({ status: "fehler", reason: "Zeitüberschreitung", text: "", pages: [] }), none],
    });
    expect(notesOf(late, broken)).toEqual([
      "fehlt: in beiden Fassungen gestört: alte Zeitüberschreitung, neue HTTP 503",
    ]);
  });

  it("fehlt: auch eine gestörte Beilage, Liste oder Kursseite und ein gestörter Sammelkalender", async () => {
    const down = { ok: false, reason: "HTTP 503", klasse: "voruebergehend" } as const;
    const cases: Array<[Side, string]> = [
      [
        { beilagen: { "seite:https://example.org/plaetze": down } },
        "Beilage seite:https://example.org/plaetze: HTTP 503",
      ],
      [
        { units: [seite({ ended: { pages: 2, end: "gestoert", reason: "Seite 3: HTTP 500" } }), none] },
        "Liste nach 2 Seiten: Seite 3: HTTP 500",
      ],
      [{ details: await details({ [D1]: 503 }) }, `Kursseite ${D1}`],
      [{ adapterIssues: { evtermine: "Teilausfall" }, via: "kandidaten" }, "Sammelkalender evtermine: Teilausfall"],
    ];
    for (const [one, what] of cases)
      expect(notesOf(side(one), side(one))).toEqual([`fehlt: in beiden Fassungen gestört: ${what}`]);
  });

  it("dieselbe Seite, aber die Liste endet anders: anders", () => {
    const ended = (end: "ende" | "unklar") => side({ units: [seite({ ended: { pages: 2, end } }), none] });
    expect(notesOf(ended("ende"), ended("unklar"))).toEqual(["anders: gleicher Text, aber die Liste endet anders"]);
    // kam eine Seite dazu, ist das schon gesagt
    const longer = side({ units: [seite({ text: text(...ROWS, "Neu"), ended: { pages: 3, end: "ende" } }), none] });
    expect(kindOf(ended("ende"), longer)).toEqual(["mehr"]);
  });
});

describe("Kursseiten und Kandidaten (Plan 0104, E11)", () => {
  const both = { [D1]: "10 Termine, 90 €", [D2]: "8 Termine, 75 €" };

  it("eine Änderung nur auf einer Kursseite", async () => {
    const old = side({ details: await details(both) });
    const changed = side({ details: await details({ ...both, [D2]: "8 Termine, 80 €" }) });
    const d = diffInputs(old, changed);
    expect(d).toMatchObject({ units: [{ unit: SEITE, kind: "anders" }], reread: ["verein"] });
    expect(renderInputDiff(d)).toContain(`Kursseite ${D2}: eine Zeile fehlt oder lautet anders: \`8 Termine, 75 €\``);
    const longer = side({ details: await details({ ...both, [D2]: "8 Termine, 75 €\nMit Anmeldung" }) });
    expect(notesOf(old, longer)).toEqual([`mehr: Kursseite ${D2}: 1 Zeilen mehr`]);
  });

  it("eine Kursseite mehr: mehr; eine weniger, eine andere Reihenfolge oder eine, die es nicht mehr gibt: anders", async () => {
    const one = side({ details: await details({ [D1]: both[D1] ?? "" }) });
    const two = side({ details: await details(both) });
    const turned = side({ details: await details({ [D2]: both[D2] ?? "", [D1]: both[D1] ?? "" }) });
    const gone = side({ details: await details({ [D1]: both[D1] ?? "", [D2]: 404 }) });
    expect(notesOf(one, two)).toEqual(["mehr: 1 Kursseiten mehr"]);
    expect(notesOf(two, one)).toEqual([`anders: Kursseite ${D2} fehlt`]);
    expect(notesOf(two, turned)).toEqual(["anders: Kursseiten in anderer Reihenfolge"]);
    expect(notesOf(one, gone)).toEqual(["anders: andere Kursseiten gelten als weg"]);
  });

  it("derselbe Text der Kursseiten, nur der Satz davor lautet anders: anders", async () => {
    const pages = await details(both);
    const other = { ...pages, text: pages.text.replace("Erfasse jeden Kurs einmal.", "") };
    expect(notesOf(side({ details: pages }), side({ details: other }))).toEqual([
      "anders: Kursseiten gleich, aber anders in die Eingabe gesetzt",
    ]);
  });

  it("Kandidaten: einer mehr, einer weniger, und ein Feld, das nicht im Text steht", () => {
    const [a, b] = [candidate("Krabbeln"), candidate("Singen")];
    const of = (...cs: Candidate[]) => side({ units: [seite(), kandidaten(...cs)] });
    expect(kindOf(of(a), of(a, b))).toEqual(["mehr"]);
    expect(kindOf(side(), of(a))).toEqual(["mehr"]);
    expect(kindOf(of(a, b), of(b))).toEqual(["anders"]);
    expect(kindOf(of(a), side())).toEqual(["anders"]);
    const moved = { ...a, geo: { lat: 49.45, lon: 11.08 } };
    expect(notesOf(of(a), of(moved))).toEqual(["anders: ein Kandidat fehlt oder ist anders"]);
    // den Sitz liest nur das Entdecken
    expect(kindOf(of(a), of({ ...a, town: "90522 Oberasbach" }))).toEqual([]);
  });
});

describe("gestörter Sammelkalender: Er zählt nur, wo ihn auch der Nachtlauf zählt (Plan 0104, E11)", () => {
  const adapterIssues = { evtermine: "HTTP 503" };
  const a = candidate("Krabbeln");

  it.each<[string, Side, string[]]>([
    ["ein Anbieter mit eigenen Seiten, den kein Kalender nennt", {}, []],
    ["er läuft nur über Kandidaten", { via: "kandidaten" }, ["fehlt"]],
    ["gerade dieser Kalender nennt ihn", { units: [seite(), kandidaten(a)] }, ["fehlt"]],
    ["in der Nacht davor nannte er ihn", { sources: ["evtermine"] }, ["fehlt"]],
    ["ihn nennt nur ein anderer", { sources: ["frankenkids"] }, []],
  ])("%s", (_, over, kinds) => {
    const broken = side({ ...over, adapterIssues });
    expect(kindOf(broken, broken)).toEqual(kinds);
  });

  it("verschwanden dabei Kandidaten, steht es auch beim Anbieter", () => {
    expect(kindOf(side({ units: [seite(), kandidaten(a)] }), side({ adapterIssues }))).toEqual(["anders"]);
  });

  it("der Bericht nennt ihn einmal im Kopf, auch wenn sonst alles gleich ist", () => {
    const report = (old: object, now: object) =>
      renderInputDiff(diffInputs(side({ adapterIssues }), side({ adapterIssues }), { old, now }));
    const both = report(adapterIssues, adapterIssues);
    expect(both.match(/evtermine/g)).toHaveLength(1);
    expect(both).toContain("Sammelkalender evtermine, in beiden Fassungen gestört: HTTP 503");
    expect(both.indexOf("evtermine")).toBeLessThan(both.indexOf("| Einheiten |"));
    expect(report({}, adapterIssues)).toContain("Sammelkalender evtermine, neue Fassung gestört: HTTP 503");
    expect(report(adapterIssues, { evtermine: "HTTP 500" })).toContain("neue Fassung gestört: HTTP 500");
    expect(report({}, {})).not.toContain("Sammelkalender");
    const long = { evtermine: "Teilausfall\n  (2 Warnungen)" };
    expect(report(long, long)).toContain("in beiden Fassungen gestört: Teilausfall (2 Warnungen)\n");
  });
});

describe("gemerkte Seiten des Schritts „Lücken“ (Plan 0104, E11; ADR 0065, Punkt 3)", () => {
  const PREISE = "https://example.org/preise";
  const of = (page?: string | number) => side(page === undefined ? {} : { facts: { [PREISE]: page } });

  it("ändert sich nur der Text einer Preisseite, braucht der Anbieter den Schattenlauf, aber keine neue Lesung", () => {
    const d = diffInputs(of("Kurs: 90 €"), of("Kurs: 95 €"));
    expect(d).toMatchObject({ counts: { gleich: 1, anders: 1 }, only: ["verein"], reread: [] });
    expect(renderInputDiff(d)).toContain(`- **anders** \`verein\`, gemerkte Seite ${PREISE}`);
    expect(diffInputs(of("Kurs: 90 €"), of("Kurs: 90 €"))).toMatchObject({ counts: { gleich: 2 }, only: [] });
  });

  it("gestört oder nur in einer Fassung gemerkt: nie gleich", () => {
    expect(notesOf(of("Kurs: 90 €"), of(503))).toEqual(["fehlt: neue Fassung gestört: HTTP 503"]);
    expect(notesOf(of(503), of(503))).toEqual(["fehlt: in beiden Fassungen gestört: HTTP 503"]);
    expect(notesOf(of("Kurs: 90 €"), of())).toEqual(["fehlt: nur alte Fassung"]);
  });

  it("was der Schritt neu sucht, sieht der Vergleich nicht; der Bericht sagt es immer", () => {
    for (const now of [of(), of("Kurs: 90 €")])
      expect(renderInputDiff(diffInputs(of(), now))).toMatch(/[^\n]\n\nNicht geprüft: [^\n]+\n$/);
  });
});

describe("Dateien und Bericht (Plan 0104, E11)", () => {
  it("einheiten.json enthält alles, was die Güteprüfung liest", async () => {
    const file = side({ details: await details({ [D1]: "10 Termine" }) });
    expect(UnitTexts.parse(file)["verein"]?.[SEITE]).toEqual({
      text: text(...ROWS),
      details: [{ url: D1, text: "10 Termine" }],
    });
  });

  it("nennt je Einheit die Klasse, den Grund und höchstens 80 Zeichen der Seite", () => {
    const long = `Kurs \`x\` ${"sehr ".repeat(50)}`;
    const diff = diffInputs(withText(...ROWS, long), side());
    // auch nicht im JSON, das ins Artefakt geht
    expect(JSON.stringify(diff)).not.toContain("sehr ".repeat(20));
    const report = renderInputDiff(diff);
    expect(report).toContain("1 von 1 Einheiten sind nicht gleich.");
    expect(report).toContain("| anders | 1 |");
    expect(report).toContain("- Schattenlauf nötig für 1 Anbieter: `verein`\n- davon ganz neu zu lesen: `verein`");
    expect(report).toContain(`- **anders** \`verein\`, ${SEITE}`);
    const quote = /anders: `([^`]*)`$/m.exec(report)?.[1];
    expect(quote?.length).toBe(80);
  });
});
