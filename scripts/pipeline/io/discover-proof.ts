/**
 * Ertragsbeweis des Entdeckens (Plan 0032, E7.6; Plan 0050, E4.3–E4.5): Abruf nach dem neuen Eintrag, `refreshProvider`
 * wie im Nachtlauf in ein eigenes Verzeichnis je Kandidat, Build-Probelauf nur dieses Anbieters, `proveYield` und der
 * Ertrag je Seite (`pageYield`). Dazu der Neuaufbau der Rohdatei mit dem endgültigen Eintrag. Eigenes Modul, damit
 * `io/discover.ts` nur den Lauf ordnet.
 */
import { rmSync } from "node:fs";
import type { Anbieter, Offer } from "../../../src/domain/schema.ts";
import { toBerlinIso } from "../../../src/domain/time.ts";
import { batchesFromRaw, buildOffers } from "../lib/build-offers.ts";
import { proveYield } from "../lib/discover.ts";
import { pageYield, yieldsFor } from "../lib/discover-pages.ts";
import { type Termin, termineOf } from "../lib/eval-discover.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import type { FetchedProvider, FetchedUnit } from "../lib/fetch.ts";
import type { LookUp } from "../lib/found-places.ts";
import { createPlaceBook } from "../lib/place-book.ts";
import { providerStatus } from "../lib/raw.ts";
import { planFetch } from "../lib/select.ts";
import { unitIdOf } from "../lib/units.ts";
import type { fetchInputs } from "./fetch-inputs.ts";
import { readRaw } from "./files.ts";
import { refreshProvider } from "./refresh.ts";

/** Seite weg: der einzige Abruffehler, der etwas über den Kandidaten sagt (Plan 0050, E5) */
// nicht verankert: der Grund des Ertragsbeweises beginnt mit der URL (`lib/fetch.ts`, Arch-Review S1, M1)
export const GONE = /\bHTTP (404|410)\b/;

export interface ProofContext {
  /** Verzeichnis dieses Beweises (je Kandidat und Runde frisch, Plan 0050, E4.7) */
  dir: string;
  signal: AbortSignal;
  /** vor jeder Seite: Zeitbudget und Bremse des Laufs. Ein Eintrag kann beliebig viele Seiten haben (Plan 0102) */
  mayContinue: (own: readonly CallRecord[]) => boolean;
  freeDays: Record<string, string>;
  horizon: { from: string; to: string };
  today: string;
  /** „Jetzt“ mit Offset; Standard die Uhr */
  now?: (() => string) | undefined;
  keyParts: ExtractKeyParts;
  /** Ohne stünden alle Angebote einer neuen Stadt am Hauptort, und der Nachtlauf läse sie nicht noch einmal (Plan 0077) */
  lookUp: (region: Anbieter["region"]) => LookUp;
  deps: { extractor: Extractor; fetchInputs: typeof fetchInputs };
}

/** Terminseite ohne Ertrag mit Grund (Bericht, Rückmeldung der zweiten Runde) */
interface OhneErtrag {
  url: string;
  grund: string;
}

export type Proof =
  /**
   * `termine`: alle gebauten Termine für 0–3 mit Lage, für den Ertrag im Eval (Plan 0050, E6); `ohne`: Terminseiten
   * ohne Ertrag, die wegfallen (E4.4); `behalten`: Terminseiten, deren Abruf vorübergehend scheiterte (429, 5xx, Netz):
   * sie bleiben im Eintrag, der Nachtlauf versucht sie wieder (S3-Korrekturen, Review 8, M3); `fetched`: der Abruf,
   * für den Neuaufbau ohne neuen Abruf
   */
  | {
      kind: "ja";
      first: Offer;
      start: string;
      calls: CallRecord[];
      termine: Termin[];
      ohne: OhneErtrag[];
      behalten: OhneErtrag[];
      fetched: FetchedProvider;
    }
  | {
      kind: "nein";
      grund: string;
      calls: CallRecord[];
      /** keine Seite mit Ertrag, mindestens eine technisch gescheitert (Abruf außer 404/410, Extraktion): Klärfall (E5) */
      technisch?: true;
      termine?: Termin[];
      ohne?: OhneErtrag[];
    }
  | { kind: "abort"; abort: "auth" | "limit"; calls: CallRecord[] }
  | { kind: "abgebrochen"; calls: CallRecord[] };

/**
 * Abruffehler einer Einheit technisch? 404/410 (`dauerhaft`) und robots.txt (`gesperrt`) sagen etwas über die Seite,
 * alles andere (Netz, 5xx, Bot-Schutz, ohne Klasse) ist technisch (Plan 0050, S3-Korrekturen, K1).
 * Ohne Klasse entscheidet der Grund (`GONE`).
 */
const technicalFetch = (unit: Pick<FetchedUnit, "klasse" | "reason">): boolean =>
  unit.klasse === undefined ? !GONE.test(unit.reason ?? "") : unit.klasse === "voruebergehend";

/**
 * Abruffehler, den der Nachtlauf beim nächsten Mal wahrscheinlich übersteht: 429, 5xx, Zeitüberschreitung, Netz
 * (Arch-Review 3, Minor 1). Nur so eine Seite bleibt trotz Fehler im Eintrag (K1.4). 401/403, Bot-Schutz, ein leeres
 * PDF oder eine unerreichbare robots.txt sind zwar `voruebergehend`, blieben aber oft dauerhaft kaputt im Katalog und
 * fallen deshalb weg. Die Klasse kennt diese Unterscheidung nicht, und sie im Abruf einzuführen änderte den Nachtlauf;
 * daher entscheidet hier der Grund (`reasonOf` in `io/fetch-inputs.ts`, „HTTP 503 für …“, „fetch failed (ECONNRESET)“).
 * Reicht die Zeit des Laufs nicht (`paceDecision` in `lib/robots.ts`), liegt das nicht an der Seite: Sie bleibt im
 * Eintrag (Plan 0063, Arch-Review M-1). Ausgeschlossen sind nur Sperre und unerreichbare robots.txt.
 */
const RETRYABLE =
  /\bHTTP (?:429|5\d\d)\b|Zeitüberschreitung|fetch failed|\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_\w+)\b|Zeit des Laufs reicht nicht/;
const retryable = (unit: Pick<FetchedUnit, "klasse" | "reason">): boolean =>
  technicalFetch(unit) &&
  !/robots\.txt (?:sperrt|nicht erreichbar)/.test(unit.reason ?? "") &&
  RETRYABLE.test(unit.reason ?? "");

/**
 * Ertragsbeweis (E7.6): Abruf nach dem Eintrag, dann `proveFetched`. Der Gesamtstatus des Abrufs ist `fehler`, sobald
 * eine Seite scheitert (`assembleProvider`); er zählt deshalb nicht. Abgebrochen wird nur, wenn keine Terminseite
 * abrufbar war, sonst läuft der Beweis mit den übrigen Einheiten (S3-Korrekturen, K1).
 */
export async function proveEntry(entry: Anbieter, ctx: ProofContext): Promise<Proof> {
  const plan = planFetch([entry], { today: ctx.today });
  const fetched = await ctx.deps.fetchInputs(plan, [entry], ctx.today, { signal: ctx.signal });
  const input = fetched.inputs[entry.id];
  if (!input) return { kind: "nein", grund: "Programmseite nicht abrufbar: kein Abruf", calls: [], technisch: true };
  const termine = entry.programme.filter((g) => g.use === "termine");
  const unitOfPage = (g: { url: string }) => input.units.find((u) => u.id === unitIdOf(g));
  if (!termine.some((g) => unitOfPage(g)?.status === "ok")) {
    const failed = termine.flatMap((g) => {
      const u = unitOfPage(g);
      return u?.status === "fehler" ? [{ g, u }] : [];
    });
    // ohne gescheiterte Seite: nichts abgerufen (leer), das sagt nichts über den Kandidaten
    const technical = failed.length === 0 || failed.some((f) => technicalFetch(f.u));
    // Reichte nur die Zeit nicht mehr, sagt das nichts über die Seite
    if (technical && !ctx.mayContinue([])) return { kind: "abgebrochen", calls: [] };
    return {
      kind: "nein",
      grund: `Programmseite nicht abrufbar: ${
        // der Grund der Einheit beginnt mit ihrer URL (`assembleProvider`)
        failed.map((f) => f.u.reason ?? `${f.g.url}: Fehler`).join("; ") || (input.reason ?? input.status)
      }`,
      calls: [],
      ohne: failed.map((f) => ({ url: f.g.url, grund: `nicht abrufbar: ${f.u.reason ?? "Fehler"}` })),
      ...(technical ? { technisch: true as const } : {}),
    };
  }
  // Text für den Babybezug (`proveYield`): nur die gelungenen Einheiten; der Gesamttext ist bei `fehler` leer
  const text = input.units
    .filter((u) => u.status === "ok")
    .map((u) => u.text)
    .join("\n\n");
  return proveFetched(entry, { ...input, text }, ctx);
}

/**
 * Neuaufbau der Rohdatei mit dem endgültigen Eintrag (E4.3): derselbe Abruf, nur die Einheiten des Eintrags, in ein
 * frisches Verzeichnis. Der Katalogauszug nennt alle Seiten (`catalogExcerpt`): Fehlt eine, werden die übrigen neu
 * gelesen (Abweichung, Plan 0050, S3 – Umsetzung).
 */
export function rebuildEntry(entry: Anbieter, fetched: FetchedProvider, ctx: ProofContext): Promise<Proof> {
  const ids = new Set(entry.programme.map(unitIdOf));
  const units = fetched.units.filter((u) => ids.has(u.id));
  const pages = units.flatMap((u) => u.pages);
  return proveFetched(
    entry,
    {
      ...fetched,
      units,
      pages,
      text: units.map((u) => u.text).join("\n\n"),
    },
    ctx,
  );
}

/** `refreshProvider` wie im Nachtlauf, Build nur dieses Anbieters, `proveYield` und Ertrag je Seite */
async function proveFetched(entry: Anbieter, input: FetchedProvider, ctx: ProofContext): Promise<Proof> {
  const now = ctx.now?.() ?? toBerlinIso(new Date());
  // frisch für jeden Beweis: ein früher verworfener Kandidat mit derselben ID (oder ein früherer Lauf am selben Tag)
  // darf nicht als Vorstand gelten, sonst wären dessen Events der Beweis (Arch-Review S4, M1)
  rmSync(ctx.dir, { recursive: true, force: true });
  const r = await refreshProvider({
    provider: entry,
    lookUp: ctx.lookUp(entry.region),
    fetched: input,
    extractor: ctx.deps.extractor,
    signal: ctx.signal,
    mayContinue: ctx.mayContinue,
    keyParts: ctx.keyParts,
    freeDays: ctx.freeDays,
    today: ctx.today,
    now,
    rawDir: ctx.dir,
    outDir: ctx.dir,
  });
  if (r.kind === "abort") return { kind: "abort", abort: r.abort, calls: r.calls };
  // Eine Seite, die nicht mehr drankam, hat nicht „keinen Ertrag“: Der Beweis zählt nicht, der nächste Lauf holt ihn nach
  if (r.kind === "abgebrochen" || Object.values(r.units).includes("offen"))
    return { kind: "abgebrochen", calls: r.calls };
  const raw = readRaw(ctx.dir, entry.id);
  // Grund je Terminseite ohne Ertrag: Abruf, Extraktion oder kein passendes Angebot
  const why = (url: string): string => {
    const id = unitIdOf({ url });
    const unit = input.units.find((u) => u.id === id);
    if (unit?.status === "fehler") return `nicht abrufbar: ${unit.reason ?? "Fehler"}`;
    const state = raw ? raw.units[id] : undefined;
    if (state?.status === "fehler") return `Extraktion gescheitert: ${state.reason ?? "Fehler"}`;
    return "kein Angebot für 0–3 Jahre mit künftigem Termin";
  };
  // technisch gescheiterte Terminseiten: Abruf ohne 404/410 oder Extraktion im Fehler. Hat keine Seite Ertrag und
  // scheiterte eine davon technisch, ist der Beweis technisch (Klärfall, keine Verwerfung; Arch-Review S3, M2b)
  const termine = entry.programme.filter((g) => g.use === "termine");
  const technical = termine.flatMap((g) => {
    const id = unitIdOf(g);
    const unit = input.units.find((u) => u.id === id);
    const state = raw ? raw.units[id] : undefined;
    // ein Abruffehler steht auch im Zustand der Einheit; dort zählt nur seine Klasse (K1)
    const failed = unit?.status === "fehler" ? technicalFetch(unit) : state?.status === "fehler";
    return failed ? [g.url] : [];
  });
  const nein = (grund: string, extra: Pick<Extract<Proof, { kind: "nein" }>, "termine" | "ohne">): Proof =>
    technical.length > 0
      ? {
          kind: "nein",
          grund: `${grund} (technisch gescheitert: ${technical.map((u) => `${u} ${why(u)}`).join("; ")})`,
          calls: r.calls,
          technisch: true,
          ...extra,
        }
      : { kind: "nein", grund, calls: r.calls, ...extra };
  // nur eine frische Extraktion zählt als Beweis; einzelne Seiten im Fehler (`teilausfall`) fallen als ohne Ertrag weg
  if (!raw || (r.result !== "extrahiert" && r.result !== "teilausfall"))
    return nein(
      r.result === "leer"
        ? "keine Eingabe"
        : `Extraktion gescheitert: ${(raw && providerStatus(raw).reason) ?? r.result}`,
      { ohne: termine.map((g) => ({ url: g.url, grund: why(g.url) })) },
    );
  // Auch ein Ort mit noch offener Lage zählt: Sonst entschiede eine Störung des Geocoders über die Aufnahme
  const book = createPlaceBook({
    provider: entry,
    places: raw.places ?? [],
    lookUp: ctx.lookUp(entry.region),
    today: ctx.today,
  });
  const providers = [book.provider()];
  const { batches, extracted, unitOf } = batchesFromRaw({ [entry.id]: raw }, providers, {
    previous: undefined,
    horizon: ctx.horizon,
    freeDays: ctx.freeDays,
  });
  const { file, report } = buildOffers({
    batches,
    providers,
    catalog: [entry],
    previous: undefined,
    freeDays: ctx.freeDays,
    horizon: ctx.horizon,
    generatedAt: now,
    sources: {},
    perProviderStatus: true,
    extracted,
  });
  const offers = file?.offers ?? [];
  const merged = pageYield(entry, { offers, origins: report.origins, unitOf, now });
  // Legt der Build das Angebot einer Seite mit dem einer anderen zusammen, zählt es nur bei einer. Bringt die Seite
  // allein ein Angebot, hat sie trotzdem Ertrag und bleibt (S3-Korrekturen, K5: post-sv, Babyschwimmen)
  const solo = (url: string): boolean => {
    const unit = raw.units[unitIdOf({ url })];
    if (!unit || unit.events.length === 0) return false;
    const alone = batchesFromRaw({ [entry.id]: { ...raw, units: { [unitIdOf({ url })]: unit } } }, providers, {
      previous: undefined,
      horizon: ctx.horizon,
      freeDays: ctx.freeDays,
    });
    const built = buildOffers({
      batches: alone.batches,
      providers,
      catalog: [entry],
      previous: undefined,
      freeDays: ctx.freeDays,
      horizon: ctx.horizon,
      generatedAt: now,
      sources: {},
      perProviderStatus: true,
      extracted: alone.extracted,
    });
    return (built.file?.offers ?? []).some((o) => yieldsFor(o, entry.id, now));
  };
  const rescued = merged.ohne.filter(solo);
  const pagesYield = {
    mit: [...merged.mit, ...rescued],
    ohne: merged.ohne.filter((u) => !rescued.includes(u)),
  };
  // vorübergehend gescheiterter Abruf: kein Befund über die Seite, sie bleibt (Review 8, M3)
  const temporary = (url: string): boolean => {
    const unit = input.units.find((u) => u.id === unitIdOf({ url }));
    return unit?.status === "fehler" && retryable(unit);
  };
  const ohne = pagesYield.ohne.filter((u) => !temporary(u)).map((url) => ({ url, grund: why(url) }));
  const behalten = pagesYield.ohne.filter(temporary).map((url) => ({ url, grund: why(url) }));
  const yielded = proveYield(offers, entry.id, input.text, now);
  const found = termineOf(offers, entry.id, providers[0] ?? entry);
  if (yielded.ok)
    return {
      kind: "ja",
      first: yielded.first,
      start: yielded.start,
      calls: r.calls,
      termine: found,
      ohne,
      behalten,
      fetched: input,
    };
  // eine Seite mit Ertrag, aber kein Beweis (kein Babybezug im Text): sagt etwas über den Kandidaten
  return pagesYield.mit.length > 0
    ? { kind: "nein", grund: yielded.grund, calls: r.calls, termine: found, ohne }
    : nein(yielded.grund, { termine: found, ohne });
}
