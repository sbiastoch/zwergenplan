/**
 * Wo die Dateien eines Netzes liegen (Plan 0078, E3). `vgn` blieb, wo es immer war: Alte Service Worker, offene Tabs und
 * das Nachspielen alter Nächte lesen dort weiter. Jedes andere Netz hat seinen Ordner.
 */
import type { NetworkId } from "./regions.ts";

/** Fahrplanauszug im Repo, unter `data/` bzw. den Fixtures */
export const timetablePath = (network: NetworkId): string =>
  network === "vgn" ? "oepnv/fahrplan.json" : `netze/${network}/fahrplan.json`;

/** Datei der Website, unter `data/` */
export const siteDataPath = (network: NetworkId, name: "wegzeit.json" | "linien.json"): string =>
  network === "vgn" ? name : `${network}/${name}`;
