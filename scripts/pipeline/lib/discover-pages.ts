/**
 * Prüfung in die Tiefe im Entdecken (Plan 0050, E4), rein: Nachricht ans Bewerten mit den Seiten des Seitenfinders
 * (`findPages`, `lib/site-crawl.ts`), erlaubte Programmseiten, stärkeres Modell nach ungültiger Antwort, Ertrag je
 * Seite und Programmseiten der zweiten Runde. Eigenes Modul, weil `lib/discover.ts` schon über 1000 Zeilen hat; es
 * importiert nichts aus `lib/discover.ts` (kein Zyklus).
 */
import { networkOf, REGIONS, type RegionId, regionsOf } from "../../../src/domain/regions.ts";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { forUnderThree } from "./eval-discover.ts";
import { MAX_INPUT_CHARS } from "./fetch.ts";
import { type FindPage, linkScore } from "./site-crawl.ts";
import { unitIdOf } from "./units.ts";
import { normalizeUrl, parseUrl } from "./url.ts";

/** Zeichen der Seiten im Bewerten, drei Viertel einer Frage; der Rest ist für die Links */
export const ASSESS_PAGES_CHARS = MAX_INPUT_CHARS * 0.75;
/** Ein kürzerer Ausschnitt hülfe dem Bewerter nicht; die Seite steht dann unter den Links */
const MIN_EXCERPT = 2_000;

/**
 * Verteilt den Platz der Nachricht an die Seiten, der Reihe nach: Jede bekommt höchstens die Hälfte dessen, was noch frei
 * ist. So verdrängt kein Programmheft die Seiten dahinter, und was gekürzt ist, sieht der Bewerter.
 */
export function pageRoom(chars = ASSESS_PAGES_CHARS) {
  let left = chars;
  const isFull = () => left / 2 < MIN_EXCERPT;
  return {
    /** So viele Zeichen der Seite passen hinein, 0 heißt nur als Link */
    take(length: number): number {
      const most = Math.floor(left / 2);
      const n = length <= most ? length : isFull() ? 0 : most;
      left -= n;
      return n;
    },
    /** Danach passt höchstens noch eine sehr kurze Seite hinein: Auch die Erkundung darf enden */
    isFull,
  };
}

/** „Region: Nürnberg (Gebiet: Stadt Nürnberg)“: Region mit Gebiet für die Nachrichten ans Modell (Plan 0050, S2c) */
export const regionLine = (region: RegionId): string =>
  `Region: ${REGIONS[region].name} (Gebiet: ${REGIONS[region].territory.label})`;

/**
 * „Weitere Regionen: Fürth (Gebiet: …)“: Ein Ort im Gebiet einer anderen Region zählt beim Aufnehmen auch, der Eintrag
 * bekommt dann deren Region (S3-Korrekturen, K3.2; ADR 0029, Nachtrag 2026-12-12)
 */
const otherRegionsLine = (region: RegionId): string[] => {
  const others = regionsOf(networkOf(region)).filter((r) => r !== region);
  if (others.length === 0) return [];
  return [
    `Weitere Regionen: ${others.map((r) => `${REGIONS[r].name} (Gebiet: ${REGIONS[r].territory.label})`).join("; ")}`,
  ];
};

/** Kandidat, wie `Find` in `lib/discover.ts` (strukturell, sonst entstünde ein Zyklus) */
interface FindLike {
  name: string;
  url: string;
  warum: string;
  quelle: string;
}

/** Seite ohne Ertrag aus dem ersten Beweis, für die Rückmeldung der zweiten Runde (E4.5) */
export interface Rueckmeldung {
  url: string;
  grund: string;
}

/** Was eine gelesene Seite verspricht, die nur unter den Links steht (`FindPage.rang`); der Prompt erklärt es */
const PROMISE: Readonly<Record<FindPage["rang"], string>> = {
  0: "weitere Seite des Anbieters",
  1: "weitere Seite mit Terminen für Kleine",
  2: "weitere Seite mit Kursen oder Terminen",
  3: "weitere gelesene Seite",
};

/** Links der Seiten und die Seiten, die nicht im Wortlaut dastehen, das Vielversprechendste zuerst */
function linkLines(pages: readonly FindPage[], shown: ReadonlySet<string>): string[] {
  const keyOf = (url: string) => normalizeUrl(url) ?? url;
  const links = new Map<string, { url: string; label: string; rang: FindPage["rang"] }>();
  for (const { url, label } of pages.flatMap((p) => p.links))
    if (normalizeUrl(url) && parseUrl(url) && !shown.has(keyOf(url)) && !links.has(keyOf(url)))
      links.set(keyOf(url), { url, label: label.replace(/\s+/g, " ").slice(0, 80), rang: 3 });
  for (const { url, rang } of pages) {
    if (shown.has(keyOf(url))) continue;
    const label = [links.get(keyOf(url))?.label, PROMISE[rang]].filter(Boolean).join(", ");
    links.set(keyOf(url), { url, label, rang });
  }
  return [...links.values()]
    .map((l) => ({ ...l, score: linkScore(l.url, l.label) }))
    .sort((a, b) => a.rang - b.rang || b.score - a.score)
    .map(({ label, url }) => `${label} -> ${url}`);
}

/**
 * Nachricht ans Bewerten (E4.2), so groß wie das Fenster des Modells (Plan 0102, Stufe 3): Region, Kandidat, die Seiten
 * als `## SEITE: <URL>`, das Wichtigste zuerst (`rang`, `pageRoom`), und die Links. Was nicht mehr hineinpasst, steht nur
 * als Link da. In der zweiten Runde (E4.5) dazu die Seiten, die keine Termine
 * lieferten. `share` verkleinert die Nachricht, wenn das Modell an der ganzen scheiterte.
 */
export function assessPagesMessage(
  find: FindLike,
  pages: readonly FindPage[],
  region: RegionId,
  o: { rueckmeldung?: readonly Rueckmeldung[]; share?: number } = {},
): string {
  const { rueckmeldung = [], share = 1 } = o;
  const head = [
    regionLine(region),
    ...otherRegionsLine(region),
    `Kandidat: ${find.name} (gefunden über ${find.quelle}: ${find.warum})`,
  ];
  const tail =
    rueckmeldung.length > 0
      ? [
          [
            "## RÜCKMELDUNG",
            "Im Ertragsbeweis lieferten diese Programmseiten keine Termine für Kinder von 0–3 Jahren:",
            ...rueckmeldung.map((r) => `- ${r.url} lieferte keine Termine (${r.grund})`),
          ].join("\n"),
        ]
      : [];
  const free = MAX_INPUT_CHARS * share - tail.join().length;
  const room = pageRoom(free * 0.75);
  const sections: string[] = [];
  const shown = new Set<string>();
  for (const p of pages.toSorted((a, b) => a.rang - b.rang)) {
    const section = `## SEITE: ${p.url}\n${p.text}`;
    const fits = room.take(section.length);
    if (fits === 0) continue;
    sections.push(fits < section.length ? `${section.slice(0, fits)}\n[… gekürzt]` : section);
    shown.add(normalizeUrl(p.url) ?? p.url);
  }
  const hidden = pages.length - sections.length;
  const text = [
    ...head,
    `Abgerufene Seiten: ${pages.length} (Fund-Seite zuerst${hidden > 0 ? `, ${hidden} davon nur unter den Links` : ""})`,
    ...sections,
    "## LINKS",
  ].join("\n\n");
  const all = linkLines(pages, shown);
  // Platz für den Hinweis auf die übrigen Links
  let left = free - text.length - 100;
  const last = all.findIndex((line) => {
    left -= line.length + 1;
    return left < 0;
  });
  const lines = last < 0 ? all : [...all.slice(0, last), `(${all.length - last} weitere Links passten nicht hinein)`];
  return [`${text}\n${lines.join("\n")}`, ...tail].join("\n\n");
}

/** Erlaubte Programmseiten (E4.2): Fund-URL, alle erkundeten Seiten und alle ihre Links */
export const allowedUrlsOfPages = (find: Pick<FindLike, "url">, pages: readonly FindPage[]): string[] => [
  ...new Set([find.url, ...pages.flatMap((p) => [p.url, ...p.links.map((l) => l.url)])]),
];

/**
 * Seiten ohne die Links, die robots.txt sperrt (`blocked`, Plan 0050, S3-Korrekturen, K1): Sie kommen weder in die
 * Nachricht ans Bewerten noch in die erlaubten Programmseiten. Die Seiten selbst sind abgerufen, also nicht gesperrt.
 */
export function withoutLinks(pages: readonly FindPage[], blocked: ReadonlySet<string>): FindPage[] {
  if (blocked.size === 0) return [...pages];
  return pages.map((p) => ({ ...p, links: p.links.filter((l) => !blocked.has(l.url)) }));
}

/**
 * Erste zwei Ziffern der Postleitzahlen im Umland jeder Region (Plan 0084, E3). Franken: Nürnberg, Fürth bis Schwabach,
 * Erlangen und Bad Windsheim; Düsseldorf mit Ratingen, Neuss und dem Kreis Mettmann; Oldenburg mit Ammerland und
 * Landkreis; Potsdam mit Berlin, Werder, Teltow und Falkensee.
 */
const PLZ_AREA: Readonly<Record<RegionId, string>> = {
  fuerth: "9[01]",
  nuernberg: "9[01]",
  duesseldorf: "4[0-2]",
  oldenburg: "2[67]",
  potsdam: "1[0-4]",
};

/**
 * „PLZ Ort“ nur im Adress-Kontext (Review 8, M1): nach einem Komma, nach „Straße Nr“ (auch in der Vorzeile) oder am
 * Zeilenanfang, dort aber nur mit Komma nach dem Ort („90547 Stein, Hirseweg 7“; „91301 Babyschwimmen“ allein nicht,
 * Arch-Review 3, Minor 2); davor keine Ziffer, kein „-“ und kein „/“ (Kurs- und Telefonnummern). Der Ort ist ein
 * Wort mit großem Anfangs- und sonst kleinen Buchstaben („PEKiP“ nicht), optional „Bad“, „St.“ oder „Sankt“ davor und
 * Teile mit Bindestrich, und danach endet die Angabe (Zeilenende oder Satzzeichen; „91234 Babymassage für …“ nicht). PLZ nur aus dem
 * Umland der Region (`PLZ_AREA`). Ein Termin weiter weg ist kein Fall für K4: Solche Orte nimmt das
 * Bewerten selbst auf (Prompt), und der Geocoder lässt sie als „außerhalb“ weg. Eine Gemeindeliste gibt es im Repo nicht;
 * sie wäre neue Pflege für denselben Zweck.
 */
const plzTown = (area: string) =>
  new RegExp(
    String.raw`(?:,|(?<=\p{L}\.?[ \t][1-9]\d{0,3}[a-z]?\s)|(^))[ \t]*(${area}\d{3})[ \t]+((?:(?:Bad|St\.|Sankt)[ \t]+)?\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)*)(?=[ \t]*(?:$|[,;.:()]))`,
    "gmu",
  );

/**
 * Wörter in Kleinschrift, mit Leerzeichen gerahmt, für den Vergleich ganzer Wörter („Fürther“ ist nicht „Fürth“);
 * ä/ö/ü/ß wie ae/oe/ue/ss („Nuernberg“, „Rosstal“; Arch-Review 3, Minor 3)
 */
const words = (s: string): string =>
  ` ${s
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .split(/[^\p{L}\d]+/u)
    .filter(Boolean)
    .join(" ")} `;

/**
 * Städte auf den Terminseiten ohne Ort im Eintrag (Plan 0050, S3-Korrekturen, K4): jede „PLZ Ort“ der Texte, deren PLZ
 * und Stadt (Teil vor dem Bindestrich) weder in einer Adresse des Bewertens noch als Gemeinde, Stadtteil oder Adresse
 * (`display`, mit PLZ) eines Geocoder-Treffers steht, verglichen auf ganze Wörter (Review 8, M2; Arch-Review 3, Minor 3). Die Extraktion legt Termine an fremden Orten sonst an den ersten
 * Ort (`prompt/extract.md`, „Hauptort“). Jede Stadt einmal, in der Reihenfolge der Texte.
 */
export function missingTowns(
  region: RegionId,
  texts: readonly string[],
  places: ReadonlyArray<{
    address: string;
    municipality?: string | null | undefined;
    district?: string | undefined;
    display?: string | undefined;
  }>,
): string[] {
  const known = places.flatMap((p) =>
    [p.address, p.municipality, p.district, p.display].flatMap((x) => (x ? [words(x)] : [])),
  );
  const out: string[] = [];
  const pattern = plzTown(PLZ_AREA[region]);
  for (const text of texts)
    for (const m of text.matchAll(pattern)) {
      const [, lineStart, plz = "", town = ""] = m;
      if (lineStart !== undefined && !/^[ \t]*,/.test(text.slice(m.index + m[0].length))) continue;
      const city = town.split("-")[0] ?? town;
      if (out.includes(city)) continue;
      if (known.some((k) => k.includes(` ${plz} `) || k.includes(words(city)))) continue;
      out.push(city);
    }
  return out;
}

/** Nächststärkeres Modell nach einer ungültigen Antwort (E4.2): Haiku → Sonnet → Opus; bei Opus noch einmal Opus */
export function strongerModel(model: string): string {
  if (/haiku/i.test(model)) return "sonnet";
  return "opus";
}

type Programm = Anbieter["programme"][number];
/** Programmseite, wie das Bewerten sie vorschlägt (Ausschnitt von `AssessEntry` in `lib/discover.ts`) */
export interface ProposedPage {
  url: string;
  kind: Programm["kind"];
  render?: "browser" | undefined;
  use: Programm["use"];
}

/**
 * Nur Programmseiten aus den erlaubten URLs (`allowed`: normalisiert) (Schutz vor Prompt-Injection: der Abruf folgt keiner vom Modell erfundenen
 * Adresse); jede andere als Hinweis.
 */
export function programmeOf(
  proposed: readonly ProposedPage[],
  allowed: ReadonlySet<string>,
): { programme: ProposedPage[]; notes: string[] } {
  const notes: string[] = [];
  const programme = proposed.filter((g) => {
    const n = normalizeUrl(g.url);
    if (n && allowed.has(n)) return true;
    notes.push(`Programmseite nicht auf der abgerufenen Seite verlinkt: ${g.url}`);
    return false;
  });
  return { programme, notes };
}

const NO_TERMINE = "keine abrufbare Terminseite (use: termine)";

/**
 * Zweite Runde (E4.5): Die neue Auswahl ersetzt nur die Programmseiten. Name, Orte und reservierte IDs bleiben aus der
 * ersten Runde (kein zweites Geocodieren); der `hint` für weggelassene Orte wandert an die neuen Terminseiten.
 */
export function replaceProgramme(
  entry: Anbieter,
  proposed: readonly ProposedPage[],
  allowedUrls: readonly string[],
): { ok: true; entry: Anbieter; notes: string[] } | { ok: false; grund: string } {
  const allowed = new Set(allowedUrls.flatMap((u) => normalizeUrl(u) ?? []));
  const { programme, notes } = programmeOf(proposed, allowed);
  if (!programme.some((g) => g.use === "termine")) return { ok: false, grund: NO_TERMINE };
  const hint = entry.programme.find((g) => g.use === "termine" && g.hint)?.hint;
  return {
    ok: true,
    notes,
    entry: {
      ...entry,
      programme: programme.map((g) => ({
        url: g.url,
        kind: g.kind,
        ...(g.render ? { render: g.render } : {}),
        use: g.use,
        ...(hint && g.use === "termine" ? { hint } : {}),
      })),
    },
  };
}

/** Eintrag ohne die genannten Terminseiten (Seiten ohne Ertrag, E4.4) */
export function withoutPages(entry: Anbieter, urls: readonly string[]): Anbieter {
  const drop = new Set(urls);
  return { ...entry, programme: entry.programme.filter((g) => g.use !== "termine" || !drop.has(g.url)) };
}

/** Angebot mit Ertrag (E4.4): des Anbieters, für 0–3, mit künftigem Termin */
export const yieldsFor = (o: Offer, providerId: string, now: string): boolean => {
  const t = Date.parse(now);
  return o.providerId === providerId && forUnderThree(o) && o.sessions.some((s) => Date.parse(s.start) >= t);
};

/**
 * Ertrag je Seite (E4.4): Eine Terminseite hat Ertrag, wenn der Build des Beweises aus ihrer Einheit (`seite:<URL>`,
 * Ursprung über `origins` und `unitOf`) mindestens ein Angebot für 0–3 mit künftigem Termin hat. Legen sich zwei
 * Seiten zu einem Angebot zusammen, zählt es nur bei einer; die andere ist ohne Ertrag (sie brachte nichts Neues).
 */
export function pageYield(
  entry: Anbieter,
  build: {
    offers: readonly Offer[];
    origins: Readonly<Record<string, string>>;
    unitOf: Readonly<Record<string, string>>;
    now: string;
  },
): { mit: string[]; ohne: string[] } {
  const units = new Set(
    build.offers
      .filter((o) => yieldsFor(o, entry.id, build.now))
      .flatMap((o) => {
        const batch = build.origins[o.id];
        const unit = batch === undefined ? undefined : build.unitOf[batch];
        return unit ? [unit] : [];
      }),
  );
  const pages = entry.programme.filter((g) => g.use === "termine");
  return {
    mit: pages.filter((g) => units.has(unitIdOf(g))).map((g) => g.url),
    ohne: pages.filter((g) => !units.has(unitIdOf(g))).map((g) => g.url),
  };
}
