/**
 * Ablauf einer Lesung (Plan 0032, E4; Plan 0071, E6 und E7), rein: je Teil der Seite eine Antwort, höchstens eine
 * Nachbesserung, dann alles zusammengesetzt und geprüft. Bleiben auf einer großen Seite bekannte Angebote unbeantwortet,
 * fragt ein zweiter Durchgang gezielt nach ihnen. Den Modellaufruf liefert der Aufrufer (`io/extract.ts`).
 */
import type { Provider } from "../../../src/domain/schema.ts";
import { knownLabel, type ReadAnswer, readAnswer } from "./answer.ts";
import { checkOffers } from "./check-offers.ts";
import { complaintsOf, placesInstead } from "./complaints.ts";
import { type ComposeContext, type Composed, compose, type Placed } from "./compose.ts";
import { type CallRecord, callRecordOf, type ExtractOutcome, type ExtractResult, type ModelReply } from "./extract.ts";
import { formatRanges, NOTHING, toRanges } from "./lines.ts";
import { type Question, type ReadKind, readMessage, repairMessage } from "./message.ts";
import { isSection, type OfferState } from "./passages.ts";
import { placeNotes } from "./place-evidence.ts";
import { type Reading, reasonsTo } from "./reading.ts";
import { splitRows } from "./split.ts";
import { viewOf } from "./view.ts";

export interface ReadRequest extends Pick<ComposeContext, "horizon" | "freeDays"> {
  /** voller Katalogeintrag: gegen ihn wird die Antwort geprüft (Plan 0048, E3) */
  provider: Provider;
  /** Katalogauszug der Einheit für die Nachricht (`unitExcerpt`) */
  excerpt: Provider;
  reading: Reading;
  /** Text der Detailseiten; er geht mit jedem Teil mit (Plan 0070, E2) */
  details?: string | undefined;
  /** Zeichen je Teil (`splitRows`) */
  maxChars: number;
  model: string;
  fallbackModel: string;
  call: (model: string, user: string) => Promise<ModelReply>;
  signal?: AbortSignal;
}

/** Womit eine Lesung endet, ohne dass es ein Ergebnis gibt */
type Stop = Exclude<ExtractOutcome, { kind: "ok" }>;
interface Judged {
  errors: string[];
  complaints: string[];
  notes: string[];
  answer?: ReadAnswer;
  /** Angebote, bei denen ein Einwand den Ort betrifft */
  misplaced?: ReadAnswer["objected"];
}

/** Beim zweiten Durchgang geht es nur um übrige Zeilen: wenig Umgebung, sonst stünde fast die ganze Seite wieder da */
const FOLLOW_UP_CONTEXT = 3;

/**
 * Zweiter Durchgang über dieselbe Seite: Was gefunden ist, steht zusammengefasst da, gefragt wird nach dem Rest.
 * `undefined`, wenn jede Zeile schon zu einem Angebot gehört; dann stehen die gesuchten nicht mehr da.
 */
function askAgain({ lines, layout, events }: Reading, { offers, reasons, missing }: Composed): Reading | undefined {
  const owned = new Set(offers.flatMap((o) => o.lines));
  const remains = new Set(
    lines.flatMap(({ key, text }, i) => (key === NOTHING || isSection(text) || owned.has(i + 1) ? [] : [i + 1])),
  );
  if (remains.size === 0) return undefined;
  const asked = missing.flatMap((i) => events[i] ?? []);
  const states: OfferState[] = [
    ...offers.map((o): OfferState => ({ kind: "unveraendert", lines: o.lines })),
    ...asked.map((): OfferState => ({ kind: "offen" })),
  ];
  return {
    lines,
    layout,
    events: [...offers.map((o) => o.event), ...asked],
    asked: new Set(asked.map((_, i) => offers.length + i)),
    since: { comparison: { states, fresh: new Set(), remains }, reasons },
  };
}

export async function runReading(p: ReadRequest): Promise<ExtractResult> {
  const calls: CallRecord[] = [];
  const models = new Set<string>();
  const notes: string[] = [];
  let doubts = 0;
  const venues = p.provider.role === "anbieter" ? p.provider.venues : [];
  const ctx: ComposeContext = {
    providerId: p.provider.id,
    provider: p.provider.name,
    horizon: p.horizon,
    freeDays: p.freeDays,
    details: p.details ?? "",
    venues,
  };

  const judge = (
    output: unknown,
    { reading, rows }: Question,
    required: ReadonlySet<number>,
    objected: ReadAnswer["objected"],
  ): Judged => {
    const shown = { numbers: new Set(rows.map((r) => r.n)), titles: reading.events.map((e) => e.title), required };
    const read = readAnswer(output, shown);
    if (!read.ok) return { errors: read.errors, complaints: [], notes: [] };
    const answer = { ...read.answer, ...(objected ? { objected } : {}) };
    const state = compose([answer], reading, ctx);
    // Nur wonach dieser Aufruf fragte; auf einer Seite in Teilen steht ein bekanntes Angebot meist in einem anderen
    const gone = state.missing.flatMap((i) => {
      const event = required.has(i) ? reading.events[i] : undefined;
      return event ? [{ event, label: knownLabel(i, shown.titles) }] : [];
    });
    const about = { gone, rows, page: reading.lines, today: p.horizon.from };
    const answered = { ...ctx, ...state, ...about, ...(objected ? { objected } : {}) };
    const misplaced = state.offers.filter((o) => o.answer && placesInstead(o, answered).length > 0);
    return {
      answer,
      errors: [...state.errors, ...checkOffers(state.offers, p).errors],
      complaints: complaintsOf(answered),
      notes: state.notes,
      misplaced: new Set(misplaced.map((o) => o.label)),
    };
  };

  /** Ein Teil: eine Antwort, höchstens eine Nachbesserung, dann das Fallback-Modell */
  const askPart = async (question: Question, required: ReadonlySet<number>): Promise<ReadAnswer | Stop> => {
    const user = readMessage(question, p);
    const part = question.part && `${question.part.index}/${question.part.count}`;
    const attempt = async (
      step: "extract" | "fallback",
      model: string,
      message: string,
      objected?: ReadAnswer["objected"],
    ) => {
      const reply = await p.call(model, message);
      const judged =
        reply.abort || reply.truncated || reply.output == null
          ? undefined
          : judge(reply.output, question, required, objected);
      const result = reply.abort
        ? "abort"
        : reply.truncated
          ? "truncated"
          : !judged
            ? "error"
            : judged.errors.length > 0
              ? "invalid"
              : "ok";
      calls.push({ ...callRecordOf(step, p.provider.id, model, reply, result), ...(part ? { part } : {}) });
      return { reply, judged, model, valid: result === "ok" };
    };
    type Attempt = Awaited<ReturnType<typeof attempt>>;
    const stopOf = ({ reply, model }: Attempt): Stop | undefined =>
      reply.abort
        ? { kind: "abort", abort: reply.abort }
        : reply.truncated
          ? { kind: "fehler", reason: `Ausgabe abgeschnitten (${model})` }
          : undefined;

    let last = await attempt("extract", p.model, user);
    let stop = stopOf(last);
    if (stop) return stop;
    let best = last.valid ? last : undefined;
    const { errors = [], complaints = [], notes: hints = [], misplaced } = last.judged ?? {};
    if (errors.length + complaints.length > 0) {
      const findings = [...errors, ...complaints, ...hints.map((h) => `Hinweis, kein Fehler: ${h}`)];
      last = await attempt("extract", p.model, repairMessage(user, last.reply.output, findings), misplaced);
      stop = stopOf(last);
      if (stop && (stop.kind === "abort" || !best)) return stop;
      // Gelten beide Antworten, zählt die mit weniger Einwänden
      if (last.valid && (last.judged?.complaints.length ?? 0) <= (best ? complaints.length : Infinity)) best = last;
    }
    if (!best && p.fallbackModel !== p.model) {
      last = await attempt("fallback", p.fallbackModel, user);
      stop = stopOf(last);
      if (stop) return stop;
      if (last.valid) best = last;
    }
    if (best?.judged?.answer) {
      models.add(best.model);
      doubts += best.judged.complaints.length;
      notes.push(...best.judged.complaints.map((c) => (part ? `Teil ${part}: ${c}` : c)));
      return best.judged.answer;
    }
    const reason = last.judged
      ? `ungültig nach Wiederholung: ${last.judged.errors.slice(0, 3).join("; ")}`
      : `Fehler (${last.model}): ${last.reply.error ?? "keine Ausgabe"}`;
    return { kind: "fehler", reason };
  };

  /** Einmal durch die Seite; Teile, in denen es um nichts geht, gehen nicht ans Modell */
  const pass = async (reading: Reading, kind: ReadKind, context?: number): Promise<ReadAnswer[] | Stop> => {
    const split = splitRows(viewOf(reading, context), p.maxChars, reading.layout);
    notes.push(...split.notes);
    const parts = split.parts.filter((rows) => rows.some((r) => r.hot));
    const answers: ReadAnswer[] = [];
    for (const [i, rows] of parts.entries()) {
      const part = parts.length > 1 ? { index: i + 1, count: parts.length } : undefined;
      const where = part ? `Teil ${part.index}/${part.count}: ` : "";
      if (part && p.signal?.aborted) return { kind: "fehler", reason: `Lauf abgebrochen vor Teil ${part.index}` };
      // Auf mehrere Teile verteilt weiß keiner allein, ob ein Angebot fehlt
      const required = kind === "Nachfrage" || !part ? reading.asked : new Set<number>();
      const r = await askPart({ kind, reading, rows, ...(part ? { part } : {}) }, required);
      if ("kind" in r) return r.kind === "fehler" ? { ...r, reason: where + r.reason } : r;
      answers.push(r);
    }
    return answers;
  };

  /** Alle Antworten zusammen, mit dem, was der Bericht dazu wissen soll */
  const settle = (answers: readonly ReadAnswer[], reading: Reading): Composed => {
    const state = compose(answers, reading, ctx);
    const read = state.offers.filter((o) => o.answer !== undefined);
    const textOf = (o: Placed) => o.lines.map((n) => reading.lines[n - 1]?.text ?? "").join("\n");
    const places = placeNotes(
      read.map((o) => ({ title: o.event.title, text: textOf(o) })),
      venues,
    );
    notes.push(...state.notes, ...places);
    return state;
  };

  let { reading } = p;
  let answers = await pass(reading, reading.since ? "Folgelesung" : "ganze Seite");
  if ("kind" in answers) return { outcome: answers, calls };
  let state = settle(answers, reading);
  const again = answers.length > 1 && state.missing.length > 0 ? askAgain(reading, state) : undefined;
  if (again) {
    reading = again;
    answers = await pass(reading, "Nachfrage", FOLLOW_UP_CONTEXT);
    if ("kind" in answers) return { outcome: answers, calls };
    state = settle(answers, reading);
  }
  const titles = reading.events.map((e) => e.title);
  notes.push(...state.missing.map((i) => `${knownLabel(i, titles)}: weg`));
  const { errors, warnings } = checkOffers(state.offers, p);
  if (state.errors.length + errors.length > 0)
    return {
      outcome: {
        kind: "fehler",
        reason: `zusammen ungültig: ${[...state.errors, ...errors].slice(0, 3).join("; ")}`,
      },
      calls,
    };
  return {
    outcome: {
      kind: "ok",
      events: state.offers.map((o) => o.event),
      at: state.offers.map((o) => formatRanges(toRanges(o.lines))),
      other: reasonsTo(state.reasons),
      ...(doubts > 0 ? { doubts } : {}),
      model: [...models].join("+"),
      ...(notes.length + warnings.length > 0 ? { warnings: [...notes, ...warnings] } : {}),
    },
    calls,
  };
}
