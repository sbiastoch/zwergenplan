/**
 * Abrufvergleich (Plan 0104, E11), rein: Zwei Fassungen des Codes lasen dieselben Seiten. Was sieht das Modell danach
 * anders? Bleibt eine Einheit gleich, ändert die neue Fassung an ihr live nichts, denn was unverändert dasteht, bleibt
 * wörtlich stehen (ADR 0049). Im Zweifel ist sie nicht gleich: Das kostet eine Lesung, ein übersehener Verlust ein
 * Angebot.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { DetailPages } from "./details.ts";
import type { FetchedProvider } from "./fetch.ts";
import { lineKeys, packKeys } from "./lines.ts";
import type { FactFetch } from "./page-search.ts";
import type { ProviderRaw } from "./raw.ts";
import { adapterFailure, unitsToday } from "./refresh.ts";
import { KANDIDATEN } from "./units.ts";

const Text = z.object({
  text: z.string(),
  /** Prüfsummen der Zeilen, gerechnet vom Code dieser Fassung: An ihnen erkennt der Nachtlauf, was neu ist */
  keys: z.string(),
});
type Text = z.infer<typeof Text>;

/** Eine Einheit nach dem Abruf: alles, woran der Nachtlauf merkt, dass sich etwas tat */
const InputUnit = Text.extend({
  status: z.enum(["ok", "leer", "fehler"]),
  /** Kandidaten der Sammelkalender, jeder als JSON: Ihr Text lässt Felder weg, die der Lauf braucht */
  candidates: z.array(z.string()),
  /** wo die Liste endete (`ListEnd`, als JSON); leer, wenn sie keine ist */
  ended: z.string(),
  details: z.array(Text.extend({ url: z.string() })),
  /** verlinkte Kursseiten, die es nicht mehr gibt oder die gesperrt sind */
  gone: z.array(z.string()),
  /** Prüfsumme des Textes aller Kursseiten, wie er hinter der Terminseite steht, samt Satz davor und Nummern */
  attached: z.string(),
  /** Was bei diesem Abruf gestört war. Steht hier etwas, sagt der Text nicht, was die Fassung daraus gemacht hätte */
  disturbed: z.array(z.string()),
});
type InputUnit = z.infer<typeof InputUnit>;

/**
 * `einheiten.json` von `fetch --details`: je Anbieter und Einheit. Enthält alles aus `UnitTexts` (`lib/fetch.ts`), dazu
 * auch gescheiterte und leere Einheiten und die gemerkten Seiten (`FACTS`)
 */
export const InputFile = z.record(z.string(), z.record(z.string(), InputUnit));
export type InputFile = z.infer<typeof InputFile>;

/** `sammelkalender.json` daneben: Kalender mit Ausfall oder Teilausfall, mit Grund */
export const Calendars = z.record(z.string(), z.string());
type Calendars = z.infer<typeof Calendars>;

/**
 * Seiten außerhalb des Katalogs, auf denen Belege für Ergänzungen stehen (`factPages`, ADR 0065). Der Leser sieht sie
 * nie, aber der Schritt „Lücken“ prüft jede Nacht, ob die Belege noch dastehen. Hier sind sie eigene Einheiten
 */
const FACTS = "gemerkte Seite ";

const withKeys = (text: string): Text => ({ text, keys: packKeys(lineKeys(text.split("\n"))) });

/** Was der Nachtlauf von einem Anbieter vor dem Lesen hat */
type Input = Pick<FetchedProvider, "units" | "via" | "ownAdapter" | "adapterIssues" | "beilagen">;

function inputUnit(
  unit: FetchedProvider["units"][number],
  fetched: Input,
  linked: DetailPages | undefined,
  prev: ProviderRaw["units"],
): InputUnit {
  const { status, reason, ended } = unit;
  const isToday = unitsToday(fetched, prev).includes(unit);
  const calendar = isToday ? adapterFailure({ unit, fetched, prev: prev[unit.id] }) : undefined;
  return {
    ...withKeys(unit.text),
    status,
    // ohne `town`, das nur das Entdecken braucht: Der Leser sieht es nicht
    candidates: unit.candidates.map(({ town: _town, ...c }) => JSON.stringify(c)),
    ended: ended ? JSON.stringify(ended) : "",
    details: (linked?.pages ?? []).map(({ url, text }) => ({ url, ...withKeys(text) })),
    gone: [...(linked?.gone ?? [])],
    attached: createHash("sha256")
      .update(linked?.text ?? "")
      .digest("base64url"),
    disturbed: [
      ...(status === "fehler" ? [reason ?? "Fehler"] : []),
      ...(calendar ? [`Sammelkalender ${calendar}`] : []),
      ...(unit.id === KANDIDATEN
        ? []
        : Object.entries(fetched.beilagen).flatMap(([id, b]) => (b.ok ? [] : [`Beilage ${id}: ${b.reason}`]))),
      ...(ended?.end === "gestoert" ? [`Liste nach ${ended.pages} Seiten: ${ended.reason ?? "gestört"}`] : []),
      ...(linked?.missing ?? []).map((url) => `Kursseite ${url}`),
    ],
  };
}

const factUnit = (r: FactFetch): InputUnit => ({
  ...withKeys(r.ok ? r.text : ""),
  status: r.ok ? "ok" : "fehler",
  candidates: [],
  ended: "",
  details: [],
  gone: [],
  attached: "",
  disturbed: r.ok ? [] : [r.reason],
});

export const inputFile = (o: {
  inputs: Readonly<Record<string, Input>>;
  details: Readonly<Record<string, Readonly<Record<string, DetailPages>>>>;
  /** Vorzustand: Er sagt, welcher Kalender einen Anbieter nennt */
  raws: Readonly<Record<string, Pick<ProviderRaw, "units">>>;
  /** je Anbieter seine gemerkten Seiten, heute geholt */
  facts: ReadonlyMap<string, ReadonlyArray<{ page: { url: string }; result: FactFetch }>>;
}): InputFile =>
  Object.fromEntries(
    Object.entries(o.inputs).map(([id, fetched]) => [
      id,
      Object.fromEntries([
        ...fetched.units.map((u) => [u.id, inputUnit(u, fetched, o.details[id]?.[u.id], o.raws[id]?.units ?? {})]),
        ...(o.facts.get(id) ?? []).map(({ page, result }) => [FACTS + page.url, factUnit(result)]),
      ]),
    ]),
  );

/**
 * `mehr`: Alle alten Zeilen stehen noch da, neue kamen dazu; `anders`: alte fehlen oder lauten anders; `fehlt`: nur in
 * einer Fassung vorhanden oder gestört
 */
const KINDS = ["anders", "fehlt", "mehr"] as const;
type Kind = (typeof KINDS)[number];
interface Finding {
  kind: Kind;
  note: string;
  /** eine Zeile, an der man es sieht */
  line?: string;
}

/** Steht eine Zeile mehr da, zählt die Überschrift der Kandidaten mit; das allein ist keine andere Zeile */
const COUNTED = /^## Kandidaten \(\d+\)$/;
const rowsOf = (text: string): string[] =>
  text === "" ? [] : text.split("\n").map((row) => (COUNTED.test(row) ? "## Kandidaten" : row));

/** Die Seiten gehören Dritten: Bericht und JSON enthalten nur so viel, dass man die Stelle wiederfindet */
const QUOTE_CHARS = 80;
const excerpt = (row: string) =>
  row
    .replace(/[`\s]+/g, " ")
    .trim()
    .slice(0, QUOTE_CHARS);

/** Was von `old` in `now` fehlt, und was dort dazukam; die Reihenfolge zählt */
function rowsBetween(old: readonly string[], now: readonly string[]): { lost?: string | undefined; added: string[] } {
  let at = 0;
  const added = now.filter((row) => {
    if (at >= old.length || row !== old[at]) return true;
    at++;
    return false;
  });
  return at < old.length ? { lost: old[at], added } : { added };
}

/** Unterschiede eines Textes; `where`: was für einer, für den Bericht */
function textFindings(where: string, old: Text, now: Text): Finding[] {
  if (old.text === now.text)
    return old.keys === now.keys ? [] : [{ kind: "anders", note: `${where}: gleicher Text, andere Prüfsummen` }];
  if (old.keys === now.keys) return [{ kind: "anders", note: `${where}: nur Flüchtiges, etwa eine Sitzungsnummer` }];
  const { lost, added } = rowsBetween(rowsOf(old.text), rowsOf(now.text));
  if (lost !== undefined)
    return [{ kind: "anders", note: `${where}: eine Zeile fehlt oder lautet anders`, line: excerpt(lost) }];
  const line = added.find((row) => row.trim() !== "");
  return [
    {
      kind: "mehr",
      note: `${where}: ${added.length} Zeilen mehr`,
      ...(line === undefined ? {} : { line: excerpt(line) }),
    },
  ];
}

function detailFindings(old: InputUnit, now: InputUnit): Finding[] {
  const known = new Map(now.details.map((d) => [d.url, d]));
  const before = old.details.map((d) => d.url);
  const after = now.details.map((d) => d.url);
  const { lost, added } = rowsBetween(before, after);
  const pages: Finding[] = old.details.flatMap((d): Finding[] => {
    const page = known.get(d.url);
    return page ? textFindings(`Kursseite ${d.url}`, d, page) : [{ kind: "anders", note: `Kursseite ${d.url} fehlt` }];
  });
  if (lost !== undefined && before.every((url) => known.has(url)))
    pages.push({ kind: "anders", note: "Kursseiten in anderer Reihenfolge" });
  if (lost === undefined && added.length > 0)
    pages.push({ kind: "mehr", note: `${added.length} Kursseiten mehr`, ...(added[0] ? { line: added[0] } : {}) });
  if (old.gone.join("\n") !== now.gone.join("\n"))
    pages.push({ kind: "anders", note: "andere Kursseiten gelten als weg" });
  if (pages.length === 0 && old.attached !== now.attached)
    pages.push({ kind: "anders", note: "Kursseiten gleich, aber anders in die Eingabe gesetzt" });
  return pages;
}

const SIDES = { old: "alte Fassung", now: "neue Fassung" } as const;
/** Wo etwas gestört war */
const disturbedIn = (inOld: boolean, inNow: boolean) =>
  inOld && inNow ? "in beiden Fassungen gestört" : `${inOld ? SIDES.old : SIDES.now} gestört`;

/** Je gestörtem Sammelkalender ein Satz. Was er gebracht hätte, weiß bei keinem Anbieter jemand */
const calendarNotes = ({ old, now }: Record<"old" | "now", Calendars>): string[] =>
  [...new Set([...Object.keys(old), ...Object.keys(now)])].sort().flatMap((name) => {
    const reasons = [...new Set([old[name], now[name]])].filter((why) => why !== undefined);
    return reasons.map((why) => {
      const where = disturbedIn(old[name] === why, now[name] === why);
      return `Sammelkalender ${name}, ${where}: ${why.replace(/\s+/g, " ")}`;
    });
  });

/** Was an einer Einheit anders ist; nichts heißt gleich */
function findingsOf(old: InputUnit | undefined, now: InputUnit | undefined): Finding[] {
  if (!old || !now) return [{ kind: "fehlt", note: `nur ${old ? SIDES.old : SIDES.now}` }];
  if (old.status === "fehler" && now.status === "fehler") {
    const [before, after] = [old.disturbed.join("; "), now.disturbed.join("; ")];
    const what = before === after ? before : `alte ${before}, neue ${after}`;
    return [{ kind: "fehlt", note: `${disturbedIn(true, true)}: ${what}` }];
  }
  const broken = [...new Set([...old.disturbed, ...now.disturbed])].map((what): Finding => {
    const where = disturbedIn(old.disturbed.includes(what), now.disturbed.includes(what));
    return { kind: "fehlt", note: `${where}: ${what}` };
  });
  // Ohne Text auf einer Seite ist nichts zu vergleichen
  if (old.status === "fehler" || now.status === "fehler")
    return broken.length > 0 ? broken : [{ kind: "fehlt", note: "gestört" }];
  const own = textFindings("Seite", old, now);
  const { lost, added } = rowsBetween(old.candidates, now.candidates);
  const candidates: Finding[] =
    lost !== undefined
      ? [{ kind: "anders", note: "ein Kandidat fehlt oder ist anders" }]
      : added.length > 0
        ? [{ kind: "mehr", note: `${added.length} Kandidaten mehr` }]
        : [];
  // Kamen Seiten dazu, endet die Liste natürlich anders; sagt nur das Ende etwas anderes, wertet der Lauf sie anders
  const end: Finding[] =
    own.length === 0 && old.ended !== now.ended
      ? [{ kind: "anders", note: "gleicher Text, aber die Liste endet anders", line: now.ended }]
      : [];
  return [...broken, ...own, ...candidates, ...end, ...detailFindings(old, now)];
}

const isEmpty = (u: InputUnit | undefined) => u?.status === "leer" && u.disturbed.length === 0;

export interface InputDiff {
  counts: Readonly<Record<"gleich" | Kind, number>>;
  /** nur, was nicht gleich ist */
  units: ReadonlyArray<{ provider: string; unit: string; kind: Kind; findings: readonly Finding[] }>;
  /** Anbieter für den Schattenlauf (`--only`) */
  only: readonly string[];
  /** davon die, deren Seiten ganz neu gelesen werden (`--neu-lesen`) */
  reread: readonly string[];
  /** Anbieter, die es nur in der alten Fassung gibt: Der Schattenlauf der neuen kennt sie nicht */
  dropped: readonly string[];
  /** gestörte Sammelkalender, je ein Satz */
  calendars: readonly string[];
}

/** `old`: Abruf mit dem Code von `main`, `now`: mit dem neuen; `calendars`: deren gestörte Sammelkalender */
export function diffInputs(old: InputFile, now: InputFile, calendars = { old: {}, now: {} }): InputDiff {
  const counts = { gleich: 0, mehr: 0, anders: 0, fehlt: 0 };
  const units: Array<InputDiff["units"][number]> = [];
  const ids = [...new Set([...Object.keys(old), ...Object.keys(now)])].sort();
  for (const provider of ids) {
    const [before, after] = [old[provider] ?? {}, now[provider] ?? {}];
    for (const unit of new Set([...Object.keys(before), ...Object.keys(after)])) {
      // `kandidaten` steht bei jedem Anbieter da, auch wenn kein Kalender ihn nennt
      if (isEmpty(before[unit]) && isEmpty(after[unit])) continue;
      const findings = findingsOf(before[unit], after[unit]);
      const kind = KINDS.find((k) => findings.some((f) => f.kind === k));
      counts[kind ?? "gleich"]++;
      if (kind) units.push({ provider, unit, kind, findings });
    }
  }
  const touched = [...new Set(units.map((u) => u.provider))];
  // Steht auf einer gemerkten Seite ein Beleg nicht mehr, fragt der Schritt „Lücken“ selbst neu; der Leser sieht sie nie
  const isReread = (u: (typeof units)[number]) => u.kind === "anders" && !u.unit.startsWith(FACTS) && now[u.provider];
  return {
    counts,
    units,
    only: touched.filter((id) => now[id]),
    reread: [...new Set(units.filter(isReread).map((u) => u.provider))],
    dropped: touched.filter((id) => !now[id]),
    calendars: calendarNotes(calendars),
  };
}

const names = (ids: readonly string[]) => ids.map((id) => `\`${id}\``).join(", ");

/** Bericht fürs Job-Summary */
export function renderInputDiff(d: InputDiff): string {
  const { gleich, mehr, anders, fehlt } = d.counts;
  const all = gleich + mehr + anders + fehlt;
  const lines = [
    "# Abrufvergleich",
    "",
    d.units.length === 0
      ? `Alle ${all} Einheiten sind gleich.`
      : `${d.units.length} von ${all} Einheiten sind nicht gleich.`,
    "",
    ...d.calendars.map((note) => `- ${note}`),
    ...(d.calendars.length > 0 ? [""] : []),
    "| Einheiten | Zahl | Bedeutung |",
    "|---|---|---|",
    `| gleich | ${gleich} | Das Modell sähe dasselbe |`,
    `| mehr | ${mehr} | Alle alten Zeilen stehen noch da, neue kamen dazu |`,
    `| anders | ${anders} | Alte Zeilen fehlen oder lauten anders |`,
    `| fehlt | ${fehlt} | Nur in einer Fassung vorhanden oder gestört |`,
    "",
  ];
  if (d.only.length > 0) lines.push(`- Schattenlauf nötig für ${d.only.length} Anbieter: ${names(d.only)}`);
  if (d.reread.length > 0) lines.push(`- davon ganz neu zu lesen: ${names(d.reread)}`);
  if (d.dropped.length > 0)
    lines.push(`- nur in der alten Fassung im Katalog, deshalb nicht im Schattenlauf: ${names(d.dropped)}`);
  if (d.only.length + d.dropped.length > 0) lines.push("");
  for (const { provider, unit, kind, findings } of d.units) {
    lines.push(`- **${kind}** \`${provider}\`, ${unit}`);
    for (const { note, line } of findings) lines.push(`  - ${note}${line ? `: \`${line}\`` : ""}`);
  }
  if (d.units.length > 0) lines.push("");
  lines.push("Nicht geprüft: Seiten, die der Schritt „Lücken“ neu sucht. Die sieht nur ein Schattenlauf.");
  return `${lines.join("\n").trimEnd()}\n`;
}
