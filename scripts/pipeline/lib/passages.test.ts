import { describe, expect, it } from "vitest";
import { NOTHING, packKeys, toRanges } from "./lines.ts";
import {
  compare,
  dayHeadings,
  isOpen,
  linesOf,
  type OfferState,
  type Passage,
  passagesOf,
  pastDateKeys,
  samePassage,
} from "./passages.ts";
import { rawEvent } from "./test-events.ts";

/** „2| Montag 10:00“ heißt: Die Zeile gehört zur Fundstelle des Angebots 2; „1+2| …“ gehört zu beiden */
const OWNED = /^([\d+]+)\| /;
const textOf = (rows: readonly string[]) => rows.map((r) => r.replace(OWNED, "")).join("\n");

function check(
  old: readonly string[],
  now: readonly string[],
  past: ReadonlySet<string> = new Set(),
  asked?: Parameters<typeof compare>[3],
) {
  const at: number[][] = [];
  old.forEach((row, i) => {
    for (const n of OWNED.exec(row)?.[1]?.split("+") ?? []) {
      at[Number(n) - 1] = [...(at[Number(n) - 1] ?? []), i + 1];
    }
  });
  const lines = linesOf(textOf(now));
  const before = linesOf(textOf(old));
  const stand = { old: before.map((l) => l.key), at: at.map(toRanges), days: dayHeadings(before) };
  const r = compare(stand, lines, past, asked);
  const nameOf = (s: OfferState) =>
    s.kind === "unveraendert" ? s.lines.join(",") : [s.kind, ...(s.kind === "offen" ? [s.lines ?? []] : [])].join(" ");
  return {
    states: r.states.map((s) => nameOf(s).trim()),
    fresh: [...r.fresh].map((n) => lines[n - 1]?.text),
    remains: [...r.remains].join(","),
    call: isOpen(r),
  };
}

const PAGE = [
  "Kursprogramm",
  "1| PEKiP",
  "1| Montag 10:00 Uhr",
  "1| Anmelden",
  "2| Babymassage",
  "2| Dienstag 11:00 Uhr",
  "2| Anmelden",
  "3| Yoga mit Baby",
  "3| Freitag 9:15 Uhr",
  "3| Anmelden",
  "Impressum",
];
const without = (...gone: readonly string[]) => PAGE.filter((row) => !gone.some((g) => row.startsWith(g)));
const insert = (before: string, ...rows: readonly string[]) =>
  PAGE.flatMap((row) => (row === before ? [...rows, row] : [row]));

describe("compare", () => {
  it("dieselbe Seite bringt nichts Neues", () => {
    expect(check(PAGE, PAGE)).toMatchObject({ states: ["2,3,4", "5,6,7", "8,9,10"], fresh: [], call: false });
  });

  it("verschoben und umsortiert bleibt unverändert, mit den Zeilen von heute", () => {
    expect(check(PAGE, ["Neujahrsgruß", ...PAGE]).states).toEqual(["3,4,5", "6,7,8", "9,10,11"]);
    const sorted = [...PAGE.slice(0, 1), ...PAGE.slice(7, 10), ...PAGE.slice(1, 7), ...PAGE.slice(10)];
    expect(check(PAGE, sorted)).toMatchObject({ states: ["5,6,7", "8,9,10", "2,3,4"], fresh: [], call: false });
  });

  it("eine geänderte Zeile öffnet nur ihr Angebot", () => {
    const now = PAGE.map((row) => row.replace("Dienstag 11:00", "Dienstag 11:30"));
    expect(check(PAGE, now)).toMatchObject({
      states: ["2,3,4", "offen", "8,9,10"],
      fresh: ["Dienstag 11:30 Uhr"],
      call: true,
    });
  });

  it("eine Zeile mehr am Rand öffnet, was daran grenzt, eine weiter weg nicht", () => {
    expect(check(PAGE, insert("2| Babymassage", "Ausgebucht"))).toMatchObject({
      states: ["offen", "offen", "9,10,11"],
      fresh: ["Ausgebucht"],
      call: true,
    });
    expect(check(PAGE, [...PAGE, "Ausgebucht"]).states).toEqual(["2,3,4", "5,6,7", "8,9,10"]);
  });

  it("wonach der Lauf noch einmal fragen will, ist offen, auch wenn seine Stelle dasteht wie zuvor", () => {
    const asked = (now: readonly string[]) => check(PAGE, now, new Set(), { recheck: new Set([1]) });
    expect(asked(PAGE)).toEqual({ states: ["2,3,4", "offen", "8,9,10"], fresh: [], remains: "5,6,7", call: true });
    // fehlt die Stelle, gibt es nichts zu fragen
    expect(asked(without("2|"))).toMatchObject({ states: ["2,3,4", "weg", "5,6,7"], call: false });
  });

  it("gilt vielleicht ein neuer Satz auch dafür, ist es offen und steht doch da wie zuvor", () => {
    const pause = "In den Ferien finden unsere Kurse nicht statt.";
    const concerned = new Set([0, 1, 2]);
    const asked = (now: readonly string[], recheck = new Set<number>()) =>
      check(PAGE, now, new Set(), { concerned, recheck });
    const far = [...PAGE, "Unser Haus", pause];
    expect(asked(far)).toEqual({
      states: ["offen 2,3,4", "offen 5,6,7", "offen 8,9,10"],
      fresh: ["Unser Haus", pause],
      remains: "2,3,4,5,6,7,8,9,10",
      call: true,
    });
    // Steht der Satz direkt daran oder auf der Detailseite etwas Neues, ist mehr zu klären
    expect(asked(insert("2| Babymassage", pause)).states).toEqual(["offen", "offen", "offen 9,10,11"]);
    expect(asked(far, new Set([1])).states).toEqual(["offen 2,3,4", "offen", "offen 8,9,10"]);
    // Was fehlt oder geändert ist, ist nicht geschützt
    const now = far.map((row) => row.replace("Dienstag 11:00", "Dienstag 11:30"));
    expect(asked(now).states).toEqual(["offen 2,3,4", "offen", "offen 8,9,10"]);
  });

  it("eine zweite gleiche Zeile ist neu, denn gezählt wird je Zeile", () => {
    expect(check(PAGE, insert("2| Babymassage", "Anmelden"))).toMatchObject({
      states: ["offen", "offen", "9,10,11"],
      fresh: ["Anmelden"],
    });
  });

  it("schiebt sich eine Überschrift in den Bereich, ist das Angebot offen", () => {
    const old = ["1+2| Montag", "Vormittag", "1| PEKiP 10:00", "2| Babymassage 11:00", "Kontakt"];
    expect(check(old, old).states).toEqual(["1,3", "1,4"]);
    const now = ["1+2| Montag", "Vormittag", "1| PEKiP 10:00", "Dienstag", "2| Babymassage 11:00", "Kontakt"];
    expect(check(old, now).states).toEqual(["offen", "offen"]);
    // auch wenn die Überschrift vorher schon woanders stand und deshalb nicht neu ist
    const moved = ["1| Montag", "1| PEKiP 10:00", "2| Mittwoch 9:00 Musik", "Dienstag", "Kontakt"];
    const heading = ["1| Montag", "Dienstag", "1| PEKiP 10:00", "2| Mittwoch 9:00 Musik", "Kontakt"];
    expect(check(moved, heading)).toMatchObject({ states: ["offen", "4"], fresh: [], call: true });
  });

  describe("unter einer Überschrift, die nur den Wochentag nennt", () => {
    const TURNEN = ["9:30-10:30", "Kleinkindturnen", "12-36 Mte."];
    const own = (n: number, rows: readonly string[]) => rows.map((r) => `${n}| ${r}`);
    const MUSIK = ["16:00-16:45", "Musikgarten"];

    it("ist ein Eintrag offen, der unter einen anderen Tag umzieht, auch ohne neue Zeile", () => {
      const old = ["MO", ...own(1, TURNEN), "DI", ...own(2, MUSIK), "Kontakt"];
      expect(check(old, old).states).toEqual(["2,3,4", "6,7"]);
      expect(check(old, ["MO", "DI", ...TURNEN, ...MUSIK, "Kontakt"])).toMatchObject({
        states: ["offen", "6,7"],
        fresh: [],
        remains: "3,4,5",
        call: true,
      });
      // auch wenn der alte Tag damit ganz wegfällt
      expect(check(old, ["DI", ...TURNEN, ...MUSIK, "Kontakt"]).states).toEqual(["offen", "5,6"]);
      expect(check(old, ["MO", ...TURNEN, ...MUSIK, "Kontakt"]).states).toEqual(["2,3,4", "offen"]);
    });

    it("gilt sie auch, wenn sie weiter weg steht als jede Umgebung", () => {
      const many = Array.from({ length: 40 }, (_, i) => `Hinweis ${i}`);
      const old = ["Montags", "Dienstags", ...many, ...own(1, TURNEN)];
      expect(check(old, old).states).toEqual(["43,44,45"]);
      expect(check(old, ["Dienstags", "Montags", ...many, ...TURNEN]).states).toEqual(["offen"]);
    });

    it("bekommt von gleichen Einträgen jeder den unter seinem Tag, und wer fehlt, ist weg", () => {
      const old = ["MO", ...own(1, TURNEN), "DI", ...own(2, TURNEN), "FR", ...own(3, TURNEN), "Kontakt"];
      expect(check(old, old).states).toEqual(["2,3,4", "6,7,8", "10,11,12"]);
      const now = ["MO", ...TURNEN, "DI", "FR", ...TURNEN, "Kontakt"];
      expect(check(old, now)).toMatchObject({ states: ["2,3,4", "weg", "7,8,9"], call: false });
      const first = ["MO", "DI", ...TURNEN, "FR", ...TURNEN, "Kontakt"];
      expect(check(old, first)).toMatchObject({ states: ["weg", "3,4,5", "7,8,9"], call: false });
    });
  });

  describe("steht ein Angebot an zwei weit entfernten Stellen", () => {
    const between = Array.from({ length: 40 }, (_, i) => `Über uns, Absatz ${i}`);
    const old = ["1| Mittwoch", "1| Fitdankbaby 10:45", ...between, "1| Fitdankbaby", "1| mittwochs 10:45", "Kontakt"];
    const change = (row: string, ...rows: readonly string[]) => old.flatMap((r) => (r === row ? rows : [r]));

    it("berührt es nicht, was dazwischen passiert", () => {
      expect(check(old, old).states).toEqual(["1,2,43,44"]);
      expect(check(old, change("Über uns, Absatz 20", "Neues Team ab Januar"))).toMatchObject({
        states: ["1,2,43,44"],
        fresh: ["Neues Team ab Januar"],
      });
    });

    it("öffnet es jede Änderung an einer der beiden Stellen", () => {
      expect(check(old, change("1| Fitdankbaby 10:45", "Fitdankbaby 11:45")).states).toEqual(["offen"]);
      expect(check(old, change("1| mittwochs 10:45", "mittwochs 11:45")).states).toEqual(["offen"]);
      expect(check(old, [...old.slice(42), ...old.slice(0, 42)]).states).toEqual(["offen"]);
    });

    it("öffnet es eine neue Überschrift mit Wochentag dazwischen, wenn die untere keinen Tag nennt", () => {
      expect(check(old, change("Über uns, Absatz 20", "Donnerstag")).states).toEqual(["1,2,43,44"]);
      const rows = old.map((r) => r.replace("mittwochs 10:45", "10:45 Uhr, 8 Termine"));
      const now = rows.map((r) => r.replace("Über uns, Absatz 20", "Donnerstag"));
      expect(check(rows, rows).states).toEqual(["1,2,43,44"]);
      expect(check(rows, now).states).toEqual(["offen"]);
    });

    it("findet es die richtige Stelle, auch wenn die erste mehrmals dasteht", () => {
      const plan = ["Mittwoch", "Donnerstag", "1| Mittwoch", ...between, "1| Fitdankbaby 10:45", "Kontakt"];
      expect(check(plan, plan).states).toEqual(["3,44"]);
    });
  });

  it("wer gestrichen ist, ist weg, die übrigen bleiben unberührt", () => {
    const rows = Array.from({ length: 12 }, (_, i) => [
      `${i + 1}| ${i % 3 === 0 ? "Babyschwimmen" : `Kurs ${i}`}`,
      `${i + 1}| Freitag 15.01.2027 ${8 + i}:00 Uhr`,
      `${i + 1}| Hebammenpraxis`,
      `${i + 1}| ${i % 2 ? "Anmelden" : "Ausgebucht"}`,
    ]);
    for (let n = 0; n < 12; n++) {
      const r = check(["Kurse", ...rows.flat()], ["Kurse", ...rows.filter((_, i) => i !== n).flat()]);
      expect(r.states.map((s, i) => (i === n ? s : s !== "weg" && s !== "offen"))).toEqual(
        rows.map((_, i) => (i === n ? "weg" : true)),
      );
      expect(r.fresh).toEqual([]);
    }
  });

  it("wer fehlt, ist offen, solange auf der Seite ein neuer Tag oder eine neue Uhrzeit steht", () => {
    expect(check(PAGE, [...without("2|"), "Neue Kurse folgen"]).states).toEqual(["2,3,4", "weg", "5,6,7"]);
    expect(check(PAGE, [...without("2|"), "Babymassage jetzt mittwochs"]).states).toEqual(["2,3,4", "offen", "5,6,7"]);
  });

  it("wer fehlt, ist offen, solange eine seiner Zeilen übrig ist", () => {
    // „Babymassage“ steht noch da, die Zeiten nicht mehr
    const now = without("2| Dienstag", "2| Anmelden");
    expect(check(PAGE, now)).toEqual({ states: ["2,3,4", "offen", "6,7,8"], fresh: [], remains: "5", call: true });
  });

  it("nennt die Zeilen offener Angebote, auch wenn sie nur an etwas Neues grenzen", () => {
    expect(check(PAGE, insert("2| Babymassage", "Ausgebucht")).remains).toBe("2,3,4,6,7,8");
    const now = PAGE.map((row) => row.replace("Dienstag 11:00", "Dienstag 11:30"));
    expect(check(PAGE, now).remains).toBe("5,7");
  });

  it("braucht das Modell nicht, wenn nur etwas weg ist", () => {
    expect(check(PAGE, without("2|"))).toMatchObject({ states: ["2,3,4", "weg", "5,6,7"], call: false });
  });

  it("von zwei gleichen Abschnitten bekommt jedes Angebot seinen eigenen", () => {
    const old = ["1| PEKiP", "1| Montag 10:00", "2| PEKiP", "2| Montag 10:00", "Kontakt"];
    expect(check(old, old).states).toEqual(["1,2", "3,4"]);
    expect(check(old, old.slice(2)).states).toEqual(["1,2", "weg"]);
  });

  it("Angebote mit derselben Fundstelle teilen sie sich weiter", () => {
    const old = ["Kurse", "1+2| PEKiP", "1+2| Montag und Mittwoch 10:00", "Kontakt"];
    expect(check(old, ["Hallo", ...old]).states).toEqual(["3,4", "3,4"]);
  });

  it("ohne Tag oder Uhrzeit in der Fundstelle gilt es nur, solange die Seite nichts Neues zeigt", () => {
    const old = ["Mittwoch", "Stundenplan", "1| Fitdankbaby", "1| 10:45", "Kontakt", "Impressum"];
    expect(check(old, ["Hallo", ...old]).states).toEqual(["offen"]);
    expect(check(old, old).states).toEqual(["3,4"]);
    expect(check(old, old.slice(0, 5)).call).toBe(false);
  });

  it("die Adresse in einem Seitenverzeichnis hängt an keiner anderen Stelle (Plan 0097)", () => {
    const old = ["1| https://a.example/baer/", "https://a.example/kasper/", "2| https://a.example/hase/"];
    const now = [...old, "https://a.example/schatz/", "https://a.example/schatz-2/"];
    expect(check(old, now)).toMatchObject({ states: ["1", "3"], call: true });
    // Verschwindet eine und kommt eine andere, ist es vielleicht dieselbe Vorstellung
    expect(check(old, [...now.slice(0, 2), "https://a.example/hase-neu/"])).toMatchObject({ states: ["1", "offen"] });
  });

  it("eine Zeile, die verschwindet und wiederkommt, löst nichts aus", () => {
    // Die letzte Lesung bleibt stehen, solange nichts Neues da ist: verglichen wird beide Male mit ihr
    expect(check(PAGE, PAGE.slice(1)).call).toBe(false);
    expect(check(PAGE, PAGE).call).toBe(false);
  });

  it("Zähler einer JSON-Antwort lösen nichts aus, freie Plätze bei einem Angebot schon", () => {
    const old = ['"total": 51,', '"items": [', '1| "name": "Babyschwimmen",', '1| "day": "Mo 9:00",', '1| "free": 3'];
    const now = (from: string, to: string) => old.map((row) => row.replace(from, to));
    expect(check(old, now("51", "52"))).toMatchObject({ states: ["3,4,5"], fresh: [], call: false });
    expect(check(old, now("3", "0"))).toMatchObject({ states: ["offen"], fresh: ['"free": 0'], call: true });
    // eine Zahl kann auch ein Tag sein: 20270112, Sekunden seit 1970; sie steht nicht am Angebot, sonst wäre es ohnehin offen
    for (const [day, other] of [
      ["20270112", "20270113"],
      ["1799740800", "1799827200"],
    ] as const) {
      const page = (start: string) => [`"start": ${start},`, ...old];
      expect(check(page(day), page(other))).toMatchObject({ fresh: [`"start": ${other},`], call: true });
    }
    // neben etwas anderem Neuen steht der Zähler mit da
    expect(check(old, ["Neu: PEKiP", ...now("51", "52")]).fresh).toEqual(["Neu: PEKiP", '"total": 52,']);
  });

  it("Abschnitte und Cookie-Hinweise sind nie neu", () => {
    const now = ["## Seite 2: https://example.org/b (html)", "## Kandidaten (3)", "Wir verwenden Cookies", ...PAGE];
    expect(check(PAGE, now)).toMatchObject({ fresh: [], call: false });
    // und ein Cookie-Hinweis mitten im Angebot trennt es nicht
    expect(check(PAGE, insert("1| Anmelden", "Wir verwenden Cookies")).states[0]).toBe("2,3,5");
  });
});

describe("compare mit Kalenderreihen", () => {
  const schedule = {
    kind: "dates" as const,
    dates: ["11", "18", "25"].map((d) => ({ start: `2027-01-${d}T10:00`, end: `2027-01-${d}T11:30` })),
  };
  const DAYS = ["Mo 2027-01-11 10:00–11:30", "Mo 2027-01-18 10:00–11:30", "Mo 2027-01-25 10:00–11:30"];
  const own = (n: number, ...rows: readonly string[]) => rows.map((r) => `${n}| ${r}`);
  const CALENDAR = [
    "## ICAL",
    '{"SUMMARY":"Chor"}',
    "Di 2027-01-12 20:00",
    ...own(1, '{"SUMMARY":"Krabbelgruppe"}', ...DAYS),
    '{"SUMMARY":"Predigtgottesdienst"}',
    "So 2027-01-10 10:00",
  ];
  const past = pastDateKeys([{ schedule }], "2027-01-19");

  it("vergangene Termine dürfen fehlen, künftige nicht", () => {
    const rows = CALENDAR.filter((r) => !r.includes("01-11") && !r.includes("01-18"));
    expect(check(CALENDAR, rows, past)).toMatchObject({ states: ["4,5"], fresh: [], call: false });
    const cut = CALENDAR.filter((r) => !r.includes("01-25"));
    expect(check(CALENDAR, cut, past)).toMatchObject({ states: ["offen"], fresh: [] });
    expect(check(CALENDAR, rows, new Set()).states).toEqual(["offen"]);
  });

  it("ein geänderter Termin öffnet die Reihe", () => {
    const now = CALENDAR.map((r) => r.replace("01-25 10:00", "01-25 10:30"));
    expect(check(CALENDAR, now, past)).toMatchObject({ states: ["offen"], fresh: ["Mo 2027-01-25 10:30–11:30"] });
  });

  it("neue Termine der Nachbarn grenzen nicht an, eigene schon", () => {
    const withLine = (head: string, day: string) => CALENDAR.flatMap((r) => (r.includes(head) ? [r, day] : [r]));
    expect(check(CALENDAR, withLine("Di 2027-01-12", "Di 2027-01-19 20:00"), past).states).toEqual(["5,6,7,8"]);
    expect(check(CALENDAR, withLine("Predigt", "So 2027-01-03 10:00"), past).states).toEqual(["4,5,6,7"]);
    expect(check(CALENDAR, withLine("Mo 2027-01-25", "Mo 2027-02-01 10:00–11:30"), past).states).toEqual(["offen"]);
  });

  it("ein anderer Link im Kopf ändert nichts", () => {
    const linked = (nr: number) =>
      CALENDAR.map((r) => r.replace('"Krabbelgruppe"}', `"Krabbelgruppe","URL":"https://example.org/${nr}"}`));
    expect(check(linked(1), linked(2), past)).toMatchObject({ states: ["4,5,6,7"], call: false });
  });

  it("fehlen darf ein Termin ab seinem Tag: Mancher Kalender lässt ihn schon am Morgen weg", () => {
    expect(pastDateKeys([{ schedule }], "2027-01-17")).toEqual(new Set(linesOf(DAYS[0] ?? "").map((l) => l.key)));
    expect(pastDateKeys([{ schedule }], "2027-01-18").size).toBe(2);
    const weekly = { kind: "weekly" as const, weekdays: ["MO" as const], start: "10:00", from: "2027-01-11" };
    expect(pastDateKeys([{ schedule: { ...weekly, skipHolidays: false } }], "2027-06-01")).toEqual(new Set());
  });
});

describe("passagesOf", () => {
  const [first, second] = [rawEvent("PEKiP"), rawEvent("Babymassage")];
  const read = {
    whole: "2026-10-05T05:00:00+02:00",
    excerpt: "a",
    lines: packKeys(["aaaaaa", "bbbbbb", NOTHING, "cccccc", "bbbbbb", "cccccc"]),
    at: ["1-3", "4-6"],
  };

  it("die Zeilen je Event und welche davon nur ihm gehören; eine Zeile ohne Inhalt zählt nicht", () => {
    // Die Zeile „bbbbbb“ steht zweimal da, bei jedem Kurs einmal
    expect(passagesOf({ events: [first, second], read })).toEqual(
      new Map([
        [first, { lines: new Set(["aaaaaa", "bbbbbb"]), own: new Set(["aaaaaa"]) }],
        [second, { lines: new Set(["cccccc", "bbbbbb"]), own: new Set(["cccccc"]) }],
      ]),
    );
  });

  it("vor Plan 0071 gelesen: keine", () => {
    expect(passagesOf({ events: [first] })).toBeUndefined();
  });
});

describe("samePassage", () => {
  const at = (lines: string, own = lines): Passage => ({ lines: new Set(lines), own: new Set(own) });
  const same = (a: Passage | undefined, b: Passage | undefined) => {
    const [there, back] = [samePassage(a, b), samePassage(b, a)];
    expect(there).toBe(back);
    return there;
  };

  it("jede Zeile der kürzeren steht auch in der längeren", () => {
    expect(same(at("abc"), at("abc"))).toBe(true);
    expect(same(at("abc"), at("abcd"))).toBe(true);
    expect(same(at("abx"), at("abcd"))).toBe(false);
  });

  it("und eine davon gehört auf beiden Seiten nur zu diesem Angebot", () => {
    expect(same(at("abc", "a"), at("abc", "ab"))).toBe(true);
    expect(same(at("abc", ""), at("abc"))).toBe(false);
    expect(same(at("abc", "a"), at("abc", "b"))).toBe(false);
  });

  it("ohne Fundstelle: nie", () => {
    expect(same(at(""), at("abc"))).toBe(false);
    expect(same(undefined, at("abc"))).toBe(false);
  });
});
