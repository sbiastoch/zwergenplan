/**
 * CI-Job `gates` (Plan 0029, B5): prüft die Ergebnisse aller Jobs, Entscheidung rein in lib/ci-gates.ts.
 * Eingaben aus der Umgebung (ci.yml): REF, FULL, DATA, E2E_MODE, DEVICES, SMOKE_MODE und R_SCOPE, R_CHECK, R_E2E, R_SMOKE,
 * R_VITALS.
 * Läuft ohne `pnpm install`, deshalb nur Node-Builtins und reine Module (`ci-scope-builtins-only`).
 */
import { decideGates, type GatesInput } from "./lib/ci-gates.ts";

const env = (name: string) => process.env[name] ?? "";

const input: GatesInput = {
  ref: env("REF"),
  full: env("FULL"),
  data: env("DATA"),
  e2e: env("E2E_MODE"),
  devices: env("DEVICES"),
  smoke: env("SMOKE_MODE"),
  results: {
    scope: env("R_SCOPE"),
    check: env("R_CHECK"),
    e2e: env("R_E2E"),
    smoke: env("R_SMOKE"),
    vitals: env("R_VITALS"),
  },
};
const { results: r, ...scope } = input;
console.log(
  `ref=${scope.ref} full=${scope.full} data=${scope.data} e2e=${scope.e2e} devices=${scope.devices} smoke=${scope.smoke} | ` +
    `scope=${r.scope} check=${r.check} e2e=${r.e2e} smoke=${r.smoke} vitals=${r.vitals}`,
);
const decision = decideGates(input);
if (decision.warning !== undefined) console.log(`::warning title=Messungen::${decision.warning}`);
if (decision.ok) {
  console.log(decision.message);
} else {
  console.log(`::error::${decision.message}`);
  process.exit(1);
}
