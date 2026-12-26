/**
 * Fester Leser für die Kurslisten der Evangelischen Familien-Bildungsstätte Nürnberg (Plan 0069, E3; ADR 0047), rein.
 * Je Kurs stehen auf der Seite zwei Blöcke, `div#veranstaltung<id>` (Kopf) und `div#veranstaltungdetail<id>`.
 *
 * Passt die Liste als Ganzes nicht, wirft er: Die Seite gilt als nicht abgerufen, und der alte Stand bleibt. Ein
 * Widerspruch in einzelnen Kursen wird deren `problem` (E8). Wer die Ausgabe ändert, erhöht die Version in
 * `lib/readers.ts`; daran erinnert der Pin-Test in `readers.test.ts`.
 */
import { type CheerioAPI, load } from "cheerio";
import { isIsoDate, isoWeekday } from "../../../src/domain/time.ts";
import type { Occurrence } from "./candidate.ts";
import { brokenPage, type SourceCourse } from "./source-course.ts";

type Nodes = ReturnType<CheerioAPI>;

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

/** Leerraum vereinheitlicht wie `normalizeWhitespace`, in einer Zeile */
const flat = (s: string) =>
  s
    .replace(/\u00ad/g, "")
    .replace(/[\s\u00a0]+/g, " ")
    .trim();

/**
 * Kursnummer in einer Schreibweise, mit und ohne den Buchstaben des Halbjahrs: „EKFB 0062c“ und „EKFB 0062 c“ sind
 * dieselbe. Unbekannte Formen bleiben, wie sie sind.
 */
function numbersOf(number: string): Pick<SourceCourse, "key" | "series"> {
  const [, letters, digits, half] = /^(\p{Lu}+) ?(\d+) ?(\p{Ll}?)$/u.exec(number) ?? [];
  const series = letters === undefined ? number : `${letters} ${digits}`;
  return { key: half ? `${series} ${half}` : series, series };
}

/** Zeilen eines Blocks: Absätze und `<br>` trennen */
function linesOf($: CheerioAPI, block: Nodes): string[] {
  const copy = block.clone();
  copy.find("br").replaceWith("\n");
  copy.find("p, li, div, tr, h1, h2, h3").each((_, e) => void $(e).append("\n"));
  return copy.text().split("\n").map(flat).filter(Boolean);
}

const byLabel = ($: CheerioAPI, nodes: Nodes, label: string) =>
  nodes.filter((_, e) => flat($(e).text()) === label).first();

/** Wert neben einer Beschriftung in den Tabellen („Beginn:“ → „26.01.2027“) */
const cell = ($: CheerioAPI, block: Nodes, label: string) =>
  flat(byLabel($, block.find("td"), label).next("td").text());

/** Text eines Absatzes hinter seiner fetten Beschriftung („Gebühren:“), ohne Links */
function paragraph($: CheerioAPI, block: Nodes, label: string): string {
  const copy = byLabel($, block.find("strong"), label).parent().clone();
  copy.find("strong, a").remove();
  return flat(copy.text());
}

const two = (s: string) => s.padStart(2, "0");

/** Termin aus Tag (TT.MM.JJJJ) und zwei Uhrzeiten; `undefined`, wenn es ihn nicht gibt oder er nicht nach vorn läuft */
function occurrence(day: string, from: string, to: string): (Occurrence & { end: string }) | undefined {
  const date = day.split(".").reverse().join("-");
  const time = (t: string) => t.split(/[.:]/).map(two).join(":");
  const [start, end] = [`${date}T${time(from)}`, `${date}T${time(to)}`];
  return isIsoDate(date) && start < end ? { start, end } : undefined;
}

const TIME = String.raw`(\d{1,2}[.:]\d{2})`;
/** „Montag, 30.11.2026, von 10.45-11.45 Uhr“; bei einem einzelnen Termin fehlt manchmal das zweite Komma */
const DATE_LINE = new RegExp(`^(\\p{L}+), (\\d{2}\\.\\d{2}\\.\\d{4}),? von ${TIME} ?[-–] ?${TIME} Uhr$`, "u");
const TABLE_TIME = new RegExp(`^${TIME} bis ${TIME} Uhr$`);
/** Überschrift der Termine unter der Beschreibung: „Termin:“ oder „Termine: 8x“ */
const DATES_HEADING = /^(?:Termin:|Termine: (\d+)x)$/;

/** Termine unter der Überschrift, geprüft gegen ihre Zahl und gegen den Wochentag */
function readDates(
  lines: readonly string[],
  count: number,
  table: { from: string; to: string; time: string },
): Pick<SourceCourse, "dates" | "problem"> {
  const byStart = new Map<string, Occurrence>();
  let problem: string | undefined;
  for (const line of lines) {
    const [, weekday = "", day = "", from = "", to = ""] = DATE_LINE.exec(line) ?? [];
    const o = day === "" ? undefined : occurrence(day, from, to);
    if (!o) continue;
    byStart.set(o.start, o);
    const real = WEEKDAYS[isoWeekday(o.start.slice(0, 10)) - 1];
    if (real !== weekday) problem ??= `Der ${day} ist ein ${real}, nicht ${weekday}`;
  }
  const dates = [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
  if (dates.length === 0 && count === 1 && table.from === table.to) {
    // Die Zeile fehlt oder ist anders geschrieben: Bei einem einzelnen Termin steht alles auch in der Tabelle
    const [, from = "", to = ""] = TABLE_TIME.exec(table.time) ?? [];
    const o = from === "" ? undefined : occurrence(table.from, from, to);
    if (o) return { dates: [o] };
  }
  if (dates.length !== count)
    problem ??= `${count} ${count === 1 ? "Termin" : "Termine"} angekündigt, ${dates.length} lesbar`;
  return { dates, ...(problem === undefined ? {} : { problem }) };
}

const FEE = /^Kursgebühr ((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}) €$/;
const CONTRIBUTION = /Unkostenbeitrag[^\d€.]{0,30}(\d{1,3})(?:,(\d{2}))? ?(?:€|Euro)/i;

/** Gebühr; steht dort 0 € und nennt der Text einen Unkostenbeitrag, gilt der. Nicht lesbar: `undefined` */
function readCost(fee: string, text: string): Pick<SourceCourse, "cost" | "price"> | undefined {
  const amount = FEE.exec(fee)?.[1];
  if (amount === undefined) return undefined;
  if (/[1-9]/.test(amount)) return { cost: "kostenpflichtig", price: `${amount} €` };
  const [, euro, cent = "00"] = CONTRIBUTION.exec(text) ?? [];
  return euro === undefined
    ? { cost: "kostenlos" }
    : { cost: "kostenpflichtig", price: `${euro},${cent} € Unkostenbeitrag` };
}

/**
 * Farben der Ampel im Kopf des Kurses; grau („Beendet“) steht am letzten Tag und danach. Ein Hinweis steht nur dabei,
 * wo er mehr sagt als der Status.
 */
const LIGHTS = new Map<string, SourceCourse["availability"]>([
  ["green", { status: "frei" }],
  ["yellow", { status: "wenige" }],
  ["red", { status: "warteliste", note: "Kurs belegt, eine Anmeldung kommt auf die Warteliste" }],
  ["blue", { status: "unbekannt", note: "Online-Anmeldung nicht möglich" }],
  ["gray", { status: "unbekannt" }],
]);
const NO_REGISTRATION = /ohne (?:vorherige )?Anmeldung|Anmeldung (?:ist )?nicht (?:erforderlich|nötig|notwendig)/i;

/**
 * Anmeldung und freie Plätze. Ohne Anmeldung ist, wo man sich nicht anmelden kann (blau) und laut Text auch nicht muss.
 * Grau zählt mit, sonst würde ein Treff an seinem letzten Tag zum Kurs.
 */
function readSignal(light: string, text: string): Pick<SourceCourse, "registration" | "availability"> {
  if ((light === "blue" || light === "gray") && NO_REGISTRATION.test(text))
    return { registration: "ohne-anmeldung", availability: { status: "ohne-anmeldung" } };
  return { registration: "mit-anmeldung", availability: LIGHTS.get(light) ?? { status: "unbekannt" } };
}

function readCourse($: CheerioAPI, id: string): SourceCourse {
  // Steht ein Kurs zweimal auf der Seite, haben beide dieselbe Kennung
  const head = $(`#veranstaltung${id}`).first();
  const detail = $(`#veranstaltungdetail${id}`).first();
  const { key, series } = numbersOf(flat(head.find("span.kurs").text()));
  const fail = (what: string): never => {
    throw new Error(`Kursliste: ${what} bei ${key || `Block ${id}`}`);
  };
  if (key === "" || numbersOf(cell($, detail, "Kurs-Nr.:")).key !== key)
    fail("Kopf und Detail nennen verschiedene Nummern");
  const title = flat(head.find("h1").text()) || fail("kein Name");
  const url =
    $(`#print${id}`)
      .attr("data-target")
      ?.replace(/\?print$/, "") || fail("keine Adresse");
  const block = detail.find(".beschreibung_block");
  if (block.length !== 1) fail("keine Beschreibung");

  const headings = head
    .find("h2")
    .map((_, e) => flat($(e).text()))
    .get();
  const isFormat = (s: string) => s.startsWith("Kursformat:");
  const subtitles = headings.filter((s) => s !== "" && !isFormat(s));
  const online = headings.some((s) => isFormat(s) && /: online$/i.test(s));

  const lines = linesOf($, block);
  const at = lines.findLastIndex((l) => DATES_HEADING.test(l));
  const text = (at < 0 ? lines : lines.slice(0, at)).join("\n");
  const { dates, problem } = readDates(
    at < 0 ? [] : lines.slice(at + 1),
    Number(DATES_HEADING.exec(lines[at] ?? "")?.[1] ?? 1),
    { from: cell($, detail, "Beginn:"), to: cell($, detail, "Ende:"), time: cell($, detail, "Uhrzeit") },
  );
  const place = paragraph($, detail, "Veranstaltungsort:");
  const fee = paragraph($, detail, "Gebühren:");
  const cost = readCost(fee, text);
  const light = (head.find("span.ampel").attr("class") ?? "").replace("ampel", "").trim();
  const found =
    problem ??
    (place === "" && !online ? "Der Ort fehlt" : undefined) ??
    (cost ? undefined : fee === "" ? "Die Gebühr fehlt" : `Die Gebühr ist nicht lesbar („${fee}“)`) ??
    (LIGHTS.has(light) ? undefined : `Unbekannte Ampel („${light}“)`);
  return {
    key,
    series,
    title,
    subtitles,
    text,
    online,
    ...(place === "" ? {} : { place }),
    dates,
    ...(cost ?? { cost: "kostenpflichtig" }),
    ...readSignal(light, [title, ...subtitles, text].join("\n")),
    url,
    ...(found === undefined ? {} : { problem: found }),
  };
}

/** Alle Kurse einer Kursliste, auch vergangene und Online-Kurse; wirft, wenn die Liste als Ganzes nicht passt. */
export function readFbsCourses(html: string): SourceCourse[] {
  const $ = load(html);
  if (!flat($(".vcontainer-intro").text()).includes("Kursnr.")) throw new Error("Kursliste: Listenkopf fehlt");
  const ids = $("div[id]")
    .map((_, e) => /^veranstaltung(\d+)$/.exec($(e).attr("id") ?? "")?.[1])
    .get();
  const details = $('div[id^="veranstaltungdetail"]').length;
  const numbers = $("span.kurs").length;
  if (ids.length !== details || ids.length !== numbers)
    throw new Error(`Kursliste: ${ids.length} Kopfblöcke, ${details} Detailblöcke, ${numbers} Kursnummern`);
  const byKey = new Map<string, SourceCourse>();
  for (const c of ids.map((id) => readCourse($, id))) {
    const first = byKey.get(c.key);
    if (first && JSON.stringify(first) !== JSON.stringify(c))
      byKey.set(c.key, { ...first, problem: "Die Nummer steht zweimal da, mit verschiedenen Angaben" });
    else byKey.set(c.key, c);
  }
  const courses = [...byKey.values()];
  const problems = courses.flatMap(({ key, problem }) => (problem === undefined ? [] : [{ key, problem }]));
  const broken = brokenPage(problems, courses.length);
  if (broken !== undefined) throw new Error(`Kursliste: ${broken}`);
  return courses;
}
