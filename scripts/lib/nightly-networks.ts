/**
 * Welche Netze der Nachtlauf abarbeitet, jedes in seiner Spur (Plan 0078, E6): die mit Anbietern im Katalog. Eins ohne ergäbe
 * einen leeren Bestand, und der ist rot. Läuft in Actions ohne `pnpm install`: nur Node und src/domain, der Katalog
 * deshalb als Text statt über ein YAML-Paket. Rein.
 */
import { NETWORK_IDS, type NetworkId, networkOf, REGION_IDS } from "../../src/domain/regions.ts";

const ENTRY = /^- id: (\S+)$/m;

/** Anbieter mit ihrem Netz; Verzeichnisse und Sammelkalender zählen nicht */
function providersIn(catalog: string): Array<{ id: string; network: NetworkId }> {
  return catalog.split(/^(?=- id: )/m).flatMap((block) => {
    const id = ENTRY.exec(block)?.[1];
    const region = REGION_IDS.find((r) => r === /^ {2}region: (\S+)$/m.exec(block)?.[1]);
    if (id === undefined || !/^ {2}role: anbieter$/m.test(block)) return [];
    if (region === undefined) throw new Error(`${id}: keine bekannte Region`);
    return [{ id, network: networkOf(region) }];
  });
}

/** `netz` leer: alle mit Anbietern; mit `only` nur deren Netze. Unbekanntes ist ein Fehler, kein leerer Lauf */
export function nightlyNetworks(catalog: string, o: { netz: string; only: readonly string[] }): NetworkId[] {
  const providers = providersIn(catalog);
  const unknown = o.only.filter((id) => !providers.some((p) => p.id === id));
  if (unknown.length > 0) throw new Error(`only: unbekannter Anbieter ${unknown.join(", ")}`);
  const wanted = o.only.length > 0 ? providers.filter((p) => o.only.includes(p.id)) : providers;
  const networks = NETWORK_IDS.filter((n) => wanted.some((p) => p.network === n));
  if (o.netz === "") {
    if (networks.length === 0) throw new Error("kein Netz mit Anbietern im Katalog");
    return networks;
  }
  const one = networks.find((n) => n === o.netz);
  if (one === undefined) throw new Error(`netz ${o.netz}: unbekannt oder ohne (gewählte) Anbieter`);
  return [one];
}
