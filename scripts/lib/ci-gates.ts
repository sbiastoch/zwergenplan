/**
 * Entscheidung des CI-Jobs `gates` (Plan 0029, B5, Review 2, M2), rein: der eine Knoten für „alles grün“. Die
 * Eingaben setzt ci.yml über `env`, das CLI scripts/ci-gates.ts liest sie. Nur Node-Builtins
 * (`ci-scope-builtins-only`), der Job läuft ohne `pnpm install`.
 *
 * - `scope` und `check` sind immer `success`.
 * - Datenweg (`data == true`, Plan 0067, E4; ADR 0045), nur auf `main` und ohne Fixture-Suite: Smoke `success`. Die
 *   Messungen müssen gelaufen sein, rot oder am Zeitlimit geben sie nur eine Warnung. Dass wirklich nur Daten dazukamen,
 *   prüft ci.yml danach in einem eigenen Schritt.
 * - Doku-Pfad (`full == false`): E2E, Smoke und Messungen übersprungen (Plan 0027, E10).
 * - Auf `main` sonst: `e2e == full`, E2E, Smoke und Messungen `success`. Eine Auswahl auf `main` ist immer rot, damit
 *   nur voll geprüfter Code ausgeliefert wird (ADR 0023, Nr. 7; ADR 0021, Nr. 10).
 * - Auf Branches: Smoke und Messungen `success`; E2E `success`, übersprungen nur bei `e2e == none` oder
 *   `devices == false` (Review 2, m2).
 */

export interface GatesInput {
  /** `github.ref` */
  ref: string;
  /** Ausgaben von `scope` */
  full: string;
  data: string;
  e2e: string;
  devices: string;
  smoke: string;
  /** `needs.<job>.result`: success, failure, cancelled (auch am Zeitlimit), skipped */
  results: { scope: string; check: string; e2e: string; smoke: string; vitals: string };
}

export interface GatesDecision {
  ok: boolean;
  message: string;
  /** Befund, der nicht sperrt; das CLI zeigt ihn als Warnung des Laufs */
  warning?: string;
}

const MAIN_REF = "refs/heads/main";

export function decideGates(input: GatesInput): GatesDecision {
  const { ref, full, data, e2e, devices, results } = input;
  const red = (message: string): GatesDecision => ({ ok: false, message });
  if (results.scope !== "success") return red(`scope ist ${results.scope}`);
  if (results.check !== "success") return red(`check ist ${results.check}`);
  if (data === "true") return decideDataPath(input);

  if (full === "false") {
    return results.e2e === "skipped" && results.smoke === "skipped" && results.vitals === "skipped"
      ? { ok: true, message: "Doku-Pfad: nur check, kein E2E, kein Deploy" }
      : red(`Doku-Pfad, aber E2E ${results.e2e}, Smoke ${results.smoke}, Messungen ${results.vitals}`);
  }

  if (results.smoke !== "success") return red(`Smoke ist ${results.smoke}`);
  if (results.vitals !== "success") return red(`Messungen sind ${results.vitals}`);
  if (ref === MAIN_REF) {
    if (e2e !== "full") return red(`auf main muss die volle Suite laufen, scope meldet e2e=${e2e}`);
    if (results.e2e !== "success") return red(`E2E ist ${results.e2e}`);
    return { ok: true, message: "alle Gates grün, volle Suite" };
  }

  if (results.e2e === "success") return { ok: true, message: `alle Gates grün (e2e=${e2e})` };
  if (results.e2e === "skipped" && (e2e === "none" || devices === "false")) {
    return { ok: true, message: `alle Gates grün, keine Geräte-Specs (e2e=${e2e})` };
  }
  return red(`E2E ist ${results.e2e} bei e2e=${e2e}, devices=${devices}`);
}

/** Datenweg: was `scope` so nicht ausgeben kann, ist rot, statt dass ein Fehler dort ungeprüften Code ausliefert. */
function decideDataPath({ ref, full, e2e, results }: GatesInput): GatesDecision {
  const red = (message: string): GatesDecision => ({ ok: false, message });
  if (ref !== MAIN_REF) return red(`Datenweg außerhalb von main (${ref})`);
  if (full !== "true" || e2e !== "none") return red(`Datenweg, aber scope meldet full=${full}, e2e=${e2e}`);
  if (results.e2e !== "skipped") return red(`Datenweg, aber E2E ${results.e2e}`);
  if (results.smoke !== "success") return red(`Smoke ist ${results.smoke}`);
  const message = "Datenweg: seit dem Live-Stand nur Daten, Smoke-Test grün";
  if (results.vitals === "success") return { ok: true, message };
  if (results.vitals !== "failure" && results.vitals !== "cancelled")
    return red(`Messungen sind ${results.vitals || "ohne Ergebnis"}: niemand hat gemessen`);
  return {
    ok: true,
    message,
    warning: `Messungen sind ${results.vitals}. Die Daten gehen trotzdem live; vor dem nächsten Code auf main beheben.`,
  };
}
