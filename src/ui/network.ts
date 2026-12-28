/**
 * Das Netz dieser Seite (Plan 0078, E4; ADR 0053): steht beim Laden fest und wechselt nur mit einer neuen Seite. So
 * mischt kein Teil der App zwei Netze (Katalog, Wegzeit, Kartenausschnitt, Filter).
 */
import {
  loadCity,
  loadNetwork,
  loadNetworkPending,
  loadOriginDistrict,
  loadOriginPoint,
  loadSaved,
  loadSavedNetworks,
  loadSavedProviders,
  loadTentative,
  saveCity,
  saveNetworkPending,
  saveOrigin,
} from "../data/preferences.ts";
import { fetchSite } from "../data/site.ts";
import { isDistrictIn } from "../domain/districts.ts";
import { inBounds } from "../domain/geo.ts";
import {
  activeCity,
  activeNetwork,
  idsIn,
  NETWORK_PARAM,
  networkParam,
  storedNetwork,
  visibleRegions,
} from "../domain/network-choice.ts";
import { NETWORKS, type NetworkId, networkOf, type RegionId, regionList } from "../domain/regions.ts";

// ohne `location` (Unit-Tests in Node) gilt die Adresse ohne Parameter
const search = () => (typeof location === "undefined" ? "" : location.search);

export const NETWORK: NetworkId = activeNetwork(search(), loadNetwork());
/** Netz der gespeicherten Stadt; weicht es ab, ist die Seite ein Besuch */
export const HOME_NETWORK: NetworkId = storedNetwork(loadNetwork());
export const IS_VISIT = NETWORK !== HOME_NETWORK;
export const VISIBLE_REGIONS = visibleRegions(NETWORK);
/** Mehr als ein sichtbares Netz? Erst dann gibt es etwas zu wählen */
export const HAS_CHOICE = new Set(Object.values(VISIBLE_REGIONS).map((r) => r?.network)).size > 1;

/** Gewählte Stadt; im Besuch die eigene, damit man die besuchte wählen kann */
export const homeCity = (): RegionId => activeCity(loadCity(), HOME_NETWORK);
/** Stadt, deren Stadtteile zuerst stehen */
export const shownCity = (): RegionId => activeCity(loadCity(), NETWORK);

/** `netz=` für die Adresse dieser Seite, sonst leer */
export const networkInUrl = (hasTarget: boolean): string =>
  networkParam({ active: NETWORK, stored: HOME_NETWORK, hasTarget });

/** Zeigt die Adresse (Zurück-Taste) ein anderes Netz als diese Seite? */
export const isOtherNetwork = (): boolean => activeNetwork(search(), loadNetwork()) !== NETWORK;

/** Was eine Seite beim Start aus dem Speicher liest und eine andere inzwischen ändern kann */
const savedStand = () =>
  JSON.stringify([loadSaved(), loadTentative(), loadSavedProviders(), storedNetwork(loadNetwork()), loadCity()]);

/**
 * Seite aus dem Seiten-Cache des Browsers („Zurück“ ohne `popstate`): Hat sich die Stadt oder Gemerktes inzwischen
 * geändert (im Besuch), gilt ihr Stand nicht mehr
 */
export const watchRestore = (): (() => void) => {
  let left = savedStand();
  const onHide = () => {
    left = savedStand();
  };
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted && (isOtherNetwork() || savedStand() !== left)) location.reload();
  };
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  return () => {
    window.removeEventListener("pagehide", onHide);
    window.removeEventListener("pageshow", onShow);
  };
};

/** Anbieter-Abos, die für die Nachricht zählen: die der eigenen Stadt */
export const homeProviders = (ids: readonly string[]): string[] => idsIn(ids, loadSavedNetworks(), HOME_NETWORK);

const urlOf = (query: string) => `${import.meta.env.BASE_URL}${query && `?${query}`}`;
const go = (query: string) => location.replace(urlOf(query));

/** Erst laden, dann wechseln: Ohne Datei stünde die App vor einer Fehlerseite. `false`: nicht erreichbar */
async function reach(network: NetworkId): Promise<boolean> {
  return fetchSite(network).then(
    () => true,
    () => false,
  );
}

/** Anderes Netz ansehen, ohne die eigene Stadt zu ändern (Gemerktes, E5). `query`: Ansicht dort */
export async function visit(network: NetworkId, query: string): Promise<boolean> {
  if (!(await reach(network))) return false;
  const param = network === storedNetwork(loadNetwork()) ? "" : `${NETWORK_PARAM}=${network}`;
  // neuer Verlaufseintrag: „Zurück“ führt aus dem Besuch heraus
  location.assign(urlOf([query, param].filter(Boolean).join("&")));
  return true;
}

/** Zurück in die eigene Stadt */
export const goHome = (): void => go("");

/** so lange darf das Schreiben für den Service Worker den Wechsel aufhalten */
const DEVICE_MS = 1000;

/**
 * Sagt dem Service Worker, welches Netz er vorhält. Bis das geklappt hat, bleibt ein Merker stehen, und der nächste
 * Start holt es nach (`repairWorker`)
 */
async function informWorker(network: NetworkId): Promise<void> {
  try {
    // nur per `import()`: Der Geräte-Speicher gehört nicht in den Start (`app-data-only-lazy`)
    const { syncDeviceNetwork } = await import("../data/device-network.ts");
    await syncDeviceNetwork(network, idsIn(loadSavedProviders(), loadSavedNetworks(), network));
    // inzwischen wieder anders gewählt: Der Merker gehört dann zu jener Wahl
    if (storedNetwork(loadNetwork()) === network) saveNetworkPending(false);
  } catch {
    // kein Geräte-Speicher oder offline: Der Merker bleibt
  }
}

/** Beim Start: einen abgebrochenen Wechsel nachholen. Ohne Merker lädt nichts */
export const repairWorker = (): void => {
  if (loadNetworkPending()) void informWorker(HOME_NETWORK);
};

/** Stadt speichern und, wenn sich das Netz ändert, den Service Worker informieren */
async function store(city: RegionId, network: NetworkId): Promise<void> {
  const changed = storedNetwork(loadNetwork()) !== network;
  if (changed) saveNetworkPending(true);
  saveCity(city, network);
  if (changed) await informWorker(network);
}

/**
 * Laufnummer der Stadtwechsel: Wer inzwischen etwas anderes gewählt oder den Schritt verlassen hat, soll nicht mehr in
 * die alte Wahl springen, wenn deren Datei endlich da ist
 */
let turn = 0;
export const cancelSwitch = (): void => {
  turn++;
};

export type SwitchResult = "gleich" | "neu" | "fehler" | "ueberholt";

/**
 * Stadt wechseln. Im eigenen Netz ändert sich nur die Reihenfolge der Stadtteile (`"gleich"`), sonst lädt die Seite neu
 * (`"neu"`), auch wenn jemand im Besuch dessen Stadt wählt. `beforeGo` läuft erst, wenn der Wechsel feststeht. Eine neue
 * Wahl oder `cancelSwitch` macht die laufende `"ueberholt"`; ab dem Speichern steht der Wechsel fest.
 */
export async function switchCity(city: RegionId, beforeGo?: () => void): Promise<SwitchResult> {
  const mine = ++turn;
  const network = networkOf(city);
  if (network === NETWORK && !IS_VISIT) {
    void store(city, network);
    return "gleich";
  }
  const reached = await reach(network);
  if (mine !== turn) return "ueberholt";
  if (!reached) return "fehler";
  // Vorschau eines unsichtbaren Netzes (E7): Gespeichert gälte es nicht, also bleibt es beim Besuch
  if (!NETWORKS[network].isPublic) {
    beforeGo?.();
    go(`${NETWORK_PARAM}=${network}`);
    return "neu";
  }
  const point = loadOriginPoint();
  const district = loadOriginDistrict();
  // Ein Startpunkt in der alten Stadt gilt nicht mehr
  if ((point && !inBounds(point, NETWORKS[network].bbox)) || (district && !isDistrictIn(district, network)))
    saveOrigin(undefined);
  await Promise.race([store(city, network), new Promise((resolve) => setTimeout(resolve, DEVICE_MS))]);
  // In dieser Sekunde anders entschieden: Neu geladen wird trotzdem, es gilt, was jetzt gespeichert ist
  if (mine !== turn) {
    go("");
    return "neu";
  }
  beforeGo?.();
  // Ließ sich nichts speichern (privater Modus), trägt die Adresse das Netz
  go(storedNetwork(loadNetwork()) === network ? "" : `${NETWORK_PARAM}=${network}`);
  return "neu";
}

export const unreachable = (network: NetworkId): string =>
  `Die Angebote für ${regionList(network)} sind gerade nicht erreichbar.`;
