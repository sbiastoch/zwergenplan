/**
 * Anbieterübersicht, Teil im Startbundle (Plan 0010, E3, E6, E7): Lader für den Lazy-Chunk anbieter/ samt Katalog
 * (`anbieter.json`), Datenstand-Abgleich und die Zustände „laden“ und „Fehler“ in `.lazy-box`.
 * - `ProviderPanel`: Tab „Anbieter“.
 * - `ProviderSheetLoader`: Inhalt des Anbieter-Sheets; den Dialog rendert Overlays.tsx immer, diesen Inhalt nur offen.
 * - `preloadProviderUi`: Start mit `ansicht=anbieter` bzw. `anbieter=` in der URL (use-app-state.ts, `useRoute`).
 * - `useProviderDirectory`: Ladezustand von Chunk und Katalog, geteilt von Liste und Anbieterkarte (Plan 0055, E5).
 *   Nur Komponenten, die erst im Tab mounten, rufen ihn auf, nie `App`: Sonst lüde `anbieter.json` bei jedem Start.
 *
 * Screen und Sheet bekommen den Katalog schon abgeglichen (`ensureFresh`, Abweichung aus „Umsetzung“, Schritt 4):
 * So hängt der Chunk nicht an src/data/providers.ts.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { ensureFresh, loadProviderDirectory } from "../data/providers.ts";
import { isKnownProvider } from "../domain/provider-count.ts";
import type { ProviderDirectoryData } from "../domain/site-data.ts";
import { type Lazy, LoadFailed, useLazy } from "./Lazy.tsx";
import { NETWORK } from "./network.ts";
import type { ProviderScreenProps, ProviderSheetProps, ProviderUiModule } from "./provider-types.ts";

/** Chunk und Katalog zusammen, wie sie Tab und Sheet brauchen */
interface ProviderUi extends ProviderUiModule {
  data: ProviderDirectoryData;
}

/** Ein Promise für Vorladen, Tab und Sheet: ein Chunk- und ein Daten-Request. Ein Fehlschlag leert ihn. */
let pending: Promise<ProviderUi> | undefined;

/** Destrukturiert direkt am `import()`: So sieht knip, welche Exporte des Chunks genutzt werden. */
async function loadChunk(): Promise<ProviderUiModule> {
  const { ProviderScreen, ProviderSheet } = await import("./anbieter/entry.ts");
  return { ProviderScreen, ProviderSheet };
}

/** Schon geladen: für `useLazy` (peek), damit die Rückkehr in den Tab ohne Ladekasten auskommt */
let loaded: ProviderUi | undefined;
const peekProviderUi = (): ProviderUi | undefined => loaded;

async function fetchUi(): Promise<ProviderUi> {
  const [ui, data] = await Promise.all([loadChunk(), loadProviderDirectory(NETWORK)]);
  loaded = { ...ui, data };
  return loaded;
}

/**
 * Ohne Argument: stabile Identität für `useLazy` (Review 2, M1). Bleibt eine async-Kette mit `await import(…)`, wie
 * Lazy.tsx verlangt; den Datenstand gleicht `useFreshDirectory` danach ab.
 */
export function loadProviderUi(): Promise<ProviderUi> {
  pending ??= fetchUi().catch((e: unknown) => {
    pending = undefined;
    throw e;
  });
  return pending;
}

/** Startet Chunk und Katalog, bevor angebote.json da ist (E3). Ein Fehlschlag zeigt sich erst im Tab bzw. Sheet. */
export const preloadProviderUi = (): void => void loadProviderUi().catch(() => {});

/**
 * Abgeglichene Kataloge je Datenstand von angebote.json: Ein neuer Mount (Tabwechsel, nächstes Sheet) hat das Ergebnis so
 * sofort, ohne einen Frame mit dem Ladekasten (Arch-Review m4). `ensureFresh` merkt sich das Promise ohnehin.
 */
const fresh = new Map<string, ProviderDirectoryData>();

/**
 * Katalog mit dem Datenstand von angebote.json (`expected`). Gleich: sofort. Abweichend: höchstens ein Reload
 * (`ensureFresh`), solange `undefined`. Ohne `expected` (angebote.json lädt noch, Deep-Link) ebenfalls `undefined`.
 */
function useFreshDirectory(
  data: ProviderDirectoryData | undefined,
  expected: string | undefined,
): ProviderDirectoryData | undefined {
  const [, setResolved] = useState(0);
  const stale = data !== undefined && expected !== undefined && data.generatedAt !== expected;
  const known = expected === undefined ? undefined : fresh.get(expected);
  useEffect(() => {
    if (!stale || known !== undefined || data === undefined || expected === undefined) return;
    let live = true;
    void ensureFresh(data, expected, NETWORK).then((next) => {
      fresh.set(expected, next);
      if (live) setResolved((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [stale, known, data, expected]);
  if (data === undefined || expected === undefined) return undefined;
  return stale ? known : data;
}

/**
 * Gemeinsamer Ladezustand für den Tab (Plan 0055, E5, N13): Liste und Karte sehen denselben Fehlschlag, und
 * „Nochmal versuchen“ in der Liste lädt für beide neu. Ein Promise bleibt ein Request (`loadProviderUi`).
 */
interface Shared {
  module: Lazy<ProviderUi>;
  attempt: number;
}
let shared: Shared = { module: { kind: "laden" }, attempt: 0 };
let inflight = false;
const listeners = new Set<() => void>();

function publish(next: Shared) {
  shared = next;
  for (const listener of listeners) listener();
}

function request() {
  if (inflight) return;
  inflight = true;
  loadProviderUi().then(
    (ui) => {
      inflight = false;
      publish({ ...shared, module: { kind: "da", View: ui } });
    },
    () => {
      inflight = false;
      publish({ ...shared, module: { kind: "fehler" } });
    },
  );
}

function retryShared() {
  publish({ module: { kind: "laden" }, attempt: shared.attempt + 1 });
  request();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = (): Shared => {
  // schon geladen (anderer Mount, Sheet): sofort da, ohne Frame im Ladezustand (Arch-Review m4)
  if (shared.module.kind !== "da" && loaded) shared = { ...shared, module: { kind: "da", View: loaded } };
  return shared;
};

export type ProviderDirectoryState =
  | { kind: "laden" }
  | { kind: "da"; directory: ProviderDirectoryData; ui: ProviderUi }
  | { kind: "fehler"; attempt: number; retry: () => void };

/** Chunk und Katalog mit dem Datenstand von angebote.json (`generatedAt`); startet das Laden beim ersten Aufruf. */
export function useProviderDirectory(generatedAt: string): ProviderDirectoryState {
  const state = useSyncExternalStore(subscribe, snapshot);
  // Ein neuer Mount (Rückkehr in den Tab) versucht es nach einem Fehlschlag neu, wie früher `useLazy`
  useEffect(() => {
    if (shared.module.kind === "fehler") publish({ module: { kind: "laden" }, attempt: 0 });
  }, []);
  useEffect(() => {
    if (state.module.kind === "laden") request();
  }, [state.module.kind]);
  const directory = useFreshDirectory(state.module.kind === "da" ? state.module.View.data : undefined, generatedAt);
  if (state.module.kind === "fehler") return { kind: "fehler", attempt: state.attempt, retry: retryShared };
  if (state.module.kind === "da" && directory !== undefined) {
    return { kind: "da", directory, ui: state.module.View };
  }
  return { kind: "laden" };
}

function Loading({ children }: { children: string }) {
  return (
    <div className="lazy-box" aria-busy="true">
      <p className="lazy-note">{children}</p>
    </div>
  );
}

function Failed({ attempt, retry }: { attempt: number; retry: () => void }) {
  return (
    <div className="lazy-box">
      <LoadFailed attempt={attempt} retry={retry} className="lazy-note">
        Die Anbieter konnten nicht geladen werden.
      </LoadFailed>
    </div>
  );
}

type ProviderPanelProps = Omit<ProviderScreenProps, "directory"> & {
  /** Datenstand von angebote.json */
  generatedAt: string;
};

export function ProviderPanel({ generatedAt, ...props }: ProviderPanelProps) {
  const state = useProviderDirectory(generatedAt);
  if (state.kind === "fehler") return <Failed attempt={state.attempt} retry={state.retry} />;
  if (state.kind === "laden") return <Loading>Anbieter werden geladen …</Loading>;
  return <state.ui.ProviderScreen {...props} directory={state.directory} />;
}

type ProviderSheetLoaderProps = Omit<ProviderSheetProps, "directory"> & {
  /** ID weder im Katalog noch in den Angeboten: Die App entfernt `anbieter=` (E3) */
  onUnknown: () => void;
  /** Datenstand von angebote.json; `undefined`, solange angebote.json noch lädt (Deep-Link `?anbieter=`) */
  generatedAt: string | undefined;
};

/**
 * Inhalt des Anbieter-Sheets (E3). Rendert nur bei offenem Dialog, erst dann lädt `useLazy`. Gibt es die ID weder im
 * Katalog noch in den Angeboten, meldet er das nach dem Laden (`onUnknown`), und die App entfernt `anbieter=`.
 */
export function ProviderSheetLoader({ generatedAt, onUnknown, ...props }: ProviderSheetLoaderProps) {
  const { providerId, offers, onClose } = props;
  const { module, attempt, retry } = useLazy(loadProviderUi, peekProviderUi);
  const directory = useFreshDirectory(module.kind === "da" ? module.View.data : undefined, generatedAt);
  const unknown = directory !== undefined && !isKnownProvider(directory.providers, offers, providerId);
  useEffect(() => {
    if (unknown) onUnknown();
  }, [unknown, onUnknown]);
  if (module.kind === "da" && directory !== undefined && !unknown) {
    return <module.View.ProviderSheet {...props} directory={directory} />;
  }
  return (
    // Hülle wie die übrigen Sheets: scrollender Inhalt, Fuß mit „Schließen“
    <div className="sheet-body">
      <div className="sheet-scroll">
        <div className="grab" />
        {module.kind === "fehler" ? (
          <Failed attempt={attempt} retry={retry} />
        ) : (
          <Loading>Anbieter wird geladen …</Loading>
        )}
      </div>
      <div className="sheetfoot">
        <button type="button" className="btn primary wide" onClick={onClose}>
          Schließen
        </button>
      </div>
    </div>
  );
}
