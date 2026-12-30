import { describe, expect, it } from "vitest";
import type { ZahlenFile } from "../src/zahlen/types.ts";
import { withContent, withInlineScript } from "./vite-zahlen.ts";

const EVIL = "</script><b>";
// Cast: Für den Einbau zählt nur, dass Text aus den Daten in der Seite landet
const data = {
  cities: [
    {
      id: "nuernberg",
      name: "Nürnberg",
      population: 1000,
      offers: 1,
      places: { n: 0, full: 0, free: 0, unknown: 0 },
      districts: [],
      reachCities: [],
      heat: [],
      heatSpan: ["2027-01-11", "2027-02-07"],
      ages: [],
      topics: [],
      known: Object.fromEntries(["places", "age", "price", "end", "location"].map((k) => [k, { known: 0, of: 0 }])),
      largest: { name: EVIL, offers: 1 },
      empty: [],
      gaps: [],
    },
  ],
  networks: [],
} as unknown as ZahlenFile;

describe("withContent", () => {
  it("setzt Seite und Daten ein; Text aus den Daten beendet kein Skript", () => {
    const html = withContent("<body><!--zahlen--></body>", data, "/");
    expect(html).toContain("<h1>Zwergenplan in Zahlen</h1>");
    const json = /<script type="application\/json" id="zahlen-daten">([\s\S]*?)<\/script>/.exec(html)?.[1];
    expect(JSON.parse(json ?? "")).toEqual(data);
  });
  it("ohne Platzhalter bricht der Build ab", () => {
    expect(() => withContent("<body></body>", data, "/")).toThrow(/genau einmal/);
  });
});

describe("withInlineScript", () => {
  const page = `<head><script>1</script><script type="module" crossorigin src="/x.js"></script></head><body>a</body>`;
  it("ersetzt das Modul-Skript durch ein eigenes am Ende von body", () => {
    expect(withInlineScript(page, 'x="</script>$&"')).toBe(
      `<head><script>1</script></head><body>a<script>(()=>{x="\\x3c/script>$&"})()</script>\n</body>`,
    );
  });
  it("ohne oder mit zwei Modul-Skripten bricht der Build ab", () => {
    expect(() => withInlineScript("<body></body>", "")).toThrow(/ein Modul-Skript/);
    expect(() => withInlineScript(page + page, "")).toThrow(/ein Modul-Skript/);
  });
});
