/**
 * Wo die Dateien eines Netzes liegen (Plan 0078, E3). `vgn` blieb, wo es immer war: Alte Service Worker, offene Tabs und
 * das Nachspielen alter Nächte lesen dort weiter. Jedes andere Netz hat seinen Ordner.
 */
import type { NetworkId } from "./regions.ts";

/** Datei im Repo, unter `data/` bzw. den Fixtures: Bestand, Ruhe und Fahrplanauszug eines Netzes */
export function dataPath(network: NetworkId, name: "offers.json" | "ruhend.json" | "fahrplan.json"): string {
  if (network !== "vgn") return `netze/${network}/${name}`;
  return name === "fahrplan.json" ? "oepnv/fahrplan.json" : name;
}

/** Datei der Website, unter `data/` */
export const siteDataPath = (
  network: NetworkId,
  name: "angebote.json" | "site.json" | "anbieter.json" | "wegzeit.json" | "linien.json",
): string => (network === "vgn" ? name : `${network}/${name}`);
