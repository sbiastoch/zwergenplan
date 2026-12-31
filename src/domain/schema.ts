/**
 * Einzige Quelle der Wahrheit für alle Daten (ADR 0001, 0003).
 * JSON Schema unter schema/ wird hieraus exportiert – nie von Hand ändern.
 */
import { z } from "zod";
import { inBounds } from "./geo.ts";
import { KEBAB_ID_PATTERN, MAX_KEBAB_ID, SHORT_ID_PATTERN } from "./ids.ts";
import { NETWORKS, type NetworkId, REGION_IDS, REGIONS } from "./regions.ts";
import { isoWeekday } from "./time.ts";
import { categoriesOf, EXTRACT_CATEGORIES, foldCategory, TOPICS } from "./topics.ts";

const kebab = z.string().max(MAX_KEBAB_ID).regex(KEBAB_ID_PATTERN, "kebab-case erwartet");
/** Angebots-ID und `publicId` eines Anbieters (ADR 0022) */
const shortIdField = z.string().regex(SHORT_ID_PATTERN, "8 Zeichen [0-9a-z] erwartet");
/** Zeitpunkt mit Offset, z. B. 2026-10-25T10:00:00+01:00 (Zeitumstellung eindeutig). */
const Instant = z.iso.datetime({ offset: true, local: false });
const IsoDate = z.iso.date();

const Topic = z.enum(TOPICS);
/**
 * Hauptkategorie eines Angebots, gewählt von der Extraktion (ADR 0030). Nimmt die zwölf Werte der Extraktion und
 * faltet sie auf die sieben der Oberfläche (ADR 0043): alte Stände in `data/offers.json` und `data/raw/` bleiben gültig.
 */
export const CategoryField = z.enum(EXTRACT_CATEGORIES).transform(foldCategory);
export const Format = z.enum(["kurs", "regelmaessig", "einmalig"]);
export const Registration = z.enum(["mit-anmeldung", "ohne-anmeldung"]);
export const Cost = z.enum(["kostenlos", "kostenpflichtig"]);
const AvailabilityStatus = z.enum(["frei", "wenige", "ausgebucht", "warteliste", "ohne-anmeldung", "unbekannt"]);

/** Koordinate; ob sie in der Region des Anbieters liegt, prüft `Provider` (Plan 0031, E1). */
const Geo = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/** Heuristik (Plan 0031, Test 2): „08.11.“ oder ISO-Datum; „8. November“ rutscht durch. */
const DATE_LIKE = /\d{1,2}\.\d{1,2}\.|\d{4}-\d{2}-\d{2}/;
/** Kurzer Extraktionshinweis für das Modell, ohne Datum (das veraltet; Plan 0031, E3) */
const Hint = z
  .string()
  .min(1)
  .max(200)
  .refine((h) => !DATE_LIKE.test(h), "hint ohne Datum");

export const Venue = z.strictObject({
  id: kebab,
  name: z.string().min(1),
  address: z.string().min(5),
  district: z.string().optional(),
  // `ring` (Abstand zur Nürnberger Stadtmauer) entfällt: Nürnberg-Semantik, die niemand las (Plan 0031, E2).
  geo: Geo,
  /** Extraktionshinweis zu diesem Ort für den Crawler („Babymassage freitags“), ohne Datum (Plan 0031, Review 2 M6) */
  hint: Hint.optional(),
  // `nearestStops` (ADR 0005) entfällt: nächste Halte sind ein abgeleiteter Wert (ADR 0011, Plan 0009 E12).
});

/**
 * Ort, den der Nachtlauf fand, dessen Lage aber offen sein kann (Plan 0086, E4; ADR 0057): nur Name und, soweit die
 * Seite sie nennt, Anschrift. Mit Lage gilt er wie ein Katalog-Ort; im Katalog bleibt beides Pflicht.
 */
export const OpenVenue = Venue.partial({ address: true, geo: true }).refine(
  (v) => v.geo === undefined || v.address !== undefined,
  { message: "Lage nur mit Anschrift", path: ["address"] },
);

/** Alter, das ein Anbieter insgesamt bedient (inklusiv, vollendete Monate) – auch über 3 Jahre hinaus. */
export const ProviderAge = z
  .strictObject({ minMonths: z.int().min(0).max(216), maxMonths: z.int().min(0).max(216) })
  .refine((a) => a.minMonths <= a.maxMonths, "minMonths <= maxMonths");

/**
 * Nur `{von}` und `{bis}` (YYYY-MM-DD, Abfragefenster) ersetzt der Abruf (Plan 0031, E3; Plan 0015, E4). Als Platzhalter
 * gilt `{name}` aus Buchstaben und `_`; JSON- und GraphQL-Klammern mit Anführungszeichen oder Leerzeichen sind keine.
 */
const onlyKnownPlaceholders = (text: string) =>
  [...text.matchAll(/\{([A-Za-z_]+)\}/g)].every(([, name]) => name === "von" || name === "bis");
const PLACEHOLDER_MESSAGE = "nur die Platzhalter {von} und {bis}";
/** JSON-Body, nachdem `{von}`/`{bis}` durch ein Datum ersetzt sind (Plan 0031, Review 2 B1) */
const isJsonWithPlaceholders = (body: string) => {
  try {
    JSON.parse(body.replaceAll("{von}", "2026-01-01").replaceAll("{bis}", "2027-02-01"));
    return true;
  } catch {
    return false;
  }
};

/** Detailseiten liegen auf derselben Website; die Startseite als Anfang träfe jeden Link */
function isDetailOf(detail: string, url: string): boolean {
  // Eine ungültige Adresse meldet `z.url()`; Zod prüft danach trotzdem weiter
  if (!URL.canParse(detail) || !URL.canParse(url)) return true;
  const { origin, pathname, search } = new URL(detail);
  return origin === new URL(url).origin && `${pathname}${search}` !== "/";
}

/** Ausnahme von robots.txt für einen Adressanfang (ADR 0054, Plan 0083); wann sie erlaubt ist, steht im ADR */
const RobotsException = z.strictObject({
  /** Origin und Anfang des Pfads; darf von `url` abweichen, wenn sie dorthin weiterleitet */
  prefix: z.url({ protocol: /^https$/ }).refine((u) => new URL(u).pathname !== "/", "prefix braucht einen Pfad"),
  /** warum es keine erlaubte Quelle gibt */
  reason: z.string().min(1),
  since: IsoDate,
  /** Prüfsumme der `llms.txt` des Hosts, die jemand für diese Ausnahme gelesen hat (`llmsDigest`) */
  llms: z
    .string()
    .regex(/^[0-9a-f]{16}$/)
    .optional(),
});

/**
 * Eine Stelle, an der Termine (oder Plätze) stehen, so beschrieben, dass ein Crawler sie abrufen kann (Plan 0031, E3).
 */
const Programme = z.strictObject({
  url: z.url().refine(onlyKnownPlaceholders, PLACEHOLDER_MESSAGE),
  /** Format der Antwort */
  kind: z.enum(["html", "pdf", "ical", "json-api"]),
  /** Seite braucht JavaScript; der Crawler rendert sie im Browser */
  render: z.literal("browser").optional(),
  /** Wozu die Seite dient: nur `termine` und `verfuegbarkeit` gehen in Abruf und Prompt */
  use: z.enum(["termine", "verfuegbarkeit", "info"]),
  /**
   * Anfang der Adressen, unter denen die Seite ihre Kurse einzeln beschreibt (ADR 0048). Die Pipeline holt die
   * verlinkten Seiten jede Nacht mit (ADR 0049): Dort stehen Ende, Zahl der Termine und Preis.
   */
  detail: z.url().optional(),
  request: z
    .strictObject({
      method: z.literal("POST"),
      headers: z.record(z.string(), z.string()).optional(),
      body: z
        .string()
        .min(1)
        .refine(onlyKnownPlaceholders, PLACEHOLDER_MESSAGE)
        .refine(isJsonWithPlaceholders, "body muss JSON sein (mit {von}/{bis} als Datum)"),
    })
    .optional(),
  /** mit Abrufbeleg gesperrt (Login, Bot-Schutz auch im Browser): Der Anbieter ist bewusst ohne diese Quelle */
  blocked: z.strictObject({ reason: z.string().min(1), since: IsoDate }).optional(),
  despiteRobots: RobotsException.optional(),
  /** kurzer Extraktionshinweis für das Modell, ohne Datum (das veraltet) */
  hint: Hint.optional(),
  /**
   * An diesem Tag von der Pflege angehängt (Plan 0098): Von der Seite erscheint nur, was der Aufnahme-Richter für neu
   * hält. Ohne das Feld gilt sie als von Hand gepflegt, und alles erscheint
   */
  auto: IsoDate.optional(),
});

/** Eine Notiz je Eintrag; „ | “ klebte früher mehrere zusammen (Plan 0030). */
const Note = z
  .string()
  .regex(/\S/, "Notiz ohne Text")
  .refine((n) => !n.includes(" | "), "eine Notiz je Eintrag, kein „ | “");

/**
 * Was jeder Katalog-Eintrag als QUELLE hat (Plan 0030, ADR 0024). Inhalte (Themen, Format, Kosten, Anmeldung)
 * stehen nur an den Angeboten.
 */
const sourceBase = {
  /** Region der Quelle (Plan 0031, E1); Orte müssen in ihrer bbox liegen */
  region: z.enum(REGION_IDS),
  name: z.string().min(1),
  url: z.url(),
  /** ALLE Stellen, an denen Termine stehen */
  programme: z.array(Programme).min(1),
  availability: z.strictObject({
    shown: z.enum(["ja", "teilweise", "nein", "unbekannt"]),
    how: z.string().regex(/\p{L}/u, "Text erwartet, kein Platzhalter").optional(),
    system: z.string().optional(),
  }),
  /** Datum der letzten Live-Prüfung */
  verified: IsoDate,
  notes: z.array(Note).min(1).optional(),
};

/** Sammelkalender mit eigenem Abfrage-Adapter in scripts/pipeline (Plan 0002). */
const AGGREGATOR_ADAPTERS = ["stadt-vk", "frankenkids", "evtermine"] as const;

/**
 * Katalog-Eintrag (data/providers.yaml). Die Rolle bestimmt, was Pflicht ist und was der Crawler abruft (ADR 0025):
 * - anbieter: veranstaltet selbst, hat mindestens einen Ort; nur Anbieter haben Angebote. Der Crawler ruft ihre
 *   `programme` ab, außer bei `coveredBy` oder `skipCrawl`.
 * - aggregator: Sammelkalender fremder Veranstalter; abgefragt nur über `adapter`, `programme` ist Doku
 * - verzeichnis: Liste zur Katalogpflege, liefert keine Termine und wird nie abgerufen
 */
export const Provider = z.discriminatedUnion("role", [
  z
    .strictObject({
      /** Katalog-ID: interner Schlüssel für Angebote, Orte und Pipeline; wird nicht umbenannt (ADR 0022) */
      id: kebab,
      /**
       * Öffentliche ID in Links, `site.json`, `anbieter.json` und Merkliste (ADR 0022). Nie ändern; `validateDataset`
       * prüft `shortId(id, s)` mit `s` 0–9, neue Einträge bekommen sie von `pipeline discover` oder aus `data:validate`.
       */
      publicId: shortIdField,
      role: z.literal("anbieter"),
      ...sourceBase,
      age: ProviderAge.optional(),
      venues: z.array(Venue).min(1),
      /** Termine kommen vollständig über diesen Sammelkalender (eigene Seite wird nicht abgefragt) */
      coveredBy: kebab.optional(),
      /**
       * Bewusst nicht crawlen: Der Anbieter veröffentlicht keine Termine, bleibt aber in der Anbieterübersicht
       * (Nutzerentscheid, Plan 0031).
       */
      skipCrawl: z.strictObject({ reason: z.string().min(1), since: IsoDate }).optional(),
    })
    .superRefine((p, ctx) => {
      // Katalog-ID und publicId müssen unterscheidbar bleiben, sonst rechnet resolveProviderId falsch (ADR 0022)
      if (SHORT_ID_PATTERN.test(p.id))
        ctx.addIssue({ code: "custom", message: "Katalog-ID darf nicht die Form einer publicId haben", path: ["id"] });
      // ohne coveredBy und skipCrawl holt der Crawler die Termine selbst: eine abrufbare Terminseite (Plan 0031, E3)
      if (p.coveredBy !== undefined && p.skipCrawl !== undefined)
        ctx.addIssue({ code: "custom", message: "skipCrawl und coveredBy schließen sich aus", path: ["skipCrawl"] });
      const crawled = p.coveredBy === undefined && p.skipCrawl === undefined;
      if (crawled && !p.programme.some((g) => g.use === "termine" && g.blocked === undefined))
        ctx.addIssue({
          code: "custom",
          message: "braucht eine Terminseite (use: termine) ohne blocked, sonst skipCrawl mit Grund",
          path: ["programme"],
        });
      p.programme.forEach((g, i) => {
        if (g.detail && (g.kind !== "html" || g.use !== "termine" || !isDetailOf(g.detail, g.url)))
          ctx.addIssue({
            code: "custom",
            message:
              "detail nur an einer Terminseite (use: termine) mit kind: html, auf derselben Website und mit Pfad",
            path: ["programme", i, "detail"],
          });
        if (g.use === "termine" && !g.detail && URL.parse(g.url)?.pathname.endsWith(".xml"))
          ctx.addIssue({
            code: "custom",
            message: "ein Seitenverzeichnis (.xml) nennt keine Termine, es braucht detail",
            path: ["programme", i, "detail"],
          });
      });
      p.programme.forEach((g, i) => {
        if (g.despiteRobots && (!crawled || g.blocked || g.use !== "termine"))
          ctx.addIssue({
            code: "custom",
            message: "despiteRobots nur an einer Terminseite ohne blocked, skipCrawl und coveredBy (ADR 0054)",
            path: ["programme", i, "despiteRobots"],
          });
      });
      const { bbox } = REGIONS[p.region];
      p.venues.forEach((v, i) => {
        if (!inBounds(v.geo, bbox))
          ctx.addIssue({ code: "custom", message: `Ort außerhalb der Region ${p.region}`, path: ["venues", i, "geo"] });
      });
    }),
  z
    .strictObject({
      id: kebab,
      role: z.literal("aggregator"),
      ...sourceBase,
      /** Pflicht: Ein Sammelkalender ohne Adapter ist für die Pipeline ein `verzeichnis` (Plan 0031, E5) */
      adapter: z.enum(AGGREGATOR_ADAPTERS),
    })
    .superRefine((p, ctx) => {
      // das Abfragefenster eines Sammelkalenders setzt sein Adapter, nicht die URL (Plan 0031, Review 2 m7)
      p.programme.forEach((g, i) => {
        if (/\{(von|bis)\}/.test(g.url + (g.request?.body ?? "")))
          ctx.addIssue({
            code: "custom",
            message: "keine Platzhalter bei Sammelkalendern mit adapter",
            path: ["programme", i],
          });
      });
    }),
  z.strictObject({ id: kebab, role: z.literal("verzeichnis"), ...sourceBase }),
]);

export const Session = z
  .strictObject({
    start: Instant,
    end: Instant,
    /** Name der Ferien oder des Feiertags, wenn die Quelle nicht sagt, ob der Termin dann stattfindet (Plan 0072) */
    maybeOff: z.string().min(1).optional(),
  })
  .refine((s) => Date.parse(s.end) > Date.parse(s.start), "end muss nach start liegen");

export const AgeRange = z
  .strictObject({
    /** inklusiv, vollendete Lebensmonate */
    minMonths: z.int().min(0).max(36),
    /** inklusiv */
    maxMonths: z.int().min(0).max(36),
  })
  .refine((a) => a.minMonths <= a.maxMonths, "minMonths <= maxMonths");

/** Felder eines Angebots ohne Querprüfungen – Basis für Offer und das Rohformat der Pipeline (ADR 0006). */
export const OfferFields = z.strictObject({
  /** gespeichert, vergeben und gehalten vom Build in `pipeline nightly` (`buildOffers`, ADR 0022) */
  id: shortIdField,
  providerId: kebab,
  venueId: kebab,
  title: z.string().min(1).max(140),
  /** eigene Zusammenfassung, nie 1:1 kopierter Anbietertext */
  summary: z.string().min(1).max(320),
  /** Hauptkategorie (ADR 0030), Pflicht, auch in den Rohdaten (Plan 0037, Stufe C) */
  category: CategoryField,
  topics: z.array(Topic).min(1),
  format: Format,
  registration: Registration,
  cost: Cost,
  price: z.string().optional(),
  /**
   * `price` ist der Beitrag einer Mitgliedschaft, ohne die niemand teilnimmt, kein eigener Preis des Angebots (Plan
   * 0100, N7). Setzt nur die Nachfrage der Pipeline, nie die Lesung einer Seite.
   */
  membershipFee: z.literal(true).optional(),
  age: AgeRange.optional(),
  sessions: z.array(Session).min(1),
  registrationWindow: z.strictObject({ opens: Instant.optional(), deadline: Instant.optional() }).optional(),
  availability: z.strictObject({
    status: AvailabilityStatus,
    note: z.string().optional(),
    checkedAt: Instant,
  }),
  url: z.url(),
  sourceUrl: z.url(),
  /**
   * Zuerst im Zwergenplan: gesetzt und gehalten vom Build in `pipeline nightly` (wie `id`, ADR 0022; Plan 0043, E1);
   * fehlt bei Angeboten, die vor Plan 0043 schon da waren
   */
  listedAt: Instant.optional(),
  /**
   * Nur für die Pipeline (Plan 0068, E1), nicht in den Daten der Website: zuletzt gelesener Titel, wenn `title`
   * festgehalten ist. Fehlt er, ist `title` der gelesene.
   */
  readTitle: z.string().min(1).max(140).optional(),
  /**
   * Nur bei Kursen: Nennt die Quelle das Ende (Einzeltermine, Enddatum oder Anzahl; Plan 0068, E1)? Fehlt bei Ständen
   * vor Plan 0068. Die Website bekommt nur `false` (`toSiteData`, ADR 0048).
   */
  endKnown: z.boolean().optional(),
  /**
   * Nur bei Kursen: Die Quelle nennt Beginn und Anzahl, kein Ende. Fällt ein Termin mit Vorbehalt aus (`maybeOff`), endet
   * der Kurs später (Plan 0072, E3).
   */
  endMayShift: z.literal(true).optional(),
  /**
   * Seit diesem Lauf nennt keine Seite den begonnenen Kurs mehr, und er bleibt nur für Merkliste und Anbieter-Sheet (Plan 0068, E1; Plan 0097, E1). Das
   * Detail nennt den Tag (ADR 0048). Verschwindet, sobald eine Seite ihn wieder nennt.
   */
  unlistedSince: Instant.optional(),
});

export const Offer = OfferFields.refine((o) => categoriesOf(o.topics).length > 0, {
  message: "mindestens ein Thema muss einer Kategorie zugeordnet sein",
  path: ["topics"],
})
  .refine((o) => o.format !== "einmalig" || o.sessions.length === 1, {
    message: "einmalig hat genau einen Termin",
    path: ["sessions"],
  })
  .refine(
    (o) => o.sessions.every((s, i, all) => i === 0 || Date.parse(all[i - 1]?.start ?? "") < Date.parse(s.start)),
    { message: "sessions aufsteigend und ohne Dubletten", path: ["sessions"] },
  )
  .refine((o) => !o.membershipFee || o.price !== undefined, {
    message: "nur mit einem Preis",
    path: ["membershipFee"],
  })
  .refine((o) => !o.endMayShift || (o.format === "kurs" && o.sessions.some((s) => s.maybeOff)), {
    message: "nur bei einem Kurs, der einen Termin mit Vorbehalt hat",
    path: ["endMayShift"],
  });

export const OffersFile = z.strictObject({
  generatedAt: Instant,
  horizon: z.strictObject({ from: IsoDate, to: IsoDate }),
  offers: z.array(Offer),
  /** Orte je Anbieter, die der Nachtlauf fand und der Katalog nicht kennt, soweit ein Angebot dort steht (Plan 0077) */
  venues: z.record(kebab, z.array(OpenVenue).min(1)).optional(),
});

export const ProvidersFile = z.array(Provider);

/** „08:30“ */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM erwartet");
/** Bit 1 = Einsteigen erlaubt, Bit 2 = Aussteigen erlaubt (GTFS pickup_type/drop_off_type = 0) */
const StopFlags = z.int().min(0).max(3);

/** Verkehrsmittel einer Fahrt aus GTFS `route_type` 0–3 (Plan 0012, E1) */
const TransitMode = z.enum(["tram", "u-bahn", "bahn", "bus"]);

const TimetableTrip = z
  .strictObject({
    /** Kurzname der Linie („U1“, „36“), für die Anzeige der Linien (Plan 0012) */
    route: z.string().min(1),
    /** Verkehrsmittel, für den Anzeigenamen („Tram 4“, „Bus 36“, „U1“; Plan 0012, E1) */
    mode: TransitMode,
    /** Indizes in `stops` */
    stops: z.array(z.int().nonnegative()).min(2),
    /** je Halt [an, ab] in Sekunden ab Mitternacht des Stichtags; ab dem zweiten Wert als Differenz (≥ 0) */
    times: z.array(z.int()),
    flags: z.array(StopFlags),
  })
  .refine((t) => t.times.length === 2 * t.stops.length, { message: "times braucht 2 Werte je Halt", path: ["times"] })
  .refine((t) => t.times.every((x) => x >= 0), { message: "Zeiten dürfen nicht rückwärts laufen", path: ["times"] })
  .refine((t) => t.flags.length === t.stops.length, { message: "flags braucht 1 Wert je Halt", path: ["flags"] });

/**
 * Fahrplanauszug für die Wegzeit (Plan 0009, E4; ADR 0011): ein Referenz-Dienstag, Fahrten eines Netzes,
 * Abfahrtsfenster. Erzeugt von `pnpm pipeline oepnv` aus den Soll-Daten des Verbunds, ein Auszug je Netz
 * (`dataPath`, Plan 0078, E3). Geprüft wird über `timetableSchema(network)`, das die Steige gegen die
 * bbox des Netzes hält (E3).
 */
const TimetableBase = z
  .strictObject({
    /** Namensnennung (VGN: CC BY-SA 3.0 DE, Abschnitt 4a/4c, Plan 0009, E3; VRR: CC BY 4.0, Plan 0039, E4) */
    source: z.strictObject({
      attribution: z.string().min(1),
      title: z.string().min(1),
      url: z.url(),
      download: z.url(),
      license: z.string().min(1),
      licenseUrl: z.url(),
      /** Last-Modified des Feeds */
      modified: Instant,
      validFrom: IsoDate,
      validTo: IsoDate,
      fetchedAt: Instant,
    }),
    /** Referenz-Dienstag */
    serviceDay: IsoDate,
    /** Abfahrtsfenster */
    window: z.strictObject({ from: ClockTime, to: ClockTime }),
    /** Steige: [DHID oder `feed:<region>:<Halt>:<Steig>` (ADR 0055), lat, lon] */
    stops: z.array(z.tuple([z.string().min(1), z.number(), z.number()])),
    trips: z.array(TimetableTrip),
  })
  .refine((t) => t.window.from < t.window.to, { message: "window.from muss vor window.to liegen", path: ["window"] })
  .refine((t) => isoWeekday(t.serviceDay) === 2, { message: "Stichtag muss ein Dienstag sein", path: ["serviceDay"] })
  .refine((t) => t.source.validFrom <= t.serviceDay && t.serviceDay <= t.source.validTo, {
    message: "Stichtag muss im Gültigkeitszeitraum liegen",
    path: ["serviceDay"],
  })
  .refine((t) => t.trips.every((trip) => trip.stops.every((i) => i < t.stops.length)), {
    message: "Steig-Index außerhalb von stops",
    path: ["trips"],
  });

/** Schema des Auszugs eines Netzes: alle Steige in der bbox des Netzes (Plan 0039, E3) */
export function timetableSchema(network: NetworkId) {
  const { bbox } = NETWORKS[network];
  return TimetableBase.refine((t) => t.stops.every(([, lat, lon]) => inBounds({ lat, lon }, bbox)), {
    message: `alle Steige müssen in der bbox des Netzes ${network} liegen`,
    path: ["stops"],
  });
}

/** Straßenarten mit Autoverkehr aus OSM `highway` (Plan 0096, E1) */
export const ROAD_CLASSES = [
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "living_street",
  "motorway_link",
  "trunk_link",
  "primary_link",
  "secondary_link",
  "tertiary_link",
] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

const Count = z.int().nonnegative();
/** Straßen reichen bis zur nächsten Kreuzung über die bbox hinaus, eine Autobahn einige Kilometer */
const STREET_MARGIN = 0.3;

/**
 * Straßenauszug für die Wegzeit mit dem Auto (Plan 0096, E1; ADR 0061), erzeugt von `pnpm pipeline strassen` aus
 * OpenStreetMap. Rohangaben ohne Sekunden: Das Tempo rechnet erst der Build (`scripts/transit/streets.ts`). Spalten
 * statt Objekte, weil es Zehntausende Abschnitte sind.
 */
const StreetsBase = z
  .strictObject({
    source: z.strictObject({
      attribution: z.string().min(1),
      title: z.string().min(1),
      url: z.url(),
      license: z.string().min(1),
      licenseUrl: z.url(),
      /** Stand der OSM-Daten (`timestamp_osm_base`) */
      modified: Instant,
      fetchedAt: Instant,
    }),
    /** Straßenart, Tempolimit in km/h (`null` = nicht angegeben) und Einbahn; `kind` eines Abschnitts zeigt hierher */
    kinds: z.array(z.tuple([z.enum(ROAD_CLASSES), z.int().min(1).max(130).nullable(), z.boolean()])),
    /** Knoten (Kreuzungen und Enden): Grad × 1e5, ab dem zweiten Wert als Differenz */
    lat: z.array(z.int()).min(2),
    lon: z.array(z.int()),
    /** Knoten mit Ampel, aufsteigend, ab dem zweiten Wert als Differenz */
    lights: z.array(Count),
    /** Abschnitte: Anfangsknoten als Differenz zum vorigen Abschnitt, Endknoten als Differenz zum Anfang */
    from: z.array(Count),
    to: z.array(z.int()),
    /** Länge in Metern */
    meters: z.array(z.int().positive()),
    kind: z.array(Count),
    /** Ampeln unterwegs, ohne die beiden Enden */
    signals: z.array(Count),
  })
  .refine((s) => s.lat.length === s.lon.length, { message: "lat und lon brauchen gleich viele Werte", path: ["lon"] })
  .refine((s) => [s.to, s.meters, s.kind, s.signals].every((x) => x.length === s.from.length), {
    message: "from, to, meters, kind und signals brauchen gleich viele Werte",
    path: ["from"],
  })
  .refine((s) => s.kind.every((k) => k < s.kinds.length), { message: "kind außerhalb von kinds", path: ["kind"] })
  .refine((s) => s.lights.reduce((sum, d) => sum + d, 0) < s.lat.length, {
    message: "Ampel an einem unbekannten Knoten",
    path: ["lights"],
  })
  .refine(
    (s) => {
      let from = 0;
      return s.to.every((d, i) => {
        from += s.from[i] ?? 0;
        return from < s.lat.length && from + d >= 0 && from + d < s.lat.length;
      });
    },
    { message: "Abschnitt an einem unbekannten Knoten", path: ["to"] },
  );

/** Schema des Straßenauszugs eines Netzes: alle Knoten in dessen bbox, mit Rand für angeschnittene Straßen */
export function streetsSchema(network: NetworkId) {
  const { minLat, maxLat, minLon, maxLon } = NETWORKS[network].bbox;
  const bbox = {
    minLat: minLat - STREET_MARGIN,
    maxLat: maxLat + STREET_MARGIN,
    minLon: minLon - STREET_MARGIN,
    maxLon: maxLon + STREET_MARGIN,
  };
  return StreetsBase.refine(
    (s) => {
      let lat = 0;
      let lon = 0;
      return s.lat.every((d, i) => {
        lat += d;
        lon += s.lon[i] ?? 0;
        return inBounds({ lat: lat / 1e5, lon: lon / 1e5 }, bbox);
      });
    },
    { message: `alle Knoten müssen in der bbox des Netzes ${network} liegen`, path: ["lat"] },
  );
}

export type Venue = z.infer<typeof Venue>;
export type OpenVenue = z.infer<typeof OpenVenue>;
export type Provider = z.infer<typeof Provider>;
/** Katalog-Eintrag, der selbst veranstaltet: nur er hat Orte und Angebote */
export type Anbieter = Extract<Provider, { role: "anbieter" }>;
export type ProviderAge = z.infer<typeof ProviderAge>;
export type Session = z.infer<typeof Session>;
export type AgeRange = z.infer<typeof AgeRange>;
export type Offer = z.infer<typeof Offer>;
export type OffersFile = z.infer<typeof OffersFile>;
export type Timetable = z.infer<typeof TimetableBase>;
export type TransitMode = z.infer<typeof TransitMode>;
export type Streets = z.infer<typeof StreetsBase>;
export type Format = z.infer<typeof Format>;
export type Registration = z.infer<typeof Registration>;
export type Cost = z.infer<typeof Cost>;
