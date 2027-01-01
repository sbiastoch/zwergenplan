/** Katalog-YAML ohne Dateizugriff (Plan 0030): Anhängen mit stabiler Formatierung, Entfernen. */
import { isMap, isPair, isScalar, isSeq, parseDocument, visit } from "yaml";

/** Listen, die als Block stehen bleiben: eine Notiz je Zeile statt einer überlangen Flow-Zeile (Review M4). */
const BLOCK_LISTS = new Set(["notes"]);

/**
 * Hängt Einträge an den Katalog-Text an, ohne Kommentare der übrigen zu ändern: `geo` und Listen aus Skalaren als
 * Flow (`[ a, b ]`, `{ lat, lon }`), wie der Katalog sie von Hand schreibt.
 */
export function appendEntries(text: string, entries: readonly object[]): string {
  const doc = parseDocument(text);
  for (const e of entries) doc.add(doc.createNode(e));
  visit(doc, {
    Pair(_, pair) {
      if (!isPair(pair) || !isScalar(pair.key)) return;
      if (pair.key.value === "geo" && isMap(pair.value)) pair.value.flow = true;
      if (BLOCK_LISTS.has(String(pair.key.value))) return;
      if (isSeq(pair.value) && pair.value.items.every(isScalar)) pair.value.flow = true;
    },
  });
  return doc.toString({ lineWidth: 0 });
}

/** Eintrag mit dieser `id` in der Wurzelliste */
function entryOf(root: unknown, id: string) {
  if (!isSeq(root)) throw new Error("Katalog ist keine Liste");
  return root.items.find((item) => {
    const key = isMap(item) ? item.get("id", true) : undefined;
    return isScalar(key) && String(key.value) === id;
  });
}

/**
 * Hängt Programmseiten an das `programme` des Eintrags `id` an (Pflegelauf, Plan 0049, E3), ohne den übrigen Text
 * umzuformen. G2 mit `allowProgrammeAppend` prüft, dass sich sonst nichts ändert. Unbekanntes ist ein Fehler.
 */
export function appendProgramme(text: string, id: string, pages: readonly object[]): string {
  const doc = parseDocument(text);
  const entry = entryOf(doc.contents, id);
  const programme = isMap(entry) ? entry.get("programme", true) : undefined;
  if (!isSeq(programme)) throw new Error(`${id}: nicht im Katalog oder ohne programme`);
  for (const page of pages) programme.add(doc.createNode(page));
  return doc.toString({ lineWidth: 0 });
}

/**
 * Entfernt Einträge nach `id`, ohne die übrigen umzuformen. Nur für den Katalog eines Trockenlaufs (Entdecken-Eval,
 * Plan 0032, E9); `data/providers.yaml` ändert es nie. Eine unbekannte ID ist ein Fehler.
 */
export function removeEntries(text: string, ids: readonly string[]): string {
  const doc = parseDocument(text);
  const root = doc.contents;
  if (!isSeq(root)) throw new Error("Katalog ist keine Liste");
  for (const id of ids) {
    const index = root.items.findIndex((item) => {
      const key = isMap(item) ? item.get("id", true) : undefined;
      return isScalar(key) && String(key.value) === id;
    });
    if (index < 0) throw new Error(`${id}: nicht im Katalog`);
    root.items.splice(index, 1);
  }
  return doc.toString({ lineWidth: 0 });
}

/**
 * Entfernt Programmseiten (Anbieter und genaue `url`), ohne den Rest umzuformen. Nur für die Katalogkopie der Messung
 * von Ziel 1 (Plan 0049, Nachtrag 3, Schritt C); `data/providers.yaml` ändert es nie. Unbekanntes ist ein Fehler.
 */
export function removeProgrammePages(text: string, removals: ReadonlyArray<{ anbieter: string; url: string }>): string {
  const doc = parseDocument(text);
  const root = doc.contents;
  if (!isSeq(root)) throw new Error("Katalog ist keine Liste");
  for (const { anbieter, url } of removals) {
    const entry = entryOf(root, anbieter);
    const programme = isMap(entry) ? entry.get("programme", true) : undefined;
    if (!isSeq(programme)) throw new Error(`${anbieter}: nicht im Katalog oder ohne programme`);
    const index = programme.items.findIndex((g) => {
      const u = isMap(g) ? g.get("url", true) : undefined;
      return isMap(g) && g.get("use") !== "info" && isScalar(u) && String(u.value) === url;
    });
    if (index < 0) throw new Error(`${anbieter}: keine Programmseite ${url}`);
    programme.items.splice(index, 1);
  }
  return doc.toString({ lineWidth: 0 });
}
