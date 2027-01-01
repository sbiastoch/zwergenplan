/**
 * Prüft den Datenbestand und erzeugt die statischen Daten-Assets der Seite:
 *   public/data/angebote.json, public/data/site.json (dasselbe für alte App-Stände), public/data/meta.json, public/ics/**.ics,
 *   public/data/anbieter.json (Anbieterübersicht, lädt erst beim Öffnen; Plan 0010, E6),
 *   public/data/wegzeit.json (Wegzeit-Tabelle aus dem Fahrplanauszug, Plan 0009, E5/E7) und
 *   public/data/linien.json (Linien je Zelle der Tabelle, Plan 0012, E7),
 *   public/data/auto.json (Fahrzeit mit dem Auto je Zelle aus dem Straßenauszug, Plan 0096, E5); weitere Netze mit Angeboten
 *   unter public/data/<netz>/ (`siteDataPath`, Plan 0078, E3), dort auch ihre angebote.json, site.json und anbieter.json,
 *   public/a/<id>/, public/p/<publicId>/, public/404.html (Vorschauseiten zum Teilen, Plan 0026, ADR 0020/0022),
 *   public/impressum/index.html (Impressum und Datenschutz, Plan 0034)
 *   public/data/zahlen.json     (Kennzahlen für zahlen/, Plan 0090; die Seite baut scripts/vite-zahlen.ts)
 * Ungültige Daten, ein ungültiger oder (mit echten Daten) fehlender Auszug → Exit 1 → kein Build, kein Deploy.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { gzipSync } from "node:zlib";
import { siteDataPath } from "../src/domain/data-path.ts";
import { sumOf } from "../src/domain/dataset.ts";
import { DISTRICTS_BY_REGION } from "../src/domain/districts.ts";
import { icsContextFor, icsForSeries, icsForSession } from "../src/domain/ics.ts";
import { seriesIcsPath, sessionIcsPath } from "../src/domain/ics-paths.ts";
import { placeKey } from "../src/domain/place-key.ts";
import { NETWORK_IDS, NETWORKS, type NetworkId, regionsOf } from "../src/domain/regions.ts";
import { IMPRINT_PATH } from "../src/domain/share.ts";
import {
  allOffers,
  type SiteData,
  type SiteMeta,
  type SiteOffer,
  toProviderDirectory,
  toSiteData,
} from "../src/domain/site-data.ts";
import { packSite, type SiteFile, unpackSite } from "../src/domain/site-file.ts";
import { decodeDriveTable, decodeTransitTable, INSIDE_METERS, transitReach, valueAt } from "../src/domain/transit.ts";
import {
  dataSource,
  loadDataset,
  loadStreets,
  loadTimetable,
  networksWithData,
  ROOT,
  streetsIssues,
  timetableIssues,
} from "./lib/load-data.ts";
import { withoutNews } from "./lib/push-weekly-core.ts";
import { checkSharePages, imprintPage, notFoundPage, offerSharePage, providerSharePage } from "./lib/share-pages.ts";
import { type StatsInput, statsOf } from "./lib/stats.ts";
import { accessIssues, transitGates } from "./transit/gates.ts";
import { buildDriveTable, driveGates } from "./transit/streets.ts";
import {
  alignedPlaces,
  buildTransitTables,
  bytesPerCell,
  cityPrefixes,
  maxBytesPerCell,
  perCellIssues,
} from "./transit/table.ts";

const source = dataSource();
/** Bestand je Netz (Plan 0078, E3); `vgn` steht immer vorn */
const stocks = networksWithData(source).map((network) => {
  const result = loadDataset(source, network);
  if (!result.ok) {
    console.error(`✗ Daten ungültig (${source}, ${network}):\n  ${result.errors.join("\n  ")}`);
    process.exit(1);
  }
  const full = toSiteData(result.providers, result.offers);
  const quiet = <T extends SiteOffer>(offers: readonly T[]) =>
    withoutNews(offers, NETWORKS[network], new Date(full.generatedAt));
  const site: SiteData = {
    ...full,
    offers: quiet(full.offers),
    ...(full.offersWithoutPlace ? { offersWithoutPlace: quiet(full.offersWithoutPlace) } : {}),
  };
  const { providers } = result;
  return {
    network,
    site,
    providers,
    directory: toProviderDirectory(result.providers, site.generatedAt),
    summary: result.summary,
  };
});

const publicDir = fileURLToPath(new URL("public/", ROOT));
// angebot/ und anbieter/ (vor ADR 0022) bleiben in der Liste: Ein bestehender Checkout behielte sonst veraltete Seiten,
// und vite preview lieferte sie statt 404.html aus.
for (const dir of ["data", "ics", "a", "p", "angebot", "anbieter", "404.html", IMPRINT_PATH]) {
  rmSync(`${publicDir}${dir}`, { recursive: true, force: true });
}

function write(relPath: string, content: string) {
  const file = `${publicDir}${relPath}`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

let commit = "unbekannt";
try {
  commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  // außerhalb eines Repos (z. B. Tarball) – unkritisch
}
const meta: SiteMeta = {
  ...sumOf(stocks.map((s) => s.summary)),
  commit,
  netze: Object.fromEntries(stocks.map((s) => [s.network, s.summary])),
};
write("data/meta.json", `${JSON.stringify(meta, null, 2)}\n`);
for (const { network, site, directory } of stocks) {
  const file = packSite(site);
  // verlustfrei, aber größer: Häufen sie sich, etwa nach einem neuen Feld am Termin, wird der Start still langsamer
  const unpacked = [...file.offers, ...(file.offersWithoutPlace ?? [])].filter((o) => !("slots" in o)).length;
  if (unpacked > 0) console.log(`::warning::${network}: ${unpacked} Angebote mit ausgeschriebenen Terminen (ADR 0058)`);
  const packed = JSON.stringify(file);
  // Ein Termin, der anders zurückkäme, fiele sonst erst jemandem vor verschlossener Tür auf
  if (!isDeepStrictEqual(unpackSite(JSON.parse(packed) as SiteFile), JSON.parse(JSON.stringify(site)))) {
    throw new Error(`angebote.json (${network}): Die gepackten Termine ergeben nicht dieselben Angebote`);
  }
  write(`data/${siteDataPath(network, "angebote.json")}`, packed);
  // Für App-Stände vor Plan 0089 in Service Workern und offenen Tabs (E2); Ende: docs/ideas.md
  write(`data/${siteDataPath(network, "site.json")}`, JSON.stringify(site));
  // derselbe Datenstand wie angebote.json: Weicht er im Browser ab, lädt ensureFresh einmal neu (src/data/providers.ts)
  // Übergang (Plan 0030, Review M1): Ein Tab, der seit dem Deploy sichtbar blieb, läuft noch mit altem Code, der
  // `[...provider.topics]` rechnet. Erst `watchFreshness` hebt ihn auf neuen Code. Das leere Feld bleibt deshalb bis
  // frühestens einen Tag nach dem Deploy stehen (Restpunkt in docs/ideas.md).
  const legacyDirectory = { ...directory, providers: directory.providers.map((p) => ({ ...p, topics: [] })) };
  write(`data/${siteDataPath(network, "anbieter.json")}`, JSON.stringify(legacyDirectory));
}

let files = 0;
for (const { site } of stocks) {
  for (const offer of allOffers(site)) {
    const ctx = icsContextFor(offer, site.generatedAt);
    write(seriesIcsPath(offer), icsForSeries(offer, ctx));
    files++;
    if (offer.format === "regelmaessig") {
      for (const session of offer.sessions) {
        write(sessionIcsPath(offer, session), icsForSession(offer, session, ctx));
        files++;
      }
    }
  }
}

// Vorschauseiten zum Teilen (Plan 0026, E2): aus denselben Daten, „jetzt“ = generatedAt. Nur für öffentliche Netze:
// Die Seiten nennen Angebote für Suchmaschinen und Links (Plan 0078, E7)
const shared = stocks.filter((s) => NETWORKS[s.network].isPublic);
const pages = shared.flatMap(({ network, site, directory }) => [
  ...allOffers(site).map((offer) => offerSharePage(offer, site.generatedAt, network)),
  ...directory.providers.map((provider) => providerSharePage(provider, allOffers(site), site.generatedAt, network)),
]);
const pageErrors = checkSharePages(pages);
if (pageErrors.length > 0) {
  console.error(`✗ Vorschauseiten (Fehler im Generator, Plan 0026, E4):\n  ${pageErrors.join("\n  ")}`);
  process.exit(1);
}
for (const page of pages) write(page.path, page.html);
write("404.html", notFoundPage());
write(`${IMPRINT_PATH}index.html`, imprintPage());
const sum = (of: (stock: (typeof stocks)[number]) => number) => stocks.reduce((n, s) => n + of(s), 0);
const largest = Math.max(...pages.map((p) => new TextEncoder().encode(p.html).length));

console.log(
  `✓ Daten (${source}): ${meta.offers} Angebote, ${meta.providers} Katalog-Einträge (${sum((x) => x.directory.providers.length)} Anbieter), ${files} ICS-Dateien`,
);
console.log(
  `✓ Vorschauseiten: ${pages.length} Angebote und Anbieter, größte ${(largest / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} kB`,
);

/** Wegzeit ab einem Stadtteil je Netz, für die Kennzahlen (Plan 0090) */
const reachFrom = new Map<NetworkId, StatsInput["reachFrom"]>();
// Eine Tabelle je Netz (Plan 0078): Auszug des Netzes, Orte der Angebote seiner Regionen, Zeilen aus deren Kreisen
for (const network of NETWORK_IDS) {
  const timetable = loadTimetable(source, network);
  const timetableCheck = timetableIssues(timetable, { required: source === "real", network });
  for (const w of timetableCheck.warnings) console.log(`::warning::${w}`);
  if (timetableCheck.errors.length > 0) {
    console.error(`✗ Wegzeit ${network}:\n  ${timetableCheck.errors.join("\n  ")}`);
    process.exit(1);
  }
  if (timetable.kind !== "ok") continue;
  // nur Angebote mit Lage (Plan 0086, E4)
  const places = alignedPlaces(stocks.find((x) => x.network === network)?.site.offers.map((o) => o.venue.geo) ?? []);
  const started = performance.now();
  const { table, lines, stats } = buildTransitTables(timetable.timetable, places, cityPrefixes(network));
  const seconds = (performance.now() - started) / 1000;
  // Ein Netz ohne Angebote (Düsseldorf vor Schritt 5) wird geprüft, aber nicht ausgeliefert.
  if (network === "vgn" || table.places.length > 0) {
    write(`data/${siteDataPath(network, "wegzeit.json")}`, JSON.stringify(table));
    write(`data/${siteDataPath(network, "linien.json")}`, JSON.stringify(lines));
  }
  const decoded = decodeTransitTable(table, new Set(table.places));
  if (decoded)
    reachFrom.set(network, ({ name, point }) => transitReach(decoded, { source: "stadtteil", label: name, point }));
  const took = seconds.toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  console.log(`✓ Wegzeit ${network}: ${table.lat.length} Halte × ${table.places.length} Spalten in ${took} s`);
  console.log(
    `✓ Linien ${network}: ${stats.lines} Linien, ${stats.combos} Folgen, ${stats.withoutLines} Zellen ohne Linien (davon ${stats.outliers} unpassend)`,
  );
  const gates = transitGates({ network, stats, places: table.places.length, seconds, real: source === "real" });
  for (const w of gates.warnings) console.log(`::warning::${w}`);
  if (gates.errors.length > 0) {
    console.error(`✗ Linien:\n  ${gates.errors.join("\n  ")}`);
    process.exit(1);
  }
  if (source === "real" && table.places.length > 0) {
    // nur die zellabhängigen Felder (Plan 0051, Review 2, M1)
    const perCell = {
      table: bytesPerCell(gzipSync(table.minutes).length, table.lat.length, table.places.length),
      lines: bytesPerCell(gzipSync(lines.first + lines.second).length, table.lat.length, table.places.length),
    };
    const fmt = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 2 });
    console.log(`✓ Byte je Zelle (gzip): Tabelle ${fmt(perCell.table)}, Linien ${fmt(perCell.lines)}`);
    const issues = perCellIssues(perCell, maxBytesPerCell(network));
    if (issues.length > 0) {
      console.error(`✗ ${issues.join("\n✗ ")}`);
      process.exit(1);
    }
  }
  // Fahrzeit mit dem Auto in denselben Zeilen und Spalten (Plan 0096, E5)
  const streets = loadStreets(source, network);
  const streetsCheck = streetsIssues(streets, { required: source === "real", network });
  for (const w of streetsCheck.warnings) console.log(`::warning::${w}`);
  if (streetsCheck.errors.length > 0) {
    console.error(`✗ Autozeit ${network}:\n  ${streetsCheck.errors.join("\n  ")}`);
    process.exit(1);
  }
  if (streets.kind === "ok" && decoded && table.places.length > 0) {
    const driveStarted = performance.now();
    const rows = Array.from(decoded.lat, (lat, i) => ({ lat, lon: valueAt(decoded.lon, i) }));
    const byKey = new Map(places.map((p) => [placeKey(p), p]));
    const columns = table.places.map((key) => {
      const place = byKey.get(key);
      if (!place) throw new Error(`Autozeit ${network}: Ort ${key} der Wegzeit-Tabelle fehlt`);
      return place;
    });
    const drive = buildDriveTable(streets.streets, { id: table.id, rows, places: columns });
    // dieselbe Prüfung wie im Browser; lehnte er die Datei ab, sähe man mit „Auto“ nur die Luftlinie
    if (!decodeDriveTable(drive.file, table)) throw new Error(`Autozeit ${network}: auto.json passt nicht zur Tabelle`);
    write(`data/${siteDataPath(network, "auto.json")}`, JSON.stringify(drive.file));
    const cells = rows.length * columns.length;
    // rohe Bytes statt Base64, das auch Zufallswerte nie über rund 1 Byte je Zelle bringt (Plan 0107)
    const gzipMinutes = source === "real" ? gzipSync(Buffer.from(drive.file.minutes, "base64")).length : 0;
    const driveCheck = driveGates({ network, ...drive.stats, gzipMinutes, cells });
    for (const w of driveCheck.warnings) console.log(`::warning::${w}`);
    if (driveCheck.errors.length > 0) {
      console.error(`✗ ${driveCheck.errors.join("\n✗ ")}`);
      process.exit(1);
    }
    const driveTook = ((performance.now() - driveStarted) / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 });
    const perCell = bytesPerCell(gzipMinutes, rows.length, columns.length);
    console.log(
      `✓ Autozeit ${network}: ${streets.streets.lat.length} Kreuzungen, ${cells} Zellen in ${driveTook} s, ` +
        `${perCell.toLocaleString("de-DE", { maximumFractionDigits: 3 })} Byte je Zelle (gzip, roh)`,
    );
  }
  // Jeder wählbare Stadtteil der Regionen des Netzes braucht einen Zugangshalt, sonst hieße es dort „außerhalb des
  // Stadtgebiets“ (Plan 0009, Schritt 5; je Netz seit Plan 0078). Nur im echten Build: Die Fixture-Netze decken
  // nur wenige Stadtteile ab, vgn Gostenhof und Fürth-Innenstadt (Halt 9100, Plan 0036), vrr ein Mini-Netz um
  // Stadtmitte (Düsseldorf) (Plan 0078).
  if (source === "real") {
    const missing = accessIssues(decoded, network);
    if (missing.length > 0) {
      console.error(`✗ Wegzeit ${network}: ohne Zugangshalt (${INSIDE_METERS} m): ${missing.join(", ")}`);
      process.exit(1);
    }
    const districts = regionsOf(network).reduce((n, r) => n + DISTRICTS_BY_REGION[r].length, 0);
    console.log(`✓ Zugangshalt ${network}: alle ${districts} Stadtteile`);
  }
}

const statsStarted = performance.now();
const zahlen = statsOf(stocks.map((s) => ({ ...s, reachFrom: reachFrom.get(s.network) ?? (() => undefined) })));
write("data/zahlen.json", JSON.stringify(zahlen));
console.log(
  `✓ Zahlen: ${zahlen.cities.map((c) => `${c.name} ${c.offers}`).join(", ")} in ${((performance.now() - statsStarted) / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} s`,
);
