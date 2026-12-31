import { describe, expect, it } from "vitest";
import type { Origin, Reach } from "../domain/reach.ts";
import { type ExportSelection, SAVED_LIST_CHIPS } from "../domain/saved.ts";
import type { SiteOffer } from "../domain/site-data.ts";
import { addDays, fromBerlinLocal } from "../domain/time.ts";
// nur im Test: Konstanten der Rechnung gegen den Text (src/ui importiert transit.ts sonst nur per import())
import { ACCESS_METERS, TRANSFER_PENALTY_MINUTES, TRANSIT_RULE } from "../domain/transit.ts";
import type { TransitOther } from "../domain/transit-types.ts";
import {
  aboToast,
  ageCheckLabel,
  ageChipLabel,
  ageEmptyText,
  agendaHeading,
  ageOnlyNote,
  ageRangeLabel,
  ageWarnText,
  ageWindowLabel,
  availabilityLabel,
  bigMapStatusParts,
  clock,
  collectionToast,
  dayHeading,
  daysUntilLabel,
  driveMissingText,
  endsLabel,
  exportLabel,
  formatFact,
  inViewStatusParts,
  LIST_CHIP_LABELS,
  limitHint,
  limitReason,
  listedSince,
  listingHeading,
  listStatusParts,
  loadErrorText,
  NOTHING_FIXED,
  nearSortSub,
  originHint,
  originPhrase,
  plural,
  providerAboName,
  providerStatusParts,
  quickRangeLabel,
  rangeEmptyTexts,
  reachLimitLabel,
  reachLong,
  reachNote,
  reachTime,
  registrationNote,
  savedFilteredEmpty,
  savedFilterStatusParts,
  savedHiddenNote,
  savedMapStatusParts,
  savedStatusParts,
  selectionHeading,
  seriesToast,
  shortDate,
  stageToast,
  standDate,
  timeRange,
  transitSourceNote,
  unlistedNote,
  wayParts,
  weekTitle,
  whenLabels,
} from "./format.ts";
import type { ReachMode } from "./use-transit.ts";

// Eigene Testangebote statt der Zod-Fixtures: src/ui bleibt zod-frei (no-zod-in-client), auch im Test.
/** Modi mit Wegzeit (Plan 0096, E7, E8) */
const WEGZEIT = { kind: "wegzeit", travel: "oepnv" } as const;
const DRIVE_MISSING = { kind: "wegzeit", travel: "beides", driveMissing: true } as const;

const FIXTURE_NOW = new Date("2026-10-05T12:00:00+02:00");

/** Termine alle `step` Tage ab `firstDay`, Berliner Ortszeit */
function sessions(firstDay: string, count: number, step: number, from = "10:00", to = "11:00") {
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(firstDay, i * step);
    return { start: fromBerlinLocal(`${day}T${from}`), end: fromBerlinLocal(`${day}T${to}`) };
  });
}

function offer(fields: Pick<SiteOffer, "format" | "sessions"> & Partial<SiteOffer>): SiteOffer {
  return {
    id: "abcd1234",
    providerId: "anbieter",
    venueId: "ort",
    title: "Titel",
    summary: "Zusammenfassung",
    category: "musik",
    topics: ["musik"],
    registration: "mit-anmeldung",
    cost: "kostenlos",
    availability: { status: "unbekannt", checkedAt: "2026-10-03T10:00:00+02:00" },
    url: "https://example.org/",
    sourceUrl: "https://example.org/",
    providerName: "Anbieter",
    venue: { name: "Ort", address: "Beispielweg 1", geo: { lat: 49.45, lon: 11.08 } },
    ...fields,
  };
}

const OFFERS = {
  kurs: offer({ format: "kurs", sessions: sessions("2026-10-13", 8, 7, "09:30", "11:00") }),
  kursOffen: offer({ format: "kurs", endKnown: false, sessions: sessions("2026-10-13", 3, 7, "09:30", "11:00") }),
  // vierter Termin in den Herbstferien, zu denen die Website schweigt (Plan 0072)
  kursFerien: offer({
    format: "kurs",
    sessions: sessions("2026-10-13", 8, 7, "09:30", "11:00").map((s, i) =>
      i === 3 ? { ...s, maybeOff: "Herbstferien" } : s,
    ),
  }),
  woechentlich: offer({ format: "regelmaessig", sessions: sessions("2026-10-07", 5, 7) }),
  vierzehntaegig: offer({ format: "regelmaessig", sessions: sessions("2026-10-09", 4, 14) }),
  einmalig: offer({ format: "einmalig", sessions: sessions("2026-12-06", 1, 0) }),
  wenige: offer({
    format: "einmalig",
    sessions: sessions("2026-10-17", 1, 0),
    availability: { status: "wenige", checkedAt: "2026-10-03T10:00:00+02:00" },
  }),
  ohneAnmeldung: offer({
    format: "einmalig",
    sessions: sessions("2026-10-17", 1, 0),
    availability: { status: "ohne-anmeldung", checkedAt: "2026-10-03T10:00:00+02:00" },
  }),
};

describe("Texte in fremder Zeitzone (Test läuft in America/Los_Angeles)", () => {
  it("nennt Berliner Uhrzeiten, auch über die Zeitumstellung", () => {
    expect(clock("2026-10-20T09:30:00+02:00")).toBe("9:30");
    expect(clock("2026-10-27T09:30:00+01:00")).toBe("9:30");
    expect(timeRange({ start: "2026-10-07T10:00:00+02:00", end: "2026-10-07T11:30:00+02:00" })).toBe("10:00–11:30");
  });

  it("benennt Tagesgruppen relativ zu heute", () => {
    expect(dayHeading("2026-10-05", "2026-10-05")).toEqual({ title: "Heute", sub: "Montag, 5. Oktober" });
    expect(dayHeading("2026-10-06", "2026-10-05")).toEqual({ title: "Morgen", sub: "Dienstag, 6. Oktober" });
    expect(dayHeading("2026-10-07", "2026-10-05")).toEqual({ title: "Mittwoch", sub: "7. Oktober" });
    expect(agendaHeading("2026-10-05", "2026-10-05")).toBe("Heute, 5. Oktober");
    expect(agendaHeading("2026-10-07", "2026-10-05")).toBe("Mittwoch, 7. Oktober");
  });

  it("benennt die Gruppen von „Neu eingestellt“ (Plan 0043, E4) und Termine wie dayHeading", () => {
    const today = "2026-10-24";
    expect(listingHeading({ kind: "termin", day: "2026-10-24" }, today)).toEqual(dayHeading("2026-10-24", today));
    expect(listingHeading({ kind: "diese-woche", from: "2026-10-18", to: today }, today)).toEqual({
      title: "Neu diese Woche",
      sub: "seit So, 18. Okt.",
    });
    expect(listingHeading({ kind: "vorige-woche", from: "2026-10-11", to: "2026-10-17" }, today)).toEqual({
      title: "Neu vorige Woche",
      sub: "So, 11. – Sa, 17. Okt.",
    });
    // über die Monatsgrenze
    expect(listingHeading({ kind: "vorige-woche", from: "2026-10-27", to: "2026-11-02" }, today).sub).toBe(
      "Di, 27. Okt. – Mo, 2. Nov.",
    );
    expect(listingHeading({ kind: "frueher" }, today)).toEqual({ title: "Früher eingestellt" });
    expect(listingHeading({ kind: "ohne-ort" }, today)).toEqual({
      title: "Ohne genauen Ort",
      sub: "nicht auf der Karte",
    });
    // Nächstgelegen (Plan 0043, E7)
    const gostenhof = { source: "stadtteil", label: "Gostenhof", point: { lat: 49.45, lon: 11.06 } } as const;
    expect(listingHeading({ kind: "wegzeit", band: { unit: "min", upTo: 20 } }, today, gostenhof)).toEqual({
      title: "Bis 20 Minuten",
      sub: "mit Bus & Bahn ab Gostenhof",
    });
    expect(listingHeading({ kind: "wegzeit", band: { unit: "min" } }, today, gostenhof).title).toBe("Über 2 Stunden");
    expect(listingHeading({ kind: "wegzeit", band: { unit: "m", upTo: 3000 } }, today, gostenhof)).toEqual({
      title: "Bis 3 km",
      sub: "Luftlinie ab Gostenhof",
    });
    expect(listingHeading({ kind: "wegzeit", band: { unit: "m" } }, today, gostenhof).title).toBe("Über 10 km");
    expect(listingHeading({ kind: "ohne-wegzeit" }, today)).toEqual({ title: "Ohne Wegzeit" });
    expect(listingHeading({ kind: "flach" }, today)).toEqual({ title: "Zuletzt gemerkt" });
    expect(nearSortSub(undefined, undefined)).toBe("Startpunkt wählen");
    expect(nearSortSub(WEGZEIT, gostenhof)).toBe("Wegzeit ab Gostenhof");
    // je Verkehrsmittel (Plan 0096, E15)
    expect(nearSortSub({ kind: "wegzeit", travel: "auto" }, gostenhof)).toBe("Autozeit ab Gostenhof");
    expect(nearSortSub({ kind: "wegzeit", travel: "beides" }, gostenhof)).toBe("Kürzere Wegzeit ab Gostenhof");
    expect(nearSortSub(DRIVE_MISSING, gostenhof)).toBe("Wegzeit ab Gostenhof");
    const min = (travel: "auto" | "beides") =>
      listingHeading({ kind: "wegzeit", band: { unit: "min", travel, upTo: 20 } }, today, gostenhof).sub;
    expect(min("auto")).toBe("mit dem Auto ab Gostenhof");
    expect(min("beides")).toBe("mit Bus & Bahn oder Auto ab Gostenhof");
    expect(nearSortSub({ kind: "laedt" }, gostenhof)).toBe("Wegzeit ab Gostenhof");
    expect(nearSortSub({ kind: "luftlinie", reason: "ausserhalb" }, gostenhof)).toBe("Luftlinie ab Gostenhof");
    expect(listedSince("2026-10-22T05:00:00+02:00")).toBe("Im Zwergenplan seit 22. Oktober");
    // Berliner Tag: 23:30 UTC am 21.10. ist schon der 22.
    expect(listedSince("2026-10-21T23:30:00Z")).toBe("Im Zwergenplan seit 22. Oktober");
  });

  it("benennt die Schnellfilter der Liste und die Kachel-Zusätze (Plan 0058, E1, E4)", () => {
    expect(SAVED_LIST_CHIPS.map((chip) => LIST_CHIP_LABELS[chip])).toEqual([
      "Demnächst",
      "Anmelden",
      "Spontan",
      "Endet bald",
      "Kurse",
      "Einmalig",
    ]);
    expect(daysUntilLabel("2026-10-05", "2026-10-05")).toBe("heute");
    expect(daysUntilLabel("2026-10-06", "2026-10-05")).toBe("morgen");
    expect(daysUntilLabel("2026-10-07", "2026-10-05")).toBe("in 2 Tagen");
    // über das Monatsende und die Zeitumstellung (25.10.)
    expect(daysUntilLabel("2026-11-02", "2026-10-19")).toBe("in 14 Tagen");
    // Ende des letzten Termins nach Berlin: 0:30 Uhr ist in Los Angeles noch der Vortag
    const night = offer({ format: "kurs", sessions: sessions("2026-12-01", 1, 0, "00:30", "01:30") });
    expect(endsLabel(night)).toBe("Endet Di 1.12.");
    // die Quelle nennt nur die Anzahl, und in den Ferien kann einer ausfallen (Plan 0072, E3)
    expect(endsLabel({ ...night, endMayShift: true })).toBe("Endet frühestens Di 1.12.");
  });

  it("schreibt Kurzdaten, Wochen und den Datenstand", () => {
    expect(shortDate("2026-10-06")).toBe("Di 6.10.");
    expect(weekTitle(["2026-10-05", "2026-10-11"])).toBe("5.–11. Okt.");
    expect(weekTitle(["2026-06-01", "2026-06-07"])).toBe("1.–7. Juni");
    expect(weekTitle(["2026-10-26", "2026-11-01"])).toBe("26. Okt. – 1. Nov.");
    // Juni und Juli bleiben ganz (Plan 0026, E3, Review m8)
    expect(weekTitle(["2026-06-29", "2026-07-05"])).toBe("29. Juni – 5. Juli");
    expect(standDate("2026-10-03T23:30:00Z")).toBe("4.10.2026");
  });
});

describe("Fakten", () => {
  it("beschreibt Format und Rhythmus", () => {
    const fact = (o: SiteOffer) => {
      const [first] = o.sessions;
      if (!first) throw new Error(`${o.title} ohne Termin`);
      return formatFact(o, first, FIXTURE_NOW);
    };
    expect(fact(OFFERS.woechentlich)).toBe("Jeden Mittwoch");
    expect(fact(OFFERS.vierzehntaegig)).toBe("Freitags");
    expect(fact(OFFERS.einmalig)).toBe("Einmalig");
  });

  it("zählt Kurstermine am gezeigten Termin, nicht an „jetzt“", () => {
    const [first, , third] = OFFERS.kurs.sessions;
    if (!first || !third) throw new Error("der Kurs braucht drei Termine");
    // Entdecken: am Starttermin die Gesamtzahl; ein späterer Termin (laufender Kurs ohne Anmeldung) seine Stelle
    expect(formatFact(OFFERS.kurs, first, FIXTURE_NOW)).toBe("Kurs · 8 Termine");
    expect(formatFact(OFFERS.kurs, third, FIXTURE_NOW)).toBe("Kurs · Termin 3 von 8");
    // Merkliste: jeder Termin mit seiner Stelle, auch der erste
    expect(formatFact(OFFERS.kurs, first, FIXTURE_NOW, true)).toBe("Kurs · Termin 1 von 8");
    expect(formatFact(OFFERS.kurs, third, new Date("2026-12-24T12:00:00+01:00"), true)).toBe("Kurs · Termin 3 von 8");
  });

  it("nennt bei einem Kurs ohne bekanntes Ende keine Zahl, auch nicht in der Merkliste (Plan 0070, E5)", () => {
    const [first, , third] = OFFERS.kursOffen.sessions;
    if (!first || !third) throw new Error("der Kurs braucht drei Termine");
    for (const session of [first, third])
      for (const numbered of [false, true])
        expect(formatFact(OFFERS.kursOffen, session, FIXTURE_NOW, numbered)).toBe("Kurs · mehrere Termine");
  });

  it("nennt bei Terminen in Ferien, zu denen die Website schweigt, die Höchstzahl und keine Nummer (Plan 0072, E6)", () => {
    const [first, , third] = OFFERS.kursFerien.sessions;
    if (!first || !third) throw new Error("der Kurs braucht drei Termine");
    const counted = { ...OFFERS.kursFerien, endMayShift: true as const };
    for (const session of [first, third])
      for (const numbered of [false, true]) {
        expect(formatFact(OFFERS.kursFerien, session, FIXTURE_NOW, numbered)).toBe("Kurs · bis zu 8 Termine");
        // die Quelle nennt die Anzahl selbst
        expect(formatFact(counted, session, FIXTURE_NOW, numbered)).toBe("Kurs · 8 Termine");
      }
  });

  it("zeigt nur aussagekräftige Verfügbarkeit", () => {
    expect(availabilityLabel(OFFERS.wenige)).toBe("Wenige Plätze");
    expect(availabilityLabel(OFFERS.ohneAnmeldung)).toBeUndefined();
    expect(availabilityLabel(OFFERS.kurs)).toBeUndefined();
  });

  it("formuliert Alter und Mengen", () => {
    expect(ageRangeLabel(undefined)).toBe("0–36 Monate");
    expect(ageRangeLabel({ minMonths: 6, maxMonths: 24 })).toBe("6–24 Monate");
    expect(ageChipLabel(undefined)).toBe("Alter?");
    expect(ageChipLabel(11)).toBe("11 Mon.");
    expect(ageChipLabel(26)).toBe("2 J.");
    expect(plural(1, "Angebot", "Angebote")).toBe("1 Angebot");
    expect(plural(3, "Angebot", "Angebote")).toBe("3 Angebote");
  });
});

describe("Detail: Wann und Anmeldung", () => {
  it("nennt beim einmaligen Termin Datum und Uhrzeit", () => {
    expect(whenLabels(OFFERS.einmalig, FIXTURE_NOW)).toEqual({ main: "Sonntag, 6. Dezember", sub: "10:00–11:00 Uhr" });
  });

  it("fasst einen Kurs zusammen, Uhrzeit nur, wenn sie immer gleich ist", () => {
    expect(whenLabels(OFFERS.kurs, FIXTURE_NOW)).toEqual({
      main: "Kurs mit 8 Terminen",
      sub: "Di 13.10. bis Di 1.12., jeweils 9:30–11:00",
    });
    const wechselnd = offer({
      format: "kurs",
      sessions: [...sessions("2026-10-13", 2, 7, "09:30", "11:00"), ...sessions("2026-10-27", 2, 7, "10:00", "11:30")],
    });
    expect(whenLabels(wechselnd, FIXTURE_NOW)).toEqual({ main: "Kurs mit 4 Terminen", sub: "Di 13.10. bis Di 3.11." });
  });

  it("nennt ohne bekanntes Ende nur den Beginn, auch nach dem letzten belegten Termin (Plan 0070, E5)", () => {
    const when = { main: "Kurs · mehrere Termine", sub: "ab Di 13.10., jeweils 9:30–11:00" };
    expect(whenLabels(OFFERS.kursOffen, FIXTURE_NOW)).toEqual(when);
    expect(whenLabels(OFFERS.kursOffen, new Date("2026-12-24T12:00:00+01:00"))).toEqual(when);
    expect(unlistedNote("2026-10-20T22:30:00Z")).toBe(
      "Seit 21.10. finden wir diesen Kurs nicht mehr auf der Website des Anbieters.",
    );
  });

  it("rechnet bei Terminen in Ferien, zu denen die Website schweigt, weder Fortschritt noch Ende (Plan 0072, E6)", () => {
    const running = new Date("2026-10-20T12:00:00+02:00");
    const sub = "Di 13.10. bis Di 1.12., jeweils 9:30–11:00";
    expect(whenLabels(OFFERS.kursFerien, FIXTURE_NOW)).toEqual({ main: "Kurs mit bis zu 8 Terminen", sub });
    expect(whenLabels(OFFERS.kursFerien, running).main).toBe("Kurs mit bis zu 8 Terminen");
    // Die Quelle nennt nur die Anzahl: Fällt einer aus, endet der Kurs später
    const counted = { ...OFFERS.kursFerien, endMayShift: true as const };
    expect(whenLabels(counted, running)).toEqual({
      main: "Kurs mit 8 Terminen",
      sub: "Di 13.10. bis frühestens Di 1.12., jeweils 9:30–11:00",
    });
    const over = new Date("2026-12-24T12:00:00+01:00");
    expect(whenLabels(OFFERS.kursFerien, over).main).toBe("Kurs mit bis zu 8 Terminen – vorbei");
    expect(whenLabels(counted, over).main).toBe("Kurs mit 8 Terminen – vielleicht vorbei");
  });

  it("zeigt beim laufenden Kurs den Fortschritt wie die Kachel, beim beendeten „vorbei“ (H8)", () => {
    const sub = "Di 13.10. bis Di 1.12., jeweils 9:30–11:00";
    // 20.10. 12:00: zwei von acht Terminen sind beendet
    expect(whenLabels(OFFERS.kurs, new Date("2026-10-20T12:00:00+02:00"))).toEqual({
      main: "Kurs · noch 6 von 8 Terminen",
      sub,
    });
    // erster Termin läuft gerade: noch nicht begonnen im Sinne der Zählung
    expect(whenLabels(OFFERS.kurs, new Date("2026-10-13T10:00:00+02:00")).main).toBe("Kurs mit 8 Terminen");
    expect(whenLabels(OFFERS.kurs, new Date("2026-12-24T12:00:00+01:00"))).toEqual({
      main: "Kurs mit 8 Terminen – vorbei",
      sub,
    });
  });

  it("beschreibt regelmäßige Termine nach Rhythmus und zählt nur kommende", () => {
    expect(whenLabels(OFFERS.woechentlich, FIXTURE_NOW)).toEqual({
      main: "Jeden Mittwoch, 10:00–11:00",
      sub: "5 kommende Termine",
    });
    expect(whenLabels(OFFERS.vierzehntaegig, FIXTURE_NOW)).toEqual({
      main: "Freitags, 10:00–11:00",
      sub: "4 kommende Termine",
    });
    expect(whenLabels(OFFERS.vierzehntaegig, new Date("2026-10-24T12:00:00+02:00"))).toEqual({
      main: "Freitags, 10:00–11:00",
      sub: "2 kommende Termine",
    });
    const offen = offer({ ...OFFERS.woechentlich, registration: "ohne-anmeldung" });
    expect(whenLabels(offen, FIXTURE_NOW).sub).toBe("Einzeln besuchbar");
  });

  it("nennt auch dabei die Höchstzahl, solange ein kommender Termin ausfallen kann (Plan 0072, E6)", () => {
    const holidays = OFFERS.woechentlich.sessions.map((s, i) => (i === 1 ? { ...s, maybeOff: "Herbstferien" } : s));
    const treff = { ...OFFERS.woechentlich, sessions: holidays };
    expect(whenLabels(treff, FIXTURE_NOW).sub).toBe("bis zu 5 kommende Termine");
    expect(whenLabels(treff, new Date("2026-10-14T12:00:00+02:00")).sub).toBe("3 kommende Termine");
    // ebenso, wenn mit Geburtsdatum nur ein Teil passt
    const ab24 = { ...treff, age: { minMonths: 24, maxMonths: 36 } };
    expect(whenLabels(ab24, FIXTURE_NOW, "2024-10-20").sub).toBe("bis zu 3 passende von 5 Terminen");
  });

  it("zählt mit Geburtsdatum die passenden von den kommenden Terminen (Browser-Review 0028)", () => {
    const ab24 = offer({ ...OFFERS.woechentlich, age: { minMonths: 24, maxMonths: 36 } }); // 7.10.–4.11.
    expect(whenLabels(ab24, FIXTURE_NOW, "2024-10-20").sub).toBe("3 passende von 5 Terminen");
    expect(whenLabels(ab24, FIXTURE_NOW, "2024-11-04").sub).toBe("1 passender von 5 Terminen");
    // alle oder keiner passt: wie ohne Geburtsdatum
    expect(whenLabels(ab24, FIXTURE_NOW, "2024-01-01").sub).toBe("5 kommende Termine");
    expect(whenLabels(ab24, FIXTURE_NOW, "2025-06-01").sub).toBe("5 kommende Termine");
    expect(whenLabels(ab24, FIXTURE_NOW, undefined).sub).toBe("5 kommende Termine");
    // Kurse bleiben unverändert (ADR 0007)
    expect(whenLabels(OFFERS.kurs, FIXTURE_NOW, "2024-10-20").main).toBe("Kurs mit 8 Terminen");
  });

  it("nennt die Uhrzeit, wenn alle kommenden Termine dieselbe haben (B1)", () => {
    const gemischt = offer({
      format: "regelmaessig",
      sessions: [...sessions("2026-10-12", 1, 0, "10:30", "11:00"), ...sessions("2026-10-14", 2, 7, "10:30", "11:00")],
    });
    expect(whenLabels(gemischt, FIXTURE_NOW).main).toBe("Regelmäßig, 10:30–11:00");
    const einer = offer({ format: "regelmaessig", sessions: sessions("2026-10-16", 1, 0, "15:00", "16:30") });
    expect(whenLabels(einer, FIXTURE_NOW).main).toBe("Regelmäßig, 15:00–16:30");
  });

  it("lässt die Uhrzeit weg, wenn sie wechselt", () => {
    const wechselnd = offer({
      format: "regelmaessig",
      sessions: [...sessions("2026-10-09", 1, 0, "10:30", "11:00"), ...sessions("2026-10-23", 1, 0, "15:00", "16:00")],
    });
    expect(whenLabels(wechselnd, FIXTURE_NOW).main).toBe("Freitags");
    const gemischt = offer({
      format: "regelmaessig",
      sessions: [...sessions("2026-10-12", 1, 0, "10:30", "11:00"), ...sessions("2026-10-14", 1, 0, "15:00", "16:00")],
    });
    expect(whenLabels(gemischt, FIXTURE_NOW).main).toBe("Regelmäßig");
  });

  it("nennt ohne kommenden Termin keine Uhrzeit, obwohl uniformTimes([]) wahr ist", () => {
    expect(whenLabels(OFFERS.woechentlich, new Date("2027-01-01T00:00:00+01:00"))).toEqual({
      main: "Regelmäßig",
      sub: "0 kommende Termine",
    });
  });

  it("zählt nur kommende Termine für die Uhrzeit: ein vergangener Ausreißer stört nicht", () => {
    const verschoben = offer({
      format: "regelmaessig",
      sessions: [...sessions("2026-10-02", 1, 0, "15:00", "16:00"), ...sessions("2026-10-09", 3, 7, "10:30", "11:00")],
    });
    expect(whenLabels(verschoben, FIXTURE_NOW).main).toBe("Jeden Freitag, 10:30–11:00");
  });

  it("nennt das Anmeldefenster als Berliner Tage, sonst einen Hinweis", () => {
    const fenster = (registrationWindow?: NonNullable<SiteOffer["registrationWindow"]>, now = FIXTURE_NOW) =>
      registrationNote(offer({ ...OFFERS.kurs, ...(registrationWindow ? { registrationWindow } : {}) }), now);
    // bald
    expect(fenster({ opens: "2026-10-10T00:30:00+02:00", deadline: "2026-10-20T23:30:00+02:00" })).toBe(
      "Anmeldung ab 10.10., bis 20.10.",
    );
    expect(fenster({ opens: "2026-10-10T00:30:00+02:00" })).toBe("Anmeldung ab 10.10.");
    // offen mit bzw. ohne Anmeldeschluss
    expect(fenster({ deadline: "2026-10-20T23:30:00+02:00" })).toBe("Anmeldung bis 20.10.");
    expect(
      fenster(
        { opens: "2026-10-10T00:30:00+02:00", deadline: "2026-10-20T23:30:00+02:00" },
        new Date("2026-10-12T12:00:00+02:00"),
      ),
    ).toBe("Anmeldung bis 20.10.");
    expect(fenster({ opens: "2026-10-01T08:00:00+02:00" })).toBe("Anmeldung ab 1.10.");
    // ohne Fenster
    expect(fenster()).toBe("Beim Anbieter");
    expect(registrationNote(OFFERS.ohneAnmeldung, FIXTURE_NOW)).toBe("Beim Anbieter");
    expect(registrationNote(offer({ ...OFFERS.einmalig, registration: "ohne-anmeldung" }), FIXTURE_NOW)).toBe(
      "Einfach vorbeikommen",
    );
  });

  it("sagt nach Ablauf der Frist, dass sie vorbei ist (B4)", () => {
    const pekip = offer({ ...OFFERS.kurs, registrationWindow: { deadline: "2026-10-09T23:59:00+02:00" } });
    expect(registrationNote(pekip, new Date("2026-10-09T23:59:00+02:00"))).toBe("Anmeldung bis 9.10.");
    expect(registrationNote(pekip, new Date("2026-10-10T12:00:00+02:00"))).toBe("Anmeldeschluss war am 9.10.");
    const mitStart = offer({
      ...OFFERS.kurs,
      registrationWindow: { opens: "2026-09-01T08:00:00+02:00", deadline: "2026-10-09T23:59:00+02:00" },
    });
    expect(registrationNote(mitStart, new Date("2026-10-10T12:00:00+02:00"))).toBe("Anmeldeschluss war am 9.10.");
  });
});

describe("Entfernung und Wegzeit (Plan 0004, E6; Plan 0009, E1/E8/E11)", () => {
  const luftlinie = (meters: number): Reach => ({ kind: "luftlinie", meters });
  const oepnv = (minutes: number, byFoot = false): Reach => ({ kind: "oepnv", minutes, byFoot });
  const gostenhof: Origin = {
    source: "stadtteil",
    point: { lat: 49.448, lon: 11.058 },
    label: "Gostenhof",
    districtId: "gostenhof",
  };
  const standort: Origin = { source: "standort", point: { lat: 49.452, lon: 11.077 }, label: "Mein Standort" };
  const karte: Origin = { source: "karte", point: { lat: 49.452, lon: 11.077 }, label: "Kartenmitte" };

  /** Kurze Form als Text; Symbole in Klammern (`ReachShort`) */
  const short = (reach: Reach) => {
    const { by, text } = reachTime(reach);
    return by ? `[${by}] ${text}` : text;
  };
  const auto = (minutes: number, byFoot = false): Reach & { kind: "auto" } => ({ kind: "auto", minutes, byFoot });
  const both = (a: Reach, b: Reach & { kind: "auto" }): Reach => {
    if (a.kind !== "oepnv") throw new Error("nur Bus & Bahn");
    return { kind: "beides", minutes: Math.min(a.minutes, b.minutes), oepnv: a, auto: b };
  };

  it("kurz für die Kachel: Auto (Plan 0096, E11)", () => {
    expect(short(auto(23))).toBe("[car] 25 Min.");
    expect(short(auto(5, true))).toBe("5 Min. zu Fuß");
    expect(short(auto(Number.POSITIVE_INFINITY))).toBe("[car] über 2 Std.");
  });

  it("kurz für die Kachel: Bei „Beides“ steht nur die schnellere Zeit, mit Symbol", () => {
    expect(short(both(oepnv(41), auto(23)))).toBe("[car] 25 Min.");
    expect(short(both(oepnv(21), auto(33)))).toBe("[tram] 20 Min.");
    expect(short(both(oepnv(130), auto(46)))).toBe("[car] 45 Min.");
    expect(short(both(oepnv(130), auto(140)))).toBe("[tram] über 2 Std.");
    // gerundet gleich: Es zählen die ungerundeten Minuten
    expect(short(both(oepnv(21), auto(19)))).toBe("[car] 20 Min.");
    // zu Fuß ohne Symbol
    expect(short(both(oepnv(5, true), auto(5, true)))).toBe("5 Min. zu Fuß");
    expect(short(both(oepnv(9, true), auto(16)))).toBe("10 Min. zu Fuß");
    expect(short(both(oepnv(16, true), auto(9)))).toBe("[car] 10 Min.");
    // Wer gleich schnell läuft, braucht keine Tram
    expect(short(both(oepnv(3.6), auto(3.9, true)))).toBe("5 Min. zu Fuß");
    expect(short(both(oepnv(9), auto(14, true)))).toBe("[tram] 10 Min.");
  });

  it("kurz für die Kachel: Luftlinie gerundet mit deutschem Komma", () => {
    expect(short(luftlinie(0))).toBe("100 m");
    expect(short(luftlinie(226))).toBe("200 m");
    expect(short(luftlinie(400))).toBe("400 m");
    expect(short(luftlinie(1427))).toBe("1,4 km");
    expect(short(luftlinie(2000))).toBe("2 km");
    expect(short(luftlinie(9960))).toBe("10 km");
    expect(short(luftlinie(12_400))).toBe("12 km");
  });

  it("kurz für die Kachel: Wegzeit gerundet, über 2 Std.", () => {
    expect(short(oepnv(23))).toBe("25 Min.");
    expect(short(oepnv(13.6))).toBe("15 Min.");
    expect(short(oepnv(0, true))).toBe("5 Min.");
    expect(short(oepnv(64))).toBe("60 Min.");
    expect(short(oepnv(121))).toBe("über 2 Std.");
    expect(short(oepnv(Number.POSITIVE_INFINITY))).toBe("über 2 Std.");
  });

  it("nennt den Startpunkt", () => {
    expect(originPhrase(gostenhof)).toBe("ab Gostenhof");
    expect(originPhrase(standort)).toBe("ab deinem Standort");
    expect(originPhrase(karte)).toBe("ab der Kartenmitte");
  });

  /** Teile von `reachLong` als sichtbarer Text, mit Pfeil wie `ReachLong` (Plan 0012, E10) */
  const long = (reach: Reach, origin: Origin) => {
    const { before, lines, after } = reachLong(reach, origin);
    return `${before}${(lines ?? []).join("\u00a0→ ")}${after}`;
  };
  const NB = "\u00a0";
  const withLines = (minutes: number, lines: [string] | [string, string]): Reach => ({
    kind: "oepnv",
    minutes,
    byFoot: false,
    lines,
  });

  it("lang fürs Detail: sagt, was gemeint ist (E1)", () => {
    expect(long(oepnv(23), gostenhof)).toBe("ca. 25 Min. mit Bus & Bahn ab Gostenhof");
    expect(long(oepnv(9.6, true), standort)).toBe("ca. 10 Min. zu Fuß ab deinem Standort");
    expect(long(oepnv(31), karte)).toBe("ca. 30 Min. mit Bus & Bahn ab der Kartenmitte");
    expect(long(luftlinie(1427), gostenhof)).toBe("ca. 1,4 km Luftlinie ab Gostenhof");
    expect(long(luftlinie(226), standort)).toBe("ca. 200 m Luftlinie ab deinem Standort");
    expect(long(luftlinie(1427), karte)).toBe("ca. 1,4 km Luftlinie ab der Kartenmitte");
    expect(reachLong(oepnv(23), gostenhof).lines).toBeUndefined();
  });

  it("nennt eine oder zwei Linien als eigene Teile (Plan 0012, E10, F1)", () => {
    expect(reachLong(withLines(23, [`Bus${NB}37`, "U1"]), gostenhof)).toEqual({
      before: "ca. 25 Min. mit ",
      lines: [`Bus${NB}37`, "U1"],
      after: " ab Gostenhof",
    });
    expect(long(withLines(13.6, [`Tram${NB}1`]), karte)).toBe(`ca. 15 Min. mit Tram${NB}1 ab der Kartenmitte`);
    expect(long(withLines(23, [`Bus${NB}37`, "U1"]), gostenhof)).toBe(
      `ca. 25 Min. mit Bus${NB}37${NB}→ U1 ab Gostenhof`,
    );
  });

  it("Auto und Beides (Plan 0096, E12)", () => {
    expect(long(auto(19), gostenhof)).toBe("ca. 20 Min. mit dem Auto ab Gostenhof");
    expect(long(auto(130), gostenhof)).toBe("über 2 Std. mit dem Auto ab Gostenhof");
    expect(long(auto(9.6, true), standort)).toBe("ca. 10 Min. zu Fuß ab deinem Standort");
    expect(long(both(withLines(21, ["U1"]), auto(19)), gostenhof)).toBe(
      "ab Gostenhof ca. 20 Min. mit U1, ca.\u00a020\u00a0Min. mit dem Auto",
    );
    expect(long(both(oepnv(41), auto(19)), gostenhof)).toBe(
      "ab Gostenhof ca. 40 Min. mit Bus & Bahn, ca.\u00a020\u00a0Min. mit dem Auto",
    );
    expect(long(both(oepnv(130), auto(46)), gostenhof)).toBe(
      "ab Gostenhof über 2 Std. mit Bus & Bahn, ca.\u00a045\u00a0Min. mit dem Auto",
    );
    expect(long(both(oepnv(16, true), auto(9)), gostenhof)).toBe(
      "ab Gostenhof ca. 15 Min. zu Fuß, ca.\u00a010\u00a0Min. mit dem Auto",
    );
    expect(long(both(oepnv(5, true), auto(5, true)), gostenhof)).toBe("ca. 5 Min. zu Fuß ab Gostenhof");
  });

  it("zu Fuß ignoriert Linien", () => {
    const foot: Reach = { kind: "oepnv", minutes: 9.6, byFoot: true, lines: [`Tram${NB}1`] };
    expect(reachLong(foot, standort)).toEqual({ before: "ca. 10 Min. zu Fuß ab deinem Standort", after: "" });
  });

  it("über 2 Std. oder ohne Weg: neutral mit „höchstens 1 Umstieg“, ohne Linien", () => {
    expect(long(oepnv(130), gostenhof)).toBe("über 2 Std. ab Gostenhof (mit höchstens 1 Umstieg)");
    expect(long(oepnv(Number.POSITIVE_INFINITY), gostenhof)).toBe("über 2 Std. ab Gostenhof (mit höchstens 1 Umstieg)");
    expect(reachLong(withLines(130, ["U1"]), gostenhof).lines).toBeUndefined();
  });

  describe("Karte „Wege ab …“ (Plan 0019, E6)", () => {
    const base: { kind: "oepnv"; byFoot: false } = { kind: "oepnv", byFoot: false };

    it("ohne andere Wege keine Karte", () => {
      expect(wayParts(withLines(23, ["U1"]), gostenhof)).toBeUndefined();
      expect(wayParts(luftlinie(800), gostenhof)).toBeUndefined();
    });

    it("Bus & Bahn ohne Linien oder Halt: keine Karte, nie als „zu Fuß“ umgedeutet (Arch-Review 0019, m1)", () => {
      const foot = { byFoot: true, minutes: 40 } satisfies TransitOther;
      expect(wayParts({ ...base, minutes: 29.6, others: [foot] }, gostenhof)).toBeUndefined();
      expect(wayParts({ ...base, minutes: 29.6, lines: ["U1"], others: [foot] }, gostenhof)).toBeUndefined();
    });

    it("Hauptweg zuerst, mit Linien, Umstieg aus dem Bit und Fußweg zum Halt; zu Fuß als eigene Zeile", () => {
      const reach: Reach = {
        ...base,
        minutes: 29.6,
        lines: [`Tram${NB}1`, `Bus${NB}2`],
        toStop: 1.58,
        transfer: true,
        others: [{ byFoot: true, minutes: 40.9 }],
      };
      expect(wayParts(reach, gostenhof)).toEqual({
        title: "Wege ab Gostenhof",
        rows: [
          {
            minutes: "ca. 30 Min.",
            lines: [`Tram${NB}1`, `Bus${NB}2`],
            extra: ["1 Umstieg", "2 Min. zum Halt"],
            main: true,
          },
          { minutes: "ca. 40 Min.", extra: ["zu Fuß"], main: false },
        ],
        reason: undefined,
      });
    });

    it("„1 Umstieg“ auch bei nur einer Linie; „zum Halt“ gerundet, mindestens 1", () => {
      const reach: Reach = {
        ...base,
        minutes: 15.9,
        lines: [`Bus${NB}202E`],
        toStop: 5.89,
        others: [{ byFoot: false, minutes: 17.3, toStop: 0.4, lines: ["U1"], transfer: true }],
      };
      expect(wayParts(reach, standort)?.rows).toEqual([
        { minutes: "ca. 15 Min.", lines: [`Bus${NB}202E`], extra: ["6 Min. zum Halt"], main: true },
        { minutes: "ca. 15 Min.", lines: ["U1"], extra: ["1 Umstieg", "1 Min. zum Halt"], main: false },
      ]);
      expect(wayParts(reach, standort)?.title).toBe("Wege ab deinem Standort");
    });

    it("„Beides“: Wege mit Bus & Bahn und die eine Zeit mit dem Auto (Plan 0096, E13)", () => {
      const car = { minutes: "ca. 20 Min.", extra: ["inkl. 5 Min. Parken"], main: false };
      const others: TransitOther[] = [{ byFoot: true, minutes: 40.9 }];
      const u1 = { kind: "oepnv", byFoot: false, minutes: 21, lines: ["U1"], toStop: 5 } satisfies Reach;
      const row = { minutes: "ca. 20 Min.", lines: ["U1"], extra: ["5 Min. zum Halt"] };
      expect(wayParts(both({ ...u1, others }, auto(19)), gostenhof)).toEqual({
        title: "Wege ab Gostenhof",
        rows: [
          { ...row, main: true },
          { minutes: "ca. 40 Min.", extra: ["zu Fuß"], main: false },
        ],
        reason: undefined,
        car,
      });
      // ein Weg: keine Marke „Vorschlag“
      expect(wayParts(both(u1, auto(19)), gostenhof)).toMatchObject({ rows: [{ ...row, main: false }], car });
      // ohne Linien nur die Zeit
      const bare = (minutes: number) => wayParts(both(oepnv(minutes), auto(19)), gostenhof);
      expect(bare(41)).toMatchObject({ rows: [{ minutes: "ca. 40 Min.", extra: [], main: false }], car });
      expect(bare(130)).toMatchObject({ rows: [{ minutes: "über 2 Std.", extra: [], main: false }], car });
      expect(wayParts(both(oepnv(16, true), auto(9)), gostenhof)?.rows).toEqual([
        { minutes: "ca. 15 Min.", extra: ["zu Fuß"], main: false },
      ]);
      // zu Fuß schneller als mit dem Auto: wie bei Bus & Bahn
      expect(wayParts(both({ ...u1, others }, auto(9, true)), gostenhof)).toEqual(
        wayParts({ ...u1, others }, gostenhof),
      );
      expect(wayParts(both(oepnv(5, true), auto(5, true)), gostenhof)).toBeUndefined();
    });

    it("nur mit dem Auto gibt es einen Weg, also keine Karte", () => {
      expect(wayParts(auto(19), gostenhof)).toBeUndefined();
    });

    it("Hauptweg zu Fuß", () => {
      const reach: Reach = {
        ...base,
        byFoot: true,
        minutes: 7,
        others: [{ byFoot: false, minutes: 11.7, toStop: 1.7, lines: ["U1"] }],
      };
      expect(wayParts(reach, karte)?.rows).toEqual([
        { minutes: "ca. 5 Min.", extra: ["zu Fuß"], main: true },
        { minutes: "ca. 10 Min.", lines: ["U1"], extra: ["2 Min. zum Halt"], main: false },
      ]);
    });

    it("Grund nur, wenn ein anderer Weg in der Anzeige schneller ist", () => {
      const reach = (other: number): Reach => ({
        ...base,
        minutes: 31.9,
        lines: [`Tram${NB}4`],
        toStop: 6.9,
        others: [{ byFoot: false, minutes: other, toStop: 1.7, lines: ["U1"], transfer: true }],
      });
      expect(wayParts(reach(23.7), gostenhof)?.reason).toBe(
        "Vorschlag: direkt vor Umstieg, wenn der Umstieg nur wenig Zeit spart",
      );
      // 31,2 und 31,9 zeigen beide „ca. 30 Min.“
      expect(wayParts(reach(31.2), gostenhof)?.reason).toBeUndefined();
    });
  });

  it("Statuszeile: nur der Rückfall auf die Luftlinie, kurz mit Grund (Plan 0056, E2; ADR 0039)", () => {
    expect(reachNote(WEGZEIT)).toBeUndefined();
    expect(reachNote({ kind: "laedt" })).toBeUndefined();
    // „Beides“ ohne Autozeiten (Plan 0096, E8)
    expect(reachNote(DRIVE_MISSING)).toBe("Autozeit fehlt");
    expect(reachNote({ kind: "luftlinie", reason: "fehler" })).toBe("Luftlinie, Wegzeit fehlt");
    expect(reachNote({ kind: "luftlinie", reason: "ausserhalb" })).toBe("Luftlinie, außerhalb");
  });

  it("beschriftet die Wegzeit-Grenze", () => {
    expect(reachLimitLabel({ kind: "minuten", value: 20 })).toBe("bis 20 Min.");
    expect(reachLimitLabel({ kind: "minuten", value: 45 })).toBe("bis 45 Min.");
  });

  it("Begründung unter gesperrten Chips je Modus (M6)", () => {
    expect(limitReason(undefined)).toBe("Erst einen Startpunkt wählen.");
    expect(limitReason({ kind: "laedt" })).toBe("Wegzeiten werden geladen …");
    expect(limitReason({ kind: "luftlinie", reason: "fehler" })).toBe("Wegzeiten gerade nicht verfügbar.");
    expect(limitReason({ kind: "luftlinie", reason: "ausserhalb" })).toBe(
      "Wegzeiten gibt es nur für Startpunkte in Nürnberg und Fürth.",
    );
    expect(limitReason(WEGZEIT)).toBeUndefined();
    // „Beides“ ohne Autozeiten: Die Chips bleiben bedienbar, der Hinweis steht extra (Plan 0096, E8)
    expect(limitReason(DRIVE_MISSING)).toBeUndefined();
    expect(driveMissingText(DRIVE_MISSING)).toBe("Autozeiten gerade nicht verfügbar, es zählen nur Bus & Bahn.");
    expect(driveMissingText(WEGZEIT)).toBeUndefined();
  });

  it("Hinweis unter der Statuszeile, wenn wegzeit= nicht wirkt (E11)", () => {
    const at30 = { kind: "minuten", value: 30 } as const;
    expect(limitHint(at30, undefined)).toBe("„bis 30 Min.“ braucht einen Startpunkt.");
    expect(limitHint(at30, { kind: "luftlinie", reason: "fehler" })).toBe(
      "„bis 30 Min.“ wirkt gerade nicht: Wegzeiten nicht geladen.",
    );
    expect(limitHint(at30, { kind: "luftlinie", reason: "ausserhalb" })).toBe(
      "„bis 30 Min.“ wirkt nicht: Startpunkt außerhalb des Stadtgebiets.",
    );
    // lädt: Platzhalter-Block statt Hinweis; mit Wegzeit wirkt die Grenze
    expect(limitHint(at30, { kind: "laedt" })).toBeUndefined();
    expect(limitHint(at30, WEGZEIT)).toBeUndefined();
    expect(limitHint(at30, DRIVE_MISSING)).toBe(
      "„bis 30 Min.“ gilt gerade nur für Bus & Bahn: Autozeiten nicht geladen.",
    );
  });
});

describe("Quellenhinweis der Wegzeit (Plan 0009, E3: CC BY-SA 3.0 DE, 4a und 4c)", () => {
  const source = {
    attribution: "VGN – Verkehrsverbund Großraum Nürnberg GmbH",
    title: "VGN-Soll-Daten vom 24.06.2026",
    url: "https://www.vgn.de/web-entwickler/open-data/",
    license: "CC BY-SA 3.0 DE",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/de/",
    validFrom: "2026-06-24",
    validTo: "2026-12-12",
    // Satz zum Modell: setzt erst decodeTransitTable (Lazy-Chunk); hier ein Platzhalter
    rules: { oepnv: "Regel.", auto: "Auto-Regel.", beides: "Beide-Regel." },
  };
  const text = (parts: ReturnType<typeof transitSourceNote>) =>
    parts.map((p) => (typeof p === "string" ? p : p.text)).join("");
  const links = (parts: ReturnType<typeof transitSourceNote>) => parts.filter((p) => typeof p !== "string");

  it("nennt Rechteinhaber, Titel mit Stand, „abgewandelt“ und die Lizenz, beide als Link", () => {
    const parts = transitSourceNote(source, "oepnv");
    expect(text(parts)).toBe(
      "Regel. " +
        "Fahrplan: VGN – Verkehrsverbund Großraum Nürnberg GmbH, ‚VGN-Soll-Daten vom 24.06.2026‘, abgewandelt, " +
        "Lizenz CC BY-SA 3.0 DE.",
    );
    expect(links(parts)).toEqual([
      { text: "VGN-Soll-Daten vom 24.06.2026", href: "https://www.vgn.de/web-entwickler/open-data/" },
      { text: "CC BY-SA 3.0 DE", href: "https://creativecommons.org/licenses/by-sa/3.0/de/", nowrap: true },
    ]);
  });

  it("nennt den Satz zum Modell aus der Domäne, mit 10 Min. und 1,5 km aus den Konstanten (Arch-Review 0012, H7)", () => {
    const parts = transitSourceNote({ ...source, rules: { ...source.rules, oepnv: TRANSIT_RULE } }, "oepnv");
    expect(text(parts)).toMatch(
      /^Geschätzte Wegzeit mit Bus & Bahn oder zu Fuß für einen Dienstagvormittag, inklusive Warten\. /,
    );
    expect(text(parts)).toContain(`${TRANSIT_RULE} Fahrplan: `);
    expect(TRANSIT_RULE).toContain(`mindestens ${TRANSFER_PENALTY_MINUTES} Min. spart`);
    expect(TRANSIT_RULE).toContain(`bis ${String(ACCESS_METERS / 1000).replace(".", ",")} km zum und vom Halt`);
    // ohne Erklärung (Tabelle noch nicht dekodiert) nur die Quelle
    const { rules: _rules, ...plain } = source;
    expect(text(transitSourceNote(plain, "oepnv"))).toMatch(/^Fahrplan: VGN/);
  });

  it("je Verkehrsmittel (Plan 0096, E15): Auto ohne Fahrplan, Beides mit", () => {
    expect(transitSourceNote(source, "auto")).toEqual(["Auto-Regel."]);
    expect(text(transitSourceNote(source, "beides"))).toMatch(/^Beide-Regel\. Fahrplan: VGN/);
    // Tabelle noch nicht geladen
    expect(transitSourceNote(undefined, "auto")).toEqual([]);
  });

  it("lange Lizenz-Bezeichnung aus den Daten darf umbrechen (N4)", () => {
    const long = { ...source, license: "Datenlizenz Deutschland – Namensnennung – Version 2.0" };
    expect(links(transitSourceNote(long, "oepnv")).at(-1)).toEqual({ text: long.license, href: long.licenseUrl });
  });

  it("entsteht aus `source`, nicht fest im Code", () => {
    const fixture = { ...source, attribution: "Fiktive Testdaten", title: "Fiktiver Fahrplan", license: "CC0 1.0" };
    expect(text(transitSourceNote(fixture, "oepnv"))).toContain(
      "Fahrplan: Fiktive Testdaten, ‚Fiktiver Fahrplan‘, abgewandelt",
    );
    expect(text(transitSourceNote(fixture, "oepnv"))).toContain("Lizenz CC0 1.0.");
  });

  it("ohne geladene Tabelle: VGN und Lizenz, beide als Link (die Erklärung kommt mit der Tabelle)", () => {
    const parts = transitSourceNote(undefined, "oepnv");
    expect(text(parts)).toBe("Fahrplan: VGN – Verkehrsverbund Großraum Nürnberg GmbH, CC BY-SA 3.0 DE.");
    expect(links(parts)).toEqual([
      { text: "VGN – Verkehrsverbund Großraum Nürnberg GmbH", href: "https://www.vgn.de/web-entwickler/open-data/" },
      { text: "CC BY-SA 3.0 DE", href: "https://creativecommons.org/licenses/by-sa/3.0/de/", nowrap: true },
    ]);
  });
});

describe("Statuszeile der Merkliste (Plan 0025, E3a)", () => {
  it("Liste und Kalender: nur die Anzahl, die Zahl getrennt (Plan 0057, E9; ADR 0039, Punkt 1)", () => {
    expect(savedStatusParts(5)).toEqual([5, " Angebote gemerkt"]);
    expect(savedStatusParts(1).join("")).toBe("1 Angebot gemerkt");
  });

  it("Liste: nennt Angebote ohne passenden Termin wie der Export-Toast (Browser-Review 0028)", () => {
    expect(savedStatusParts(2, 0).join("")).toBe("2 Angebote gemerkt");
    expect(savedStatusParts(1, 1).join("")).toBe("1 Angebot gemerkt – 1 Angebot passt nicht zum Alter");
    expect(savedStatusParts(3, 2).join("")).toBe("3 Angebote gemerkt – 2 Angebote passen nicht zum Alter");
    // gleicher Wortlaut wie im Toast
    expect(collectionToast(4, 2).endsWith(" – 2 Angebote passen nicht zum Alter")).toBe(true);
  });

  it("Karte: nur die Zahl, ohne Orte (Plan 0056, E2)", () => {
    expect(savedMapStatusParts(5)).toEqual([5, " Angebote gemerkt"]);
    expect(savedMapStatusParts(1).join("")).toBe("1 Angebot gemerkt");
  });
});

describe("Merkliste mit Filter (Plan 0025, E3a, E5a, E7)", () => {
  it("Liste und Kalender: wie viele der gemerkten passen, die Zahl getrennt", () => {
    expect(savedFilterStatusParts(2, 5)).toEqual([2, " von 5 gemerkten Angeboten passen"]);
    expect(savedFilterStatusParts(1, 5).join("")).toBe("1 von 5 gemerkten Angeboten passt");
    expect(savedFilterStatusParts(0, 3).join("")).toBe("0 von 3 gemerkten Angeboten passen");
    expect(savedFilterStatusParts(1, 1).join("")).toBe("1 von 1 gemerkten Angebot passt");
    // ein einzelner Schnellfilter der Liste erklärt sich selbst (Plan 0058, Nachtrag)
    expect(savedFilterStatusParts(7, 48, "laeuft").join("")).toBe("7 von 48 gemerkten Angeboten enden bald");
    expect(savedFilterStatusParts(1, 48, "laeuft").join("")).toBe("1 von 48 gemerkten Angeboten endet bald");
    expect(savedFilterStatusParts(3, 48, "spontan").join("")).toBe(
      "3 von 48 gemerkten Angeboten sind spontan ohne Anmeldung besuchbar",
    );
    expect(savedFilterStatusParts(2, 8, "demnaechst").join("")).toBe(
      "2 von 8 gemerkten Angeboten finden in den nächsten 14 Tagen statt",
    );
    expect(savedFilterStatusParts(1, 8, "anmelden").join("")).toBe(
      "1 von 8 gemerkten Angeboten braucht eine Anmeldung",
    );
    expect(savedFilterStatusParts(2, 8, "kurse").join("")).toBe("2 von 8 gemerkten Angeboten sind Kurse");
    expect(savedFilterStatusParts(1, 8, "einmalig").join("")).toBe("1 von 8 gemerkten Angeboten ist einmalig");
    expect(LIST_CHIP_LABELS.laeuft).toBe("Endet bald");
  });

  it("Karte: passende Angebote ohne Orte (Plan 0056, E2)", () => {
    expect(savedMapStatusParts(2, 5)).toEqual([2, " von 5 gemerkten Angeboten"]);
    expect(savedMapStatusParts(1, 1).join("")).toBe("1 von 1 gemerkten Angebot");
  });

  it("Leerzustand, wenn der Filter alle gemerkten ausblendet", () => {
    expect(savedFilteredEmpty(5)).toBe("Von deinen 5 gemerkten Angeboten passt keins.");
    expect(savedFilteredEmpty(1)).toBe("Dein gemerktes Angebot passt nicht.");
  });

  it("Schnellwahlen „ab …“: Monat abgekürzt, Mai, Juni und Juli ohne Punkt", () => {
    expect(quickRangeLabel("2026-11")).toBe("ab Nov.");
    expect(quickRangeLabel("2027-01")).toBe("ab Jan.");
    expect(quickRangeLabel("2027-05")).toBe("ab Mai");
    expect(quickRangeLabel("2027-06")).toBe("ab Juni");
    expect(quickRangeLabel("2027-07")).toBe("ab Juli");
  });
});

describe("Statuszeile der Liste mit Zeitraum (Browser-Review 0023, m1)", () => {
  it("ohne Zeitraum nur die Zahl (Plan 0056, E2, N1)", () => {
    expect(listStatusParts(3, undefined)).toEqual([3, " Angebote"]);
    expect(listStatusParts(1, undefined).join("")).toBe("1 Angebot");
  });

  it("nennt den Zeitraum als ganzen Satz: von–bis, nur von, nur bis", () => {
    expect(listStatusParts(3, { from: "2026-10-17", to: "2026-10-18" }).join("")).toBe("3 Angebote vom 17.–18.10.");
    expect(listStatusParts(3, { from: "2026-10-17" }).join("")).toBe("3 Angebote ab Sa 17.10.");
    expect(listStatusParts(1, { to: "2026-10-18" }).join("")).toBe("1 Angebot bis So 18.10.");
  });

  it("ein Tag, Monats- und Jahreswechsel", () => {
    expect(listStatusParts(2, { from: "2026-10-17", to: "2026-10-17" }).join("")).toBe("2 Angebote am Sa 17.10.");
    expect(listStatusParts(2, { from: "2026-10-30", to: "2026-11-02" }).join("")).toBe("2 Angebote vom 30.10.–2.11.");
    expect(listStatusParts(0, { from: "2026-12-28", to: "2027-01-03" }).join("")).toBe(
      "0 Angebote vom 28.12.2026–3.1.2027",
    );
  });
});

describe("Statuszeile im Kartenausschnitt (Plan 0055, E4; Plan 0056, E5)", () => {
  it("Anbieter, Angebote mit Singular, gemerkte; die Zahl getrennt", () => {
    expect(inViewStatusParts(5, "anbieter")).toEqual([5, " Anbieter im Kartenausschnitt"]);
    expect(inViewStatusParts(1, "angebote").join("")).toBe("1 Angebot im Kartenausschnitt");
    expect(inViewStatusParts(2, "angebote").join("")).toBe("2 Angebote im Kartenausschnitt");
    expect(inViewStatusParts(3, "gemerkte").join("")).toBe("3 gemerkte im Kartenausschnitt");
  });
});

describe("Statuszeile im Tab „Anbieter“ (Plan 0010, E4; Plan 0056, E2)", () => {
  it("nennt nur die Anbieter, die Zahl getrennt", () => {
    expect(providerStatusParts(5)).toEqual([5, " Anbieter"]);
    expect(providerStatusParts(1).join("")).toBe("1 Anbieter");
  });
});

describe("Fehlerzustand (Plan 0008, E5)", () => {
  it("erklärt jede Fehlerart auf Deutsch, ohne Browsertext", () => {
    expect(loadErrorText("offline")).toBe(
      "Du bist gerade offline. Sobald das Netz wieder da ist, tippe auf ‚Nochmal versuchen‘.",
    );
    expect(loadErrorText("netz")).toBe("Die Verbindung ist abgebrochen. Versuch es gleich nochmal.");
    expect(loadErrorText("server")).toBe("Die Angebote ließen sich gerade nicht laden. Versuch es später nochmal.");
    for (const reason of ["offline", "netz", "server"] as const) {
      expect(loadErrorText(reason)).not.toMatch(/fetch|load|failed|error|network/i);
    }
  });
});

describe("Kalender der Merkliste (Plan 0025, E5)", () => {
  const today = "2026-10-05";

  it("überschreibt die Liste nach der Auswahl", () => {
    expect(selectionHeading({ unit: "tag", day: today }, today)).toBe("Heute, 5. Oktober");
    expect(selectionHeading({ unit: "tag", day: "2026-10-06" }, today)).toBe("Morgen, 6. Oktober");
    expect(selectionHeading({ unit: "tag", day: "2026-10-07" }, today)).toBe("Mittwoch, 7. Oktober");
    expect(selectionHeading({ unit: "woche", day: today }, today)).toBe("Diese Woche");
    expect(selectionHeading({ unit: "woche", day: "2026-10-11" }, today)).toBe("Diese Woche");
    expect(selectionHeading({ unit: "woche", day: "2026-10-14" }, today)).toBe("Woche 12.–18. Okt.");
    expect(selectionHeading({ unit: "woche", day: "2026-10-28" }, today)).toBe("Woche 26. Okt. – 1. Nov.");
    expect(selectionHeading({ unit: "monat", day: "2026-10-20" }, today)).toBe("Oktober 2026");
    expect(selectionHeading({ unit: "monat", day: "2027-01-01" }, today)).toBe("Januar 2027");
  });

  it("nennt den leeren Zeitraum und den Weg zu „Angebote“", () => {
    expect(rangeEmptyTexts("tag")).toEqual({
      text: "Für diesen Tag hast du nichts gemerkt.",
      ageText: "Für diesen Tag hast du nur Termine gemerkt, die nicht zum Alter passen.",
      action: "Für diesen Tag entdecken",
    });
    expect(rangeEmptyTexts("woche")).toEqual({
      text: "Für diese Woche hast du nichts gemerkt.",
      ageText: "Für diese Woche hast du nur Termine gemerkt, die nicht zum Alter passen.",
      action: "Für diese Woche entdecken",
    });
    expect(rangeEmptyTexts("monat")).toEqual({
      text: "Für diesen Monat hast du nichts gemerkt.",
      ageText: "Für diesen Monat hast du nur Termine gemerkt, die nicht zum Alter passen.",
      action: "Für diesen Monat entdecken",
    });
  });

  it("zählt ausgeblendete gemerkte Termine im Singular und Plural", () => {
    expect(savedHiddenNote(1)).toBe("1 gemerkter Termin blendet der Filter aus.");
    expect(savedHiddenNote(2)).toBe("2 gemerkte Termine blendet der Filter aus.");
  });
});

describe("Hinweis im Kind-Sheet (Plan 0009, N3)", () => {
  const point = { lat: 49.4, lon: 11.2 };
  const standort: Origin = { source: "standort", point, label: "Mein Standort" };
  const karte: Origin = { source: "karte", point, label: "Kartenmitte" };
  const stadtteil: Origin = { source: "stadtteil", point, label: "Gostenhof" };
  const ausserhalb: ReachMode = { kind: "luftlinie", reason: "ausserhalb" };
  const fehler: ReachMode = { kind: "luftlinie", reason: "fehler" };

  it("ein Problem der Standortabfrage geht vor; Großraum heißt Großraum, nicht Stadtgebiet", () => {
    expect(originHint("outside", undefined, undefined)).toEqual({
      cls: "hint bad",
      text: "Dein Standort liegt außerhalb des Großraums Nürnberg. Wähle einen Stadtteil.",
    });
    expect(originHint("denied", standort, WEGZEIT)?.cls).toBe("hint bad");
  });

  it("außerhalb des Stadtgebiets sagt es das Sheet selbst, für Standort und Kartenmitte", () => {
    const text = "Wegzeiten gibt es nur für Startpunkte in Nürnberg und Fürth. Wähle einen Stadtteil.";
    expect(originHint(undefined, standort, ausserhalb)).toEqual({ cls: "hint bad", text });
    expect(originHint(undefined, karte, ausserhalb)).toEqual({ cls: "hint bad", text });
  });

  it("Standort: Wegzeit nur, wenn sie kommt oder da ist; ohne Tabelle Entfernung", () => {
    const modes: ReachMode[] = [WEGZEIT, { kind: "laedt" }];
    for (const mode of modes) {
      expect(originHint(undefined, standort, mode)).toEqual({
        cls: "hint ok",
        text: "Wegzeit ab deinem Standort (auf ca. 100 m gerundet).",
      });
    }
    expect(originHint(undefined, standort, fehler)?.text).toBe(
      "Entfernung ab deinem Standort (auf ca. 100 m gerundet).",
    );
  });

  it("kein Hinweis ohne Startpunkt, beim Stadtteil und bei der Kartenmitte im Stadtgebiet", () => {
    expect(originHint(undefined, undefined, undefined)).toBeUndefined();
    expect(originHint(undefined, stadtteil, fehler)).toBeUndefined();
    expect(originHint(undefined, karte, WEGZEIT)).toBeUndefined();
    expect(originHint(undefined, karte, fehler)).toBeUndefined();
  });
});

describe("Altersfilter (Plan 0021, E2/E3)", () => {
  it("Untertitel des Schalters: an zählt die weiteren, aus die markierten", () => {
    expect(ageOnlyNote(148, true)).toBe("148 weitere passen nicht · geprüft zum Kursstart");
    expect(ageOnlyNote(1, true)).toBe("1 weiteres passt nicht · geprüft zum Kursstart");
    expect(ageOnlyNote(148, false)).toBe("148 unpassende sind markiert · geprüft zum Kursstart");
    expect(ageOnlyNote(1, false)).toBe("1 unpassendes ist markiert · geprüft zum Kursstart");
    expect(ageOnlyNote(0, true)).toBe("geprüft zum Kursstart");
    expect(ageOnlyNote(0, false)).toBe("geprüft zum Kursstart");
  });

  // U+00A0: „7 Mon.“ bricht nie um (Browser-Review live, 320 px)
  it("Warnhinweis bei abgeschaltetem Filter ist ein ganzer Satz", () => {
    expect(ageWarnText(148, "7 Mon.")).toBe("Zeigt auch 148 Angebote, die nicht zu 7\u00a0Mon. passen");
    expect(ageWarnText(1, "7 Mon.")).toBe("Zeigt auch 1 Angebot, das nicht zu 7\u00a0Mon. passt");
  });

  it("Leerzustand nennt das Alter ohne doppelten Punkt (Browser-Review live)", () => {
    expect(ageEmptyText("3 J.", false)).toBe("Nichts davon passt zu 3\u00a0J.");
    expect(ageEmptyText("7 Mon.", true)).toBe("Mit diesen Filtern passt nichts zu 7\u00a0Mon.");
  });
});

describe("Kalender-Export nach Alter (Plan 0018, E4)", () => {
  /** Auswahl mit `count` wöchentlichen Terminen ab `firstDay` und den Grenzen als Berliner Tage */
  function selection(firstDay: string, count: number, bounds: { from?: string; until?: string } = {}): ExportSelection {
    const at = (day: string) => fromBerlinLocal(`${day}T10:00`);
    return {
      sessions: sessions(firstDay, count, 7),
      ...(bounds.from && { from: at(bounds.from) }),
      ...(bounds.until && { until: at(bounds.until) }),
    };
  }

  it("Toast im Detail: ungekürzt in der Grundform", () => {
    expect(seriesToast(selection("2026-10-09", 4), FIXTURE_NOW)).toBe("Kalenderdatei mit 4 Terminen geladen");
    expect(seriesToast(selection("2026-10-09", 1), FIXTURE_NOW)).toBe("Kalenderdatei mit 1 Termin geladen");
  });

  it("Toast im Detail nennt die Grenze", () => {
    expect(seriesToast(selection("2026-10-07", 2, { until: "2026-10-14" }), FIXTURE_NOW)).toBe(
      "Kalenderdatei mit 2 Terminen geladen – bis 14.10., danach passt es nicht mehr zum Alter",
    );
    expect(seriesToast(selection("2026-10-21", 3, { from: "2026-10-21" }), FIXTURE_NOW)).toBe(
      "Kalenderdatei mit 3 Terminen geladen – ab 21.10., vorher passt es noch nicht zum Alter",
    );
    expect(seriesToast(selection("2026-10-21", 8, { from: "2026-10-21", until: "2027-03-14" }), FIXTURE_NOW)).toBe(
      "Kalenderdatei mit 8 Terminen geladen – vom 21.10. bis 14.3.2027 passt es zum Alter",
    );
  });

  it("Name des Export-Knopfs der Merkliste: nur fest Eingeplantes (Plan 0025, E9; Plan 0057, E4)", () => {
    expect(exportLabel(5, false)).toBe("Fest Eingeplantes in meinen Kalender");
    expect(exportLabel(5, true)).toBe("Alle 5 fest eingeplanten in meinen Kalender, auch ausgeblendete");
    expect(exportLabel(1, true)).toBe("Das fest eingeplante in meinen Kalender, auch wenn ausgeblendet");
    expect(exportLabel(0, true)).toBe("Fest Eingeplantes in meinen Kalender");
  });

  it("Toast der Merkliste zählt fehlende und vorgemerkte Angebote", () => {
    expect(collectionToast(13, 0)).toBe("Kalenderdatei mit 13 Terminen geladen");
    expect(collectionToast(1, 0)).toBe("Kalenderdatei mit 1 Termin geladen");
    expect(collectionToast(8, 1)).toBe("Kalenderdatei mit 8 Terminen geladen – 1 Angebot passt nicht zum Alter");
    expect(collectionToast(8, 2)).toBe("Kalenderdatei mit 8 Terminen geladen – 2 Angebote passen nicht zum Alter");
    expect(collectionToast(8, 0, 3)).toBe(
      "Kalenderdatei mit 8 Terminen geladen · 3 vorgemerkte sind nicht in der Datei",
    );
    expect(collectionToast(8, 1, 1)).toBe(
      "Kalenderdatei mit 8 Terminen geladen – 1 Angebot passt nicht zum Alter · 1 vorgemerktes ist nicht in der Datei",
    );
    expect(NOTHING_FIXED).toBe("Noch nichts fest eingeplant. Tippe nochmal aufs Herz.");
  });

  it("Toast nach dem Tipp aufs Herz nennt die neue Stufe (Plan 0057, E3)", () => {
    expect(stageToast("vorgemerkt")).toBe("Vorgemerkt. Nochmal tippen oder halten: fest einplanen.");
    expect(stageToast("fest")).toBe("Fest eingeplant – steht im Kalender.");
    expect(stageToast("aus")).toBe("Nicht mehr gemerkt.");
  });

  it("Alterszeile im Detail nennt die Grenze nur bei Kürzung", () => {
    expect(ageWindowLabel(selection("2026-10-07", 2, { until: "2026-10-14" }), FIXTURE_NOW)).toBe("passt bis 14.10.");
    expect(ageWindowLabel(selection("2026-10-21", 3, { from: "2026-10-21" }), FIXTURE_NOW)).toBe("passt ab 21.10.");
    expect(ageWindowLabel(selection("2026-10-21", 8, { from: "2026-10-21", until: "2027-03-14" }), FIXTURE_NOW)).toBe(
      "passt 21.10.–14.3.2027",
    );
    expect(ageWindowLabel(selection("2026-10-09", 4), FIXTURE_NOW)).toBeUndefined();
    expect(ageWindowLabel({ sessions: [] }, FIXTURE_NOW)).toBeUndefined();
  });

  it("Alterszeile sagt bei regelmäßigen, ab wann es passt, statt „passt nicht“", () => {
    const at = "2026-10-07T10:00:00+02:00";
    const fits = { fits: true, at, months: 6 };
    expect(ageCheckLabel(fits, selection("2026-10-07", 2, { until: "2026-10-14" }), FIXTURE_NOW)).toBe(
      "Passt: am Mi 7.10. 6 Monate alt · passt bis 14.10.",
    );
    expect(ageCheckLabel({ fits: false, at, months: 30 }, undefined, FIXTURE_NOW)).toBe(
      "Passt nicht: am Mi 7.10. 30 Monate alt",
    );
    const later = { fits: false, at, months: 5, from: { at: "2026-11-04T10:00:00+01:00", months: 6, scheduled: true } };
    expect(
      ageCheckLabel(later, selection("2026-11-04", 8, { from: "2026-11-04", until: "2027-03-14" }), FIXTURE_NOW),
    ).toBe("Passt ab 4.11.: dann 6 Monate alt · passt bis 14.3.2027");
    const beyond = {
      fits: false,
      at,
      months: 8,
      from: { at: "2028-03-01T00:00:00+01:00", months: 24, scheduled: false },
    };
    expect(ageCheckLabel(beyond, { sessions: [] }, FIXTURE_NOW)).toBe(
      "Passt ab 1.3.2028: dann 24 Monate alt · noch keine Termine bekannt",
    );
  });

  it("nennt das Jahr nur außerhalb des laufenden Berliner Jahres", () => {
    const sel = selection("2026-12-30", 3, { until: "2027-01-13" });
    expect(ageWindowLabel(sel, new Date("2026-12-31T12:00:00+01:00"))).toBe("passt bis 13.1.2027");
    // 0:30 Berlin am 1.1.2027 ist in Los Angeles noch der 31.12.2026
    expect(ageWindowLabel(sel, new Date("2027-01-01T00:30:00+01:00"))).toBe("passt bis 13.1.");
    // Grenze um 0:30 Berlin am 1.1.2027 (UTC und Los Angeles: 31.12.2026) zählt als Berliner Tag
    const midnight = { sessions: sessions("2026-12-25", 2, 7, "00:30", "01:30"), until: "2027-01-01T00:30:00+01:00" };
    expect(ageWindowLabel(midnight, FIXTURE_NOW)).toBe("passt bis 1.1.2027");
  });
});

describe("aboToast (Plan 0054, E5, Nachtrag A)", () => {
  it("Abo beenden: immer kurz, egal wie Push steht", () => {
    expect(aboToast(false, "an")).toEqual({ text: "Abo beendet" });
    expect(aboToast(false, undefined)).toEqual({ text: "Abo beendet" });
    expect(aboToast(false, "nein", { iosTab: true })).toEqual({ text: "Abo beendet" });
  });

  it("im Besuch: Das Abo zählt nicht für die Nachricht, und das steht da (Plan 0078, E5)", () => {
    expect(aboToast(true, undefined, { visit: true })).toEqual({
      text: "Anbieter abonniert. In die wöchentliche Push-Nachricht kommt nur Neues aus eurer eigenen Stadt.",
      ms: 6000,
    });
    expect(aboToast(false, undefined, { visit: true })).toEqual({ text: "Abo beendet" });
  });

  it("Push an: Neues kommt in die Nachricht", () => {
    expect(aboToast(true, "an")).toEqual({
      text: "Anbieter abonniert – Neues kommt in die wöchentliche Push-Nachricht",
    });
  });

  it("eben eingeschaltet: lang, ohne Hinweis-Ton", () => {
    expect(aboToast(true, "eingeschaltet")).toEqual({
      text: "Anbieter abonniert – die wöchentliche Push-Nachricht ist jetzt an",
      ms: 6000,
    });
  });

  it("verweigert und gescheitert: Hinweis, lang", () => {
    expect(aboToast(true, "verweigert")).toMatchObject({ tone: "hint", ms: 6000 });
    expect(aboToast(true, "verweigert").text).toContain("blockiert");
    for (const problem of ["abo", "netz", "server"] as const) {
      expect(aboToast(true, problem)).toMatchObject({ tone: "hint", ms: 6000 });
    }
  });

  it("kein Push möglich oder Chunk nicht geladen: Hinweis auf den Tab", () => {
    expect(aboToast(true, "nein").text).toBe("Anbieter abonniert – steht jetzt oben im Tab „Anbieter“");
    expect(aboToast(true, undefined).text).toBe("Anbieter abonniert – steht jetzt oben im Tab „Anbieter“");
  });

  it("iPhone im Browser-Tab ohne Push: Hinweis auf die installierte App, dort neu abonnieren", () => {
    expect(aboToast(true, "nein", { iosTab: true })).toEqual({
      text: "Anbieter abonniert. Push-Nachrichten gibt es auf dem iPhone in der installierten App – dort bitte noch einmal abonnieren.",
      ms: 6000,
      tone: "hint",
    });
    // Chunk nicht geladen: kein Urteil über Push, neutral wie bisher
    expect(aboToast(true, undefined, { iosTab: true }).text).toBe(
      "Anbieter abonniert – steht jetzt oben im Tab „Anbieter“",
    );
  });
});

describe("providerAboName (Plan 0054, E7)", () => {
  it("Name aus den Angeboten, ohne Angebote ein Ersatz, vor dem Laden neutral", () => {
    expect(providerAboName("Musikschule Beispiel (fiktiv)", true)).toBe("Musikschule Beispiel (fiktiv)");
    expect(providerAboName(undefined, true)).toBe("Anbieter ohne aktuelle Angebote");
    expect(providerAboName("Musikschule Beispiel (fiktiv)", false)).toBe("Anbieter-Abo");
    expect(providerAboName(undefined, false)).toBe("Anbieter-Abo");
  });
});

describe("bigMapStatusParts (Plan 0059, E3)", () => {
  const text = (view: Parameters<typeof bigMapStatusParts>[0]) => bigMapStatusParts(view).join("");

  it("nennt im Ausschnitt dieselben Wörter wie die Statuszeile", () => {
    expect(text({ tab: "karte", narrowed: true, inView: 4, total: 9 })).toBe("4 Angebote im Kartenausschnitt");
    expect(text({ tab: "anbieter", narrowed: true, inView: 3, total: 9 })).toBe("3 Anbieter im Kartenausschnitt");
    expect(text({ tab: "merkliste-karte", narrowed: true, inView: 1, total: 2 })).toBe(
      "1 gemerkte im Kartenausschnitt",
    );
  });

  it("ohne Einschränkung die Gesamtzahl, auf der Merkliste mit Filter „von …“", () => {
    expect(text({ tab: "karte", narrowed: false, inView: 4, total: 9 })).toBe("9 Angebote");
    expect(text({ tab: "anbieter", narrowed: false, inView: 3, total: 9 })).toBe("9 Anbieter");
    expect(text({ tab: "merkliste-karte", narrowed: false, inView: 2, total: 2 })).toBe("2 Angebote gemerkt");
    expect(text({ tab: "merkliste-karte", narrowed: false, inView: 0, total: 0, savedTotal: 2 })).toBe(
      "0 von 2 gemerkten Angeboten",
    );
  });
});
