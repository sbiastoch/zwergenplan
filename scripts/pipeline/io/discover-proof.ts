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
      /** Abruf gescheitert, keine Seite extrahiert: Klärfall (Plan 0050, E5) */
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
  // keine Seite extrahiert, alle nicht abrufbar (außer 404/410): technisch, Klärfall
  const termineUnits = input.units.filter((u) =>
    entry.programme.some((g) => g.use === "termine" && unitIdOf(g) === u.id),
  );
  const technisch =
    termineUnits.length > 0 && termineUnits.every((u) => u.status === "fehler" && !GONE.test(u.reason ?? ""));
  // nur eine frische Extraktion zählt als Beweis
  if (!raw || r.result !== "extrahiert")
    return {
      kind: "nein",
      grund:
        r.result === "leer"
          ? "keine Eingabe"
          : `Extraktion gescheitert: ${(raw && providerStatus(raw).reason) ?? r.result}`,
      calls: r.calls,
      ...(technisch ? { technisch: true as const } : {}),
      ohne: entry.programme.filter((g) => g.use === "termine").map((g) => ({ url: g.url, grund: why(g.url) })),
    };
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
  const ohne = pageYield(entry, { offers, origins: report.origins, unitOf, now }).ohne.map((url) => ({
    url,
    grund: why(url),
  }));
  const yielded = proveYield(offers, entry.id, input.text, now);
  const termine = termineOf(offers, entry.id, entry);
  return yielded.ok
    ? { kind: "ja", first: yielded.first, start: yielded.start, calls: r.calls, termine, ohne, fetched: input }
    : { kind: "nein", grund: yielded.grund, calls: r.calls, termine, ohne };
}
