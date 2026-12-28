/**
 * Netz der eigenen Stadt für den Service Worker (Plan 0078, E4): Er hält dessen Daten vor und schneidet die Nachricht der
 * Woche darauf zu. Eigene Datei, weil die App sie auch ohne Push braucht, aber nur per `import()` (`app-data-only-lazy`).
 */
import { get, set } from "./device-store.ts";

/** Ohne Eintrag gilt im Service Worker `vgn` */
const UNSET = "vgn";

/**
 * Gleicht das gespiegelte Netz an. Bei einem Wechsel beginnt „Neu“ in der Nachricht von vorn, und mit Push zählen dort
 * nur die Anbieter der neuen Stadt. Das Netz steht zuletzt: Bricht das Schreiben ab, holt der nächste Start es nach.
 */
export async function syncDeviceNetwork(network: string, providers: readonly string[]): Promise<void> {
  if (((await get("network")) ?? UNSET) === network) return;
  await set("seenIds", undefined);
  if ((await get("endpoint")) !== undefined) await set("providers", providers.length > 0 ? providers : undefined);
  await set("network", network);
}
