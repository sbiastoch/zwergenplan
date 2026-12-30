/**
 * Bedienung von „Zwergenplan in Zahlen“ (Plan 0090, E6). Die Seite kommt fertig aus dem Build (`render.ts`); hier werden
 * nur die Teile neu gezeichnet, die von der Auswahl abhängen. Knöpfe und Regler bleiben stehen, der Fokus also auch.
 */
import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "./zahlen.css";
import { loadCity, loadNetwork } from "../data/preferences.ts";
import { activeCity, storedNetwork } from "../domain/network-choice.ts";
import { type Choice, firstChoice, mapPoints, minutesShown, PARTS, type Part, scopeShown } from "./render.ts";
import type { ZahlenFile } from "./types.ts";

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`#${id} fehlt`);
  return element;
}

// Cast begründet: eigene Build-Ausgabe, geschrieben von vite-zahlen.ts in dieselbe Datei
const z = JSON.parse(byId("zahlen-daten", HTMLScriptElement).textContent) as ZahlenFile;
const choice: Choice = firstChoice(z);

const SHARED = ["districtSelect", "districtPick", "districtMap", "districtRank"] as const;
/** Welche Teile eine Auswahl berührt */
const TOUCHED: Record<keyof Choice, readonly Part[]> = {
  measure: ["supply"],
  city: ["districtLead", ...SHARED, "districtNote", "heat", "age", "topics", "free"],
  scope: SHARED,
  minutes: SHARED,
  district: SHARED,
  age: ["age"],
};

function set<K extends keyof Choice>(key: K, value: Choice[K]) {
  if (choice[key] === value) return;
  choice[key] = value;
  if (key === "city") choice.district = undefined;
  for (const name of TOUCHED[key]) {
    const target = document.querySelector(`[data-part="${name}"]`);
    if (target) target.innerHTML = PARTS[name](z, choice);
  }
  for (const button of document.querySelectorAll<HTMLElement>("button[data-key]")) {
    button.setAttribute(
      "aria-pressed",
      String(choice[button.dataset["key"] as keyof Choice] === button.dataset["value"]),
    );
  }
  byId("scope", HTMLElement).hidden = !scopeShown(z, choice);
  byId("minutes", HTMLElement).hidden = !minutesShown(z, choice);
}

document.addEventListener("click", ({ target }) => {
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLElement>("button[data-key]");
  // Cast begründet: Schlüssel und Werte schreibt `buttons` in render.ts
  if (button) set(button.dataset["key"] as keyof Choice, button.dataset["value"] as never);
});
const district = byId("district", HTMLSelectElement);
district.addEventListener("change", () => set("district", district.value));
const age = byId("age", HTMLInputElement);
age.addEventListener("input", () => set("age", Number(age.value)));

/** Karte: Ein Tipp wählt den nächsten Punkt; der Weg ohne Zeiger ist die Auswahl daneben (E6) */
const TAP_PIXELS = 32;
document.querySelector(".map")?.addEventListener("click", (event) => {
  const svg = event.target instanceof Element ? event.target.closest("svg") : null;
  const city = z.cities.find((c) => c.id === choice.city);
  if (!svg || !city || !(event instanceof MouseEvent)) return;
  const box = svg.getBoundingClientRect();
  const scale = box.width / svg.viewBox.baseVal.width;
  const near = mapPoints(city)
    .points.map((p) => ({
      name: p.district.name,
      pixels: Math.hypot(p.x * scale - (event.clientX - box.left), p.y * scale - (event.clientY - box.top)),
    }))
    .sort((a, b) => a.pixels - b.pixels)[0];
  if (near && near.pixels <= TAP_PIXELS) set("district", near.name);
});

/** Reiter: Das Fragment entscheidet. Beim Laden hat es das Skript im Kopf schon gesetzt (kein Sprung) */
const TABS = ["eltern", "daten"] as const;
type Tab = (typeof TABS)[number];
const tabButton = (tab: Tab) => byId(`t-${tab}`, HTMLButtonElement);
const current = (): Tab => (location.hash === "#daten" ? "daten" : "eltern");
function showTab() {
  document.documentElement.dataset["tab"] = current();
  for (const tab of TABS) {
    const button = tabButton(tab);
    button.setAttribute("aria-selected", String(tab === current()));
    button.tabIndex = tab === current() ? 0 : -1;
  }
}
for (const tab of TABS) {
  tabButton(tab).addEventListener("click", () => {
    if (tab !== current()) location.hash = tab;
  });
  tabButton(tab).addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const other = tab === "eltern" ? "daten" : "eltern";
    location.hash = other;
    tabButton(other).focus();
  });
}
addEventListener("hashchange", showTab);
showTab();

// Stadt aus der App; ohne gespeichertes Netz bleibt die gebaute (E6)
const stored = loadNetwork();
if (stored !== undefined) {
  const own = activeCity(loadCity(), storedNetwork(stored));
  if (z.cities.some((c) => c.id === own)) set("city", own);
  // Reihe breiter als das Gerät: die gewählte Stadt zeigen, ohne die Seite selbst zu bewegen
  const button = document.querySelector<HTMLElement>('.city [aria-pressed="true"]');
  const row = button?.parentElement;
  if (row) row.scrollLeft = button.offsetLeft - row.offsetLeft - Number.parseFloat(getComputedStyle(row).paddingLeft);
}
