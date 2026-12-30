/**
 * Texte der Oberfläche aus Domänenwerten. Keine Geschäftslogik: Welcher Termin zählt, ob etwas
 * passt oder wöchentlich ist, entscheidet src/domain. Kalendertage sind Berliner Tage (ISO-Strings).
 */
import type { PositionProblem } from "../data/geolocation.ts";
import type { LoadFailure } from "../data/site.ts";
import { type AgeCheck, fittingSessions } from "../domain/age.ts";
import {
  courseProgress,
  endUnknown,
  mayDrop,
  rhythm,
  sessionIndex,
  uniformTimes,
  upcomingSessions,
  weekDays,
} from "../domain/agenda.ts";
import type { CalendarSelection } from "../domain/calendar.ts";
import type { DateRange, Daytime } from "../domain/date-range.ts";
import { courseCount, MONTHS, monthShort, plural, timeRange, WD_SHORT, weekdayName } from "../domain/labels.ts";
import { type ListGroupHead, METER_BANDS, NEW_DAYS } from "../domain/listing.ts";
import {
  distanceText,
  type Origin,
  PARKING_MINUTES,
  type Reach,
  type ReachLimit,
  roundedMinutes,
  stopMinutes,
} from "../domain/reach.ts";
import { NETWORKS, regionList } from "../domain/regions.ts";
import { registrationPhase } from "../domain/registration.ts";
import { type ExportSelection, type SavedListChip, type SavedStage, SOON_DAYS } from "../domain/saved.ts";
import type { Format, Session } from "../domain/schema.ts";
import type { SiteOffer } from "../domain/site-data.ts";
import { addDays, berlinDate, berlinIsoDate, daysBetween, isoWeekday, parseIsoDate } from "../domain/time.ts";
import type {
  BothReach,
  TransitLineNames,
  TransitOther,
  TransitReach,
  TransitSource,
  TravelMode,
} from "../domain/transit-types.ts";
import { NETWORK } from "./network.ts";
import type { ReachMode } from "./use-transit.ts";

// Texte aus der Domäne (Plan 0026, E3): dieselben Schreibweisen wie auf den Vorschauseiten des Builds
export {
  ageRangeLabel,
  availabilityLabel,
  clock,
  costLabel,
  maybeOffLabel,
  maybeOffNote,
  plural,
  registrationLabel,
  timeRange,
} from "../domain/labels.ts";

/** „Mo“ für einen Kalendertag */
export function weekdayShort(day: string): string {
  return WD_SHORT[isoWeekday(day) - 1] ?? "";
}

/** „5. Oktober“ */
function dayMonth(day: string): string {
  const { month, day: d } = parseIsoDate(day);
  return `${d}. ${MONTHS[month - 1]}`;
}

/** „Montag, 5. Oktober“ */
export function longDate(day: string): string {
  return `${weekdayName(isoWeekday(day))}, ${dayMonth(day)}`;
}

/** „Mo 5.10.“ */
export function shortDate(day: string): string {
  const { month, day: d } = parseIsoDate(day);
  return `${weekdayShort(day)} ${d}.${month}.`;
}

/** „Oktober 2026“ */
export function monthTitle(day: string): string {
  const { year, month } = parseIsoDate(day);
  return `${MONTHS[month - 1]} ${year}`;
}

/** „5.–11. Okt.“ bzw. „26. Okt. – 1. Nov.“, „29. Juni – 5. Juli“ (Mockup Plan 0025: auch im selben Monat kurz) */
export function weekTitle(days: readonly string[]): string {
  const first = parseIsoDate(days[0] ?? "");
  const last = parseIsoDate(days.at(-1) ?? "");
  if (first.month === last.month) return `${first.day}.–${last.day}. ${monthShort(last.month)}`;
  return `${first.day}. ${monthShort(first.month)} – ${last.day}. ${monthShort(last.month)}`;
}

/** Kalendertag eines Termins (Berlin) */
export function sessionDay(session: Session): string {
  return berlinIsoDate(session.start);
}

/** Überschrift einer Tagesgruppe: „Heute“/„Morgen“ mit vollem Datum, sonst Wochentag mit Datum. */
export function dayHeading(day: string, today: string): { title: string; sub: string } {
  if (day === today) return { title: "Heute", sub: longDate(day) };
  if (day === addDays(today, 1)) return { title: "Morgen", sub: longDate(day) };
  return { title: weekdayName(isoWeekday(day)), sub: dayMonth(day) };
}

/** „So, 18. Okt.“ */
function weekdayDayMonth(day: string, withMonth = true): string {
  const { month, day: d } = parseIsoDate(day);
  return `${weekdayShort(day)}, ${d}.${withMonth ? ` ${monthShort(month)}` : ""}`;
}

/**
 * Überschrift einer Gruppe der Liste (Plan 0043, E4, E7): Termine wie `dayHeading`; „Neu diese Woche“ mit „seit So, 18.
 * Okt.“, „Neu vorige Woche“ mit dem Zeitraum, „Früher eingestellt“ ohne Unterzeile; Wegzeit-Bänder („Bis 15 Minuten“,
 * „Über 10 km“) mit „mit Bus & Bahn ab …“, „mit dem Auto ab …“ (Plan 0096, E15) bzw. „Luftlinie ab …“.
 */
export function listingHeading(group: ListGroupHead, today: string, origin?: Origin): { title: string; sub?: string } {
  switch (group.kind) {
    case "termin":
      return dayHeading(group.day, today);
    case "diese-woche":
      return { title: "Neu diese Woche", sub: `seit ${weekdayDayMonth(group.from)}` };
    case "vorige-woche": {
      const sameMonth = parseIsoDate(group.from).month === parseIsoDate(group.to).month;
      return {
        title: "Neu vorige Woche",
        sub: `${weekdayDayMonth(group.from, !sameMonth)} – ${weekdayDayMonth(group.to)}`,
      };
    }
    case "frueher":
      return { title: "Früher eingestellt" };
    case "wegzeit": {
      // Bänder der Sortierung „Nächstgelegen“ (Plan 0043, E7); „darüber“ ist mehr als 2 Std. wie auf der Karte
      const { unit, upTo, travel = "oepnv" } = group.band;
      const from = origin ? ` ${originPhrase(origin)}` : "";
      if (unit === "min")
        return {
          title: upTo === undefined ? "Über 2 Stunden" : `Bis ${upTo} Minuten`,
          sub: `${BY[travel]}${from}`,
        };
      return {
        title: upTo === undefined ? `Über ${(METER_BANDS.at(-1) ?? 0) / 1000} km` : `Bis ${upTo / 1000} km`,
        sub: `Luftlinie${from}`,
      };
    }
    case "ohne-wegzeit":
      return { title: "Ohne Wegzeit" };
    case "ohne-ort":
      return { title: "Ohne genauen Ort", sub: "nicht auf der Karte" };
    case "flach":
      // kein sichtbarer Kopf, nur der Name des Abschnitts (Plan 0057, E6)
      return { title: "Zuletzt gemerkt" };
  }
}

/** Beschriftung der Schnellfilter in der Liste der Merkliste (Plan 0058, E1) */
export const LIST_CHIP_LABELS: Record<SavedListChip, string> = {
  demnaechst: "Demnächst",
  anmelden: "Anmelden",
  spontan: "Spontan",
  // laufende Kurse: Es geht vor allem um den Anschluss (Plan 0058, Nachtrag)
  laeuft: "Endet bald",
  kurse: "Kurse",
  regelmaessig: "Regelmäßig",
  einmalig: "Einmalig",
};

/** Marke „Demnächst“ an der Kachel (Plan 0057, E8; Plan 0058, E4): „heute“, „morgen“, „in 5 Tagen“ nach Berliner Kalendertagen */
export function daysUntilLabel(day: string, today: string): string {
  const days = daysBetween(today, day);
  // „Demnächst“ hat nur kommende Termine; ein vergangener Tag kommt nicht vor
  if (days <= 0) return "heute";
  return days === 1 ? "morgen" : `in ${days} Tagen`;
}

/** Fußzeile an laufenden Kursen (Plan 0057, E8; Schnellfilter „Endet bald“, Plan 0058): „Endet Di 1.12.“ am Tag des letzten Termins */
export function endsLabel(offer: SiteOffer): string {
  const last = offer.sessions.at(-1);
  return last ? `Endet ${lastDay(offer, last)}` : "";
}

/** „Di 1.12.“, bzw. „frühestens Di 1.12.“, wenn der Kurs nach ausgefallenen Ferienterminen später endet (Plan 0072, E3) */
function lastDay(offer: SiteOffer, last: Session): string {
  return `${offer.endMayShift ? "frühestens " : ""}${shortDate(sessionDay(last))}`;
}

/** Hinweis über „Früher eingestellt“, wenn nichts Neues in der Liste steht (Plan 0043, E4) */
export const NOTHING_NEW = `In den letzten ${NEW_DAYS} Tagen kam nichts Neues dazu.`;

/** Hinweis im Detail an einem laufenden Kurs, der nicht mehr auf der Seite steht (Plan 0070, E5) */
export function unlistedNote(unlistedSince: string): string {
  return `Seit ${dayDots(unlistedSince)} finden wir diesen Kurs nicht mehr auf der Website des Anbieters.`;
}

/** Letzte Zeile im Detail (Plan 0043, E5): „Im Zwergenplan seit 22. Oktober“ */
export function listedSince(listedAt: string): string {
  return `Im Zwergenplan seit ${dayMonth(berlinIsoDate(listedAt))}`;
}

/** Agenda-Überschrift im Kalender: „Heute, 5. Oktober“ / „Mittwoch, 7. Oktober“ */
export function agendaHeading(day: string, today: string): string {
  const { title } = dayHeading(day, today);
  return title === "Heute" || title === "Morgen" ? `${title}, ${dayMonth(day)}` : longDate(day);
}

/**
 * Überschrift der Liste unter dem Kalender der Merkliste (Plan 0025, E5): „Heute, 5. Oktober“ / „Mittwoch, 7. Oktober“,
 * „Diese Woche“ / „Woche 12.–18. Okt.“, „Oktober 2026“.
 */
export function selectionHeading(sel: CalendarSelection, today: string): string {
  if (sel.unit === "tag") return agendaHeading(sel.day, today);
  if (sel.unit === "monat") return monthTitle(sel.day);
  const week = weekDays(sel.day);
  return week.includes(today) ? "Diese Woche" : `Woche ${weekTitle(week)}`;
}

const UNIT_WORDS: Record<CalendarSelection["unit"], string> = {
  tag: "diesen Tag",
  woche: "diese Woche",
  monat: "diesen Monat",
};

/**
 * Leerzustand „Nichts gemerkt“ im Kalender der Merkliste und sein Knopf nach „Angebote“ (Plan 0025, E5, Fall 4).
 * `ageText`, wenn nur das Alter Gemerktes ausblendet (Browser-Review 0025).
 */
export function rangeEmptyTexts(unit: CalendarSelection["unit"]): { text: string; ageText: string; action: string } {
  const words = UNIT_WORDS[unit];
  return {
    text: `Für ${words} hast du nichts gemerkt.`,
    ageText: `Für ${words} hast du nur Termine gemerkt, die nicht zum Alter passen.`,
    action: `Für ${words} entdecken`,
  };
}

/** „2 gemerkte Termine blendet der Filter aus.“ (Plan 0025, E5, Fall 1) */
export function savedHiddenNote(hidden: number): string {
  return `${plural(hidden, "gemerkter Termin", "gemerkte Termine")} blendet der Filter aus.`;
}

const AGE_RULE = "geprüft zum Kursstart";

/** Untertitel des Altersschalters im Filter-Sheet (Plan 0021, E2): an zählt die Ausgeblendeten, aus die Markierten */
export function ageOnlyNote(unfitCount: number, on: boolean): string {
  if (unfitCount === 0) return AGE_RULE;
  const one = unfitCount === 1;
  const count = on
    ? `${unfitCount} ${one ? "weiteres passt" : "weitere passen"} nicht`
    : `${unfitCount} ${one ? "unpassendes ist" : "unpassende sind"} markiert`;
  return `${count} · ${AGE_RULE}`;
}

/** „7 Mon.“ im Fließtext: U+00A0, damit Zahl und Einheit nie getrennt umbrechen (Browser-Review live, 320 px) */
const inlineAge = (ageLabel: string) => ageLabel.replace(" ", "\u00a0");

/** Hinweis bei abgeschaltetem Altersfilter (Plan 0021, E3) */
export function ageWarnText(unfitCount: number, ageLabel: string): string {
  const age = inlineAge(ageLabel);
  return unfitCount === 1
    ? `Zeigt auch 1 Angebot, das nicht zu ${age} passt`
    : `Zeigt auch ${unfitCount} Angebote, die nicht zu ${age} passen`;
}

/** Leerzustand, wenn der Altersfilter alles ausblendet (Plan 0021, E4); „3 J.“ endet schon mit Punkt */
export function ageEmptyText(ageLabel: string, withFilters: boolean): string {
  const age = inlineAge(ageLabel);
  const sentence = withFilters ? `Mit diesen Filtern passt nichts zu ${age}` : `Nichts davon passt zu ${age}`;
  return sentence.endsWith(".") ? sentence : `${sentence}.`;
}

/** „Jeden Mittwoch“, „Freitags“ oder „Regelmäßig“ aus dem Rhythmus der kommenden Termine (Kachel und Detail) */
function rhythmLabel(offer: SiteOffer, now: Date): string {
  const r = rhythm(offer, now);
  if (!r) return "Regelmäßig";
  return r.weekly ? `Jeden ${weekdayName(r.weekday)}` : `${weekdayName(r.weekday)}s`;
}

/** Kurs ohne genanntes Ende: keine Zahl, sonst stünde dort „1 Termin“ (`endUnknown`, Plan 0070, E5) */
const OPEN_COURSE = "Kurs · mehrere Termine";

/**
 * Fakt der Kachel. Kurse zählen am gezeigten Termin: am Start „8 Termine“, sonst und in der Merkliste „Termin 3 von 8“.
 * Kann einer ausfallen (`mayDrop`), steht überall nur die Gesamtzahl.
 */
export function formatFact(offer: SiteOffer, session: Session, now: Date, numbered = false): string {
  if (offer.format === "einmalig") return "Einmalig";
  if (offer.format === "regelmaessig") return rhythmLabel(offer, now);
  if (endUnknown(offer)) return OPEN_COURSE;
  const index = sessionIndex(offer, session);
  if ((numbered || index > 0) && !mayDrop(offer)) return `Kurs · Termin ${index + 1} von ${offer.sessions.length}`;
  return `Kurs · ${courseCount(offer)}`;
}

/** Hauptzeile eines Kurses im Detail: was ab jetzt vom ganzen Kurs bleibt; nie „noch 0 von 8“ (H8). */
function courseLine(offer: SiteOffer, now: Date): string {
  if (endUnknown(offer)) return OPEN_COURSE;
  const { total, remaining } = courseProgress(offer, now);
  const all = `Kurs mit ${courseCount(offer, "Terminen")}`;
  if (remaining === 0) return `${all} – ${offer.endMayShift ? "vielleicht " : ""}vorbei`;
  if (remaining === total || mayDrop(offer)) return all;
  return `Kurs · noch ${remaining} von ${plural(total, "Termin", "Terminen")}`;
}

/**
 * „Wann“ im Detail: Hauptzeile und Zusatz, je nach Format (Rhythmus und Zählung aus der Domäne).
 * Regelmäßige Termine bekommen die Uhrzeit, wenn alle kommenden dieselbe haben (B1). Ohne kommenden
 * Termin keine Uhrzeit: `uniformTimes([])` ist wahr.
 */
export function whenLabels(offer: SiteOffer, now: Date, birthDate?: string): { main: string; sub: string } {
  const first = offer.sessions[0];
  const last = offer.sessions.at(-1);
  if (!first || !last) return { main: "", sub: "" };
  if (offer.format === "einmalig") return { main: longDate(sessionDay(first)), sub: `${timeRange(first)} Uhr` };
  if (offer.format === "kurs") {
    const start = shortDate(sessionDay(first));
    const range = endUnknown(offer) ? `ab ${start}` : `${start} bis ${lastDay(offer, last)}`;
    return {
      main: courseLine(offer, now),
      sub: uniformTimes(offer.sessions) ? `${range}, jeweils ${timeRange(first)}` : range,
    };
  }
  const upcoming = upcomingSessions(offer, now);
  const rhythmText = rhythmLabel(offer, now);
  const [next] = upcoming;
  const main = next && uniformTimes(upcoming) ? `${rhythmText}, ${timeRange(next)}` : rhythmText;
  // Mit Geburtsdatum „3 passende von 5 Terminen“, wenn nur ein Teil passt (Browser-Review Plan 0028); passt keiner,
  // nennt die Alters-Kachel es, und die Zahl bleibt die der kommenden Termine.
  const fitting = fittingSessions(offer, now, birthDate).length;
  const count =
    fitting > 0 && fitting < upcoming.length
      ? `${plural(fitting, "passender", "passende")} von ${upcoming.length} Terminen`
      : plural(upcoming.length, "kommender Termin", "kommende Termine");
  if (offer.registration === "ohne-anmeldung") return { main, sub: "Einzeln besuchbar" };
  return { main, sub: mayDrop({ sessions: upcoming }) ? `bis zu ${count}` : count };
}

/** Zusatz zur Anmeldung: das Fenster als Berliner Tage relativ zu „jetzt“ (B4), sonst ein Hinweis. */
export function registrationNote(offer: SiteOffer, now: Date): string {
  const { opens, deadline } = offer.registrationWindow ?? {};
  const phase = registrationPhase(offer.registrationWindow, now);
  if (phase === "vorbei" && deadline) return `Anmeldeschluss war am ${dayDots(deadline)}`;
  if (phase === "offen" && deadline) return `Anmeldung bis ${dayDots(deadline)}`;
  // „bald“ (mit oder ohne Schluss) und „offen“ ohne Schluss
  if (phase && opens) return `Anmeldung ab ${dayDots(opens)}${deadline ? `, bis ${dayDots(deadline)}` : ""}`;
  return offer.registration === "mit-anmeldung" ? "Beim Anbieter" : "Einfach vorbeikommen";
}

/** Kind-Chip im Kopf: „11 Mon.“, ab 2 Jahren „2 J.“ */
export function ageChipLabel(months: number | undefined): string {
  if (months === undefined || months < 0) return "Alter?";
  return months < 24 ? `${months} Mon.` : `${Math.floor(months / 12)} J.`;
}

/** „3.10.“ für einen Zeitpunkt (Berliner Tag) */
export function dayDots(instant: string): string {
  const { month, day } = parseIsoDate(berlinIsoDate(instant));
  return `${day}.${month}.`;
}

/** „4.10.2026“ */
export function standDate(instant: string): string {
  const { year, month, day } = parseIsoDate(berlinIsoDate(instant));
  return `${day}.${month}.${year}`;
}

/** „14.10.“, außerhalb des laufenden Berliner Jahres „14.3.2027“ (Plan 0018, E4) */
function dayDotsInYear(instant: string, now: Date): string {
  return berlinDate(instant).year === berlinDate(now).year ? dayDots(instant) : standDate(instant);
}

/** Grundform des Kalender-Toasts: „Kalenderdatei mit 4 Terminen geladen“ */
export function calendarLoaded(count: number): string {
  return `Kalenderdatei mit ${plural(count, "Termin", "Terminen")} geladen`;
}

/** Kalender-Toast bei einem Kurs ohne genanntes Ende: Die Zahl klänge nach dem ganzen Kurs (Plan 0070, E5) */
export const OPEN_CALENDAR = "Kalenderdatei geladen, weitere Termine beim Anbieter";

/** Toast nach „Alle Termine“ im Detail (Plan 0018, E4): nennt die Altersgrenze, wenn die Reihe gekürzt ist. */
export function seriesToast({ sessions, from, until }: ExportSelection, now: Date): string {
  const loaded = calendarLoaded(sessions.length);
  if (from && until) {
    return `${loaded} – vom ${dayDotsInYear(from, now)} bis ${dayDotsInYear(until, now)} passt es zum Alter`;
  }
  if (until) return `${loaded} – bis ${dayDotsInYear(until, now)}, danach passt es nicht mehr zum Alter`;
  if (from) return `${loaded} – ab ${dayDotsInYear(from, now)}, vorher passt es noch nicht zum Alter`;
  return loaded;
}

/** Zusatz für `missing` gemerkte Angebote ohne passenden Termin: Export-Toast und Statuszeile gleich lautend */
function missingSuffix(missing: number): string {
  return missing === 0 ? "" : ` – ${plural(missing, "Angebot passt", "Angebote passen")} nicht zum Alter`;
}

/**
 * Toast nach dem Export der Merkliste (Plan 0018, E4; Plan 0057, E4): `missing` fest eingeplante Angebote ohne
 * passenden Termin, `tentative` vorgemerkte, die nicht in die Datei kommen
 */
export function collectionToast(count: number, missing: number, tentative = 0): string {
  const left =
    tentative === 0 ? "" : ` · ${plural(tentative, "vorgemerktes ist", "vorgemerkte sind")} nicht in der Datei`;
  return `${calendarLoaded(count)}${missingSuffix(missing)}${left}`;
}

/** Hinweis, wenn der Export nichts fest Eingeplantes findet (Plan 0057, E4) */
export const NOTHING_FIXED = "Noch nichts fest eingeplant. Tippe nochmal aufs Herz.";

/**
 * Name und Tooltip des runden Export-Knopfs der Merkliste (Plan 0025, E9; Plan 0057, E4). Der Export nimmt alle fest
 * eingeplanten Angebote (ADR 0040), auch vom Filter ausgeblendete; mit aktivem Merklisten-Filter sagt der Name es, auch
 * dem Screenreader.
 */
export function exportLabel(fixedCount: number, filtered: boolean): string {
  if (!filtered || fixedCount === 0) return "Fest Eingeplantes in meinen Kalender";
  if (fixedCount === 1) return "Das fest eingeplante in meinen Kalender, auch wenn ausgeblendet";
  return `Alle ${fixedCount} fest eingeplanten in meinen Kalender, auch ausgeblendete`;
}

/** Hinweis, wenn keins der fest eingeplanten Angebote zum Alter passt (Plan 0018, E4; Plan 0057, E4) */
export const NO_FIXED_FITS = "Keins der fest eingeplanten Angebote passt zum Alter.";

/** Toast nach dem Tipp aufs Herz (Plan 0057, E3): sagt die neue Stufe an, auch dem Screenreader */
export function stageToast(stage: SavedStage): string {
  if (stage === "vorgemerkt") return "Vorgemerkt. Nochmal tippen oder halten: fest einplanen.";
  if (stage === "fest") return "Fest eingeplant – steht im Kalender.";
  return "Nicht mehr gemerkt.";
}

/** Toast nach „Rückgängig“ (E3), ohne Aktion */
export const STAGE_UNDONE = "Rückgängig gemacht.";

/**
 * Toast, wenn der Export-Code nicht lädt (Merkliste und Detail). Chromium behält einen gescheiterten `import()`, auch
 * den des Vorladens: Nur ein Neuladen hilft sicher, die Merkliste liegt im localStorage und übersteht es (Arch-Review
 * Paket 0, Befund 1).
 */
export const EXPORT_UNAVAILABLE = "Export gerade nicht möglich – mit Netz die Seite neu laden und nochmal tippen.";

/**
 * Zusatz der Alterszeile im Detail (Plan 0018, E4): „passt bis 14.10.“, „passt ab 21.10.“, „passt 21.10.–14.3.2027“.
 * Ohne Kürzung keiner. Den Trenner davor setzt die Oberfläche.
 */
export function ageWindowLabel({ from, until }: ExportSelection, now: Date): string | undefined {
  if (from && until) return `passt ${dayDotsInYear(from, now)}–${dayDotsInYear(until, now)}`;
  if (until) return `passt bis ${dayDotsInYear(until, now)}`;
  if (from) return `passt ab ${dayDotsInYear(from, now)}`;
  return undefined;
}

/**
 * Alterszeile im Detail: „Passt: am Mi 4.11. 6 Monate alt · passt bis 14.3.“. Ist das Kind bei einem regelmäßigen
 * Angebot noch zu jung (`check.from`), steht dort, ab wann es passt, hinter den Daten ohne Termine dazu.
 */
export function ageCheckLabel(check: AgeCheck, selection: ExportSelection | undefined, now: Date): string {
  const { from } = check;
  if (from) {
    const until = selection?.until ? ` · passt bis ${dayDotsInYear(selection.until, now)}` : "";
    const tail = from.scheduled ? until : " · noch keine Termine bekannt";
    return `Passt ab ${dayDotsInYear(from.at, now)}: dann ${plural(from.months, "Monat", "Monate")} alt${tail}`;
  }
  const window = selection && ageWindowLabel(selection, now);
  const day = shortDate(berlinIsoDate(check.at));
  return `${check.fits ? "Passt" : "Passt nicht"}: am ${day} ${plural(check.months, "Monat", "Monate")} alt${window ? ` · ${window}` : ""}`;
}

const minutesText = (minutes: number): string => {
  const { over, value } = roundedMinutes(minutes);
  return over ? "über 2 Std." : `${value} Min.`;
};
const aboutText = (minutes: number): string =>
  roundedMinutes(minutes).over ? minutesText(minutes) : `ca. ${minutesText(minutes)}`;

/** Eine Zeit der kurzen Form; `by`: Symbol davor, vorgelesen als „mit dem Auto“ usw. */
interface ReachTime {
  by?: "tram" | "car";
  text: string;
}

/**
 * Kachel und Anbieterzeile, gerendert in `ReachShort.tsx`: „25 Min.“, „über 2 Std.“ bzw. „1,4 km“, gerundet von der
 * Domäne (E8). Mit dem Auto trägt die Zeit ein Symbol; bei „Beides“ stehen beide da, „40 · 25 Min.“ (Plan 0096, E11).
 */
export function reachTimes(reach: Reach): ReachTime[] {
  switch (reach.kind) {
    case "luftlinie":
      return [{ text: distanceText(reach.meters) }];
    case "oepnv":
      return [{ text: minutesText(reach.minutes) }];
    case "auto":
      return [
        reach.byFoot
          ? { text: `${minutesText(reach.minutes)} zu Fuß` }
          : { by: "car", text: minutesText(reach.minutes) },
      ];
    case "beides": {
      const { oepnv, auto } = reach;
      const byCar = reachTimes(auto);
      // zu Fuß ist für beide derselbe Weg
      if (oepnv.byFoot) return auto.byFoot ? byCar : [{ text: `${minutesText(oepnv.minutes)} zu Fuß` }, ...byCar];
      // die Einheit steht einmal am Ende, wenn beide Zeiten sie haben
      const shared = !auto.byFoot && !roundedMinutes(auto.minutes).over && !roundedMinutes(oepnv.minutes).over;
      const text = minutesText(oepnv.minutes);
      return [{ by: "tram", text: shared ? text.replace(" Min.", "") : text }, ...byCar];
    }
  }
}

const ORIGIN_PHRASES = { standort: "ab deinem Standort", karte: "ab der Kartenmitte" } as const;

/** „ab Gostenhof“ / „ab deinem Standort“ / „ab der Kartenmitte“ */
export function originPhrase(origin: Origin): string {
  return origin.source === "stadtteil" ? `ab ${origin.label}` : ORIGIN_PHRASES[origin.source];
}

const BY_TRANSIT = "mit Bus & Bahn";
const BY_CAR = "mit dem Auto";
const BY: Record<TravelMode, string> = { oepnv: BY_TRANSIT, auto: BY_CAR, beides: "mit Bus & Bahn oder Auto" };

/**
 * Lange Form in Teilen (Plan 0012, E10): Text davor, die Linien (eine oder zwei, gerendert mit Pfeil in
 * `ReachLong.tsx`) und Text danach. Ohne Linien steht alles in `before`.
 */
export interface ReachLongParts {
  before: string;
  lines?: TransitLineNames;
  after: string;
}

/**
 * Detail und Orts-Sheet: sagt immer, was gemeint ist (E1): „mit Bus 37 → U1“ bzw. „mit Bus & Bahn“, „zu Fuß“ oder
 * „Luftlinie“. Über 2 Std. oder ohne Weg neutral „über 2 Std. ab … (mit höchstens 1 Umstieg)“ (Plan 0012, E10).
 * „Beides“ nennt beide Zeiten, der Startpunkt steht dann vorn (Plan 0096, E12).
 */
export function reachLong(reach: Reach, origin: Origin): ReachLongParts {
  const from = originPhrase(origin);
  if (reach.kind === "luftlinie") return { before: `ca. ${distanceText(reach.meters)} Luftlinie ${from}`, after: "" };
  if (reach.kind === "beides") {
    const { oepnv, auto } = reach;
    if (oepnv.byFoot && auto.byFoot) return reachLong(auto, origin);
    const time = `${from} ${aboutText(oepnv.minutes)}`;
    // die zweite Zeit steht oft am Zeilenende und bricht nicht in sich
    const after = `, ${aboutText(auto.minutes).replaceAll(" ", "\u00a0")} ${auto.byFoot ? "zu Fuß" : BY_CAR}`;
    if (oepnv.byFoot) return { before: `${time} zu Fuß${after}`, after: "" };
    if (oepnv.lines) return { before: `${time} mit `, lines: oepnv.lines, after };
    return { before: `${time} ${BY_TRANSIT}${after}`, after: "" };
  }
  const time = aboutText(reach.minutes);
  if (reach.byFoot) return { before: `${time} zu Fuß ${from}`, after: "" };
  if (reach.kind === "auto") return { before: `${time} ${BY_CAR} ${from}`, after: "" };
  if (roundedMinutes(reach.minutes).over) return { before: `${time} ${from} (mit höchstens 1 Umstieg)`, after: "" };
  if (reach.lines) return { before: `${time} mit `, lines: reach.lines, after: ` ${from}` };
  return { before: `${time} ${BY_TRANSIT} ${from}`, after: "" };
}

/** Eine Zeile der Karte „Wege ab …“ (Plan 0019, E6): Minuten, Linien (mit Pfeil in `LineChain`), Zusätze */
export interface WayRow {
  minutes: string;
  lines?: TransitLineNames;
  /** „zu Fuß“ bzw. „1 Umstieg“, „6 Min. zum Halt“; je ein Segment, das nicht umbricht (Review 3, N6) */
  extra: string[];
  /** der Hauptweg, Marke „Vorschlag“ */
  main: boolean;
}

function wayRow(way: TransitOther, main: boolean): WayRow {
  if (way.byFoot) return { minutes: aboutText(way.minutes), extra: ["zu Fuß"], main };
  const extra = [`${stopMinutes(way.toStop)} Min. zum Halt`];
  if (way.transfer) extra.unshift("1 Umstieg");
  return { minutes: aboutText(way.minutes), lines: way.lines, extra, main };
}

/** Hauptweg; `undefined` bei Bus & Bahn ohne Linien oder Halt, statt ihn als „zu Fuß“ umzudeuten (Arch-Review 0019, m1) */
function mainWay({ byFoot, minutes, lines, toStop, transfer }: TransitReach): TransitOther | undefined {
  if (byFoot) return { byFoot, minutes };
  if (!lines || toStop === undefined) return undefined;
  return { byFoot, minutes, lines, toStop, ...(transfer && { transfer }) };
}

interface WayParts {
  title: string;
  /** Wege mit Bus & Bahn oder zu Fuß */
  rows: WayRow[];
  reason: string | undefined;
  /** Weg mit dem Auto, nur bei „Beides“ (Plan 0096, E13) */
  car?: WayRow;
}

/**
 * Karte „Wege ab …“ im Detail (Plan 0019, E6): Hauptweg zuerst, dann die anderen Wege aus `transitReach`. Nur mit
 * anderen Wegen. Der Grund steht nur, wenn ein anderer Weg in der Anzeige schneller ist (Review 3, H1).
 */
export function wayParts(reach: Reach, origin: Origin): WayParts | undefined {
  if (reach.kind === "beides") return bothParts(reach, origin);
  if (reach.kind !== "oepnv" || !reach.others) return undefined;
  const main = mainWay(reach);
  if (!main) return undefined;
  const shown = roundedMinutes(reach.minutes).value;
  const faster = reach.others.some((other) => roundedMinutes(other.minutes).value < shown);
  return {
    title: `Wege ${originPhrase(origin)}`,
    rows: [wayRow(main, true), ...reach.others.map((other) => wayRow(other, false))],
    reason: faster ? "Vorschlag: direkt vor Umstieg, wenn der Umstieg nur wenig Zeit spart" : undefined,
  };
}

/**
 * Teile des Sheets „Wege ab …“ bei „Beides“ (Plan 0096, E13): die Wege mit Bus & Bahn und die eine Zeit mit dem Auto.
 * Es öffnet immer, wenn das Auto eine eigene Zeit hat, auch ohne Linien; ist zu Fuß schneller, gilt `wayParts`.
 */
function bothParts({ oepnv, auto }: BothReach, origin: Origin): WayParts | undefined {
  const byTransit = wayParts(oepnv, origin);
  if (auto.byFoot) return byTransit;
  const only = mainWay(oepnv);
  return {
    title: `Wege ${originPhrase(origin)}`,
    // ohne Linien nur die Zeit, „Vorschlag“ nur bei mehreren
    rows: byTransit?.rows ?? [
      only ? wayRow(only, false) : { minutes: aboutText(oepnv.minutes), extra: [], main: false },
    ],
    reason: byTransit?.reason,
    car: { minutes: aboutText(auto.minutes), extra: [`inkl. ${PARKING_MINUTES} Min. Parken`], main: false },
  };
}

/** Untertitel von „Nächstgelegen“ im Sortiermenü (Plan 0043, E7; Review 3, K3), je Verkehrsmittel (Plan 0096, E15) */
export function nearSortSub(mode: ReachMode | undefined, origin: Origin | undefined): string {
  if (!origin) return "Startpunkt wählen";
  const travel = mode?.kind === "wegzeit" && !mode.driveMissing ? mode.travel : "oepnv";
  const time = { oepnv: "Wegzeit", auto: "Autozeit", beides: "Kürzere Wegzeit" }[travel];
  return `${mode?.kind === "luftlinie" ? "Luftlinie" : time} ${originPhrase(origin)}`;
}

/**
 * Zusatz der Statuszeile hinter der Zahl (Plan 0056, E2; ADR 0039): nur der seltene Rückfall auf die Luftlinie, kurz
 * mit Grund (ADR 0011, 9), und bei „Beides“ die fehlende Autozeit (Plan 0096, E8). Den Startpunkt nennen Kind-Sheet und Sortiermenü.
 */
export function reachNote(mode: ReachMode): string | undefined {
  if (mode.kind === "wegzeit" && mode.driveMissing) return "Autozeit fehlt";
  if (mode.kind !== "luftlinie") return undefined;
  return mode.reason === "fehler" ? "Luftlinie, Wegzeit fehlt" : "Luftlinie, außerhalb";
}

/** Hinweise im Kind-Sheet, Abschnitt „Wegzeit ab“ (OriginPicker.tsx; Plan 0004, E5; Plan 0009, N3) */
const UNAVAILABLE = "Standort gerade nicht verfügbar. Wähle stattdessen einen Stadtteil.";
const PROBLEMS: Record<PositionProblem, string> = {
  denied: "Standort nicht freigegeben. Wähle stattdessen einen Stadtteil.",
  unavailable: UNAVAILABLE,
  timeout: UNAVAILABLE,
  // die bbox des Netzes, also der Großraum; nicht zu verwechseln mit dem Stadtgebiet der Wegzeit (N3)
  outside: `Dein Standort liegt außerhalb ${NETWORKS[NETWORK].area}. Wähle einen Stadtteil.`,
  // Ohne API erscheint der Knopf gar nicht; der Text ist nur die Rückfallebene.
  unsupported: UNAVAILABLE,
};

/**
 * Hinweis unter der Auswahl: Problem der Standortabfrage, sonst was ab dem Startpunkt gilt. Das Sheet sagt
 * „außerhalb“ selbst, nicht erst die Statuszeile, und verspricht ohne Tabelle keine Wegzeit (N3).
 */
export function originHint(
  problem: PositionProblem | undefined,
  origin: Origin | undefined,
  mode: ReachMode | undefined,
): { cls: string; text: string } | undefined {
  if (problem) return { cls: "hint bad", text: PROBLEMS[problem] };
  if (!origin || origin.source === "stadtteil") return undefined;
  // Standort oder Kartenmitte außerhalb des Stadtgebiets: dieselbe Begründung wie im Filter-Sheet (Text schon im
  // Startbundle, Plan 0009, N3)
  if (mode?.kind === "luftlinie" && mode.reason === "ausserhalb") {
    return { cls: "hint bad", text: `${limitReason(mode)} Wähle einen Stadtteil.` };
  }
  if (origin.source !== "standort") return undefined;
  const what = mode?.kind === "luftlinie" ? "Entfernung" : "Wegzeit";
  return { cls: "hint ok", text: `${what} ab deinem Standort (auf ca. 100 m gerundet).` };
}

/** „bis 30 Min.“ */
export function reachLimitLabel(limit: ReachLimit): string {
  return `bis ${limit.value} Min.`;
}

/** Begründung unter den gesperrten Chips „bis … Min.“ (M6); mit Wegzeit keine. */
export function limitReason(mode: ReachMode | undefined): string | undefined {
  if (!mode) return "Erst einen Startpunkt wählen.";
  if (mode.kind === "laedt") return "Wegzeiten werden geladen …";
  if (mode.kind === "luftlinie") {
    return mode.reason === "fehler"
      ? "Wegzeiten gerade nicht verfügbar."
      : `Wegzeiten gibt es nur für Startpunkte in ${regionList(NETWORK)}.`;
  }
  return undefined;
}

/** Hinweis im Filter-Sheet: „Beides“ ohne Autozeiten, die Grenzen gelten weiter für Bus & Bahn (Plan 0096, E8) */
export function driveMissingText(mode: ReachMode | undefined): string | undefined {
  return mode?.kind === "wegzeit" && mode.driveMissing
    ? "Autozeiten gerade nicht verfügbar, es zählen nur Bus & Bahn."
    : undefined;
}

/** Hinweis unter der Statuszeile, wenn `wegzeit=` gesetzt ist, aber nicht wirkt (E11); beim Laden keiner. */
export function limitHint(limit: ReachLimit, mode: ReachMode | undefined): string | undefined {
  const label = `„${reachLimitLabel(limit)}“`;
  if (!mode) return `${label} braucht einen Startpunkt.`;
  if (mode.kind === "wegzeit" && mode.driveMissing)
    return `${label} gilt gerade nur für Bus & Bahn: Autozeiten nicht geladen.`;
  if (mode.kind !== "luftlinie") return undefined;
  return mode.reason === "fehler"
    ? `${label} wirkt gerade nicht: Wegzeiten nicht geladen.`
    : `${label} wirkt nicht: Startpunkt außerhalb des Stadtgebiets.`;
}

/** Fließtext mit Links; `nowrap`: kurzer Link, der nie umbricht (N4, H6) */
type NotePart = string | { text: string; href: string; nowrap?: true };

/** längster Link-Text ohne Umbruch: „CC BY-SA 3.0 DE“ hat 15 Zeichen, 20 passen bei 320 px/200 % noch (N4) */
const NOWRAP_MAX = 20;
/**
 * Quellenhinweis im Kind-Sheet nach CC BY-SA 3.0 DE, Abschnitt 4a/4c (E3): Rechteinhaber, Titel mit Stand (Link
 * auf die Quelle), „abgewandelt“, Lizenz (Link). Aus `source` in `wegzeit.json`; ohne geladene Tabelle nur der
 * Verkehrsverbund des Netzes und Lizenz.
 */
export function transitSourceNote(source: TransitSource | undefined, travel: TravelMode): NotePart[] {
  // Die Erklärung des Modells liefert die geladene Tabelle (`source.rules`, Lazy-Chunk; Arch-Review 0012, Befund 2).
  const rule = source?.rules?.[travel];
  // Mit dem Auto zählt kein Fahrplan; die Straßen nennt `OriginPicker` (Plan 0096, E15)
  if (travel === "auto") return rule ? [rule] : [];
  const lead = `${rule ? `${rule} ` : ""}Fahrplan: `;
  if (!source) {
    const { attribution, url, license, licenseUrl } = NETWORKS[NETWORK].transitSource;
    return [lead, { text: attribution, href: url }, ", ", { text: license, href: licenseUrl, nowrap: true }, "."];
  }
  return [
    `${lead}${source.attribution}, ‚`,
    { text: source.title, href: source.url },
    "‘, abgewandelt, Lizenz ",
    // nur kurze Bezeichnungen: Eine lange aus den Daten muss bei 320 px/200 % umbrechen dürfen (N4)
    { text: source.license, href: source.licenseUrl, ...(source.license.length <= NOWRAP_MAX ? { nowrap: true } : {}) },
    ".",
  ];
}

/** Teilen (Plan 0026, E6, E7): Toast nach dem Kopieren, Hinweis im Sheet „Link zum Teilen“, verschwundenes Angebot */
export const SHARE_COPIED = "Link kopiert – zum Einfügen in WhatsApp & Co.";
export const SHARE_MANUAL_HINT = "Halte den Link gedrückt, um ihn zu kopieren.";
export const OFFER_GONE = "Dieses Angebot ist nicht mehr im Zwergenplan.";

/**
 * Statuszeile der Merkliste in Liste und Kalender (Plan 0025, E3a; Plan 0057, E9 nach ADR 0039, Punkt 1): nur die
 * Anzahl, „5 Angebote gemerkt“; die Zahl getrennt, damit sie fett steht. `missing` gemerkte Angebote ohne passenden
 * Termin nennt sie wie der Export-Toast (Browser-Review Plan 0028).
 */
export function savedStatusParts(offers: number, missing = 0): [number, string] {
  return [offers, `${offers === 1 ? " Angebot gemerkt" : " Angebote gemerkt"}${missingSuffix(missing)}`];
}

/** „von 5 gemerkten Angeboten“, Singular „von 1 gemerkten Angebot“ */
const ofSaved = (total: number) => ` von ${total} gemerkten ${total === 1 ? "Angebot" : "Angeboten"}`;

/**
 * Statuszeile der Merklisten-Karte (Plan 0025, E3a; Plan 0056, E2): „5 Angebote gemerkt“, nur die Zahl. Mit aktivem
 * Merklisten-Filter `total` gemerkte: „2 von 5 gemerkten Angeboten“.
 */
export function savedMapStatusParts(offers: number, total?: number): [number, string] {
  if (total === undefined) return [offers, offers === 1 ? " Angebot gemerkt" : " Angebote gemerkt"];
  return [offers, ofSaved(total)];
}

/** Was ein einzelner Schnellfilter der Liste bedeutet, als Prädikat der Statuszeile: [Singular, Plural] (Plan 0058) */
const LIST_CHIP_STATUS: Record<SavedListChip, [string, string]> = {
  demnaechst: [`findet in den nächsten ${SOON_DAYS} Tagen statt`, `finden in den nächsten ${SOON_DAYS} Tagen statt`],
  anmelden: ["braucht eine Anmeldung", "brauchen eine Anmeldung"],
  spontan: ["ist spontan ohne Anmeldung besuchbar", "sind spontan ohne Anmeldung besuchbar"],
  laeuft: ["endet bald", "enden bald"],
  kurse: ["ist ein Kurs", "sind Kurse"],
  regelmaessig: ["ist regelmäßig", "sind regelmäßig"],
  einmalig: ["ist einmalig", "sind einmalig"],
};

/**
 * Statuszeile von Liste und Kalender mit aktivem Merklisten-Filter: „2 von 5 gemerkten Angeboten passen“ (E3a). Wirkt
 * nur ein Schnellfilter der Liste, erklärt er sich: „7 von 48 gemerkten Angeboten enden bald“ (Plan 0058, Nachtrag).
 */
export function savedFilterStatusParts(shown: number, total: number, chip?: SavedListChip): [number, string] {
  const [one, many] = chip ? LIST_CHIP_STATUS[chip] : ["passt", "passen"];
  return [shown, `${ofSaved(total)} ${shown === 1 ? one : many}`];
}

/** Leerzustand, wenn der Merklisten-Filter alle gemerkten ausblendet (E5a) */
export function savedFilteredEmpty(total: number): string {
  return total === 1 ? "Dein gemerktes Angebot passt nicht." : `Von deinen ${total} gemerkten Angeboten passt keins.`;
}

/** Hinweis im Filter-Sheet der Merkliste statt des Zeitraums, wenn der Kalender offen ist (Plan 0057, E5) */
export const RANGE_IN_CALENDAR = "Im Kalender gilt stattdessen die gewählte Woche bzw. der Monat.";

/** Schnellwahl „ab Nov.“ zu `YYYY-MM` (E7); Mai, Juni und Juli ohne Punkt */
export function quickRangeLabel(month: string): string {
  return `ab ${monthShort(Number(month.slice(5, 7)))}`;
}

/** „17.10.“, mit `year` „17.10.2026“ */
function dayDot(day: string, year = false): string {
  const { year: y, month, day: d } = parseIsoDate(day);
  return year ? `${d}.${month}.${y}` : `${d}.${month}.`;
}

/** „vom 17.–18.10.“, „ab Sa 17.10.“, „bis So 18.10.“, „am Sa 17.10.“ (Plan 0023); ohne Zeitraum leer (Plan 0056, N1) */
function rangePhrase(range: DateRange | undefined): string {
  const { from, to } = range ?? {};
  if (from && to) {
    if (from === to) return `am ${shortDate(from)}`;
    const a = parseIsoDate(from);
    const b = parseIsoDate(to);
    if (a.year !== b.year) return `vom ${dayDot(from, true)}–${dayDot(to, true)}`;
    return a.month === b.month ? `vom ${a.day}.–${dayDot(to)}` : `vom ${dayDot(from)}–${dayDot(to)}`;
  }
  if (from) return `ab ${shortDate(from)}`;
  if (to) return `bis ${shortDate(to)}`;
  return "";
}

/**
 * Statuszeile von Liste und Karte „230 Angebote“, mit Zeitraum „3 Angebote vom 17.–18.10.“ (Browser-Review 0023, m1;
 * Plan 0056, E2): ein ganzer Satz, denn die Zeile ist eine Live-Region. Die Zahl getrennt, damit sie fett steht.
 */
export function listStatusParts(count: number, range: DateRange | undefined): [number, string] {
  const phrase = rangePhrase(range);
  return [count, ` ${count === 1 ? "Angebot" : "Angebote"}${phrase && ` ${phrase}`}`];
}

/**
 * Statuszeile, wenn der Kartenausschnitt etwas ausblendet (Plan 0055, E4; Plan 0056, E5): „5 Anbieter im
 * Kartenausschnitt“, „1 Angebot im Kartenausschnitt“, „3 gemerkte im Kartenausschnitt“. Die Zahl getrennt, fett.
 */
export function inViewStatusParts(count: number, kind: "anbieter" | "angebote" | "gemerkte"): [number, string] {
  const word =
    kind === "anbieter" ? "Anbieter" : kind === "gemerkte" ? "gemerkte" : count === 1 ? "Angebot" : "Angebote";
  return [count, ` ${word} im Kartenausschnitt`];
}

/**
 * Zahl unten links in der großen Karte (Plan 0059, E3; Arch-Review, Minor 1): dieselben Wörter wie die Statuszeile der
 * jeweiligen kleinen Karte. Im Ausschnitt `inView`, sonst `total`; auf der Merkliste mit Filter „von `savedTotal`“.
 */
export function bigMapStatusParts(view: {
  tab: "karte" | "anbieter" | "merkliste-karte";
  narrowed: boolean;
  inView: number;
  total: number;
  range?: DateRange | undefined;
  savedTotal?: number | undefined;
}): [number, string] {
  const kind = view.tab === "anbieter" ? "anbieter" : view.tab === "karte" ? "angebote" : "gemerkte";
  if (view.narrowed) return inViewStatusParts(view.inView, kind);
  if (view.tab === "anbieter") return providerStatusParts(view.total);
  if (view.tab === "karte") return listStatusParts(view.total, view.range);
  return savedMapStatusParts(view.total, view.savedTotal);
}

/** Statuszeile im Tab „Anbieter“ „5 Anbieter“ (Plan 0010, E4; Plan 0056, E2); die Zahl getrennt, fett. */
export function providerStatusParts(providers: number): [number, string] {
  return [providers, " Anbieter"];
}

const LOAD_ERRORS: Record<LoadFailure, string> = {
  // kein automatisches Neuladen, der Text verspricht also keins (Plan-Review 0008, m1)
  offline: "Du bist gerade offline. Sobald das Netz wieder da ist, tippe auf ‚Nochmal versuchen‘.",
  netz: "Die Verbindung ist abgebrochen. Versuch es gleich nochmal.",
  server: "Die Angebote ließen sich gerade nicht laden. Versuch es später nochmal.",
};

/** Fehlerzustand (Plan 0008, E5): ein deutscher Satz je Fehlerart statt „Failed to fetch“. */
export function loadErrorText(reason: LoadFailure): string {
  return LOAD_ERRORS[reason];
}

export const FORMAT_LABELS: Record<Format, string> = { kurs: "Kurs", regelmaessig: "Regelmäßig", einmalig: "Einmalig" };
/** Tageszeit im Filter-Sheet (Plan 0057, E7); die Grenzen stehen in `daytimeOf` (date-range.ts) */
export const DAYTIME_LABELS: Record<Daytime, string> = {
  vormittags: "Vormittags",
  mittags: "Mittags",
  nachmittags: "Nachmittags",
};
export const DAYTIME_HINT = "Beginn vor 12 Uhr, 12–15 Uhr, ab 15 Uhr";

/** Push-Zustand nach einem Glocken-Tipp (`bellPush` in AppExtras.tsx); die Probleme wie `PushProblem` in src/data/push.ts */
export type BellPush = "an" | "eingeschaltet" | "aus" | "nein" | "verweigert" | "abo" | "netz" | "server";

/**
 * Name eines Anbieter-Abos in der Verwaltung (Plan 0054, E7): aus den geladenen Angeboten, ohne `anbieter.json`. Vor
 * dem Laden neutral, nie „ohne aktuelle Angebote“ (Review 2, Nr. 3).
 */
export function providerAboName(name: string | undefined, ready: boolean): string {
  if (!ready) return "Anbieter-Abo";
  return name ?? "Anbieter ohne aktuelle Angebote";
}

export interface AboToast {
  text: string;
  ms?: number;
  tone?: "hint";
}

/**
 * Rückmeldung nach einem Glocken-Tipp (Plan 0054, E5; seit Nachtrag A nur für Anbieter). `push` ist das Ergebnis von
 * `bellPush`, `undefined`, wenn der Chunk nicht lud. `iosTab`: iPhone im Browser-Tab; dort gibt es kein Push, und die
 * installierte App hat einen eigenen Speicher, das Abo zieht nicht mit.
 */
export function aboToast(
  subscribed: boolean,
  push: BellPush | undefined,
  { iosTab = false, visit = false }: { iosTab?: boolean; visit?: boolean } = {},
): AboToast {
  if (!subscribed) return { text: "Abo beendet" };
  const what = "Anbieter abonniert";
  const long = 6000;
  if (visit)
    return { text: `${what}. In die wöchentliche Push-Nachricht kommt nur Neues aus eurer eigenen Stadt.`, ms: long };
  if (push === "verweigert") {
    return {
      text: `${what}. Push-Nachrichten sind in den Einstellungen des Geräts blockiert.`,
      ms: long,
      tone: "hint",
    };
  }
  if (push === "abo" || push === "netz" || push === "server") {
    return {
      text: `${what}. Push ließ sich nicht einschalten, später beim Schalter „Wöchentliche Push-Nachricht“ nochmal versuchen.`,
      ms: long,
      tone: "hint",
    };
  }
  if (push === "nein" && iosTab) {
    return {
      text: `${what}. Push-Nachrichten gibt es auf dem iPhone in der installierten App – dort bitte noch einmal abonnieren.`,
      ms: long,
      tone: "hint",
    };
  }
  if (push === "eingeschaltet") return { text: `${what} – die wöchentliche Push-Nachricht ist jetzt an`, ms: long };
  if (push === "an") return { text: `${what} – Neues kommt in die wöchentliche Push-Nachricht` };
  return { text: `${what} – steht jetzt oben im Tab „Anbieter“` };
}
