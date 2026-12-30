/**
 * Vite-Plugin für „Zwergenplan in Zahlen“ (Plan 0090, E1, E2; ADR 0059): baut nach dem App-Bundle `zahlen/index.html`
 * aus `src/zahlen/` und `public/data/zahlen.json` (scripts/build-data.ts). Ein eigener Build, damit die Seite mit dem
 * Start der App nichts teilt außer den Schriftdateien, die denselben Hash bekommen.
 *
 * Das Skript steht in der Seite: Es kann nicht einzeln ausfallen und wählt die Stadt vor dem ersten Zeichnen.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { build, type Plugin, type ResolvedConfig } from "vite";
import { STATS_PATH } from "../src/domain/share.ts";
import { firstChoice, page } from "../src/zahlen/render.ts";
import type { ZahlenFile } from "../src/zahlen/types.ts";

const MARK = "<!--zahlen-->";
/** Skript der Seite, gepackt; größer hieße, dass etwas aus der App mitgekommen ist */
const MAX_SCRIPT_BYTES = 10_000;

/** In `<script>` beendet nur `</script` oder `<!--` den Text; in JSON steht `<` nur in Zeichenketten */
const safeJson = (data: ZahlenFile) => JSON.stringify(data).replaceAll("<", "\\u003c");
const safeScript = (code: string) => code.replace(/<(?=\/script|!--)/gi, "\\x3c");

/** Setzt die fertige Seite samt Daten an die Stelle des Platzhalters */
export function withContent(html: string, data: ZahlenFile, base: string): string {
  if (html.split(MARK).length !== 2) throw new Error(`vite-zahlen: ${MARK} muss genau einmal in index.html stehen`);
  const content = `${page(data, firstChoice(data), base)}\n<script type="application/json" id="zahlen-daten">${safeJson(data)}</script>`;
  return html.replace(MARK, () => content);
}

/** Holt das eine Modul-Skript aus dem Kopf ans Ende von `<body>`, als Teil der Seite */
export function withInlineScript(html: string, code: string): string {
  const tags = html.match(/<script type="module"[^>]*><\/script>/g) ?? [];
  const [tag] = tags;
  if (!tag || tags.length !== 1) throw new Error(`vite-zahlen: ein Modul-Skript erwartet, gefunden: ${tags.length}`);
  return html.replace(tag, "").replace("</body>", () => `<script>(()=>{${safeScript(code)}})()</script>\n</body>`);
}

export function zahlenPage(): Plugin {
  let config: ResolvedConfig | undefined;
  return {
    name: "zwergenplan-zahlen",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async writeBundle() {
      if (!config) throw new Error("vite-zahlen: Konfiguration fehlt");
      const { base, root, publicDir, build: app } = config;
      // Cast begründet: eigene Build-Ausgabe von build-data.ts
      const data = JSON.parse(readFileSync(resolve(publicDir, "data/zahlen.json"), "utf8")) as ZahlenFile;
      const result = await build({
        configFile: false,
        envDir: false,
        publicDir: false,
        root: resolve(root, "src/zahlen"),
        base,
        logLevel: "warn",
        plugins: [
          {
            name: "zwergenplan-zahlen-inhalt",
            transformIndexHtml: { order: "pre", handler: (html) => withContent(html, data, base) },
          },
        ],
        build: {
          write: false,
          target: "es2023",
          modulePreload: { polyfill: false },
          rolldownOptions: {
            output: {
              // gleiche Schriftdatei wie in der App: gleicher Name, gleicher Inhalt
              assetFileNames: (asset) =>
                asset.names.some((n) => n.endsWith(".css"))
                  ? "assets/zahlen/[name]-[hash][extname]"
                  : "assets/[name]-[hash][extname]",
            },
          },
        },
      });
      if (Array.isArray(result) || !("output" in result)) throw new Error("vite-zahlen: unerwartete Build-Ausgabe");
      const chunks = result.output.filter((f) => f.type === "chunk");
      const [script] = chunks;
      if (!script || chunks.length !== 1) throw new Error(`vite-zahlen: ein Skript erwartet, ${chunks.length} gebaut`);
      const size = gzipSync(script.code).length;
      if (size > MAX_SCRIPT_BYTES)
        throw new Error(`vite-zahlen: Skript ${size} Byte gepackt, erlaubt ${MAX_SCRIPT_BYTES}`);
      const write = (path: string, content: string | Uint8Array) => {
        const file = resolve(root, app.outDir, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
      };
      for (const file of result.output) {
        if (file.type !== "asset") continue;
        if (file.fileName === "index.html")
          write(`${STATS_PATH}index.html`, withInlineScript(String(file.source), script.code));
        else write(file.fileName, file.source);
      }
    },
  };
}
