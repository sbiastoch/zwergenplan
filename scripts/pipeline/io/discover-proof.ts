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
import { pageYield } from "../lib/discover-pages.ts";
import { type Termin, termineOf } from "../lib/eval-discover.ts";
import type { CallRecord, ExtractKeyParts, Extractor } from "../lib/extract.ts";
import { isV2, providerStatus } from "../lib/raw.ts";
import type { FetchedProvider } from "../lib/refresh.ts";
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
  freeDays: Record<string, string>;
  horizon: { from: string; to: string };
  today: string;
  /** „Jetzt“ mit Offset; Standard die Uhr */
  now?: (() => string) | undefined;
  keyParts: ExtractKeyParts;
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
   * ohne Ertrag (E4.4); `fetched`: der Abruf, für den Neuaufbau ohne neuen Abruf
   */
  | {
      kind: "ja";
      first: Offer;
      start: string;
      calls: CallRecord[];
      termine: Termin[];
      ohne: OhneErtrag[];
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

/** Ertragsbeweis (E7.6): Abruf nach dem Eintrag, dann `proveFetched` */
export async function proveEntry(entry: Anbieter, ctx: ProofContext): Promise<Proof> {
  const fetched = await ctx.deps.fetchInputs(planFetch([entry], { today: ctx.today }), [entry], ctx.today);
  const input = fetched.inputs[entry.id];
  if (input?.status !== "ok")
    return {
      kind: "nein",
      grund: `Programmseite nicht abrufbar: ${input?.reason ?? input?.status ?? "kein Abruf"}`,
      calls: [],
      ...(GONE.test(input?.reason ?? "") ? {} : { technisch: true as const }),
    };
  return proveFetched(entry, input, ctx);
}

/**
 * Neuaufbau der Rohdatei mit dem endgültigen Eintrag (E4.3): derselbe Abruf, nur die Einheiten des Eintrags, in ein
 * frisches Verzeichnis. Der Auszug im Schlüssel nennt alle Seiten (`catalogExcerpt`): Fehlt eine Seite, extrahiert er
 * die übrigen neu (Abweichung, Plan 0050, S3 – Umsetzung).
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
      allowedUrls: units.flatMap((u) => u.allowedUrls),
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
    fetched: input,
    extractor: ctx.deps.extractor,
    signal: ctx.signal,
    keyParts: ctx.keyParts,
    freeDays: ctx.freeDays,
    today: ctx.today,
    now,
    rawDir: ctx.dir,
    outDir: ctx.dir,
  });
  if (r.kind === "abort") return { kind: "abort", abort: r.abort, calls: r.calls };
  if (r.kind === "abgebrochen") return { kind: "abgebrochen", calls: r.calls };
  const raw = readRaw(ctx.dir, entry.id);
  // Grund je Terminseite ohne Ertrag: Abruf, Extraktion oder kein passendes Angebot
  const why = (url: string): string => {
    const id = unitIdOf({ url });
    const unit = input.units.find((u) => u.id === id);
    if (unit?.status === "fehler") return `nicht abrufbar: ${unit.reason ?? "Fehler"}`;
    const state = raw && isV2(raw) ? raw.units[id] : undefined;
    if (state?.status === "fehler") return `Extraktion gescheitert: ${state.reason ?? "Fehler"}`;
    return "kein Angebot für 0–3 Jahre mit künftigem Termin";
  };
  // technisch gescheiterte Terminseiten: Abruf ohne 404/410 oder Extraktion im Fehler. Hat keine Seite Ertrag und
  // scheiterte eine davon technisch, ist der Beweis technisch (Klärfall, keine Verwerfung; Arch-Review S3, M2b)
  const termine = entry.programme.filter((g) => g.use === "termine");
  const technical = termine.flatMap((g) => {
    const id = unitIdOf(g);
    const unit = input.units.find((u) => u.id === id);
    const state = raw && isV2(raw) ? raw.units[id] : undefined;
    // ein Abruffehler steht auch im Zustand der Einheit; dort zählt nur der Grund des Abrufs
    const failed = unit?.status === "fehler" ? !GONE.test(unit.reason ?? "") : state?.status === "fehler";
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
  const { batches, extracted, unitOf } = batchesFromRaw({ [entry.id]: raw }, [entry], {
    previous: undefined,
    horizon: ctx.horizon,
    freeDays: ctx.freeDays,
  });
  const { file, report } = buildOffers({
    batches,
    providers: [entry],
    previous: undefined,
    freeDays: ctx.freeDays,
    horizon: ctx.horizon,
    generatedAt: now,
    sources: {},
    perProviderStatus: true,
    extracted,
  });
  const offers = file?.offers ?? [];
  const pagesYield = pageYield(entry, { offers, origins: report.origins, unitOf, now });
  const ohne = pagesYield.ohne.map((url) => ({ url, grund: why(url) }));
  const yielded = proveYield(offers, entry.id, input.text, now);
  const found = termineOf(offers, entry.id, entry);
  if (yielded.ok)
    return {
      kind: "ja",
      first: yielded.first,
      start: yielded.start,
      calls: r.calls,
      termine: found,
      ohne,
      fetched: input,
    };
  // eine Seite mit Ertrag, aber kein Beweis (kein Babybezug im Text): sagt etwas über den Kandidaten
  return pagesYield.mit.length > 0
    ? { kind: "nein", grund: yielded.grund, calls: r.calls, termine: found, ohne }
    : nein(yielded.grund, { termine: found, ohne });
}
