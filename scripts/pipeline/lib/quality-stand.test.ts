import { describe, expect, it } from "vitest";
import type { Offer, OpenVenue, Provider } from "../../../src/domain/schema.ts";
import { fromBerlinLocal } from "../../../src/domain/time.ts";
import { packKeys } from "./lines.ts";
import { linesOf } from "./passages.ts";
import { diffRuns, excerptAround, freeDaysText, gapMessage, offerMessage, shownOffer } from "./quality-message.ts";
import { gapsOf, placeFinder, type QualityRun, standOf } from "./quality-stand.ts";
import { ProviderRaw, RawEvent } from "./raw.ts";

const ID = "verein-beispiel";
const URL_A = "https://verein.example.org/kurse";
const UNIT = `seite:${URL_A}`;
const TODAY = "2027-01-04";
const CHECKED = "2027-01-04T04:00:00+01:00";

const provider = (over: object = {}): Extract<Provider, { role: "anbieter" }> => ({
  id: ID,
  publicId: "abcdefgh",
  role: "anbieter",
  region: "nuernberg",
  name: "Verein Beispiel",
  url: "https://verein.example.org/",
  programme: [{ url: URL_A, kind: "html", use: "termine" }],
  venues: [{ id: "halle", name: "Halle", address: "Hauptstraße 1, 90402 Nürnberg", geo: { lat: 49.45, lon: 11.07 } }],
  availability: { shown: "ja" },
  verified: TODAY,
  ...over,
});

const event = (title: string, days: string[], start = "10:00") =>
  RawEvent.parse({
    providerId: ID,
    venueId: "halle",
    title,
    summary: "Turnen für Kleine.",
    category: "bewegung",
    topics: ["bewegung"],
    format: "kurs",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    url: URL_A,
    sourceUrl: URL_A,
    availability: { status: "frei" },
    schedule: { kind: "dates", dates: days.map((d) => ({ start: `${d}T${start}` })) },
  });

const offer = (id: string, title: string, days: string[], over: Partial<Offer> = {}, start = "10:00", end = "11:00") =>
  ({
    id,
    providerId: ID,
    venueId: "halle",
    title,
    summary: "Turnen für Kleine.",
    category: "bewegung",
    topics: ["bewegung"],
    format: "kurs",
    registration: "mit-anmeldung",
    cost: "kostenpflichtig",
    sessions: days.map((d) => ({ start: fromBerlinLocal(`${d}T${start}`), end: fromBerlinLocal(`${d}T${end}`) })),
    availability: { status: "frei", checkedAt: CHECKED },
    url: URL_A,
    sourceUrl: URL_A,
    ...over,
  }) satisfies Offer;

const PAGE = [
  `## Seite 1: ${URL_A} (html)`,
  "## TEXT",
  "Turnzwerge",
  "Mo 11.01.2027 und 18.01.2027, 10:00 Uhr",
  "Rückbildung, dienstags 9:00 Uhr",
  "ohne Kind",
  "",
  "Seniorentanz, freitags 14:00 Uhr",
  "Neu: Krabbelgruppe, mittwochs 10:00 Uhr",
  "Wir freuen uns auf euch",
  "Sommerfest am 12.06.2027",
];

/** Ein Lauf mit einer Einheit; `read` ist die Seite bei der letzten Lesung, `text` die von heute */
function run(o: {
  events: RawEvent[];
  at: string[];
  other?: Record<string, string>;
  read?: string[];
  text?: string[] | undefined;
  offers?: Offer[];
  state?: object;
}): QualityRun {
  const unit = {
    events: o.events,
    inputHash: "h",
    model: "haiku",
    status: "ok",
    checkedAt: CHECKED,
    changedAt: CHECKED,
    read: {
      whole: CHECKED,
      excerpt: "a",
      lines: packKeys(linesOf((o.read ?? PAGE).join("\n")).map((l) => l.key)),
      at: o.at,
      ...(o.other ? { other: o.other } : {}),
    },
    ...o.state,
  };
  const text = "text" in o ? o.text : PAGE;
  return {
    today: TODAY,
    horizonTo: "2028-01-04",
    offers: o.offers ?? [],
    catalog: new Map([[ID, provider()]]),
    raws: { [ID]: ProviderRaw.parse({ version: 2, units: { [UNIT]: unit } }) },
    texts: text ? { [ID]: { [UNIT]: { text: text.join("\n"), details: [] } } } : {},
    freeDays: {},
  };
}
const turnen = event("Turnzwerge", ["2027-01-11", "2027-01-18"]);
const other = { "ohne-kind": "5-6", "kein-kinderangebot": "8" };
const gapsIn = (r: QualityRun) => gapsOf(standOf(r).views).map((g) => [g.reason, g.from, g.to]);

describe("Weggelassene Stellen (Plan 0075, E1)", () => {
  it("Zeilen mit Grund, Zeilen ohne Aussage und beide nebeneinander; ohne Tag und Uhrzeit zählt nichts", () => {
    expect(gapsIn(run({ events: [turnen], at: ["3-4"], other }))).toEqual([
      ["ohne-kind", 5, 6],
      ["kein-kinderangebot", 8, 8],
      [undefined, 9, 11],
    ]);
  });

  it("unveränderte Einheit mit einer Zeile weniger als bei der Lesung: Fundstelle und Gründe gehen mit", () => {
    const text = PAGE.toSpliced(9, 1);
    const r = run({ events: [turnen], at: ["3-4"], other: { ...other, "ohne-termin": "9-11" }, text });
    const stand = standOf(r);
    expect(stand.unchecked).toEqual([]);
    expect(stand.views[0]?.at).toEqual([[3, 4]]);
    expect(gapsIn(r)).toEqual([
      ["ohne-kind", 5, 6],
      ["kein-kinderangebot", 8, 8],
      ["ohne-termin", 9, 10],
    ]);
  });

  it("gehaltene Einheit mit neuem Text: Was neu ist, hat niemand erklärt; was fehlt, nennt der Stand", () => {
    const text = PAGE.with(3, "Mo 25.01.2027, 10:00 Uhr");
    const r = run({ events: [turnen], at: ["3-4"], other: { ...other, "ohne-termin": "9-11" }, text });
    const stand = standOf(r);
    expect(stand.unchecked).toEqual([{ provider: ID, unit: UNIT, reason: "1 Fundstellen nicht wiedergefunden" }]);
    expect(gapsIn(r)[0]).toEqual([undefined, 4, 4]);
  });

  it("ohne Text ist eine Einheit nicht prüfbar; ohne Lesung oder ohne Eingabe gibt es nichts zu prüfen", () => {
    const stand = (o: Partial<Parameters<typeof run>[0]>) => {
      const { units, unchecked } = standOf(run({ events: [turnen], at: ["3-4"], ...o }));
      return [units, unchecked.map((u) => u.reason)];
    };
    expect(stand({ text: undefined })).toEqual([1, ["Text fehlt"]]);
    expect(stand({ events: [], at: [], read: [""], text: undefined })).toEqual([0, []]);
    const never = { inputHash: undefined, read: undefined, model: undefined, changedAt: undefined };
    const failed = { ...never, status: "fehler", reason: "HTTP 503", failingSince: CHECKED };
    expect(stand({ events: [], at: [], text: undefined, state: failed })).toEqual([0, []]);
    const { units, unchecked } = standOf({
      ...run({ events: [], at: [], offers: [offer("a", "Turnen", ["2027-01-11"])] }),
      raws: {},
    });
    expect([units, unchecked.map((u) => u.reason)]).toEqual([1, ["kein Stand in raw/"]]);
  });

  it("der Schlüssel hängt an den Zeilen, nicht an ihrer Nummer; zwei gleiche Stellen sind zwei", () => {
    const keys = (text: string[]) =>
      gapsOf(standOf(run({ events: [], at: [], read: text, text })).views).map((g) => g.key);
    const [row = "", rest = ""] = ["Krabbelgruppe, mittwochs 10:00 Uhr", "Hinweis"];
    const [first] = keys([rest, row]);
    expect(keys([rest, rest, row])).toEqual([first]);
    const twice = keys([row, rest, row]);
    // Dazwischen steht nichts mit Tag oder Uhrzeit: Es bleibt eine Stelle
    expect(twice).toHaveLength(1);
    expect(keys([row, ...Array.from({ length: 5 }, () => rest), row])).toEqual([first, `${first}#2`]);
    const split = run({ events: [turnen], at: ["2"], read: [row, "Turnzwerge", row], text: [row, "Turnzwerge", row] });
    expect(gapsOf(standOf(split).views).map((g) => g.key)).toEqual([first, `${first}#2`]);
  });
});

describe("Fundstelle eines Angebots", () => {
  const days = Array.from({ length: 10 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
  const find = (events: RawEvent[], o: Offer) => {
    const r = run({ events, at: events.map((_, i) => String(i + 3)) });
    const found = placeFinder(r, standOf(r))(o);
    return found === "ohne-text" ? found : found?.lines;
  };

  it("ein Kurs mit vergangenen Terminen zählt mit denen ab heute", () => {
    expect(find([turnen], offer("a", "Turnzwerge", ["2026-12-14", "2026-12-21", "2027-01-11"]))).toEqual([3]);
    expect(find([turnen], offer("a", "Turnzwerge", ["2026-12-14"]))).toBeUndefined();
  });

  it("zwei Events mit denselben Terminen: Der Titel entscheidet, bei festgehaltenem der gelesene", () => {
    const events = [event("Musikzwerge", days), event("Turnzwerge", days)];
    expect(find(events, offer("a", "Turnzwerge", days))).toEqual([4]);
    expect(find(events, offer("a", "Turnzwerge", days, { readTitle: "Musikzwerge" }))).toEqual([3]);
  });

  it("aus zwei Events vereint: Es zählt das mit den meisten Terminen, ab 80 %", () => {
    const events = [event("Turnen", days.slice(0, 8)), event("Turnen", days.slice(8))];
    expect(find(events, offer("a", "Turnen", days))).toEqual([3]);
    const most = Array.from({ length: 100 }, (_, i) => fromBerlinLocal(`2027-03-01T10:00`).replace("03-01", dayAt(i)));
    const long = offer("a", "Turnen", ["2027-03-01"], { sessions: most.map((s) => ({ start: s, end: s })) });
    const some = (n: number) =>
      event(
        "Turnen",
        most.slice(0, n).map((s) => s.slice(0, 10)),
      );
    expect(find([some(80)], long)).toEqual([3]);
    expect(find([some(79)], long)).toBeUndefined();
  });

  it("ohne Event: keine (behaltener Kurs)", () => {
    expect(find([], offer("a", "Turnzwerge", days, { unlistedSince: CHECKED }))).toBeUndefined();
  });
});

function dayAt(i: number): string {
  return new Date(Date.UTC(2027, 0, 5 + i)).toISOString().slice(5, 10);
}

describe("Nachricht an den Prüfer", () => {
  it("zeigt das Angebot wie die App: Tage mit „?“, mehrere Uhrzeiten, Kurs ohne bekanntes Ende", () => {
    const base = run({ events: [], at: [] });
    const shown = (o: Offer) => shownOffer(base, o).split("\n");
    const [a, b] = offer("a", "Turnzwerge", ["2027-01-11", "2027-02-08"]).sessions;
    const kurs = offer("a", "Turnzwerge", [], {
      sessions: [a, { ...b, maybeOff: "Frühjahrsferien" }].flatMap((s) =>
        s?.start && s.end ? [{ ...s, start: s.start, end: s.end }] : [],
      ),
      endKnown: false,
      age: { minMonths: 12, maxMonths: 36 },
      price: "40 €",
      availability: { status: "wenige", note: "2 Plätze", checkedAt: CHECKED },
    });
    expect(shown(kurs)).toEqual([
      "Anbieter: Verein Beispiel",
      "Titel: Turnzwerge",
      "Beschreibung: Turnen für Kleine.",
      "Art: Kurs",
      "Termine (2): Mo 11.01.2027, Mo 08.02.2027?",
      "Letzter Termin: nicht bekannt",
      "Uhrzeit: 10:00–11:00",
      "Alter: 12 bis 36 Monate",
      "Preis: 40 €",
      "Anmeldung: mit-anmeldung",
      "Plätze: wenige Plätze (2 Plätze)",
      "Ort: Halle, Hauptstraße 1, 90402 Nürnberg",
    ]);
    expect(shown({ ...kurs, membershipFee: true })[8]).toBe("Preis: 40 € (Mitgliedsbeitrag)");
    const late = offer("b", "Turnzwerge", ["2027-01-18"], {}, "15:00", "15:45").sessions;
    const mixed = offer("a", "Turnzwerge", ["2027-01-11"]);
    const two = shown({ ...mixed, sessions: [...mixed.sessions, ...late] });
    expect(two[4]).toBe("Termine (2): Mo 11.01.2027 10:00–11:00, Mo 18.01.2027 15:00–15:45");
    expect(two[5]).toBe("Uhrzeit: 10:00–11:00 oder 15:00–15:45");
  });

  it("sagt dem Prüfer, wenn die Lage unbekannt ist, mit und ohne Anschrift (ADR 0057)", () => {
    const place = (venue: OpenVenue) => {
      const base = run({ events: [], at: [] });
      const catalog = new Map([[ID, { ...provider(), venues: [venue] }]]);
      const o = { ...offer("a", "Turnen", ["2027-01-11"]), venueId: venue.id };
      return shownOffer({ ...base, catalog }, o)
        .split("\n")
        .at(-1);
    };
    expect(place({ id: "x", name: "Turnhalle Ost" })).toBe("Ort: Turnhalle Ost (genaue Lage unbekannt)");
    expect(place({ id: "x", name: "Kita Linde", address: "Lindenweg 4" })).toBe(
      "Ort: Kita Linde, Lindenweg 4 (genaue Lage unbekannt)",
    );
  });

  it("fasst lange Reihen und Ferien zusammen", () => {
    const year = Array.from({ length: 50 }, (_, i) =>
      new Date(Date.UTC(2027, 0, 11 + 7 * i)).toISOString().slice(0, 10),
    );
    const text = shownOffer(run({ events: [], at: [] }), offer("a", "Turnen", year, { format: "regelmaessig" }));
    expect(text).toContain("Termine (50): Mo 11.01.2027,");
    expect(text).toMatch(/, … \(9 weitere\) …, Mo 20\.12\.2027$/m);
    const free = {
      "2027-02-08": "Ferien",
      "2027-02-09": "Ferien",
      "2027-03-26": "Karfreitag",
      "2028-01-01": "Neujahr",
    };
    expect(freeDaysText(free, "2027-01-01", "2027-12-31")).toBe("Ferien 08.02.2027–09.02.2027, Karfreitag 26.03.2027");
  });

  const long = [
    `## Seite 1: ${URL_A} (html)`,
    ...Array.from({ length: 900 }, (_, i) => `Kurs Nummer ${i} mit einem Text, der Platz braucht und nichts sagt`),
    "Turnzwerge, montags 10:00 Uhr",
    ...Array.from({ length: 300 }, (_, i) => `Weiterer Kurs ${i} mit einem Text, der Platz braucht`),
    "Unser Studio: Nebenweg 7, 90429 Nürnberg",
  ];

  it("nennt bei vielen ähnlichen Angeboten die ähnlichsten, auch wenn sie weit hinten stehen", () => {
    const o = offer("ofr1", "Sandküche für Eltern und Kinder", ["2027-03-22"]);
    const others = Array.from({ length: 40 }, (_, i) => offer(`x${i}`, `Schwimmen für Eltern ${i}`, ["2027-02-01"]));
    const twin = offer("ofr2", "Sandküche für Eltern und Kinder", ["2027-03-23"]);
    const r = run({ events: [], at: [], offers: [o, ...others, twin] });
    const { views } = standOf(r);
    const text = offerMessage(r, o, { views, place: undefined, own: undefined });
    expect(text.match(/^- .*$/gm)?.[0]).toContain("23.03.2027");
  });

  it("kürzt eine lange Liste um die Fundstelle; die Zeile mit der Anschrift bleibt, ihr Text steht zuletzt", () => {
    const o = offer("a", "Turnzwerge", ["2027-01-11", "2027-01-18"]);
    const twin = offer("b", "Turnzwerge am Freitag", ["2027-01-15"]);
    const r = run({ events: [turnen], at: ["902"], read: long, text: long, offers: [o, twin] });
    const { views } = standOf(r);
    const found = placeFinder(r, { views, unchecked: [], units: 1 })(o);
    const place = found === "ohne-text" ? undefined : found;
    const text = offerMessage(r, o, {
      views,
      place,
      own: { url: "https://verein.example.org/turnen", text: "x".repeat(20_000) },
    });
    const heads = text.split("\n").filter((l) => /^# /.test(l));
    expect(heads).toEqual([
      "# Was die App zeigt",
      "# Ähnliche Angebote in der App",
      "# Website: eigene Seite des Angebots (https://verein.example.org/turnen)",
      "# Website: Zeilen mit einer Anschrift, von allen Seiten des Anbieters",
      `# Website: Liste des Anbieters (${URL_A})`,
    ]);
    const list = text.slice(text.indexOf(heads[4] ?? "?"));
    expect(list.length).toBeLessThan(26_200);
    expect(list).toContain("Turnzwerge, montags 10:00 Uhr");
    expect(list).toContain("[…]");
    expect(list).not.toContain("Nebenweg");
    expect(text).toContain("Nebenweg 7, 90429 Nürnberg");
    expect(text).toContain("- Turnzwerge am Freitag: Fr 15.01.2027, 10:00");
    expect(text).toMatch(/[^x]x{16000}\[…\]/);
    // ohne Fundstelle von oben
    const top = offerMessage(r, o, { views, place: undefined, own: undefined });
    expect(top).toContain("Kurs Nummer 30 mit");
    expect(top).not.toContain("Turnzwerge, montags 10:00 Uhr");
  });

  it("jede Anschrift steht in der Liste oder daneben, auch am Rand des Ausschnitts und neben einer überlangen", () => {
    const filler = (n: number) =>
      Array.from({ length: n }, () => "Text ohne Bedeutung, der nur Platz braucht, fünfzig");
    const lines = [
      `## Seite 1: ${URL_A} (html)`,
      ...filler(24),
      ...Array.from({ length: 600 }, (_, i) =>
        i % 40 === 0 ? `Kursort ${i}: Nebenweg ${i + 1}` : (filler(1)[0] ?? ""),
      ),
      `${"x".repeat(5000)} Hauptweg 3`,
      "Letzter Raum: Seeufer 9",
    ];
    const o = offer("a", "Turnzwerge", ["2027-01-11"]);
    const r = run({ events: [], at: [], read: lines, text: lines, offers: [o] });
    const text = offerMessage(r, o, { views: standOf(r).views, place: undefined, own: undefined });
    for (const l of lines.filter((x) => /^Kursort|^Letzter/.test(x))) expect(text).toContain(l);
  });

  it("eine lange Zeile der Stelle bleibt ganz, eine der Umgebung wird sichtbar gekürzt; der Kopf fehlt nie", () => {
    const wide = `${"Wort ".repeat(240)}Krabbelgruppe, mittwochs 10 Uhr`;
    const text = ["Kopf 1", "Kopf 2", "Kopf 3", ...Array.from({ length: 30 }, (_, i) => `Zeile ${i + 4}`), wide, wide];
    const r = run({ events: [], at: [], other: { "ohne-kind": "34" }, read: text, text });
    const [gap] = gapsOf(standOf(r).views);
    const lines = gap ? gapMessage(r, gap).split("\n") : [];
    expect(lines[lines.indexOf(">>>") + 1]).toBe(wide);
    expect(lines[lines.indexOf("<<<") + 1]).toBe(`${wide.slice(0, 400)}[…]`);
    expect(lines.slice(lines.indexOf("Kopf 1"), lines.indexOf("Kopf 1") + 4)).toEqual([
      "Kopf 1",
      "Kopf 2",
      "Kopf 3",
      "Zeile 4",
    ]);
  });

  it("ohne Text der Website sagt sie es", () => {
    const r = run({ events: [], at: [], text: undefined });
    expect(
      offerMessage(r, offer("a", "Turnzwerge", ["2027-01-11"]), { views: [], place: undefined, own: undefined }),
    ).toMatch(/\(liegt nicht vor\)$/);
  });

  it("der Ausschnitt nimmt Kopf und Umgebung und hört an der Grenze auf", () => {
    const lines = Array.from({ length: 100 }, () => "123456789");
    const kept = [...excerptAround(lines, [60], 400)].sort((a, b) => a - b);
    expect(kept).toHaveLength(40);
    expect(kept.slice(25)).toEqual([53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67]);
  });

  it("eine Stelle über 160 Zeilen: die ersten 120 und die letzten 30, dazu Umgebung, Grund und Angebote", () => {
    const text = [`## Seite 1: ${URL_A} (html)`, ...Array.from({ length: 300 }, (_, i) => `Zeile ${i + 2}`)];
    const r = run({
      events: [],
      at: [],
      other: { "ohne-kind": "51-250" },
      read: text,
      text,
      offers: [offer("a", "Turnen", ["2027-01-11"])],
    });
    const [gap] = gapsOf(standOf(r).views);
    const lines = gap ? gapMessage(r, gap).split("\n") : [];
    const inside = lines.slice(lines.indexOf(">>>") + 1, lines.indexOf("<<<"));
    expect([inside[0], inside[119], inside[120], inside[121], inside.at(-1)]).toEqual([
      "Zeile 51",
      "Zeile 170",
      "[…]",
      "Zeile 221",
      "Zeile 250",
    ]);
    expect(lines[lines.indexOf(">>>") - 30]).toBe("Zeile 21");
    expect(lines.at(-1)).toBe("Zeile 265");
    expect(lines).toContain("Genannter Grund: ohne-kind");
    expect(lines).toContain("- Turnen | Mo 11.01.2027, 10:00");
  });
});

describe("Vergleich zweier Läufe (`--gegen`)", () => {
  const weekly = (from: number) =>
    Array.from({ length: 5 }, (_, i) => `2027-01-${String(from + 7 * i).padStart(2, "0")}`).filter(
      (d) => d <= "2027-01-31",
    );
  const stand = (offers: Offer[], over: Partial<QualityRun> = {}): QualityRun => ({
    ...run({ events: [], at: [] }),
    offers,
    ...over,
  });
  const before = stand([offer("a", "Turnen", weekly(4)), offer("b", "Singen", ["2027-01-12"])]);
  const changed = (offers: Offer[], over?: Partial<QualityRun>) =>
    diffRuns(stand(offers, { today: "2027-01-05", horizonTo: "2028-01-05", ...over }), before).changed.map((o) => o.id);

  it("unverändert, auch wenn ein Tag vergangen und am Ende des Horizonts einer nachgerückt ist", () => {
    expect(changed([offer("a", "Turnen", [...weekly(11), "2028-01-05"])])).toEqual([]);
  });

  it("neu, anderer Tag, andere Anschrift im Katalog bei gleicher `venueId`", () => {
    expect(changed([offer("c", "Neu", ["2027-01-20"])])).toEqual(["c"]);
    expect(changed([offer("b", "Singen", ["2027-01-13"])])).toEqual(["b"]);
    const venues = provider().venues.map((v) => ({ ...v, address: "Hauptstraße 2, 90402 Nürnberg" }));
    const moved = new Map([[ID, provider({ venues })]]);
    expect(changed([offer("b", "Singen", ["2027-01-12"])], { catalog: moved })).toEqual(["b"]);
  });

  it("ein anderer Tag mitten in einer langen Reihe", () => {
    const days = Array.from({ length: 50 }, (_, i) =>
      new Date(Date.UTC(2027, 0, 11 + 7 * i)).toISOString().slice(0, 10),
    );
    const old = stand([offer("a", "Turnen", days)]);
    const now = (d: string[]) => diffRuns(stand([offer("a", "Turnen", d)]), old).changed.length;
    expect([now(days), now(days.with(42, "2027-11-02"))]).toEqual([0, 1]);
  });

  it("verschwunden ist, was noch Termine hätte", () => {
    const now = stand([], { today: "2027-01-13" });
    expect(diffRuns(now, before).gone.map((o) => o.id)).toEqual(["a"]);
  });
});
