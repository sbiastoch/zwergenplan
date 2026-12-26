import { describe, expect, it } from "vitest";
import { decideGates, type GatesInput } from "./ci-gates.ts";

/** Entscheidung des CI-Jobs gates als Tabelle (Plan 0029, B5, Review 2, M2; Datenweg Plan 0067, E4). */
const MAIN = "refs/heads/main";
const BRANCH = "refs/heads/plan-x";

const green = { scope: "success", check: "success", e2e: "success", smoke: "success", vitals: "success" };
const base: GatesInput = {
  ref: MAIN,
  full: "true",
  data: "false",
  e2e: "full",
  devices: "true",
  smoke: "true",
  results: green,
};
const input = (
  over: Partial<Omit<GatesInput, "results">>,
  results: Partial<GatesInput["results"]> = {},
): GatesInput => ({
  ...base,
  ...over,
  results: { ...green, ...results },
});

/** Datenweg, wie `scope` ihn ausgibt: keine Fixture-Suite, Smoke mit echten Daten */
const data = (
  over: Partial<Omit<GatesInput, "results">> = {},
  results: Partial<GatesInput["results"]> = {},
): GatesInput => input({ data: "true", e2e: "none", devices: "false", ...over }, { e2e: "skipped", ...results });

describe("decideGates (B5)", () => {
  it.each<[string, GatesInput, boolean]>([
    ["main, voll, alles grün", input({}), true],
    // Kanarienvogel: Auf main darf nie eine Auswahl gelten (ADR 0023, Nr. 7)
    ["main, e2e=select → rot", input({ e2e: "select" }), false],
    ["main, e2e=none → rot", input({ e2e: "none", devices: "false" }, { e2e: "skipped" }), false],
    ["main, E2E übersprungen → rot", input({}, { e2e: "skipped" }), false],
    ["main, E2E rot → rot", input({}, { e2e: "failure" }), false],
    ["main, Smoke rot → rot", input({}, { smoke: "failure" }), false],
    // mit Code sperrt jede Messung weiter (Plan 0067, Ziel 3)
    ["main mit Code, Messung rot → rot", input({}, { vitals: "failure" }), false],
    ["main mit Code, Messung am Zeitlimit → rot", input({}, { vitals: "cancelled" }), false],
    ["main mit Code, Messung übersprungen → rot", input({}, { vitals: "skipped" }), false],
    ["scope rot → rot", input({}, { scope: "failure" }), false],
    ["check rot → rot", input({}, { check: "failure" }), false],
    ["Branch, Auswahl mit Geräten, alles grün", input({ ref: BRANCH, e2e: "select" }), true],
    [
      "Branch, Auswahl mit Geräten, E2E übersprungen → rot",
      input({ ref: BRANCH, e2e: "select" }, { e2e: "skipped" }),
      false,
    ],
    ["Branch, volle Suite, E2E übersprungen → rot", input({ ref: BRANCH, e2e: "full" }, { e2e: "skipped" }), false],
    [
      "Branch, keine Geräte-Specs, E2E übersprungen",
      input({ ref: BRANCH, e2e: "select", devices: "false" }, { e2e: "skipped" }),
      true,
    ],
    [
      "Branch, keine Spec, E2E übersprungen",
      input({ ref: BRANCH, e2e: "none", devices: "false", smoke: "false" }, { e2e: "skipped" }),
      true,
    ],
    [
      "Branch, Smoke-Job rot → rot",
      input({ ref: BRANCH, e2e: "none", devices: "false" }, { e2e: "skipped", smoke: "failure" }),
      false,
    ],
    ["Branch, E2E rot → rot", input({ ref: BRANCH, e2e: "select" }, { e2e: "failure" }), false],
    ["Branch, Messung rot → rot", input({ ref: BRANCH, e2e: "select" }, { vitals: "failure" }), false],
    // Doku-Pfad wie bisher (Plan 0027, E10)
    [
      "Doku-Pfad, E2E, Smoke und Messung übersprungen",
      input({ full: "false" }, { e2e: "skipped", smoke: "skipped", vitals: "skipped" }),
      true,
    ],
    ["Doku-Pfad, aber E2E gelaufen → rot", input({ full: "false" }, { smoke: "skipped", vitals: "skipped" }), false],
    ["Doku-Pfad, aber Messung gelaufen → rot", input({ full: "false" }, { e2e: "skipped", smoke: "skipped" }), false],
    [
      "Doku-Pfad, check rot → rot",
      input({ full: "false" }, { e2e: "skipped", smoke: "skipped", vitals: "skipped", check: "failure" }),
      false,
    ],
    // Datenweg (Plan 0067, E4): nur auf main, ohne Fixture-Suite
    ["Datenweg, alles grün", data(), true],
    ["Datenweg, Messung rot: hält die Daten nicht auf", data({}, { vitals: "failure" }), true],
    ["Datenweg, Messung am Zeitlimit: hält die Daten nicht auf", data({}, { vitals: "cancelled" }), true],
    ["Datenweg, Messung übersprungen → rot, niemand hat gemessen", data({}, { vitals: "skipped" }), false],
    ["Datenweg, Messung ohne Ergebnis → rot", data({}, { vitals: "" }), false],
    ["Datenweg, Smoke rot → rot", data({}, { smoke: "failure" }), false],
    ["Datenweg, Smoke übersprungen → rot", data({}, { smoke: "skipped" }), false],
    ["Datenweg, check rot → rot", data({}, { check: "failure" }), false],
    ["Datenweg, scope am Zeitlimit → rot", data({}, { scope: "cancelled" }), false],
    // was `scope` nicht ausgeben kann, ist ein Fehler
    ["Datenweg, aber E2E gelaufen → rot", data({}, { e2e: "success" }), false],
    ["Datenweg außerhalb von main → rot", data({ ref: BRANCH }), false],
    ["Datenweg zusammen mit einer Auswahl → rot", data({ e2e: "select" }), false],
    ["Datenweg zusammen mit der vollen Suite → rot", data({ e2e: "full" }), false],
    [
      "Datenweg zusammen mit dem Doku-Pfad → rot",
      data({ full: "false" }, { smoke: "skipped", vitals: "skipped" }),
      false,
    ],
    ["unbekannter Wert von data zählt als Code: ohne volle Suite rot", data({ data: "ja" }), false],
  ])("%s", (_name, gates, ok) => {
    const r = decideGates(gates);
    expect(r.ok).toBe(ok);
    expect(r.message).not.toBe("");
  });

  it("eine Messung, die im Datenweg nicht grün ist, steht als Warnung im Lauf; sonst gibt es keine", () => {
    expect(decideGates(data({}, { vitals: "failure" })).warning).toContain("failure");
    expect(decideGates(data({}, { vitals: "cancelled" })).warning).toContain("cancelled");
    expect(decideGates(data()).warning).toBeUndefined();
    expect(decideGates(input({})).warning).toBeUndefined();
    expect(decideGates(input({}, { vitals: "failure" })).warning).toBeUndefined();
  });

  it("unbekannter Wert von full zählt als voll", () => {
    expect(decideGates(input({ full: "" }, { e2e: "skipped" })).ok).toBe(false);
  });
});
