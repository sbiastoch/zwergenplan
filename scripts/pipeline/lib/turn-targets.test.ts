import { load } from "cheerio";
import { describe, expect, it } from "vitest";
import { BUTTONS, ENTRY } from "./next-page.ts";
import { addedPart, isControl, leftOver, newsIn, type TurnTarget, turnPlan, turnTargets } from "./turn-targets.ts";

const LIST = "https://verein.example.org/kurse";
/** Nummeriert wie der Browser; was `hidden` ist, bekommt keine Nummer */
const marked = (html: string) => {
  const $ = load(html, null, false);
  let keys = 0;
  $(BUTTONS)
    .filter((_, el) => $(el).attr("hidden") === undefined)
    .each((i, el) => {
      $(el).attr("data-zp", String(i));
      const unnamed = [el, ...$(el).parents().toArray()].filter((e) => $(e).attr("data-zp-key") === undefined);
      for (const e of unnamed) $(e).attr("data-zp-key", `k${keys++}`);
    });
  return $.html();
};
const targets = (html: string, over: { finalUrl?: string; first?: string } = {}) =>
  turnTargets({ html: marked(html), finalUrl: LIST, first: LIST, ...over });
const short = (list: readonly TurnTarget[]) =>
  list.map((t) =>
    [t.kind, t.page, t.bar]
      .filter((x) => x !== undefined)
      .join(" ")
      .replace(/ k\d+$/, ""),
  );
const pager = (inner: string) => `<ul class="pagination">${inner}</ul>`;

describe("turnTargets: welche Knöpfe in Frage kommen (Plan 0103, E3)", () => {
  it("Zahl, Pfeil und „Nächste Seite“ einer Leiste gehören zusammen, auch wenn jeder Eintrag „page-item“ heißt", () => {
    const html = pager(
      `<li class="page-item"><button class="page-link">1</button></li><li class="page-item"><button class="page-link">2</button></li>
       <li class="page-item"><button class="page-link" aria-label="Nächste Seite"></button></li><li><button>›</button></li>`,
    );
    expect(short(targets(html))).toEqual(["zahl 1 leiste", "zahl 2 leiste", "weiter leiste", "weiter leiste"]);
    expect(new Set(targets(html).map((t) => t.bar)).size).toBe(1);
  });

  it("zwei gleich gebaute Leisten sind zwei", () => {
    const bar = pager(`<button>2</button><button>»</button>`);
    const [a, b, c, d] = targets(`<p>Kalender</p>${bar}<p>Kurse</p>${bar}`).map((t) => t.bar);
    expect([a === b, c === d, a === c]).toEqual([true, true, false]);
  });

  it("„Nächste Seite“ außerhalb einer Leiste ist eine eigene, ein Knopf zum Nachladen heißt nach seiner Beschriftung", () => {
    const html = `<button title="Eine Seite weiter springen"></button><button>Weitere Termine laden</button>
      <a role="button">Mehr anzeigen</a><button>Mehr anzeigen</button>`;
    expect(short(targets(html))).toEqual([
      "weiter nächste seite",
      "mehr weitere termine laden",
      "mehr mehr anzeigen",
      "mehr mehr anzeigen",
    ]);
  });

  it("nicht: Unsichtbares, Pfeile und Zahlen ohne Leiste, andere Knöpfe", () => {
    expect(targets(`<button hidden>Weitere Termine laden</button>`)).toEqual([]);
    expect(targets(`<div class="slider"><button>›</button><button>2</button></div>`)).toEqual([]);
    expect(targets(`<button>Alle akzeptieren</button><button>Jetzt buchen</button>`)).toEqual([]);
  });

  it.each([
    ["Attribut", `<button disabled>Weitere Termine laden</button>`],
    ["`aria-disabled`", `<button aria-disabled="true">Weitere Termine laden</button>`],
    ["Klasse", `<a class="btn disabled" role="button">Weitere Termine laden</a>`],
    ["am Eintrag der Leiste", pager(`<li class="disabled"><button>2</button></li>`)],
  ])("nicht: abgeschaltet, %s", (_, html) => {
    expect(targets(html)).toEqual([]);
  });

  it("ein Link nur, wenn er in der Liste bleibt; `#` und `javascript:` sind Knöpfe", () => {
    expect(short(targets(pager(`<a href="?page=2">2</a><a href="/termine/2">3</a><a href="/blog/x">›</a>`)))).toEqual([
      "zahl 2 leiste",
    ]);
    const links = targets(
      `<a href="#">Mehr anzeigen</a><a href="javascript:mehr()">Mehr anzeigen</a><a href="/a">Mehr anzeigen</a>`,
    );
    expect(links.map((t) => [t.ref, t.isLink])).toEqual([
      ["0", false],
      ["1", false],
    ]);
    const second = { first: `${LIST}/1`, finalUrl: `${LIST}/1` };
    expect(targets(pager(`<a href="/kurse/2">2</a>`), second)).toMatchObject([{ page: 2, isLink: true }]);
    expect(targets(pager(`<a href="/kurse/2">›</a>`), second)).toEqual([]);
  });

  it("„Nächste Seite“ auch mit der Zahl im Pfad; führt sie woandershin, sagt es `leftOver`", () => {
    const first = "https://verein.example.org/event/1/77";
    const at = { first, finalUrl: "https://verein.example.org/event/2/77" };
    const next = (href: string) => `<a href="${href}">Nächste Seite</a>`;
    expect(short(targets(next("/event/3/77"), at))).toEqual(["weiter nächste seite"]);
    for (const href of ["/event/3/78", "/blog/2"]) expect(targets(next(href), at)).toEqual([]);
    const left = (html: string) => {
      const page = { html: marked(html), ...at };
      return leftOver({ start: page, end: page, shown: new Map() });
    };
    expect(left(next("/blog/2"))).toBe("„Nächste Seite“ führt aus der Liste");
    for (const html of [next("/event/3/77"), next("#"), `<a href="/blog">Blog</a>`]) expect(left(html)).toBeUndefined();
  });

  it("ein `div`, das „load-more“ heißt, ist ein Knopf: das innerste, und nicht das Wort in einem echten", () => {
    const more = `<div class="load-more">Mehr laden</div>`;
    const got = [
      `<div class="load-more-wrap">${more}</div>`,
      `<div class="load-more-wrap"><button>Mehr laden</button></div>`,
      `<button><span class="load-more">Mehr laden</span></button>`,
      `<input type="button" value="Mehr laden">`,
    ];
    for (const html of got) expect(short(targets(html))).toEqual(["mehr mehr laden"]);
    expect(targets(`<div class="load-more">Lädt …</div>`)).toEqual([]);
  });

  it("eine Zahl in der Beschriftung macht keinen anderen Knopf", () => {
    expect(short(targets(`<button>Weitere 8 Termine laden</button>`))).toEqual(["mehr weitere 0 termine laden"]);
  });

  it("nie ein Knopf, der ein Formular absendet, außer in einer Leiste mit `get`", () => {
    const form = (inner: string, method = "") => `<form ${method}>${inner}</form>`;
    expect(targets(form(`<button>Weitere Termine laden</button>`))).toEqual([]);
    expect(targets(`<button type="submit">Weitere Termine laden</button>`)).toEqual([]);
    expect(targets(form(`<button type="button">Weitere Termine laden</button>`))).toHaveLength(1);
    expect(targets(form(pager(`<button>2</button>`)))).toHaveLength(1);
    expect(targets(form(pager(`<button>2</button>`), `method="get"`))).toHaveLength(1);
    expect(targets(form(pager(`<button>2</button>`), `method="POST"`))).toEqual([]);
    expect(targets(form(pager(`<button formmethod="post">2</button>`)))).toEqual([]);
    const apart = `<form id="suche" method="post"></form><button form="suche">Weitere Termine laden</button>`;
    expect(targets(apart)).toEqual([]);
  });
});

describe("turnPlan: welcher Knopf als nächster (Plan 0103, E3)", () => {
  const n = (page: number, bar = "leiste 0"): TurnTarget => ({
    ref: `z${page}`,
    kind: "zahl",
    page,
    bar,
    isLink: false,
  });
  const go = (bar = "leiste 0"): TurnTarget => ({ ref: "w", kind: "weiter", bar, isLink: false });
  const more = (ref: string, bar = "mehr anzeigen"): TurnTarget => ({
    ref,
    own: ref,
    kind: "mehr",
    bar,
    isLink: false,
  });
  const ref = (p: ReturnType<ReturnType<typeof turnPlan>["next"]>) => (typeof p === "object" ? p.ref : p);

  it("in der Leiste die nächste Zahl, sonst der Pfeil", () => {
    const plan = turnPlan(1);
    const bar = [n(1), n(2), n(3), go()];
    expect(plan.next(bar)).toMatchObject({ ref: "z2", to: 2 });
    plan.pressed(true);
    expect(plan.next(bar)).toMatchObject({ ref: "z3", to: 3 });
    plan.pressed(true);
    expect(ref(plan.next(bar))).toBe("w");
  });

  it("steht die geöffnete Seite selbst zur Wahl, fängt eine zweite Leiste vorn an", () => {
    expect(ref(turnPlan(3).next([n(2), n(4), go()]))).toBe("z4");
    expect(ref(turnPlan(3).next([n(2), n(3), n(4), go()]))).toBe("z2");
  });

  it("ohne Wirkung: Die Leiste ist zu Ende, danach die nächste; am Ende ist nichts mehr übrig", () => {
    const plan = turnPlan(1);
    const all = [go(), go("leiste 1")];
    plan.next(all);
    plan.pressed(false);
    expect(ref(plan.next(all))).toBe("w");
    plan.pressed(true);
    plan.nextBar(all);
    expect(plan.next(all)).toBe("fertig");
    expect(plan.left()).toBeUndefined();
  });

  it("blieb eine Zahl oder ein Link ohne Wirkung, fehlt vielleicht etwas; bei einem Pfeil nicht", () => {
    const left = (t: TurnTarget) => {
      const plan = turnPlan(1);
      plan.next([t]);
      plan.pressed(false);
      return plan.left();
    };
    expect(left(n(2))).toBe("Seite 2 lässt sich nicht öffnen");
    expect(left({ ...go(), isLink: true })).toBe("„Nächste Seite“ lässt sich nicht öffnen");
    expect(left(go())).toBeUndefined();
  });

  it("bewirkt ein Knopf zum Nachladen nie etwas, fehlt vielleicht etwas; führte er bis hierher, ist er am Ende", () => {
    const plan = turnPlan(1);
    plan.next([more("a")]);
    plan.pressed(false);
    expect([plan.next([more("a")]), plan.left()]).toEqual(["fertig", "Ein Knopf zum Nachladen bewirkte nichts"]);
    const led = turnPlan(1);
    for (const isTurned of [true, false]) {
      led.next([more("a")]);
      led.pressed(isTurned);
    }
    expect([led.next([more("a")]), led.left()]).toEqual(["fertig", undefined]);
  });

  it("verschwindet ein Knopf, bevor er dran war, fehlt vielleicht etwas; nicht, wenn er der Zwilling des gedrückten war", () => {
    const leftWith = (before: TurnTarget[], now: TurnTarget[]) => {
      const plan = turnPlan(1);
      plan.next(before);
      plan.pressed(true);
      plan.nextBar(now);
      while (typeof plan.next(now) === "object") {
        plan.pressed(true);
        plan.nextBar(now);
      }
      return plan.left();
    };
    const GONE = "Ein Knopf verschwand, bevor er dran war";
    expect(leftWith([go(), more("a")], [])).toBe(GONE);
    expect(leftWith([go(), more("a")], [go(), more("a")])).toBeUndefined();
    // Oben und unten dieselbe Leiste: Auf der letzten Seite fehlen beide
    expect(leftWith([n(1), n(2), n(1, "leiste 1"), n(2, "leiste 1")], [])).toBeUndefined();
    expect(leftWith([n(1), n(2), n(1, "leiste 1"), n(2, "leiste 1"), n(3, "leiste 1")], [])).toBe(GONE);
  });

  it("nennt die Leiste höhere Seiten, aber nicht die nächste, und hat sie keinen Pfeil, steht das im Bericht", () => {
    const plan = turnPlan(1);
    expect([plan.next([n(1), n(5)]), plan.left()]).toEqual(["fertig", "Seite 2 lässt sich nicht öffnen"]);
    const last = turnPlan(3);
    expect([last.next([n(1), n(2)]), last.left()]).toEqual(["fertig", undefined]);
  });

  it("wechselt die Leiste, sagt er das vorher", () => {
    const plan = turnPlan(1);
    plan.next([go(), more("a")]);
    plan.pressed(true);
    expect(plan.next([more("a")])).toBe("leiste-zu-ende");
    expect(ref(plan.next([more("a")]))).toBe("a");
  });

  it("gleich beschriftete Knöpfe der Reihe nach, einzelne zuerst", () => {
    const plan = turnPlan(1);
    const all = [more("a"), more("b"), more("c", "weitere termine")];
    expect(ref(plan.next(all))).toBe("c");
    plan.pressed(false);
    expect(ref(plan.next(all))).toBe("a");
    // Knopf „a“ bewirkt nichts und bleibt stehen, dann „b“
    plan.pressed(false);
    expect(ref(plan.next(all))).toBe("b");
    plan.pressed(true);
    expect(ref(plan.next(all))).toBe("b");
  });

  it("hört die Liste hinter dem ersten auf und er steht noch da, kommt der zweite dran", () => {
    const plan = turnPlan(1);
    const both = [more("a"), more("b")];
    plan.next(both);
    plan.pressed(true);
    plan.nextBar(both);
    expect(ref(plan.next(both))).toBe("b");
    plan.pressed(true);
    plan.nextBar(both);
    expect([plan.next(both), plan.left()]).toEqual(["fertig", undefined]);
  });

  it("schaltet das Skript den ersten ab, sobald seine Liste zu Ende ist, kommt der zweite dran", () => {
    const plan = turnPlan(1);
    plan.next([more("a"), more("b")]);
    plan.pressed(true);
    plan.next([more("a"), more("b")]);
    plan.pressed(false);
    expect(ref(plan.next([more("b")]))).toBe("b");
    // Ebenso, wenn schon der Inhalt sagte, dass nichts mehr kommt
    const other = turnPlan(1);
    for (let i = 0; i < 2; i++) {
      other.next([more("a"), more("b")]);
      other.pressed(true);
    }
    other.nextBar([more("b")]);
    expect(ref(other.next([more("b")]))).toBe("b");
  });

  it("baut das Skript die Knöpfe neu, bleibt der erledigte erledigt; fehlt einer, gilt der übrige als offen", () => {
    const plan = turnPlan(1);
    plan.next([more("a"), more("b")]);
    plan.pressed(false);
    expect(ref(plan.next([more("c"), more("d")]))).toBe("d");
    plan.pressed(false);
    expect(plan.next([more("e"), more("f")])).toBe("fertig");
    const fewer = turnPlan(1);
    fewer.next([more("a"), more("b")]);
    fewer.pressed(false);
    expect(ref(fewer.next([more("c")]))).toBe("c");
  });

  it("öffnete der Browser Seite 3 und zeigt die Leiste sie als Knopf, geht es nach Bekanntem dort weiter", () => {
    const plan = turnPlan(3);
    const bar = [n(1), n(2), n(3), n(4)];
    expect(ref(plan.next(bar))).toBe("z2");
    plan.pressed(true);
    plan.nextBar(bar);
    expect(ref(plan.next(bar))).toBe("z4");
    plan.pressed(true);
    plan.nextBar(bar);
    expect(plan.next(bar)).toBe("fertig");
  });

  it("verschwindet er nach dem Klick, ist es einer je Karte: Dann ist die Gruppe zu Ende, und der Bericht nennt den Rest", () => {
    const plan = turnPlan(1);
    plan.next([more("a"), more("b"), more("c")]);
    plan.pressed(true);
    plan.nextBar([more("b"), more("c")]);
    expect([plan.next([more("b"), more("c")]), plan.left()]).toEqual([
      "fertig",
      "2 Knöpfe „mehr anzeigen“ nicht gedrückt",
    ]);
  });
});

describe("turnPlan: Leisten, die verschwinden oder neu entstehen (Plan 0103, E3)", () => {
  const bar = (key: string, shape: string, ...pages: number[]): TurnTarget[] =>
    pages.map((page) => ({ ref: `${key}/${page}`, kind: "zahl", page, bar: key, shape, isLink: false }));
  const press = (plan: ReturnType<typeof turnPlan>, targets: TurnTarget[]) => {
    const t = plan.next(targets);
    plan.pressed(true);
    return typeof t === "object" ? t.ref : t;
  };

  it("bei jedem Klick neu gebaut, bleibt es dieselbe Leiste", () => {
    const plan = turnPlan(1);
    const refs = [1, 2, 3].map((n) => press(plan, bar(`k${n}`, "pager", 1, 2, 3, 4)));
    expect(refs).toEqual(["k1/2", "k2/3", "k3/4"]);
  });

  it("verschwindet die obere, behält die untere ihren Stand", () => {
    const plan = turnPlan(1);
    const [upper, lower] = [bar("a", "pager", 1, 2), bar("b", "pager", 1, 2)];
    expect(press(plan, [...upper, ...lower])).toBe("a/2");
    expect(plan.next(lower)).toBe("leiste-zu-ende");
    expect([press(plan, lower), plan.next(lower), plan.left()]).toEqual(["b/2", "fertig", undefined]);
  });

  it("neu gebaut sagt die Bauart, welche übrig ist; bei zwei gleichen bleibt es unklar", () => {
    const pickAfter = (shapeA: string, shapeB: string) => {
      const plan = turnPlan(1);
      press(plan, [...bar("a", shapeA, 1, 2), ...bar("b", shapeB, 1, 2)]);
      const left = bar("c", shapeB, 1, 2);
      return [plan.next(left), plan.next(left)]
        .map((t) => (typeof t === "object" ? t.ref : t))
        .concat(plan.left() ?? "");
    };
    expect(pickAfter("kalender", "kurse")).toEqual(["leiste-zu-ende", "c/2", ""]);
    expect(pickAfter("pager", "pager").at(-1)).toContain("Eine Blätterleiste verschwand");
  });

  it("`again` nennt denselben Knopf in einem neueren Stand", () => {
    const plan = turnPlan(1);
    plan.next(bar("a", "pager", 1, 2));
    expect(plan.again(bar("b", "pager", 1, 2, 3))?.ref).toBe("b/2");
    expect(plan.again([])).toBeUndefined();
  });
});

describe("leftOver: Endet die Liste, obwohl noch etwas weiterführt? (Plan 0103, E3)", () => {
  const more = (attributes = "") => `<button ${attributes}>Weitere Termine laden</button>`;
  const left = (html: string, shown: Record<string, string[]> = {}, before = "") => {
    const page = (body: string) => ({ html: marked(body), finalUrl: LIST, first: LIST });
    return leftOver({ start: page(before), end: page(html), shown: new Map(Object.entries(shown)) });
  };
  const HIDDEN = "Ein Knopf ist nicht sichtbar";

  it("in einem Reiter, der zu ist, auch neben einem Knopf, den der Lauf drückte", () => {
    expect(left(more("hidden"))).toBe(HIDDEN);
    expect(left(`${more()}${more("hidden")}`)).toBe(HIDDEN);
    expect(left(`<button hidden>Nächste Seite</button>`)).toBe(HIDDEN);
    const bar = pager(`<button hidden>1</button><button hidden>2</button><button hidden>›</button>`);
    expect(left(bar)).toBe(HIDDEN);
  });

  it("nicht, was man vorher sah und die Website auf der letzten Seite ausblendet, auch neu gebaut", () => {
    expect(left(more(`hidden data-zp-key="k9"`))).toBeUndefined();
    const label = "weitere termine laden";
    expect(left(more("hidden"), { [label]: ["alt"] })).toBeUndefined();
    expect(left(more("hidden") + more("hidden"), { [label]: ["alt"] })).toBe(HIDDEN);
    // War es von Anfang an verborgen, ist es nicht der Knopf, der gerade verschwand
    expect(left(more("hidden"), { [label]: ["alt"] }, more() + more("hidden"))).toBe(HIDDEN);
    expect(left(pager(`<button>1</button><button hidden>›</button>`))).toBeUndefined();
  });

  it("nicht die verborgene Leiste fürs Handy, wenn sie dasselbe tut wie die sichtbare", () => {
    const bar = (tail: string, wrap = "") =>
      `<div ${wrap}>${pager(["1", "2", "›"].map((t) => `<button ${tail.replace("#", t)}>${t}</button>`).join(""))}</div>`;
    const hidden = (tail: string) => bar(`hidden ${tail}`);
    expect(left(bar(`onclick="seite('#')"`) + hidden(`onclick="seite('#')"`))).toBeUndefined();
    expect(left(more(`data-liste="kurse"`) + more(`hidden data-liste="kurse"`))).toBeUndefined();
    const links = pager(["1", "2", "›"].map((t) => `<a href="#">${t}</a>`).join(""));
    expect(left(links + links.replaceAll("<a", "<a hidden"))).toBe(HIDDEN);
    // Eine andere Liste, oder das HTML sagt nicht, was der Knopf tut: Dann steht er im Bericht
    expect(left(bar(`onclick="seite('#')"`) + hidden(`onclick="treffen('#')"`))).toBe(HIDDEN);
    expect(left(bar("") + hidden(""))).toBe(HIDDEN);
    expect(left(bar(`class="a"`) + hidden(`class="a"`))).toBe(HIDDEN);
  });

  it("sendet er ein Formular ab, steht das da; Abgeschaltetes und andere Links zählen nicht", () => {
    expect(left(`<form method="post">${more()}</form>`)).toBe("Der Knopf sendet ein Formular ab");
    expect(left(more("hidden disabled"))).toBeUndefined();
    expect(left(`<a href="/blog" hidden>Weitere Veranstaltungen</a>`)).toBeUndefined();
    expect(left(pager(`<button hidden>1</button>`))).toBeUndefined();
  });
});

describe("Was sich mit jedem Klick ändert und was nicht (Plan 0103, E6)", () => {
  it.each(["20 von 48 Angeboten", "1–20 von 434", "Seite 1 von 5", "3/12", "10/48", "Weitere Termine laden", "Lädt …"])(
    "Zähler oder Knopf: %s",
    (line) => expect(isControl(line)).toBe(true),
  );
  it.each(["02/2027", "6/12 Monate", "3 von 8 Plätzen", "0 von 12 Monaten", "02/27", "10/27", "12/28", "Kurs 1 von 5"])(
    "Inhalt: %s",
    (line) => expect(isControl(line)).toBe(false),
  );

  it("ein neuer Tag ist vielleicht nur der Kopf des Kalenders, fünf neue Namen sind sicher die nächste Seite", () => {
    const before = "Turnen\n11.01.2027, 9:00 Uhr\nStand 08:47:33";
    const week = ["Mo 18.01.", "Di 19.01.", "Mi 20.01.", "Do 21.01.", "Fr 22.01.", "Samstag, 23. Januar"].join("\n");
    expect(newsIn(`${before}\nSingen\n12.01.2027`, before)).toBe("vielleicht");
    expect(newsIn(`${week}\nFehler beim Laden`, before)).toBe("vielleicht");
    expect(newsIn("Singen\nMalen\nTanzen\nKochen\nBasteln", before)).toBe("sicher");
    expect(newsIn("Fehler beim Laden\nBitte später noch einmal\n3 von 5", before)).toBe("nichts");
    expect(newsIn("Lädt …\n".repeat(9), before)).toBe("nichts");
    expect(newsIn(before.replace("08:47:33", "08:47:36"), before)).toBe("nichts");
  });
});

describe("addedPart: Beim Anhängen nur das Neue (Plan 0103, E6)", () => {
  const HEAD = ["Verein Beispiel", "Unsere Kurse"];
  const FOOT = ["Hauptstraße 1", "90402 Nürnberg", "Impressum", "Datenschutz", "Kontakt", "Sommerfest 01.06.2027"];
  const course = (name: string, day: string) => [name, `${day}, 10:00 Uhr`, "Saal"];
  const page = (...rows: string[]) => ["## TEXT", ...HEAD, "", ...rows, ...FOOT].join("\n");
  const [a, b, c] = [course("Turnen", "11.01.2027"), course("Singen", "12.01.2027"), course("Malen", "13.01.2027")];

  it("angehängt: das Neue mit ein paar Zeilen davor und dahinter", () => {
    const part = addedPart(page(...a, ...b), page(...a, ...b, ...c));
    expect(part?.own).toBe(c.join("\n"));
    expect(part?.text.split("\n")).toEqual([...[...a, ...b].slice(-ENTRY), ...c, ...FOOT.slice(0, ENTRY)]);
  });

  it("auch wenn der Zähler wechselt und der Knopf am Ende verschwindet oder anders heißt", () => {
    const before = page(...a, "20 von 48 Angeboten", "Weitere Termine laden");
    expect(addedPart(before, page(...a, ...b, "40 von 48 Angeboten", "Weitere Termine laden"))?.own).toBe(b.join("\n"));
    expect(addedPart(before, page(...a, ...b, "48 von 48 Angeboten"))?.own).toBe(b.join("\n"));
    expect(addedPart(before, page(...a, ...b, "Weniger anzeigen"))?.own).toBe(b.join("\n"));
    expect(addedPart(page(...a, "Lädt …"), page(...a, ...b))?.own).toBe(b.join("\n"));
  });

  it("beginnt der neue Kurs wie der Abschnitt dahinter, behält er seinen Titel", () => {
    const end = ["Turnen", "bei jedem Wetter"];
    const part = addedPart(page(...a, ...end), page(...a, "Turnen", "14.01.2027, 9:00 Uhr", ...end));
    expect(part?.text).toContain("Turnen\n14.01.2027, 9:00 Uhr");
  });

  it("ersetzt statt angehängt: Es gilt der ganze Stand", () => {
    expect(addedPart(page(...a), page(...b))).toBeUndefined();
    expect(addedPart(page(...a), page(...b, ...c))).toBeUndefined();
    const club = (n: number) => `Miniclub, Kurs Nr. ${n}, 1–2 Monate, Montag, 9:00 Uhr`;
    expect(addedPart(page(club(1)), page(club(2)))).toBeUndefined();
    expect(addedPart(page("Kurs 1 von 5", ...a), page("Kurs 2 von 5", ...a))).toBeUndefined();
  });

  it("nichts dazu ist kein Anhang", () => {
    expect(addedPart(page(...a, "1 von 3 Seiten"), page(...a, "2 von 3 Seiten"))).toBeUndefined();
    expect(addedPart(page(...a, ...b), page(...a))).toBeUndefined();
  });
});
