import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type TempRepo, tempRepo } from "../../lib/temp-repo.ts";
import { DiscoverState, emptyState } from "../lib/discover-state.ts";
import { publishDiscover } from "./discover-git.ts";

const repos: TempRepo[] = [];
afterEach(() => {
  for (const r of repos.splice(0)) r.remove();
});

const write = (dir: string, path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};

const url = (id: string, page: string) => `https://${id}.example.org/${page}`;
const provider = (id: string, pages: readonly string[]) => [
  `- id: ${id}`,
  "  role: anbieter",
  "  programme:",
  ...pages.map((p) => `    - { url: ${url(id, p)}, kind: html }`),
];
const appendedTo = (id: string, page: string) => [
  `    - url: ${url(id, page)}`,
  "      kind: html",
  "      use: termine",
  "      auto: 2026-11-01",
];
const yaml = (...blocks: string[][]) => `${blocks.flat().join("\n")}\n`;
const START = yaml(provider("eins", ["a"]), provider("zwei", ["a"]));

const STATE = "data/discover/nuernberg.json";
const stateText = (o: Partial<DiscoverState>) => `${JSON.stringify({ ...emptyState("nuernberg"), ...o }, null, 1)}\n`;
const rejected = (id: string, page: string) => ({
  url: url(id, page),
  anbieter: id,
  grund: "falsche Gruppe",
  datum: "2026-11-01",
});
const message = (id: string, pages: readonly string[]) =>
  [
    `data: Programmseite für ${id} (${pages.length})`,
    "",
    ...pages.flatMap((p) => [`Seite: ${url(id, p)} (html)`, `Neu: „Kurs ${p}“ ab 2. November 2026`]),
    "",
    "Plan 0049, E3 (pnpm pipeline pflege)",
  ].join("\n");

/** Ein Pflegelauf: hängt zwei Seiten bei „eins“ und eine bei „zwei“ an, dazu Zustand und Kosten */
function setup(start = START, ...info: string[]) {
  const origin = tempRepo("zp-again-origin-");
  const work = tempRepo("zp-again-work-");
  repos.push(origin, work);
  write(origin.dir, ".gitattributes", readFileSync(new URL("../../../.gitattributes", import.meta.url), "utf8"));
  write(origin.dir, "data/providers.yaml", start);
  write(origin.dir, "data/kosten.csv", "kopf\nalt\n");
  write(origin.dir, STATE, stateText({}));
  origin.git("add", "-A");
  origin.git("commit", "-qm", "start");
  origin.git("branch", "-M", "main");
  origin.git("checkout", "-q", "-b", "parken");
  work.git("remote", "add", "origin", origin.dir);
  work.git("fetch", "-q", "origin");
  work.git("checkout", "-q", "-B", "main", "origin/main");
  const one = [...provider("eins", ["a"]), ...appendedTo("eins", "b"), ...appendedTo("eins", "c")];
  const two = [...provider("zwei", ["a"]), ...info];
  write(work.dir, "data/providers.yaml", yaml(one, two));
  work.git("commit", "-qam", message("eins", ["b", "c"]));
  write(work.dir, "data/providers.yaml", yaml(one, [...two, ...appendedTo("zwei", "b")]));
  work.git("commit", "-qam", message("zwei", ["b"]));
  write(work.dir, STATE, stateText({ gepflegt: [{ anbieter: "eins", datum: "2026-11-01" }] }));
  write(work.dir, "data/kosten.csv", "kopf\nalt\npflege\n");
  work.git("commit", "-qam", "data: Pflege 2026-11-01 (3 Seiten angehängt)");
  const onMain = (files: Record<string, string>) => {
    origin.git("checkout", "-q", "main");
    for (const [path, text] of Object.entries(files)) write(origin.dir, path, text);
    origin.git("add", "-A");
    origin.git("commit", "-qm", "von Hand");
    origin.git("checkout", "-q", "parken");
  };
  const publish = (o: { validate?: () => void } = {}) =>
    publishDiscover({
      git: (args) => work.git(...args).trim(),
      root: work.dir,
      lauf: "pflege",
      validate: o.validate ?? (() => {}),
      wait: () => {},
    });
  const catalog = () => origin.git("show", "main:data/providers.yaml");
  const state = () => DiscoverState.parse(JSON.parse(origin.git("show", `main:${STATE}`)));
  const texts = () =>
    origin
      .git("log", "--format=%B%x1e", "main")
      .split("\x1e")
      .map((t) => t.trim());
  return { origin, work, onMain, publish, catalog, state, texts };
}

describe("appendAgain (Plan 0104, E7)", () => {
  it("ohne Konflikt und ohne Einwand bleiben die Commits, wie sie sind", () => {
    const s = setup();
    s.onMain({ "docs/notiz.md": "neu\n" });
    expect(s.publish().changed).toEqual(["eins", "zwei"]);
    expect(s.texts().slice(0, 3)).toEqual([
      "data: Pflege 2026-11-01 (3 Seiten angehängt)",
      message("zwei", ["b"]),
      message("eins", ["b", "c"]),
    ]);
  });

  it("Konflikt an einem Anbieter: Die Seite, die schon dort steht, fällt weg, alle übrigen kommen an", () => {
    const s = setup();
    // dieselbe Seite von Hand, dazu ein Hinweis: git kann das nicht zusammenführen
    const byHand = `    - { url: ${url("eins", "b")}, kind: html, hint: nur mit Baby }`;
    s.onMain({
      "data/providers.yaml": yaml([...provider("eins", ["a"]), byHand], provider("zwei", ["a"])),
      "data/kosten.csv": "kopf\nalt\nnacht\n",
    });
    const r = s.publish();
    expect(r).toMatchObject({ pushed: true, changed: ["eins", "zwei"] });
    expect(s.catalog()).toBe(
      yaml(
        [...provider("eins", ["a"]), byHand, ...appendedTo("eins", "c")],
        [...provider("zwei", ["a"]), ...appendedTo("zwei", "b")],
      ),
    );
    expect(s.texts().slice(0, 4)).toEqual([
      "data: Pflege 2026-11-01 (2 Seiten angehängt)",
      message("zwei", ["b"]),
      message("eins", ["c"]),
      "von Hand",
    ]);
    expect(r.commits.map((c) => c.message)).toEqual(s.texts().slice(0, 3).reverse());
    expect(s.origin.git("show", "main:data/kosten.csv")).toBe("kopf\nalt\nnacht\npflege\n");
    expect(s.state().gepflegt).toEqual([{ anbieter: "eins", datum: "2026-11-01" }]);
    expect(s.work.git("status", "--porcelain")).toBe("");
  });

  it("fehlt der Anbieter inzwischen, fallen nur seine Seiten weg", () => {
    const s = setup();
    s.onMain({ "data/providers.yaml": yaml(provider("zwei", ["a"])) });
    expect(s.publish().changed).toEqual(["zwei"]);
    expect(s.catalog()).toBe(yaml([...provider("zwei", ["a"]), ...appendedTo("zwei", "b")]));
  });

  it("während des Laufs abgelehnt: bleibt abgelehnt, und die Seite kommt nicht in den Katalog, ohne Konflikt", () => {
    const s = setup();
    s.onMain({ [STATE]: stateText({ abgelehnt: [rejected("eins", "c")] }) });
    expect(s.publish().changed).toEqual(["eins", "zwei"]);
    expect(s.catalog()).not.toContain(url("eins", "c"));
    expect(s.catalog()).toContain(url("eins", "b"));
    expect(s.state()).toMatchObject({
      abgelehnt: [rejected("eins", "c")],
      gepflegt: [{ anbieter: "eins", datum: "2026-11-01" }],
    });
  });

  it("während des Laufs abgelehnt, mit Konflikt im Zustand", () => {
    const s = setup();
    s.onMain({
      [STATE]: stateText({
        abgelehnt: [rejected("zwei", "b")],
        gepflegt: [{ anbieter: "zwei", datum: "2026-10-25" }],
      }),
    });
    expect(s.publish().changed).toEqual(["eins"]);
    expect(s.catalog()).not.toContain(url("zwei", "b"));
    expect(s.state()).toMatchObject({
      abgelehnt: [rejected("zwei", "b")],
      gepflegt: [{ anbieter: "eins", datum: "2026-11-01" }],
    });
  });

  it.each([
    ["ohne Konflikt", {}],
    [
      "mit Konflikt",
      { "data/discover/nuernberg.json": stateText({ gepflegt: [{ anbieter: "zwei", datum: "2026-10-25" }] }) },
    ],
  ])("wird ein Anbieter während des Laufs stillgelegt, fallen nur seine Seiten weg, %s", (_, more) => {
    const s = setup();
    const resting = ["- id: eins", "  role: anbieter", "  skipCrawl: zieht um", ...provider("eins", ["a"]).slice(2)];
    s.onMain({ "data/providers.yaml": yaml(resting, provider("zwei", ["a"])), ...more });
    expect(s.publish().changed).toEqual(["zwei"]);
    expect(s.catalog()).toBe(yaml(resting, [...provider("zwei", ["a"]), ...appendedTo("zwei", "b")]));
    expect(s.state().gepflegt).toEqual([{ anbieter: "eins", datum: "2026-11-01" }]);
  });

  it("nahm main die Seite inzwischen bei einem anderen Anbieter auf, kommt sie nicht doppelt hinein", () => {
    const s = setup();
    const other = [...provider("drei", ["a"]), `    - { url: ${url("zwei", "b")}, kind: html }`];
    s.onMain({ "data/providers.yaml": yaml(other, provider("eins", ["a"]), provider("zwei", ["a"])) });
    expect(s.publish().changed).toEqual(["eins"]);
    expect(s.catalog().split(url("zwei", "b"))).toHaveLength(2);
  });

  describe("Seite, die der Anbieter schon als Info-Seite hat (Plan 0101)", () => {
    const info = `    - { url: ${url("zwei", "b")}, kind: html, use: info }`;
    const start = yaml(provider("eins", ["a"]), [...provider("zwei", ["a"]), info]);
    const two = [...provider("zwei", ["a"]), info];

    it.each([
      ["ohne Konflikt", {}],
      ["mit Konflikt", { "data/kosten.csv": "kopf\nalt\nnacht\n" }],
    ])("kommt als Terminseite an, der Info-Eintrag bleibt (%s)", (_, files) => {
      const s = setup(start, info);
      s.onMain({ "docs/notiz.md": "neu\n", ...files });
      expect(s.publish().changed).toEqual(["eins", "zwei"]);
      expect(s.catalog()).toContain(yaml([...two, ...appendedTo("zwei", "b")]));
    });

    it("nahm main sie inzwischen selbst als Terminseite auf, kommt sie nicht doppelt hinein", () => {
      const s = setup(start, info);
      const byHand = `    - { url: ${url("zwei", "b")}, kind: html }`;
      s.onMain({ "data/providers.yaml": yaml(provider("eins", ["a"]), [...two, byHand]) });
      expect(s.publish().changed).toEqual(["eins"]);
    });

    it("sperrte main sie inzwischen, bleibt sie gesperrt", () => {
      const s = setup(start, info);
      const closed = `    - { url: ${url("zwei", "b")}, kind: html, use: info, blocked: { reason: robots } }`;
      const now = yaml(provider("eins", ["a"]), [...provider("zwei", ["a"]), closed]);
      s.onMain({ "data/providers.yaml": now });
      expect(s.publish().changed).toEqual(["eins"]);
      expect(s.catalog()).not.toContain(yaml(appendedTo("zwei", "b")));
    });

    it("nahm main sie inzwischen bei einem anderen Anbieter auf, auch nicht", () => {
      const s = setup(start, info);
      const other = [...provider("drei", ["a"]), `    - { url: ${url("zwei", "b")}, kind: html }`];
      s.onMain({ "data/providers.yaml": yaml(other, provider("eins", ["a"]), two) });
      expect(s.publish().changed).toEqual(["eins"]);
    });
  });

  it("ein Feld im Zustand auf main, das der Code des Laufs nicht kennt, hält ihn nicht auf", () => {
    const s = setup();
    const { region: _, ...rest } = emptyState("fuerth");
    s.onMain({ "data/discover/fuerth.json": JSON.stringify({ region: "fuerth", ...rest, neuesFeld: 1 }) });
    expect(s.publish().changed).toEqual(["eins", "zwei"]);
  });

  it("ein Einwand, der erst vor dem zweiten Versuch kommt, zählt auch", () => {
    const s = setup();
    let n = 0;
    const validate = () => {
      if (++n === 1) s.onMain({ [STATE]: stateText({ abgelehnt: [rejected("eins", "b"), rejected("eins", "c")] }) });
    };
    expect(s.publish({ validate }).changed).toEqual(["zwei"]);
    expect(n).toBe(2);
    expect(s.catalog()).toBe(yaml(provider("eins", ["a"]), [...provider("zwei", ["a"]), ...appendedTo("zwei", "b")]));
  });

  it("Prüfung nach dem Nachholen rot: nichts gepusht", () => {
    const s = setup();
    const before = s.origin.git("rev-parse", "main");
    const validate = () => {
      throw new Error("ID doppelt");
    };
    expect(() => s.publish({ validate })).toThrow(/ID doppelt/);
    expect(s.origin.git("rev-parse", "main")).toBe(before);
  });
});

describe("appendAgain nach dem Entdecken (Plan 0104, E7)", () => {
  interface Find {
    region: "nuernberg" | "duesseldorf";
    id: string;
    page?: string;
  }
  const found = ({ id, page }: Find) => [
    `- id: ${id}`,
    `  publicId: ${id.padEnd(8, "0")}`,
    "  role: anbieter",
    `  url: ${url(id, "start")}`,
    "  programme:",
    `    - url: ${page ?? url(id, "kurse")}`,
    "      kind: html",
    "      use: termine",
    "      auto: 2026-11-01",
  ];
  const rawText = (id: string) => `{\n  "version": 2,\n  "units": { "${id}": {} }\n}\n`;

  /** Entdecken-Läufe vom selben Stand aus: je Fund ein Commit, am Ende Zustand und Kosten */
  function discover(...runs: Find[][]) {
    const origin = tempRepo("zp-discover-origin-");
    repos.push(origin);
    write(origin.dir, ".gitattributes", readFileSync(new URL("../../../.gitattributes", import.meta.url), "utf8"));
    write(origin.dir, "data/providers.yaml", START);
    write(origin.dir, "data/kosten.csv", "kopf\nalt\n");
    write(origin.dir, STATE, stateText({}));
    origin.git("add", "-A");
    origin.git("commit", "-qm", "start");
    origin.git("branch", "-M", "main");
    origin.git("checkout", "-q", "-b", "parken");
    const publish = runs.map((finds, n) => {
      const work = tempRepo("zp-discover-work-");
      repos.push(work);
      work.git("remote", "add", "origin", origin.dir);
      work.git("fetch", "-q", "origin");
      work.git("checkout", "-q", "-B", "main", "origin/main");
      for (const [i, f] of finds.entries()) {
        write(work.dir, "data/providers.yaml", START + yaml(...finds.slice(0, i + 1).map(found)));
        write(work.dir, `data/raw/${f.id}.json`, rawText(f.id));
        work.git("add", "-A");
        work.git("commit", "-qm", `data: neuer Anbieter ${f.id} (${f.region})`);
      }
      const region = finds[0]?.region ?? "nuernberg";
      write(work.dir, `data/discover/${region}.json`, `${JSON.stringify(emptyState(region), null, 2)}\n`);
      write(work.dir, "data/kosten.csv", `kopf\nalt\nlauf ${n}\n`);
      work.git("add", "-A");
      work.git("commit", "-qm", `data: Entdecken 2026-11-01 (${region}: ${finds.length} neu)`);
      return () =>
        publishDiscover({
          git: (args) => work.git(...args).trim(),
          root: work.dir,
          validate: () => {},
          wait: () => {},
        });
    });
    const show = (path: string) => origin.git("show", `main:${path}`);
    const onMain = (path: string, text: string) => {
      origin.git("checkout", "-q", "main");
      write(origin.dir, path, text);
      origin.git("add", "-A");
      origin.git("commit", "-qm", "von Hand");
      origin.git("checkout", "-q", "parken");
    };
    const subjects = () => origin.git("log", "--reverse", "--format=%s", "main").trim().split("\n");
    return { origin, publish, show, onMain, subjects };
  }

  it("zwei Netze zugleich: Beide hängen am Ende des Katalogs an, beide kommen ganz an", () => {
    const first: Find[] = [
      { region: "nuernberg", id: "drei" },
      { region: "nuernberg", id: "vier" },
    ];
    const second: Find[] = [{ region: "duesseldorf", id: "fuenf" }];
    const s = discover(first, second);
    expect(s.publish.map((p) => p().changed)).toEqual([["drei", "vier"], ["fuenf"]]);
    expect(s.show("data/providers.yaml")).toBe(START + yaml(...[...first, ...second].map(found)));
    for (const { id } of [...first, ...second]) expect(s.show(`data/raw/${id}.json`)).toBe(rawText(id));
    expect(s.show("data/kosten.csv")).toBe("kopf\nalt\nlauf 0\nlauf 1\n");
    expect(s.show("data/discover/duesseldorf.json")).toContain("duesseldorf");
    expect(s.subjects()).toEqual([
      "start",
      "data: neuer Anbieter drei (nuernberg)",
      "data: neuer Anbieter vier (nuernberg)",
      "data: Entdecken 2026-11-01 (nuernberg: 2 neu)",
      "data: neuer Anbieter fuenf (duesseldorf)",
      "data: Entdecken 2026-11-01 (duesseldorf: 1 neu)",
    ]);
  });

  it.each([
    ["dieselbe ID", { id: "drei" }],
    ["dieselbe Programmseite", { id: "anders", page: url("drei", "kurse") }],
  ])("fand ein anderer Lauf denselben Anbieter, zählt der erste: %s", (_, same) => {
    const s = discover(
      [{ region: "nuernberg", id: "drei" }],
      [
        { region: "duesseldorf", ...same },
        { region: "duesseldorf", id: "vier" },
      ],
    );
    expect(s.publish.map((p) => p().changed)).toEqual([["drei"], ["vier"]]);
    expect(s.show("data/providers.yaml")).toBe(
      START + yaml(...["drei", "vier"].map((id) => found({ region: "nuernberg", id }))),
    );
    expect(s.subjects().at(-1)).toBe("data: Entdecken 2026-11-01 (duesseldorf: 1 neu)");
  });

  it("ist nur die ID inzwischen vergeben, wartet der Anbieter als Klärfall", () => {
    const s = discover([
      { region: "duesseldorf", id: "drei" },
      { region: "duesseldorf", id: "vier" },
    ]);
    const other = yaml(provider("drei", ["ganz-anders"]));
    s.onMain("data/providers.yaml", START + other);
    expect(s.publish[0]?.().changed).toEqual(["vier"]);
    expect(s.show("data/providers.yaml")).toBe(START + other + yaml(found({ region: "duesseldorf", id: "vier" })));
    const { klaerfaelle } = DiscoverState.parse(JSON.parse(s.show("data/discover/duesseldorf.json")));
    expect(klaerfaelle).toMatchObject([{ url: url("drei", "start"), grund: "ID drei inzwischen vergeben", anzahl: 0 }]);
  });

  it.each([
    ["URL", { url: url("drei", "start") }],
    ["ID", { url: "https://anders.example.org/", id: "drei" }],
    ["publicId", { url: "https://anders.example.org/", publicId: "drei0000" }],
  ])("während des Laufs abgelehnt, ohne Konflikt: %s", (_, what) => {
    const s = discover([
      { region: "duesseldorf", id: "drei" },
      { region: "duesseldorf", id: "vier" },
    ]);
    const no = { ...what, name: "Drei", grund: "falsch", datum: "2026-11-01" };
    s.onMain(STATE, stateText({ abgelehnt: [no] }));
    expect(s.publish[0]?.().changed).toEqual(["vier"]);
    expect(s.show("data/providers.yaml")).not.toContain("drei");
    expect(() => s.show("data/raw/drei.json")).toThrow();
  });
});
