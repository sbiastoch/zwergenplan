/**
 * Datenbudget weiterer Netze nach dem Build (Plan 0078, E3): `.size-limit.json` misst nur die Dateien von `vgn`, und ein
 * Muster zählte alle Netze zusammen. Teil von `pnpm size`, nicht von `data:build`: Bei einem reinen Datenstand meldet
 * die Messung nur, sonst hielte ein zu großes Netz die Auslieferung für alle an (ADR 0045).
 */
import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { siteDataPath } from "../src/domain/data-path.ts";
import { NETWORK_IDS } from "../src/domain/regions.ts";
import { limitOf, overLimit, type SizeLimit } from "./lib/data-size.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));
// Cast: eigene Konfiguration, gelesen werden nur `path` und `limit` (Test in lib/data-size.test.ts)
const limits = JSON.parse(read(".size-limit.json").toString("utf8")) as SizeLimit[];
const networks = NETWORK_IDS.filter(
  (n) => n !== "vgn" && existsSync(new URL(`../dist/data/${siteDataPath(n, "angebote.json")}`, import.meta.url)),
);
const issues = networks.flatMap((n) =>
  (["angebote.json", "site.json", "anbieter.json", "wegzeit.json", "linien.json", "auto.json"] as const).flatMap(
    (name) => {
      const path = `dist/data/${siteDataPath(n, name)}`;
      return overLimit(path, gzipSync(read(path)).length, limitOf(limits, `dist/data/${name}`));
    },
  ),
);
if (issues.length > 0) {
  console.error(`✗ Datenbudget:\n  ${issues.join("\n  ")}`);
  process.exit(1);
}
console.log(`✓ Datenbudget weiterer Netze: ${networks.join(", ") || "keine Daten"}`);
