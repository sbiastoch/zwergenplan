/**
 * Was das Modell von einer Seite sieht (Plan 0071, E5), rein: bei einer ganzen Lesung alles, bei einer Folgelesung das
 * Neue mit seiner Umgebung. Vor jeder Zeile steht ihre Nummer; mit ihr antwortet das Modell.
 */
import { isAddressList } from "./lines.ts";
import { isSection, NEARBY } from "./passages.ts";
import { keyOf, ownersOf, type Reading } from "./reading.ts";
import { isSeriesHead, parseDateLine } from "./series.ts";
import { namesBreak } from "./text-breaks.ts";
import { isDayHeading } from "./text-dates.ts";

export interface Row {
  /** Nummer der Zeile, ab 1 */
  n: number;
  text: string;
  /** Zeile der Nachricht; fehlt, wenn sie in einer Zusammenfassung steht */
  shown?: string;
  /** Die Zeile der Nachricht fasst bekannte Zeilen zusammen, von ihr selbst steht dort nichts */
  isSummary?: true;
  /** Darum geht es: neu oder von einem offenen Angebot, bei einer ganzen Lesung alles */
  hot: boolean;
}

/** `context`: so viele Zeilen um alles, worum es geht, stehen vollständig da */
export function viewOf(reading: Reading, context = NEARBY): Row[] {
  const { lines, events, since } = reading;
  if (!since) return lines.map(({ text }, i) => ({ n: i + 1, text, shown: `${i + 1}| ${text}`, hot: true }));
  const { fresh, remains } = since.comparison;
  const owners = ownersOf(reading);
  const textOf = (n: number) => lines[n - 1]?.text ?? "";
  const isHot = (n: number) => fresh.has(n) || remains.has(n);
  // In einem Seitenverzeichnis sagt die Nachbarzeile nichts, und mit ihr ginge auch ihre Seite ans Modell (Plan 0097)
  const near = isAddressList(lines.map((l) => l.text)) ? 0 : context;

  const open = new Set<number>();
  for (let n = 1; n <= lines.length; n++) {
    const text = textOf(n);
    // Ein Satz zu Ferien oder einer Pause gilt oft für alles, also auch für ein neues Angebot weit weg
    const isGeneral = isSection(text) || isDayHeading(text) || namesBreak(text);
    if (isGeneral || !(owners.has(n) || since.reasons.has(n))) open.add(n);
    if (!isHot(n)) continue;
    for (let k = n - near; k <= n + near; k++) open.add(k);
    // Ein Termin sagt nur mit dem Kopf seiner Reihe etwas aus, und der kann weiter weg stehen
    if (parseDateLine(text)) open.add(lines.findLastIndex((l, i) => i < n && isSeriesHead(l.text)) + 1);
  }

  const labelOf = (n: number) => (owners.get(n) ?? []).map(keyOf).join(" ");
  const rows: Row[] = [];
  for (let n = 1; n <= lines.length; n++) {
    const label = labelOf(n);
    if (open.has(n)) {
      const mark = `${fresh.has(n) ? "+" : ""}${n}${label && ` ${label}`}`;
      rows.push({ n, text: textOf(n), shown: `${mark}| ${textOf(n)}`, hot: isHot(n) });
      continue;
    }
    let end = n;
    while (end < lines.length && !open.has(end + 1) && labelOf(end + 1) === label) end++;
    const known = (owners.get(n) ?? []).map((i) => `${keyOf(i)} „${events[i]?.title ?? ""}“`);
    const what = known.length > 0 ? known.join(", ") : "gehört nicht dazu";
    rows.push({
      n,
      text: textOf(n),
      shown: `${n}${end > n ? `-${end}` : ""}| [bekannt: ${what}]`,
      isSummary: true,
      hot: false,
    });
    for (let k = n + 1; k <= end; k++) rows.push({ n: k, text: textOf(k), hot: false });
    n = end;
  }
  return rows;
}
