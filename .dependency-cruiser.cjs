/**
 * Architekturregeln (docs/architecture.md). Parser: swc, weil dependency-cruiser
 * TypeScript 7 nicht als Transpiler unterstützt (Plan 0001, Review B1).
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Zyklen machen Module untrennbar.",
      from: {},
      to: { circular: true },
    },
    {
      name: "domain-is-pure",
      severity: "error",
      comment: "src/domain ist framework-frei: kein React, keine UI, kein Datenzugriff, kein DOM-Code.",
      from: { path: "^src/domain/" },
      to: { path: ["^src/(ui|data)/", "(^|/)node_modules/(react|react-dom|maplibre-gl|motion)/"] },
    },
    {
      name: "domain-no-node-at-runtime",
      severity: "error",
      comment: "Domänencode läuft auch im Browser – Node-Module nur in Tests/Fixtures.",
      from: { path: "^src/domain/", pathNot: "(\\.test\\.ts|test-fixtures\\.ts)$" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "no-zod-in-client",
      severity: "error",
      comment: "Die UI bekommt geprüfte Daten; Zod (schema/dataset) nur als Typ importieren.",
      from: { path: "^src/(ui|data)/|^src/main\\.tsx$" },
      to: {
        path: ["^src/domain/(schema|dataset|test-fixtures)\\.ts$", "(^|/)node_modules/(zod|yaml)/"],
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-zod-in-client-transitive",
      severity: "error",
      comment:
        "Domänenmodule, die die UI nutzt, dürfen schema/dataset/zod nur als Typ importieren – sonst landet Zod transitiv im Client-Bundle.",
      from: { path: "^src/domain/", pathNot: "^src/domain/(schema|dataset|test-fixtures)\\.ts$|\\.test\\.ts$" },
      to: {
        path: ["^src/domain/(schema|dataset)\\.ts$", "(^|/)node_modules/(zod|yaml)/"],
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "maplibre-only-in-map",
      severity: "error",
      comment:
        "MapLibre (ca. 420 kB gzip) gehört nur in den lazy geladenen Karten-Chunk src/ui/map/ (Plan 0005, E3; ADR 0008).",
      from: { pathNot: "^src/ui/map/" },
      // zweites Muster: falls die Auflösung je scheitert, steht im Graphen nur der Paketname
      to: { path: ["(^|/)node_modules/maplibre-gl/", "^maplibre-gl($|/)"] },
    },
    {
      name: "map-only-lazy",
      severity: "error",
      comment:
        "src/ui/map/ erreicht man von außen nur per import(), auch Typen nicht statisch: sonst landet die Karte im Startbundle. Props-Typen: src/ui/map-types.ts (Plan 0005, E3).",
      from: { path: "^src/", pathNot: "^src/ui/map/" },
      to: { path: "^src/ui/map/", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "karte-ui-only-lazy",
      severity: "error",
      comment:
        "Die Karten-Oberfläche src/ui/karte/ (Orts-Liste, Orts-Sheet, Zustände) ist ein eigener Lazy-Chunk: von außen nur per import(), auch Typen nicht statisch – sonst wächst das Startbundle. Props-Typen: src/ui/map-types.ts (Plan 0005, E3).",
      from: { path: "^src/", pathNot: "^src/ui/karte/" },
      to: { path: "^src/ui/karte/", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "karte-ui-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/MapPanel.tsx greift auf src/ui/karte/ zu (Plan 0005). Grund: dependency-cruiser fasst statischen und dynamischen Import desselben Moduls zu einer Kante zusammen; den Lader selbst prüft scripts/check-architecture.ts.",
      from: { path: "^src/", pathNot: ["^src/ui/karte/", "^src/ui/MapPanel\\.tsx$"] },
      to: { path: "^src/ui/karte/" },
    },
    {
      name: "map-entry-only",
      severity: "error",
      comment:
        "Nur die Lader im Karten-Chunk greifen auf src/ui/map/ zu (Plan 0005), aus demselben Grund wie karte-ui-entry-only: karte/MapScreen.tsx und karte/ProviderMapScreen.tsx (Anbieterkarte, Plan 0055, E5; ADR 0038). Beide laden MapView nur per import() (LAZY_LOADERS).",
      from: { path: "^src/", pathNot: ["^src/ui/map/", "^src/ui/karte/(Provider)?MapScreen\\.tsx$"] },
      to: { path: "^src/ui/map/" },
    },
    {
      name: "transit-only-lazy",
      severity: "error",
      comment:
        "Die Rechenlogik der Wegzeit src/domain/transit.ts ist ein Lazy-Chunk (assets/oepnv/, Plan 0009, E10: statisch lag das Start-JS über der Schwelle). Von src/ aus nur per import(), auch Typen nicht statisch; Typen stehen in src/domain/transit-types.ts. Tests ausgenommen. Ausnahme src/sw/ (ADR 0014, Punkt 5): Der Service Worker bündelt sich selbst und berührt das Start-JS nicht; aus src/ui/ bleibt die Regel rot (Kanarienvogel).",
      from: { path: "^src/", pathNot: ["\\.test\\.ts$", "^src/sw/"] },
      to: { path: "^src/domain/transit\\.ts$", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "transit-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/use-transit.ts greift auf src/domain/transit.ts zu (Plan 0009, E10), aus demselben Grund wie karte-ui-entry-only. Den Lader selbst prüft scripts/check-architecture.ts. Tests ausgenommen. Ausnahme src/sw/ wie bei transit-only-lazy (ADR 0014, Punkt 5).",
      from: {
        path: "^src/",
        pathNot: ["^src/ui/use-transit\\.ts$", "^src/domain/transit\\.ts$", "\\.test\\.ts$", "^src/sw/"],
      },
      to: { path: "^src/domain/transit\\.ts$" },
    },
    {
      name: "ics-only-lazy",
      severity: "error",
      comment:
        "Der ICS-Code src/domain/ics.ts ist ein Lazy-Chunk (assets/export/, Plan 0010, E8 A: Export der Merkliste ist eine seltene, ausdrückliche Handlung; seit Plan 0018 auch regelmäßige Reihen im Detail, passend zum Alter, ADR 0018). Von src/ aus nur per import(), auch Typen nicht statisch; Typen stehen in src/domain/ics-types.ts, Pfade und Termin-Schlüssel in src/domain/ics-paths.ts. Tests ausgenommen.",
      from: { path: "^src/", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/domain/ics\\.ts$", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "ics-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/ics-export.ts greift auf src/domain/ics.ts zu (Plan 0010, E8 A), wie transit-entry-only. Bis Plan 0018 lag er in SavedView.tsx; seither nutzen ihn Merkliste und Detail (ADR 0018). Den Lader selbst prüft scripts/check-architecture.ts. Tests ausgenommen.",
      from: { path: "^src/", pathNot: ["^src/ui/ics-export\\.ts$", "^src/domain/ics\\.ts$", "\\.test\\.ts$"] },
      to: { path: "^src/domain/ics\\.ts$" },
    },
    {
      name: "anbieter-ui-only-lazy",
      severity: "error",
      comment:
        "Die Anbieterübersicht src/ui/anbieter/ (Liste und Sheet) ist ein eigener Lazy-Chunk (assets/anbieter/, Plan 0010, E7): von außen nur per import(), auch Typen nicht statisch – sonst wächst das Startbundle. Props-Typen: src/ui/provider-types.ts.",
      from: { path: "^src/", pathNot: "^src/ui/anbieter/" },
      to: { path: "^src/ui/anbieter/", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "anbieter-ui-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/ProviderPanel.tsx greift auf src/ui/anbieter/ zu (Plan 0010, E7), wie karte-ui-entry-only. Den Lader selbst prüft scripts/check-architecture.ts.",
      from: { path: "^src/", pathNot: ["^src/ui/anbieter/", "^src/ui/ProviderPanel\\.tsx$"] },
      to: { path: "^src/ui/anbieter/" },
    },
    {
      name: "directory-only-lazy",
      severity: "error",
      comment:
        "Die Logik der Anbieterliste src/domain/directory.ts gehört in den Lazy-Chunk assets/anbieter/ (Plan 0010, E7, M5): nur src/ui/anbieter/ und ihr Test importieren sie, auch Typen nicht von außen (die stehen in src/ui/provider-types.ts bzw. src/domain/site-data.ts). Die Statuszeile zählt im Start mit src/domain/provider-count.ts.",
      from: { path: "^src/", pathNot: ["^src/ui/anbieter/", "^src/domain/directory\\.(test\\.)?ts$"] },
      to: { path: "^src/domain/directory\\.ts$" },
    },
    {
      name: "lazy-domain-apart",
      severity: "error",
      comment:
        "Anbieter- und Karten-Chunk teilen kein Domänenmodul, das nur sie nutzen (Plan 0010, E7, M5): Rolldown legte es als eigenen Chunk direkt nach assets/, und es zählte ins Startbudget (Chunk-Wächter). Die Anbieterübersicht nutzt deshalb keine Karten-Module (places.ts, camera.ts, provider-places.ts aus Plan 0055). Die Gegenrichtung (Karte → directory.ts) verbietet schon directory-only-lazy.",
      from: { path: "^src/(ui/anbieter/|domain/directory\\.ts$)" },
      to: { path: "^src/domain/(places|camera|provider-places)\\.ts$" },
    },
    {
      name: "sw-isolated",
      severity: "error",
      comment:
        "Der Service Worker src/sw/ (Plan 0011, E5b; ADR 0013) importiert nur sich selbst, reine Domänenhilfen und ab Stufe 2 src/data/device-store.ts: kein React, keine UI, kein anderer Datenzugriff, kein npm-Paket, kein node:-Modul. Dazu site.config.ts (nur Konstanten: Worker-URL und öffentlicher VAPID-Schlüssel für pushsubscriptionchange, Plan 0017). Tests ausgenommen.",
      from: { path: "^src/sw/", pathNot: "\\.test\\.ts$" },
      to: { pathNot: ["^src/(sw|domain)/", "^src/data/device-store\\.ts$", "^site\\.config\\.ts$"] },
    },
    {
      name: "zahlen-isolated",
      severity: "error",
      comment:
        "Die Seite zahlen/ (Plan 0090, E1; ADR 0059) hat einen eigenen Build und teilt nichts mit der App: Sie importiert nur sich selbst, reine Domänenhilfen, die Lesefunktionen aus src/data/preferences.ts, die Farben der App (tokens.css) und die Schrift. Kein React, keine UI. Tests ausgenommen.",
      from: { path: "^src/zahlen/", pathNot: "\\.test\\.ts$" },
      to: {
        pathNot: [
          "^src/(zahlen|domain)/",
          "^src/data/preferences\\.ts$",
          "^src/ui/styles/tokens\\.css$",
          "node_modules/.*@fontsource-variable/bricolage-grotesque/",
        ],
      },
    },
    {
      name: "no-zod-in-zahlen",
      severity: "error",
      comment:
        "Zod gehört nicht in die Seite zahlen/ (Plan 0090, E2): schema/dataset nur als Typ, wie in no-zod-in-sw.",
      from: { path: "^src/zahlen/", pathNot: "\\.test\\.ts$" },
      to: { path: "^src/domain/(schema|dataset)\\.ts$", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "zahlen-not-imported",
      severity: "error",
      comment:
        "Nur das Build-Plugin scripts/vite-zahlen.ts, der Rechner scripts/lib/stats.ts (Typen) und der Erzeuger der Kartenformen scripts/city-shapes.ts (Typ und Maße, ADR 0059, Nachtrag) nutzen src/zahlen/ (Plan 0090, E2): In der App läge die Seite sonst im Start-Bundle.",
      from: {
        pathNot: [
          "^src/zahlen/",
          "^scripts/vite-zahlen\\.(test\\.)?ts$",
          "^scripts/lib/stats\\.ts$",
          "^scripts/(lib/)?city-shapes\\.(test\\.)?ts$",
        ],
      },
      to: { path: "^src/zahlen/" },
    },
    {
      name: "sw-not-imported",
      severity: "error",
      comment:
        "Nichts außer dem Build-Plugin scripts/vite-sw.ts (per Pfad, nicht per Import) erreicht src/sw/ (Plan 0011, E5b): Der Service Worker ist eine eigene IIFE-Datei, kein Teil des App-Bundles.",
      from: { pathNot: ["^scripts/vite-sw\\.ts$", "^src/sw/"] },
      to: { path: "^src/sw/" },
    },
    {
      name: "no-zod-in-sw",
      severity: "error",
      comment:
        "Zod gehört nicht in den Service Worker (Budget 8 kB, Plan 0011, E5b): schema/dataset nur als Typ. Transitiv hält no-zod-in-client-transitive jedes andere Domänenmodul zodfrei; `reachable` scheidet aus, weil es Typ-Importe mitzählt (Kanarienvogel in Plan 0011, „Umsetzung“).",
      from: { path: "^src/sw/", pathNot: "\\.test\\.ts$" },
      to: {
        path: ["^src/domain/(schema|dataset)\\.ts$", "(^|/)node_modules/zod/"],
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "app-extras-ui-only-lazy",
      severity: "error",
      comment:
        "Die App-Extras-Oberfläche src/ui/app-extras/ (Abschnitt „Als App“, Plan 0011, E5) ist ein Lazy-Chunk in assets/app/: von außen nur per import(), auch Typen nicht statisch – sonst wächst das Startbundle.",
      from: { path: "^src/", pathNot: "^src/ui/app-extras/" },
      to: { path: "^src/ui/app-extras/", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "app-extras-ui-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/AppExtras.tsx greift auf src/ui/app-extras/ zu (Plan 0011, E5), wie karte-ui-entry-only. Den Lader selbst prüft scripts/check-architecture.ts.",
      from: { path: "^src/", pathNot: ["^src/ui/app-extras/", "^src/ui/AppExtras\\.tsx$"] },
      to: { path: "^src/ui/app-extras/" },
    },
    {
      name: "app-data-only-lazy",
      severity: "error",
      comment:
        "PWA-Kern und (ab Stufe 2) Push und Geräte-Speicher in src/data sind Lazy-Chunks in assets/app/ (Plan 0011, E5): aus src/ui und src/data nur per import(), außer aus der App-Extras-Oberfläche und den Lazy-Modulen selbst. Im Start steht nur src/data/pwa-start.ts. Tests ausgenommen.",
      // auch src/main.tsx (Arch-Review Stufe 1, H9): der Einstieg ist genauso Start-Bundle
      from: {
        path: "^src/(ui|data)/|^src/main\\.tsx$",
        pathNot: ["^src/ui/app-extras/", "^src/data/(pwa|push|device-store|device-network)\\.ts$", "\\.test\\.ts$"],
      },
      to: { path: "^src/data/(pwa|push|device-store|device-network)\\.ts$", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "onboarding-ui-only-lazy",
      severity: "error",
      comment:
        "Das Onboarding src/ui/onboarding/ ist ein Lazy-Chunk in assets/onboarding/ (Plan 0033, E4): von außen nur per import(), auch Typen nicht statisch – sonst wächst das Startbundle. Props-Typen: src/ui/onboarding-types.ts.",
      from: { path: "^src/", pathNot: "^src/ui/onboarding/" },
      to: { path: "^src/ui/onboarding/", dependencyTypesNot: ["dynamic-import"] },
    },
    {
      name: "onboarding-ui-entry-only",
      severity: "error",
      comment:
        "Nur der Lader src/ui/Onboarding.tsx greift auf src/ui/onboarding/ zu (Plan 0033, E4), wie anbieter-ui-entry-only. Den Lader selbst prüft scripts/check-architecture.ts.",
      from: { path: "^src/", pathNot: ["^src/ui/onboarding/", "^src/ui/Onboarding\\.tsx$"] },
      to: { path: "^src/ui/onboarding/" },
    },
    {
      name: "onboarding-domain-only-lazy",
      severity: "error",
      comment:
        "Schritte, Texte und Alterstipp des Onboardings (src/domain/onboarding.ts) gehören in den Lazy-Chunk assets/onboarding/ (Plan 0033, E4): zur Laufzeit nur aus src/ui/onboarding/ und dem eigenen Test. Typ-Importe sind frei, sie kosten keine Bytes (AppStepParts in src/ui/onboarding-types.ts und im App-Teil src/ui/app-extras/). Ob es erscheint, entscheidet onboarding-gate.ts im Start.",
      from: { path: "^src/", pathNot: ["^src/ui/onboarding/", "^src/domain/onboarding\\.(test\\.)?ts$"] },
      to: { path: "^src/domain/onboarding\\.ts$", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "onboarding-apart-from-app",
      severity: "error",
      comment:
        "Onboarding- und App-Chunk teilen kein Modul, das nur sie nutzen (Plan 0033, E4, Review M2): Rolldown legte es als eigenen Chunk direkt nach assets/ (Chunk-Wächter). Den App-Teil (Installationszustand, pushCapability, AppStep) reicht der Lader als Prop herein; aus PWA-Kern, Push, Geräte-Speicher und deren Domäne nur Typen.",
      from: { path: "^src/(ui/onboarding/|domain/onboarding\\.ts$)" },
      to: {
        path: "^src/(data/(pwa|push|device-store|device-network)|domain/pwa)\\.ts$",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "ui-reads-data-only-via-src-data",
      severity: "error",
      comment: "Datenzugriff nur über src/data.",
      from: { path: "^src/ui/" },
      to: { path: ["^data/", "^tests/fixtures/", "^public/"] },
    },
    {
      name: "data-domain-runtime-allowlist",
      severity: "error",
      comment:
        "src/data importiert aus src/domain zur Laufzeit nur reine Hilfen ohne Zod (ADR 0010): geo (Runden, Stadtgrenze), data-path (Pfad je Netz, ohne weitere Importe; Plan 0078, E3) und site-file (packt die Termine aus angebote.json aus; Plan 0089, E1). Typ-Importe sind frei.",
      from: { path: "^src/data/", pathNot: "\\.test\\.ts$" },
      to: {
        path: "^src/domain/",
        pathNot: "^src/domain/(geo|data-path|site-file)\\.ts$",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "scripts-not-ui",
      severity: "error",
      comment: "Pipeline/Skripte nutzen Domänenlogik, nie UI.",
      from: { path: "^scripts/" },
      to: { path: "^src/(ui|data)/" },
    },
    {
      name: "e2e-black-box",
      severity: "error",
      comment: "E2E testet nur über den Browser (Ausnahme: Domain für ICS-Parsing-Hilfen nicht nötig).",
      from: { path: "^e2e/" },
      to: { path: "^src/" },
    },
    {
      name: "no-test-code-in-prod",
      severity: "error",
      comment: "Produktivcode importiert keine Tests/Fixtures.",
      from: { path: "^src/", pathNot: "(\\.test\\.ts|test-fixtures\\.ts)$" },
      to: { path: "(\\.test\\.ts|test-fixtures\\.ts)$" },
    },
    {
      name: "pipeline-lib-pure",
      severity: "error",
      comment:
        "scripts/pipeline/lib ist reine Logik mit Tests (Plan 0002): kein Netz, keine Dateien, kein git – das liegt in io/, cli.ts und eval.ts.",
      from: { path: "^scripts/pipeline/lib/", pathNot: "\\.test\\.ts$" },
      to: {
        path: ["^scripts/pipeline/(io/|cli\\.ts|eval\\.ts)", "^scripts/lib/"],
      },
    },
    {
      name: "pipeline-lib-no-node-io",
      severity: "error",
      comment: "Kein Node-I/O in scripts/pipeline/lib (Tests dürfen Snapshots lesen).",
      from: { path: "^scripts/pipeline/lib/", pathNot: "\\.test\\.ts$" },
      to: { dependencyTypes: ["core"], path: "^(node:)?(fs|net|http|https|child_process|os|dgram|dns|tls)(/|$)" },
    },
    {
      name: "nightly-not-pflege",
      severity: "error",
      comment:
        "Der Nachtlauf erreicht den Code der Pflege nicht, auch nicht transitiv (Plan 0049, Nachtrag 5; Arch-Review N5-1, Minor 7): Korrekturen am Seitenfinder ändern nur den Modus pflege. Typ-Importe zählen mit. Geteilt ist nur der Bereich eines Anbieters (lib/site-scope.ts; Plan 0100, S2).",
      from: { path: "^scripts/pipeline/io/nightly\\.ts$" },
      to: {
        path: "^scripts/pipeline/(lib/site-crawl|lib/pflege[^/]*|io/pflege)\\.ts$",
        reachable: true,
      },
    },
    {
      name: "pipeline-manual-clock-tests-only",
      severity: "error",
      comment:
        "Die vorstellbare Uhr ist nur für Tests (Plan 0063, Arch-Review Minor 3): Produktivcode nutzt realClock aus io/clock.ts.",
      from: { path: "^scripts/", pathNot: "\\.test\\.ts$" },
      to: { path: "^scripts/pipeline/io/manual-clock\\.ts$" },
    },
    {
      name: "pipeline-test-events-tests-only",
      severity: "error",
      comment: "Die erfundenen Angebote und Seiten sind nur für Tests (Plan 0071, Arch-Review, Punkt 7).",
      from: { path: "^scripts/", pathNot: "\\.test\\.ts$" },
      to: { path: "^scripts/pipeline/lib/test-events\\.ts$" },
    },
    {
      name: "pipeline-frozen-night-tests-only",
      severity: "error",
      comment:
        "Eingefrorene Nächte sind nur für Tests (Plan 0066, E7): Der Nachtlauf baut aus data/, nie aus einer Fixture.",
      from: { path: "^scripts/", pathNot: "\\.test\\.ts$" },
      to: { path: "^scripts/pipeline/frozen-night\\.ts$" },
    },
    {
      name: "playwright-only-in-pipeline-browser",
      severity: "error",
      comment:
        "In der Pipeline startet nur scripts/pipeline/io/browser.ts einen Browser (Plan 0032, E3: render: browser). Alle anderen Abrufe laufen über io/http.ts.",
      from: { path: "^scripts/pipeline/", pathNot: "^scripts/pipeline/io/browser\\.ts$" },
      to: { path: "(^|/)node_modules/(@playwright/test|playwright|playwright-core)/" },
    },
    {
      name: "transit-build-pure",
      severity: "error",
      comment:
        "scripts/transit ist reine Build-Logik der Wegzeit (Plan 0009, E6/E10): kein node:*, kein scripts/lib, kein scripts/pipeline/io, kein npm-Paket – nur src/domain und scripts/transit selbst. Dateien liest build-data.ts, Tests dürfen Fixtures lesen.",
      from: { path: "^scripts/transit/", pathNot: "\\.test\\.ts$" },
      to: { pathNot: "^(src/domain|scripts/transit)/" },
    },
    {
      name: "nightly-networks-builtins-only",
      severity: "error",
      comment:
        "Der Job `netze` in nightly.yml läuft ohne pnpm install (Plan 0078, E6): scripts/nightly-networks.ts und seine Importe nutzen nur Node-Builtins, regions.ts und geo.ts. Ein npm-Paket dort ließe nachts den ganzen Lauf ausfallen.",
      from: { path: "^(scripts/(lib/)?nightly-networks|src/domain/(regions|geo))\\.ts$" },
      to: {
        dependencyTypesNot: ["core", "type-only"],
        pathNot: "^(scripts/lib/nightly-networks|src/domain/(regions|geo))\\.ts$",
      },
    },
    {
      name: "ci-scope-builtins-only",
      severity: "error",
      comment:
        "Die CI-Jobs scope und gates laufen ohne pnpm install (Plan 0027, E10; Plan 0029, B5): scripts/ci-scope.ts, scripts/ci-gates.ts und ihre Importe nutzen nur Node-Builtins und die reinen Module lib/ci-scope, lib/ci-scope-git, lib/change-class, lib/git-env, lib/ci-gates und für die E2E-Auswahl lib/import-graph, lib/import-graph-io, lib/e2e-map und lib/e2e-select. Ein npm-Paket oder ein Modul aus src/ ließe das Skript im Job beim Import abstürzen: scope fiele still auf full=true und e2e=full, gates würde rot (Arch-Review Etappe 7, M2).",
      from: {
        path: "^scripts/(ci-scope|ci-gates|lib/(ci-scope|ci-scope-git|change-class|git-env|ci-gates|import-graph|import-graph-io|e2e-map|e2e-select))\\.ts$",
      },
      to: {
        dependencyTypesNot: ["core"],
        pathNot:
          "^scripts/lib/(ci-scope|ci-scope-git|change-class|git-env|ci-gates|import-graph|import-graph-io|e2e-map|e2e-select)\\.ts$",
      },
    },
    {
      name: "src-not-scripts",
      severity: "error",
      comment: "Die App und die Domäne hängen nie von Build-/Pipeline-Skripten ab.",
      from: { path: "^src/" },
      to: { path: "^scripts/" },
    },
    {
      name: "push-worker-isolated",
      severity: "error",
      comment:
        "Der Cloudflare Worker push-worker/ (Plan 0011, E11; Plan 0017; ADR 0014) importiert aus dem Repo nur die geteilten Push-Typen und time.ts (Datum mit Offset). Sonst läge App- oder Pipeline-Code im Worker-Bundle. Tests ausgenommen.",
      from: { path: "^push-worker/", pathNot: "\\.test\\.ts$" },
      to: { path: "^(src|scripts|e2e|tests)/", pathNot: "^src/domain/(push-types|time)\\.ts$" },
    },
    {
      name: "pwa-core-no-push",
      severity: "error",
      comment:
        "Kein Push-Code beim App-Start (Plan 0017, E9): Der PWA-Kern src/data/pwa.ts läuft nach jedem load und importiert Push und Geräte-Speicher nicht, auch nicht per import() (der geteilte Chunk schriebe __vite__mapDeps in den Einstieg). Arch-Review 0017, N6.",
      from: { path: "^src/data/pwa(-start)?\\.ts$" },
      to: { path: "^src/data/(push|device-store|device-network)\\.ts$" },
    },
    {
      name: "web-push-only-in-push-weekly",
      severity: "error",
      comment:
        "web-push (VAPID-Signatur, Verschlüsselung) nur im Versand-Skript (Plan 0017, E2; ADR 0014): nie in der App, im Service Worker oder im Push-Worker.",
      from: { pathNot: "^scripts/push-weekly\\.ts$" },
      to: { path: "(^|/)node_modules/web-push/" },
    },
    {
      name: "push-worker-not-imported",
      severity: "error",
      comment: "Nichts im Repo importiert den Worker; er wird nur mit wrangler gebaut (Plan 0017).",
      from: { pathNot: "^push-worker/" },
      to: { path: "^push-worker/" },
    },
    {
      name: "push-domain-not-in-start",
      severity: "error",
      comment:
        "Domäne der Wochen-Nachricht (Plan 0017, E9): news.ts nutzt im Bundle nur der Service Worker, unter scripts/ die CI und das Nachspielen (Plan 0066). Aus dem übrigen src/ landete sie im Start-Bundle. Such-Abos und stored-origin.ts gibt es seit Plan 0054, Nachtrag A (ADR 0042) nicht mehr. scripts/ bleibt frei; Tests ausgenommen.",
      from: {
        path: "^src/",
        pathNot: ["^src/sw/", "^src/ui/app-extras/", "^src/domain/news\\.ts$", "\\.test\\.ts$"],
      },
      to: { path: "^src/domain/news\\.ts$" },
    },
    {
      name: "push-news-not-in-app",
      severity: "error",
      comment:
        "news.ts (Zuschnitt der Wochen-Nachricht) gehört nur in Service Worker und CI, auch nicht in die App-Extras (Plan 0017, E9).",
      from: { path: "^src/ui/" },
      to: { path: "^src/domain/news\\.ts$" },
    },
    {
      name: "no-cheerio-in-src",
      severity: "error",
      comment: "HTML-Parsing gehört in die Pipeline, nicht in die App.",
      from: { path: "^src/" },
      to: { path: "(^|/)node_modules/cheerio/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "^(dist|public|coverage)/" },
    parser: "swc",
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
      // maplibre-gl exportiert nur die Bedingung „import“; ohne exports-Auflösung bliebe es unaufgelöst (Plan 0005).
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "default"],
    },
  },
};
