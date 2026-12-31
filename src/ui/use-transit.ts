/**
 * Wegzeit-Tabelle: Laden und Modus der Anzeige (Plan 0009, E9–E11; ADR 0011). Kern ist ein reiner Reducer
 * (wie origin-state.ts): Geladen wird nur auf `want()` (Kind-Sheet, Karte, „Nochmal laden“) oder beim Start mit
 * gespeichertem Startpunkt (ADR 0017), höchstens einmal je Sitzung; fehlen danach nur die
 * Autozeiten, lädt der nächste Anlass alles noch einmal (Plan 0096, E8). Die Wahl eines Startpunkts löst nie einen
 * Request aus, die des Verkehrsmittels auch nicht (Plan 0096, E8): Beides geht nur in `resolveReach` ein, nie in den
 * Ladezustand.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { loadTravel, saveTravel } from "../data/preferences.ts";
import { type ChunkOutcome, loadTransit, type TransitLoad } from "../data/transit.ts";
import { airlineReach, type Origin, type ReachFn } from "../domain/reach.ts";
import type {
  DriveTableFile,
  TransitLines,
  TransitLinesFile,
  TransitSource,
  TransitTable,
  TransitTableFile,
  TravelMode,
} from "../domain/transit-types.ts";
import { NETWORK } from "./network.ts";

/**
 * Rechenlogik aus `src/domain/transit.ts`, strukturell beschrieben: Das Modul ist ein Lazy-Chunk (E10), auch Typen
 * kommen nicht statisch von dort (`transit-only-lazy`).
 */
interface TransitLogic {
  decodeTransitTable(file: TransitTableFile, placeKeys: ReadonlySet<string>): TransitTable | undefined;
  decodeTransitLines(file: TransitLinesFile, table: TransitTable): TransitLines | undefined;
  decodeDriveTable(file: DriveTableFile, table: TransitTableFile): Uint8Array | undefined;
  wayReach(
    table: TransitTable,
    origin: Origin,
    travel: TravelMode,
    more: { lines?: TransitLines | undefined; drive?: Uint8Array | null | undefined },
  ): ReachFn | undefined;
}

/**
 * Einziger Lader von `src/domain/transit.ts` (`transit-entry-only`), Chunk in `assets/oepnv/`. Entschieden am
 * Entscheidungspunkt E10: statisch lag das Start-JS über der Schwelle von 88,6 kB. Als async-Funktion mit
 * `await import(…)` wie die Lader in Lazy.tsx (Vites Preload-Helfer, Plan 0008).
 */
async function loadLogic(): Promise<TransitLogic> {
  return await import("../domain/transit.ts");
}

/** Was die Anzeige je Startpunkt zeigt (E11). Ohne Startpunkt gibt es keinen Modus. */
export type ReachMode =
  /** `driveMissing`: „Beides“ ohne Autozeiten, es zählen nur Bus & Bahn (Plan 0096, E8) */
  | { kind: "wegzeit"; travel: TravelMode; driveMissing?: true }
  /** Platzhalter, weder Luftlinie noch Wegzeit (M7) */
  | { kind: "laedt" }
  | { kind: "luftlinie"; reason: "fehler" | "ausserhalb" };

/**
 * `attempt` zählt die Ladeversuche; nur die Antwort des laufenden zählt. `retry`: Der laufende Versuch kommt vom
 * Knopf „Nochmal laden“, nicht vom Öffnen eines Sheets oder der Karte. Nur dann darf die Seite neu laden (N1,
 * Arch-Review zur Nacharbeit 0009, Befund 1).
 */
export type TransitState =
  | { kind: "aus" | "fehler"; attempt: number }
  | { kind: "laedt"; attempt: number; retry: boolean }
  /**
   * `lines`: Linien-Datei, sobald sie da ist (Plan 0012, E9); sie kommt nach der Tabelle oder gar nicht.
   * `drive`: Autozeiten (Plan 0096, E8); fehlt = unterwegs, `null` = gescheitert oder passt nicht zur Tabelle.
   * `refresh`: lädt nach einem Frische-Anlass oder für fehlende Autozeiten neu (Plan 0011, E4a); bis dahin gelten die
   * alte Tabelle, ihre Linien und Autozeiten.
   */
  | {
      kind: "bereit";
      file: TransitTableFile;
      logic: TransitLogic;
      attempt: number;
      lines?: TransitLinesFile;
      drive?: Uint8Array | null;
      refresh?: true;
    };

export type TransitAction =
  /** `retry`: „Nochmal laden“ (N1) */
  | { type: "want"; retry?: true }
  /** `drive` nur beim Neuladen: Dann kommen Tabelle und Autozeiten zusammen (`deliverLoad`) */
  | { type: "loaded"; attempt: number; file: TransitTableFile; logic: TransitLogic; drive?: Uint8Array | null }
  | { type: "failed"; attempt: number }
  /** Tabelle geladen, passt aber nicht zu den Orten der Seite (alte `wegzeit.json`, E8): wie ein Fehlschlag */
  | { type: "stale"; attempt: number }
  /** Linien angekommen (Plan 0012, E9): nur für die fertige Tabelle desselben Versuchs */
  | { type: "lines"; attempt: number; lines: TransitLinesFile }
  /** Autozeiten angekommen (Plan 0096, E8), `null`: gescheitert oder passen nicht */
  | { type: "drive"; attempt: number; drive: Uint8Array | null }
  /** Frische-Anlass (Plan 0011, E4a): eine fertige Tabelle neu laden, am HTTP-Cache vorbei */
  | { type: "refresh" };

/** Mit gespeichertem Startpunkt (Stadtteil oder Punkt, ADR 0017) lädt die Tabelle gleich beim Start (E9, Auslöser 1). */
export function initialTransitState(storedOrigin: boolean): TransitState {
  return storedOrigin ? { kind: "laedt", attempt: 1, retry: false } : { kind: "aus", attempt: 0 };
}

/** Ein Versuch läuft: erstes Laden oder Neuladen einer fertigen Tabelle (E4a) */
const loading = (state: TransitState) => state.kind === "laedt" || (state.kind === "bereit" && state.refresh === true);

/** Scheitern beim Auffrischen nur die Autozeiten, gelten die alten weiter, solange sie zur Tabelle passen (E4a) */
const keptDrive = (state: TransitState, file: TransitTableFile): Uint8Array | null =>
  (state.kind === "bereit" && state.file.id === file.id && state.drive) || null;

export function transitReducer(state: TransitState, action: TransitAction): TransitState {
  const { attempt } = state;
  switch (action.type) {
    case "want":
      if (state.kind === "bereit" && state.drive === null) {
        // Autozeiten fehlen (Plan 0096, E8): alles neu laden, sonst passten sie womöglich nicht zur alten Tabelle. Vom
        // Knopf aus gelten sie bis dahin als unterwegs.
        const { drive: _missing, ...rest } = state;
        const next = action.retry ? rest : state;
        return state.refresh ? next : { ...next, attempt: attempt + 1, refresh: true };
      }
      // nur aus „aus“ oder „fehler“; laufend oder fertig bleibt es, wie es ist (höchstens einmal je Sitzung)
      return state.kind === "aus" || state.kind === "fehler"
        ? { kind: "laedt", attempt: attempt + 1, retry: action.retry === true }
        : state;
    case "loaded":
      if (!loading(state) || action.attempt !== attempt) return state;
      return {
        kind: "bereit",
        file: action.file,
        logic: action.logic,
        attempt,
        ...(action.drive !== undefined && { drive: action.drive ?? keptDrive(state, action.file) }),
      };
    case "failed":
      if (!loading(state) || action.attempt !== attempt) return state;
      if (state.kind === "bereit") {
        // Scheitert das Neuladen, bleiben die alte Tabelle und ihre Linien (E4a; Arch-Review 0011, Finding 4). Ohne
        // `refresh`, nicht `refresh: undefined` (exactOptionalPropertyTypes). Autozeiten, die noch unterwegs waren,
        // kommen nicht mehr.
        const { refresh: _done, ...rest } = state;
        return { ...rest, attempt, drive: state.drive ?? null };
      }
      return { kind: "fehler", attempt };
    case "stale":
      // erst so wirkt „Nochmal laden“ (want() nur aus „fehler“), Arch-Review 0009, Befund 2. Während des Neuladens
      // nicht: Die neue Tabelle kennt die neuen Orte (E4a).
      if (state.kind !== "bereit" || state.refresh || action.attempt !== attempt) return state;
      return { kind: "fehler", attempt };
    case "lines":
      if (state.kind !== "bereit" || action.attempt !== attempt) return state;
      return { ...state, lines: action.lines };
    case "drive":
      if (state.kind !== "bereit" || action.attempt !== attempt) return state;
      return { ...state, drive: action.drive };
    case "refresh":
      return state.kind === "bereit" && !state.refresh ? { ...state, attempt: attempt + 1, refresh: true } : state;
  }
}

/**
 * Gleich die Seite neu laden (Plan 0009, N1; ersetzt den Knopf „Seite neu laden“ aus M8): Beim Wiederholen
 * („Nochmal laden“) scheiterte nur der Import der Rechenlogik, die Tabelle kam, das Netz steht also. Chromium behält
 * einen gescheiterten `import()` in der Module-Map, dort hilft nur noch das Neuladen; WebKit und Firefox holen ihn
 * neu (whatwg/html#10327) und kommen beim Wiederholen meist gar nicht hierher. Nicht beim ersten Versuch (dann erst
 * „Nochmal laden“), nicht ohne Tabelle (wohl ohne Netz: ein Neuladen endete auf der Fehlerseite des Browsers), nicht
 * nach dem Zeitlimit (der Import läuft weiter, der nächste Versuch bekommt ihn). URL-Filter und der gespeicherte
 * Startpunkt bleiben beim Neuladen (ADR 0017).
 */
export function reloadAfterRetry(retry: boolean, load: { chunk: ChunkOutcome; file: unknown }): boolean {
  return retry && load.chunk === "fehler" && load.file !== undefined;
}

/**
 * Zustellung eines Ladeergebnisses (Plan 0012, E9, Review B1; als reine Funktion testbar, Review 2, W4):
 * Neuladen (N1), `loaded`/`failed` nur, solange der Versuch aktuell ist (`isLive`), danach Linien und Autozeiten
 * **ohne** `isLive`. Der Effekt ist nach `loaded` schon abgeräumt (`attempt` wird 0), sie kommen später; geschützt
 * wird allein über den Reducer (nur „bereit“, gleicher Versuch).
 *
 * Beim Neuladen (`outdated` gesetzt; Plan 0096, E8) wartet `loaded` auf die Autozeiten, sonst verschwänden die alten
 * kurz und die Liste spränge. Passt die alte Tabelle nicht mehr zu den Orten der Seite (`outdated` erfüllt sich), kommt
 * die neue sofort.
 */
export function deliverLoad(
  load: TransitLoad<TransitLogic>,
  ctx: {
    attempt: number;
    retry: boolean;
    isLive: () => boolean;
    dispatch: (action: TransitAction) => void;
    reload: () => void;
    outdated?: Promise<undefined>;
  },
): void {
  if (!ctx.isLive()) return;
  if (reloadAfterRetry(ctx.retry, load)) {
    ctx.reload();
    return;
  }
  const { logic, file } = load;
  const { attempt, dispatch } = ctx;
  if (!logic || !file) {
    dispatch({ type: "failed", attempt });
    return;
  }
  const drive = load.drive.then((given) => (given && logic.decodeDriveTable(given, file)) ?? null);
  const show = (known?: Uint8Array | null) => {
    dispatch({ type: "loaded", attempt, file, logic, ...(known !== undefined && { drive: known }) });
    void load.lines.then((lines) => {
      if (lines) dispatch({ type: "lines", attempt, lines });
    });
    if (known === undefined) void drive.then((late) => dispatch({ type: "drive", attempt, drive: late }));
  };
  if (ctx.outdated) void Promise.race([drive, ctx.outdated]).then(show);
  else show();
}

/**
 * Dekodierte Tabelle zu den Orten der Seite: `undefined`, solange Tabelle, Logik oder Orte fehlen; `null`, wenn
 * sie nicht passt (alte `wegzeit.json` aus dem HTTP-Cache, E8). `useTransit` meldet `null` dem Reducer als `stale`.
 * Hängt nur an Datei und Logik, nicht am ganzen Zustand: Die Ankunft der Linien dekodiert die Tabelle nicht neu.
 */
export function decodeFor(
  file: TransitTableFile | undefined,
  logic: TransitLogic | undefined,
  placeKeys: ReadonlySet<string> | undefined,
): TransitTable | null | undefined {
  if (!file || !logic || !placeKeys) return undefined;
  return logic.decodeTransitTable(file, placeKeys) ?? null;
}

/**
 * Dekodierte Linien zur Tabelle (Plan 0012, E8/E9). `undefined` ohne Datei oder wenn sie nicht passt: Das ist kein
 * `stale`, die Wegzeit bleibt, nur ohne Linien.
 */
export function decodeLinesFor(
  lines: TransitLinesFile | undefined,
  table: TransitTable | null | undefined,
  logic: TransitLogic | undefined,
): TransitLines | undefined {
  if (!lines || !table || !logic) return undefined;
  return logic.decodeTransitLines(lines, table);
}

/**
 * Modus und Entfernung je Lage (E11). Je Startpunkt ist alles eine Art: Wegzeit oder Luftlinie. Ohne Autozeiten fällt
 * „Auto“ auf die Luftlinie zurück, „Beides“ auf Bus & Bahn; Bus & Bahn wartet nie auf sie (Plan 0096, E8).
 */
export function resolveReach(
  state: TransitState,
  table: TransitTable | null | undefined,
  origin: Origin | undefined,
  travel: TravelMode,
  lines?: TransitLines,
): { mode: ReachMode | undefined; reach: ReachFn | undefined } {
  if (!origin) return { mode: undefined, reach: undefined };
  const drive = state.kind === "bereit" ? state.drive : undefined;
  if (state.kind === "fehler" || table === null) {
    return { mode: { kind: "luftlinie", reason: "fehler" }, reach: airlineReach(origin) };
  }
  if (state.kind !== "bereit" || !table || (travel !== "oepnv" && drive === undefined)) {
    return { mode: { kind: "laedt" }, reach: undefined };
  }
  const reach = state.logic.wayReach(table, origin, travel, { lines, drive });
  // außerhalb des Stadtgebiets hülfe auch „Nochmal laden“ nicht, das geht also vor
  if (!reach) return { mode: { kind: "luftlinie", reason: "ausserhalb" }, reach: airlineReach(origin) };
  if (travel === "auto" && !drive)
    return { mode: { kind: "luftlinie", reason: "fehler" }, reach: airlineReach(origin) };
  const missing = travel === "beides" && drive === null;
  return { mode: { kind: "wegzeit", travel, ...(missing && { driveMissing: true }) }, reach };
}

/**
 * Ob die Grenze „bis … Min.“ zählt (Badge, Zurücksetzen): mit Wegzeit und schon solange sie lädt, damit das
 * Badge nach dem Laden nicht springt (M7). Bei Luftlinie oder ohne Startpunkt wirkt sie nicht.
 */
export function limitActive(mode: ReachMode | undefined): boolean {
  return mode?.kind === "wegzeit" || mode?.kind === "laedt";
}

export interface TransitApi {
  /** `undefined`: kein Startpunkt */
  mode: ReachMode | undefined;
  /** `undefined`: kein Startpunkt oder Tabelle lädt */
  reach: ReachFn | undefined;
  /** Namensnennung aus `wegzeit.json` (E3), sobald die Tabelle passt */
  source: TransitSource | undefined;
  /** gewähltes Verkehrsmittel (Plan 0096, E9), gilt auch ohne Startpunkt für die Routen-Links */
  travel: TravelMode;
  /** speichert die Wahl; löst nie einen Request aus */
  setTravel: (travel: TravelMode) => void;
  /** Auslöser 2 und 3 aus E9: Kind-Sheet, Karte */
  want: () => void;
  /** Auslöser 4 aus E9: „Nochmal laden“; scheitert dabei nur der Chunk, lädt die Seite neu (N1) */
  retry: () => void;
  /**
   * Frische-Anlass (Plan 0011, E4a): War die Tabelle geladen, lädt sie mit neu. Ausnahme von „höchstens einmal je
   * Sitzung“; der Request ist für alle gleich und hängt nicht vom Startpunkt ab (ADR 0011).
   */
  refresh: () => void;
}

/**
 * `origin` beim ersten Aufruf entscheidet über das Laden beim Start (gespeicherter Startpunkt, E9; ADR 0017). Danach geht der
 * Startpunkt nur noch in die Rechnung ein. `placeKeys`: Orte der Seite (`undefined`, solange `angebote.json` lädt).
 */
export function useTransit(origin: Origin | undefined, placeKeys: ReadonlySet<string> | undefined): TransitApi {
  const [travel, setTravelState] = useState(loadTravel);
  const setTravel = useCallback((next: TravelMode) => {
    setTravelState(next);
    saveTravel(next);
  }, []);
  const [state, dispatch] = useReducer(transitReducer, origin !== undefined, initialTransitState);
  const attempt = loading(state) ? state.attempt : 0;
  const retry = state.kind === "laedt" && state.retry;
  const refreshing = state.kind === "bereit" && state.refresh === true;
  /** Meldet einem laufenden Neuladen, dass die alte Tabelle nicht mehr passt (`outdated` in `deliverLoad`) */
  const dropOld = useRef<() => void>(undefined);

  useEffect(() => {
    if (attempt === 0) return;
    let live = true;
    // Rechenlogik und Tabelle parallel, ein Zeitlimit für beide. Ab dem zweiten Versuch ohne HTTP-Cache; scheitert
    // bei „Nochmal laden“ nur der Chunk, lädt die Seite neu (N1).
    // Linien und Autozeiten kommen danach, auch wenn der Effekt dann schon abgeräumt ist (deliverLoad, Plan 0012, E9).
    const outdated = refreshing
      ? new Promise<undefined>((resolve) => {
          dropOld.current = () => resolve(undefined);
        })
      : undefined;
    void loadTransit(loadLogic, attempt > 1, NETWORK).then((load) =>
      deliverLoad(load, {
        attempt,
        retry,
        isLive: () => live,
        dispatch,
        reload: () => window.location.reload(),
        ...(outdated && { outdated }),
      }),
    );
    return () => {
      live = false;
    };
  }, [attempt, retry, refreshing]);

  const ready = state.kind === "bereit" ? state : undefined;
  const file = ready?.file;
  const logic = ready?.logic;
  const linesFile = ready?.lines;
  const table = useMemo(() => decodeFor(file, logic, placeKeys), [file, logic, placeKeys]);
  const lines = useMemo(() => decodeLinesFor(linesFile, table, logic), [linesFile, table, logic]);
  // Passt die Tabelle nicht, führt der Reducer das als Fehler; die Anzeige fällt schon jetzt zurück (resolveReach).
  const loadedAttempt = state.attempt;
  useEffect(() => {
    if (table !== null) return;
    dropOld.current?.();
    dispatch({ type: "stale", attempt: loadedAttempt });
  }, [table, loadedAttempt]);
  const { mode, reach } = useMemo(
    () => resolveReach(state, table, origin, travel, lines),
    [state, table, origin, travel, lines],
  );
  const want = useCallback(() => dispatch({ type: "want" }), []);
  const retryNow = useCallback(() => dispatch({ type: "want", retry: true }), []);
  const refresh = useCallback(() => dispatch({ type: "refresh" }), []);
  return { mode, reach, source: table?.source, travel, setTravel, want, retry: retryNow, refresh };
}
