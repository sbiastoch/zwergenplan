/**
 * Nächte nachspielen (Plan 0066, E5 und E6), rein: Aus den gespeicherten Lesungen vergangener Nachtläufe entsteht mit dem
 * heutigen Build wieder ein Bestand. Fünf Messgrößen vergleichen ihn mit dem Bestand, den der Nachtlauf damals nach
 * `main` schrieb (committet, nicht unbedingt ausgeliefert: Bei roter CI blieb die Website beim alten Stand).
 * Kein Gate, sondern ein Maßstab: vor und nach einer Regeländerung aufrufen und die Tabellen vergleichen. Die Nächte
 * liest `io/history.ts` aus git.
 *
 * Alle Messgrößen rechnen auf einer Folge von Nächten, damit für beide Reihen dieselben Regeln gelten. „Künftig“ heißt:
 * Der Termin beginnt nach dem Datum der Nacht.
 */
import { newOfferIds } from "../../../src/domain/news.ts";
import type { Offer, OffersFile, Provider } from "../../../src/domain/schema.ts";
import { addDays, berlinIsoDate, daysBetween, fromBerlinLocal, isoWeekday } from "../../../src/domain/time.ts";
import { addedIn } from "./additions.ts";
import { buildFromState } from "./build-offers.ts";
import { rereadUnits } from "./id-gate.ts";
import type { ProviderRaw } from "./raw.ts";
import type { RestingFile } from "./resting.ts";
import { listedOffers } from "./running-courses.ts";
import { sameCoreTitle } from "./similar.ts";

/** Stand eines Nachtlaufs aus der Historie: seine Lesungen, sein Katalog, sein Ergebnis */
export interface HistoryNight {
  commit: string;
  raws: Readonly<Record<string, ProviderRaw>>;
  catalog: readonly Provider[];
  offers: OffersFile;
  /** `data/ruhend.json`; gibt es erst seit Plan 0061 */
  resting?: RestingFile;
}

/** Eine Nacht einer Reihe: Datum (Europe/Berlin) und Bestand danach */
export interface Night {
  day: string;
  offers: readonly Offer[];
}

export interface Replay {
  /** der committete Bestand je Nacht */
  real: Night[];
  /** dieselben Nächte, mit dem heutigen Build gerechnet */
  played: Night[];
  /** Nächte, in denen der heutige Build scheitert */
  failed: Array<{ day: string; commit: string; reason: string }>;
}

/**
 * Spielt die Nächte der Reihe nach. Vorstand und Ruhe sind das eigene Ergebnis der Nacht davor, die erste Nacht ist nur
 * Ausgangsstand. Scheitert ein Build, bleibt der letzte Stand, und die nächste Nacht rechnet damit weiter.
 */
export function replayNights(nights: Iterable<HistoryNight>, freeDays: Readonly<Record<string, string>>): Replay {
  const out: Replay = { real: [], played: [], failed: [] };
  let state: { file: OffersFile; resting: RestingFile } | undefined;
  let before: HistoryNight["raws"] = {};
  for (const { commit, raws, catalog, offers: file, resting } of nights) {
    const day = file.horizon.from;
    out.real.push({ day, offers: file.offers });
    if (state === undefined) {
      // ohne Eingabe gäbe der Build keine Ruhe zurück, und sie fehlte in jeder Nacht (wie `readResting` im Nachtlauf)
      state = { file, resting: resting ?? { generatedAt: file.generatedAt, entries: [] } };
    } else {
      const built = buildFromState({
        raws,
        catalog,
        previous: state.file,
        today: day,
        freeDays,
        generatedAt: file.generatedAt,
        sources: {},
        resting: state.resting,
        newVersion: rereadUnits(before, raws),
        // wie im Nachtlauf: Was der Schritt „Lücken“ in dieser Nacht strich, trägt der Vorstand noch
        matchAdded: addedIn(before),
      });
      if (built.file) state = { file: built.file, resting: built.resting ?? state.resting };
      else out.failed.push({ day, commit, reason: built.report.errors.slice(0, 2).join("; ") });
    }
    before = raws;
    out.played.push({ day, offers: state.file.offers });
  }
  return out;
}

/** Anteil gemeinsamer Startzeiten, ab dem zwei Angebote „dieselben Termine“ haben */
const SAME_DATES = 0.8;
/**
 * Für Stände ohne `endKnown` (vor Plan 0068): Der Build schreibt eine Regel ohne Ende bis zum Horizont fort. Am
 * Bestand vom 2026-12-26 trennt die Grenze genau: 15 Kurse liegen darüber, und keine ihrer Regeln nennt ein Ende; die
 * übrigen 180 liegen darunter, und jeder hat eins (Plan 0066, E6).
 */
const MAX_KNOWN_SPAN_DAYS = 200;

const futureStarts = (o: Offer, day: string): ReadonlySet<number> =>
  new Set(o.sessions.filter((s) => berlinIsoDate(s.start) > day).map((s) => Date.parse(s.start)));

function sameDates(a: ReadonlySet<number>, b: ReadonlySet<number>, side: "smaller" | "larger"): boolean {
  if (a.size === 0 || b.size === 0) return false;
  const both = [...a].filter((t) => b.has(t)).length;
  return both / (side === "smaller" ? Math.min(a.size, b.size) : Math.max(a.size, b.size)) >= SAME_DATES;
}

/** Tag des ersten und des letzten Termins; die Termine eines Angebots sind sortiert (Schema) */
function span(o: Offer): { first: string; last: string } | undefined {
  const [first] = o.sessions;
  const last = o.sessions.at(-1);
  return first && last && { first: berlinIsoDate(first.start), last: berlinIsoDate(last.start) };
}

function endKnown(o: Offer): boolean {
  if (o.endKnown !== undefined) return o.endKnown;
  const s = span(o);
  return s !== undefined && daysBetween(s.first, s.last) <= MAX_KNOWN_SPAN_DAYS;
}

/** Ein Einzelfall für `nachspielen.json`: Nacht, Anbieter, Angebot */
interface Case {
  day: string;
  providerId: string;
  id: string;
  title: string;
}
const caseOf = (day: string, o: Offer): Case => ({ day, providerId: o.providerId, id: o.id, title: o.title });

interface RunningCourses {
  /** die ID blieb bis zum letzten Termin im Bestand */
  stayed: number;
  /** nach Beginn und vor dem letzten Termin ganz verschwunden */
  gone: Case[];
  /** ebenso, aber in der nächsten Nacht stehen Termine davon unter einer anderen ID desselben Anbieters */
  otherId: Case[];
}

/** Kurs mit Anmeldung, mindestens zwei Terminen und bekanntem Ende */
const isMeasured = (o: Offer) =>
  o.format === "kurs" && o.registration === "mit-anmeldung" && o.sessions.length > 1 && endKnown(o);

/**
 * Begonnene Kurse (`isMeasured`), die im Zeitraum zu Ende gingen oder vorher verschwanden. Wer in der letzten Nacht noch
 * läuft oder vor seinem Beginn verschwand, zählt nicht. Verschwunden heißt: Die ID fehlt. Liest das Modell denselben
 * Kurs zwischendurch als Regeltermin oder ohne Anmeldung, gilt weiter seine letzte Lesung als Kurs.
 */
export function runningCourses(nights: readonly Night[]): RunningCourses {
  const last = new Map<string, { offer: Offer; night: number }>();
  nights.forEach((n, night) => {
    for (const o of n.offers) {
      const offer = isMeasured(o) ? o : last.get(o.id)?.offer;
      if (offer) last.set(o.id, { offer, night });
    }
  });
  const out: RunningCourses = { stayed: 0, gone: [], otherId: [] };
  for (const { offer, night } of last.values()) {
    const next = nights[night + 1];
    // noch im Bestand der letzten Nacht, oder vor dem ersten Termin verschwunden
    if (!next || (span(offer)?.first ?? next.day) > next.day) continue;
    const rest = futureStarts(offer, next.day);
    if (rest.size === 0) {
      out.stayed++;
      continue;
    }
    const elsewhere = next.offers.some(
      (o) => o.providerId === offer.providerId && o.sessions.some((s) => rest.has(Date.parse(s.start))),
    );
    (elsewhere ? out.otherId : out.gone).push(caseOf(next.day, offer));
  }
  return out;
}

/** nur, was in dieser Nacht auf einer Seite stand: Ein behaltener Kurs soll keinen Wechsel seiner ID verdecken */
const listed = (nights: readonly Night[]): Night[] =>
  nights.map((n) => ({ day: n.day, offers: listedOffers(n.offers) }));

const byId = (n: Night): ReadonlyMap<string, Offer> => new Map(n.offers.map((o) => [o.id, o] as const));

/** je zwei aufeinanderfolgende Nächte */
const pairs = (nights: readonly Night[]): Array<[Night, Night]> =>
  nights.slice(1).flatMap((b, i): Array<[Night, Night]> => {
    const a = nights[i];
    return a ? [[a, b]] : [];
  });

/** Angebote, die von einer Nacht zur nächsten ihre ID behielten, und wie viele davon den Titel wechselten */
export function newTitles(nights: readonly Night[]): { kept: number; changed: number } {
  const out = { kept: 0, changed: 0 };
  for (const [a, b] of pairs(nights)) {
    const before = byId(a);
    for (const o of b.offers) {
      const old = before.get(o.id);
      if (!old) continue;
      out.kept++;
      if (old.title !== o.title) out.changed++;
    }
  }
  return out;
}

/** IDs, die trotz künftiger Termine verschwinden, während ein neues Angebot des Anbieters dieselben Termine bringt */
export function lostIds(nights: readonly Night[]): Case[] {
  return pairs(nights).flatMap(([a, b]) => {
    const before = byId(a);
    const after = byId(b);
    const fresh = b.offers.filter((o) => !before.has(o.id));
    return a.offers
      .filter((old) => {
        if (after.has(old.id)) return false;
        const rest = futureStarts(old, b.day);
        return fresh.some((o) => o.providerId === old.providerId && sameDates(rest, futureStarts(o, b.day), "smaller"));
      })
      .map((old) => caseOf(b.day, old));
  });
}

/** planmäßiger Versand der Wochen-Nachricht am Samstag, Berliner Zeit (`push-weekly.yml`) */
const WEEKLY_TIME = "10:07";
const SATURDAY = 6;

/**
 * Was die App samstags als „neu“ zeigt (`newOfferIds` gegen den Stand von vor sieben Tagen), und was davon schon unter
 * anderer ID im Bestand war. Stand eines Tages ist seine letzte Nacht, auch wenn sie erst nach dem Versand kam: Gemessen
 * wird, was die App an diesem Tag „neu“ nennt, nicht was verschickt wurde.
 */
export function wronglyNew(nights: readonly Night[]): { reported: number; known: Case[] } {
  const out: { reported: number; known: Case[] } = { reported: 0, known: [] };
  const [first] = nights;
  const end = nights.at(-1);
  if (!first || !end) return out;
  const at = (day: string) => nights.findLast((n) => n.day <= day);
  for (let day = first.day; day <= end.day; day = addDays(day, 1)) {
    if (isoWeekday(day) !== SATURDAY) continue;
    const before = at(addDays(day, -7));
    const now = at(day);
    if (!before || !now) continue;
    const sentAt = new Date(fromBerlinLocal(`${day}T${WEEKLY_TIME}`));
    const known = before.offers.map((o) => o.id);
    const reported = new Set(newOfferIds(known, now.offers, sentAt));
    const still = byId(now);
    const vanished = before.offers.filter((o) => !still.has(o.id));
    for (const o of now.offers) {
      if (!reported.has(o.id)) continue;
      out.reported++;
      const starts = futureStarts(o, day);
      if (vanished.some((v) => v.providerId === o.providerId && sameDates(starts, futureStarts(v, day), "larger")))
        out.known.push(caseOf(day, o));
    }
  }
  return out;
}

/** Fortgeschriebene Termine von Kursen, deren Ende niemand kennt, in der letzten Nacht; einer allein ist der belegte Beginn */
export function openEnded(nights: readonly Night[]): { courses: number; sessions: number } {
  const end = nights.at(-1);
  if (!end) return { courses: 0, sessions: 0 };
  const open = end.offers.filter((o) => o.format === "kurs" && o.sessions.length > 1 && !endKnown(o));
  return { courses: open.length, sessions: open.reduce((n, o) => n + futureStarts(o, end.day).size, 0) };
}

/** Behaltene Kurse der letzten Nacht (Plan 0068, E2) und die davon, deren Termine auch unter einer anderen ID stehen */
export function unlisted(nights: readonly Night[]): { courses: Case[]; twice: Case[] } {
  const end = nights.at(-1);
  if (!end) return { courses: [], twice: [] };
  const present = listedOffers(end.offers);
  const courses = end.offers.filter((o) => o.unlistedSince !== undefined);
  const twice = courses.filter((c) => {
    const rest = futureStarts(c, end.day);
    return present.some((o) => o.providerId === c.providerId && sameDates(rest, futureStarts(o, end.day), "smaller"));
  });
  return { courses: courses.map((o) => caseOf(end.day, o)), twice: twice.map((o) => caseOf(end.day, o)) };
}

/** Festgehaltene Titel der letzten Nacht (E3) und die davon, deren gelesener Titel im Kern anders lautet */
export function heldTitles(nights: readonly Night[]): { held: number; differ: Array<Case & { read: string }> } {
  const end = nights.at(-1);
  const held = (end?.offers ?? []).flatMap((o) => (o.readTitle === undefined ? [] : [{ o, read: o.readTitle }]));
  return {
    held: held.length,
    differ: held
      .filter(({ o, read }) => !sameCoreTitle(o.title, read))
      .map(({ o, read }) => ({ ...caseOf(end?.day ?? "", o), read })),
  };
}

const measure = (nights: readonly Night[]) => ({
  offers: nights.at(-1)?.offers.length ?? 0,
  runningCourses: runningCourses(nights),
  unlisted: unlisted(nights),
  newTitles: newTitles(listed(nights)),
  heldTitles: heldTitles(nights),
  lostIds: lostIds(listed(nights)),
  wronglyNew: wronglyNew(listed(nights)),
  openEnded: openEnded(nights),
});

/** Inhalt von `nachspielen.json`: beide Reihen mit allen Einzelfällen */
export const replayReport = (r: Replay) => ({
  from: r.real[0]?.day,
  to: r.real.at(-1)?.day,
  nights: r.real.length,
  real: measure(r.real),
  played: measure(r.played),
  failed: r.failed,
});
type ReplayReport = ReturnType<typeof replayReport>;

const de = (n: number) => n.toLocaleString("de-DE");
const share = (part: number, all: number) =>
  `${de(part)} von ${de(all)}${all > 0 ? ` (${Math.round((part / all) * 100)} %)` : ""}`;

/** Tabelle für die Konsole, als Markdown, damit sie in einen Plan passt */
export function renderReplay(r: ReplayReport): string {
  const row = (label: string, cell: (m: ReplayReport["real"]) => string) =>
    `| ${label} | ${cell(r.real)} | ${cell(r.played)} |`;
  return [
    `${r.nights} Nächte vom ${r.from ?? "–"} bis ${r.to ?? "–"}`,
    "",
    "| | Historie | Nachspiel |",
    "|---|---|---|",
    row("Angebote in der letzten Nacht", (m) => de(m.offers)),
    row("Laufende Kurse bis zum letzten Termin", ({ runningCourses: c }) =>
      share(c.stayed, c.stayed + c.gone.length + c.otherId.length),
    ),
    row("davon ganz verschwunden", (m) => de(m.runningCourses.gone.length)),
    row(
      "Kurse ohne Seite in der letzten Nacht, davon auch unter anderer ID",
      ({ unlisted: u }) => `${de(u.courses.length)}, ${de(u.twice.length)}`,
    ),
    row("Neue Titel", (m) => share(m.newTitles.changed, m.newTitles.kept)),
    row(
      "Festgehaltene Titel in der letzten Nacht, davon im Kern anders",
      ({ heldTitles: h }) => `${de(h.held)}, ${de(h.differ.length)}`,
    ),
    row("Verlorene IDs", (m) => de(m.lostIds.length)),
    row("Falsch „neu“ (Samstage)", (m) => share(m.wronglyNew.known.length, m.wronglyNew.reported)),
    row("Kurstermine ohne Beleg", ({ openEnded: o }) => `${de(o.sessions)} in ${de(o.courses)} Kursen`),
    "",
    r.failed.length === 0
      ? "Jeder Build gelang."
      : ["Gescheiterte Builds:", ...r.failed.map((f) => `- ${f.day} (${f.commit}): ${f.reason}`)].join("\n"),
  ].join("\n");
}
