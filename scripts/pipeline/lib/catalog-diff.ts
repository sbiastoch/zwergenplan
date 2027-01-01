/**
 * Gate G2 des Entdeckens (Plan 0032, E7): `discover` darf `data/providers.yaml` nur um neue Einträge am Ende
 * ergänzen. Jede Änderung, Umsortierung oder Entfernung eines bestehenden Eintrags bricht den Lauf ab (Nicht-Ziel:
 * automatische Änderungen an bekannten Anbietern, Review M3). Verglichen wird der geparste Katalog, nicht der Text:
 * Kommentare und Formatierung prüft das Anhängen selbst (`appendEntries`).
 *
 * Nur der Pflegelauf (Plan 0049, E3; ADR 0033, Punkt 4) setzt `allowProgrammeAppend`: Dann darf ein gecrawlter
 * Anbieter (`role: anbieter` ohne `coveredBy` und `skipCrawl`) am Ende von `programme` neue Seiten bekommen, mit genau
 * den Schlüsseln `url`, `kind`, `use: termine`, `auto` und optional `render`; sonst ändert sich an ihm nichts.
 */

export type CatalogDiff =
  | { ok: true; added: string[]; appended: Array<{ id: string; urls: string[] }> }
  | { ok: false; errors: string[] };

/** Schlüssel einer angehängten Seite (E3): Hinweise, Anfragen und Sperren setzt nur ein Mensch */
const APPEND_KEYS = new Set(["url", "kind", "use", "render", "auto"]);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Tiefer Vergleich geparster YAML-Werte; die Reihenfolge der Schlüssel zählt nicht, die von Listen schon. */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isRecord(a) || isRecord(b)) {
    if (!isRecord(a) || !isRecord(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]));
  }
  return Object.is(a, b);
}

/** Nur ein gecrawlter Anbieter bekommt Seiten angehängt */
export const isAppendable = (entry: Record<string, unknown>): boolean =>
  entry["role"] === "anbieter" &&
  Array.isArray(entry["programme"]) &&
  !("coveredBy" in entry) &&
  !("skipCrawl" in entry);

const idOf = (entry: unknown): string | undefined =>
  isRecord(entry) && typeof entry["id"] === "string" ? entry["id"] : undefined;

/**
 * Angehängte Programmseiten (E3) oder `undefined`, wenn `after` sich anders als durch Anhängen von `before`
 * unterscheidet; Fehler, wenn der Anhang selbst unerlaubt ist.
 */
function appendedPages(before: Record<string, unknown>, after: Record<string, unknown>): string[] | string | undefined {
  const old = before["programme"];
  const now = after["programme"];
  if (!Array.isArray(old) || !Array.isArray(now) || now.length <= old.length) return undefined;
  const rest = (e: Record<string, unknown>) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== "programme"));
  if (!same(rest(before), rest(after)) || !old.every((g, i) => same(g, now[i]))) return undefined;
  if (!isAppendable(before)) return "Anhang nur an gecrawlte Anbieter (role anbieter ohne coveredBy und skipCrawl)";
  const urls: string[] = [];
  for (const g of now.slice(old.length)) {
    if (!isRecord(g) || typeof g["url"] !== "string" || typeof g["kind"] !== "string" || g["use"] !== "termine")
      return "Anhang ohne url, kind oder use: termine";
    const foreign = Object.keys(g).filter((k) => !APPEND_KEYS.has(k));
    if (foreign.length > 0) return `Anhang mit ${foreign.join(", ")} (erlaubt: url, kind, use, render, auto)`;
    if (g["auto"] === undefined) return "Anhang ohne auto: Ohne das Feld erschiene alles auf der Seite ungeprüft";
    urls.push(g["url"]);
  }
  return urls;
}

/** Ein neuer Eintrag kommt vom Entdecken: Ohne `auto` zeigte der Build alles, was auf der Seite steht */
const hasUnjudgedPage = (entry: unknown): boolean =>
  isRecord(entry) &&
  Array.isArray(entry["programme"]) &&
  entry["programme"].some((g) => isRecord(g) && g["use"] === "termine" && g["auto"] === undefined);

export function catalogDiff(before: unknown, after: unknown, o: { allowProgrammeAppend?: boolean } = {}): CatalogDiff {
  if (!Array.isArray(before) || !Array.isArray(after))
    return { ok: false, errors: ["Katalog ist keine Liste von Einträgen"] };
  const errors: string[] = [];
  const appended: Array<{ id: string; urls: string[] }> = [];
  before.forEach((entry, i) => {
    const id = idOf(entry) ?? `#${i}`;
    const next = after[i];
    if (i >= after.length) errors.push(`${id}: entfernt`);
    else if (!same(entry, next)) {
      if (idOf(next) !== idOf(entry)) {
        errors.push(`${id}: an Position ${i} entfernt oder umsortiert`);
        return;
      }
      const pages =
        o.allowProgrammeAppend && isRecord(entry) && isRecord(next) ? appendedPages(entry, next) : undefined;
      if (pages === undefined) errors.push(`${id}: geändert`);
      else if (typeof pages === "string") errors.push(`${id}: ${pages}`);
      else appended.push({ id, urls: pages });
    }
  });
  const known = new Set(before.flatMap((e) => idOf(e) ?? []));
  const added: string[] = [];
  for (const entry of after.slice(before.length)) {
    const id = idOf(entry);
    if (id === undefined) errors.push("neuer Eintrag ohne id");
    else if (known.has(id)) errors.push(`${id}: neue ID doppelt`);
    else {
      known.add(id);
      added.push(id);
      if (hasUnjudgedPage(entry)) errors.push(`${id}: Terminseite ohne auto, alles darauf erschiene ungeprüft`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, added, appended };
}
