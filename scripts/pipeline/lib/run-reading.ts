/**
 * Ablauf einer Lesung (Plan 0032, E4; Plan 0071, E6 und E7), rein: je Teil der Seite eine Antwort, höchstens eine
 * Nachbesserung, dann alles zusammengesetzt und geprüft. Bleiben auf einer großen Seite bekannte Angebote unbeantwortet,
 * fragt ein zweiter Durchgang gezielt nach ihnen. Den Modellaufruf liefert der Aufrufer (`io/extract.ts`).
 */
import type { Provider } from "../../../src/domain/schema.ts";
import {
  knownLabel,
  newLabel,
  type PlaceFinding,
  type PlacesBefore,
  type ReadAnswer,
  readAnswer,
  withFindsAt,
} from "./answer.ts";
import { checkOffers } from "./check-offers.ts";
import { complaintsOf, droppedLines, placeFinding } from "./complaints.ts";
import { type ComposeContext, type Composed, compose, type Placed } from "./compose.ts";
import { detailsAt, placeDetails, shownIn, withDetailSize } from "./details.ts";
import { type CallRecord, callRecordOf, type ExtractOutcome, type ExtractResult, type ModelReply } from "./extract.ts";
import { MAX_INPUT_CHARS } from "./fetch.ts";
import { formatRanges, NOTHING, toRanges } from "./lines.ts";
import { MAX_FEEDBACK_LINES, type Question, type ReadKind, readMessage, repairMessage } from "./message.ts";
import { isSection, type OfferState } from "./passages.ts";
import type { PlaceBook } from "./place-book.ts";
import { placeNotes } from "./place-evidence.ts";
import { type Reading, reasonsTo } from "./reading.ts";
import { settlePlaces } from "./settle-places.ts";
import { splitRows } from "./split.ts";
import { viewOf } from "./view.ts";

export interface ReadRequest extends Pick<ComposeContext, "horizon" | "freeDays"> {
  /** voller Katalogeintrag: gegen ihn wird die Antwort geprüft (Plan 0048, E3) */
  provider: Provider;
  /** Katalogauszug der Einheit für die Nachricht (`unitExcerpt`) */
  excerpt: Provider;
  reading: Reading;
  /** Text der Detailseiten; jeder Aufruf bekommt die zu seinen Zeilen (Plan 0087, E2) */
  details?: string | undefined;
  absent?: ComposeContext["absent"] | undefined;
  /** Zeichen je Teil (`splitRows`) */
  maxChars: number;
  model: string;
  fallbackModel: string;
  /** sieht nach, wenn ein Kurs für unter Dreijährige aussortiert bleibt (`droppedLines`); ist es das lesende, niemand */
  recheckModel: string;
  call: (model: string, user: string) => Promise<ModelReply>;
  /** Ortsbuch des Anbieters (Plan 0077, E2); ohne gilt `venueId`, auch wenn die Antwort einen anderen Ort nennt */
  places?: PlaceBook | undefined;
  /** wie in `ExtractInput` */
  isUnclear?: ((venueId: string) => boolean) | undefined;
  signal?: AbortSignal;
}

/** Womit eine Lesung endet, ohne dass es ein Ergebnis gibt */
type Stop = Exclude<ExtractOutcome, { kind: "ok" }>;
interface Judged {
  errors: string[];
  complaints: string[];
  /** Was am Ort auffällt: Einwände, die auch unter `complaints` stehen, und Fragen */
  places: PlaceFinding[];
  notes: string[];
  /** `droppedLines` */
  dropped: number[];
  answer?: ReadAnswer;
}

const questionsOf = ({ places }: Judged) => places.flatMap((p) => (p.kind === "frage" ? [p.text] : []));
/** Ist nach `a` mehr offen als nach `b`? Fragen zählen nur, wenn es gleich viele Einwände sind */
const leavesMore = (a: Judged, b: Judged) =>
  a.complaints.length === b.complaints.length
    ? questionsOf(a).length > questionsOf(b).length
    : a.complaints.length > b.complaints.length;

/** Einwände außer denen zu aussortierten Zeilen, davon gibt es je Zeile einen (`droppedLines`) */
const otherComplaints = ({ complaints, dropped }: Judged) => complaints.length - dropped.length;

const TOO_LARGE: Stop = { kind: "fehler", reason: "Ein Eintrag ist mit seinen Detailseiten zu groß" };
/** Eine Detailseite, deren Kurs auf der Liste niemand erkennt, geht mit jedem Teil mit; da hilft kein Aufteilen */
const TOO_MANY: Stop = { kind: "fehler", reason: "Detailseiten ohne Stelle auf der Liste sind zusammen zu groß" };

/** Beim zweiten Durchgang geht es nur um übrige Zeilen: wenig Umgebung, sonst stünde fast die ganze Seite wieder da */
const FOLLOW_UP_CONTEXT = 3;

/**
 * Zweiter Durchgang über dieselbe Seite: Was gefunden ist, steht zusammengefasst da, gefragt wird nach dem Rest.
 * `undefined`, wenn jede Zeile schon zu einem Angebot gehört; dann stehen die gesuchten nicht mehr da.
 */
function askAgain(
  { lines, layout, events, missed, isExcerptNew, isReread, vacant }: Reading,
  { offers, reasons, missing }: Composed,
): (Reading & { origins: number[]; readCount: number }) | undefined {
  const owned = new Set(offers.flatMap((o) => o.lines));
  const remains = new Set(
    lines.flatMap(({ key, text }, i) => (key === NOTHING || isSection(text) || owned.has(i + 1) ? [] : [i + 1])),
  );
  if (remains.size === 0 || missing.every((i) => missed?.has(i))) return undefined;
  const asked = missing.flatMap((i) => (missed?.has(i) ? [] : (events[i] ?? [])));
  const states: OfferState[] = [
    ...offers.map((o): OfferState => ({ kind: "unveraendert", lines: o.lines })),
    ...asked.map((): OfferState => ({ kind: "offen" })),
  ];
  return {
    lines,
    layout,
    events: [...offers.map((o) => o.event), ...asked],
    asked: new Set(asked.map((_, i) => offers.length + i)),
    // Sonst holte die Nachfrage zurück, was die Teile wegen eines neuen Hinweises aussortiert haben
    ...(isExcerptNew ? { isExcerptNew } : {}),
    ...(isReread ? { isReread } : {}),
    ...(vacant ? { vacant } : {}),
    origins: missing.filter((i) => !missed?.has(i)),
    readCount: offers.length,
    since: { comparison: { states, fresh: new Set(), remains }, reasons },
  };
}

export async function runReading(p: ReadRequest): Promise<ExtractResult> {
  const calls: CallRecord[] = [];
  const models = new Set<string>();
  const notes: string[] = [];
  let doubts = 0;
  /** Jeder Aufruf kann einen Ort finden, den der nächste schon kennt */
  const providerNow = () => p.places?.provider() ?? p.provider;
  /** … ohne die unklaren: Sie belegen nichts, und das Modell kennt sie nicht */
  const venuesNow = () => {
    const now = p.places?.providerForModel() ?? p.provider;
    return now.role === "anbieter" ? now.venues.filter((v) => !isUnclear(v.id)) : [];
  };
  const isUnclear = p.isUnclear ?? ((id: string) => p.places?.unclear.has(id) ?? false);
  const checked = () => ({ ...p, provider: providerNow(), isHidden: isUnclear });
  const context = (): ComposeContext => ({
    providerId: p.provider.id,
    provider: p.provider.name,
    horizon: p.horizon,
    freeDays: p.freeDays,
    details: p.details ?? "",
    absent: p.absent ?? { unknown: [], gone: [] },
    venues: venuesNow(),
    ...(p.places ? { waiting: p.places.waiting(), unclear: p.places.unclear } : {}),
  });

  const judge = async (
    output: unknown,
    question: Question,
    required: ReadonlySet<number>,
    before: PlacesBefore | undefined,
  ): Promise<Judged> => {
    const { reading, rows, part } = question;
    const shown = {
      numbers: new Set(rows.map((r) => r.n)),
      titles: reading.events.map((e) => e.title),
      required,
      isPart: part !== undefined,
    };
    const read = readAnswer(output, shown);
    if (!read.ok) return { errors: read.errors, complaints: [], places: [], notes: [], dropped: [] };
    const answer = await settlePlaces(read.answer, reading, p.details ?? "", p.places);
    return assess({ ...answer, ...(before ? { before } : {}) }, question, required);
  };

  /** Was gegen eine Antwort spricht, deren Orte feststehen */
  const assess = (answer: ReadAnswer, { reading, rows, part }: Question, required: ReadonlySet<number>): Judged => {
    const titles = reading.events.map((e) => e.title);
    const ctx = context();
    const state = compose([answer], reading, { ...ctx, isPart: part !== undefined });
    // Nur wonach dieser Aufruf fragte; auf einer Seite in Teilen steht ein bekanntes Angebot meist in einem anderen
    const gone = state.missing.flatMap((i) => {
      const event = required.has(i) ? reading.events[i] : undefined;
      return event ? [{ event, label: knownLabel(i, titles) }] : [];
    });
    const { isExcerptNew, lines: page } = reading;
    const unstated = [
      ...answer.events.flatMap((e, i) => (e.placeDoubt ? [`${newLabel(i, e.fields.title)}: ${e.placeDoubt}`] : [])),
      ...[...answer.known].flatMap(([i, r]) =>
        "placeDoubt" in r && r.placeDoubt ? [`${knownLabel(i, titles)}: ${r.placeDoubt}`] : [],
      ),
    ];
    const answered = {
      ...ctx,
      ...state,
      gone,
      rows,
      page,
      hints: p.provider.programme.flatMap((g) => g.hint ?? []),
      isExcerptNew,
      ...(answer.before ? { before: answer.before } : {}),
      unplaced: p.places ? [...unstated, ...state.unplaced] : [],
    };
    return {
      answer,
      errors: [...state.errors, ...checkOffers(state.offers, checked()).errors],
      complaints: complaintsOf(answered),
      places: state.offers.flatMap((o) => placeFinding(o, answered) ?? []),
      notes: state.notes,
      dropped: droppedLines(answered),
    };
  };

  /**
   * Ein Teil: eine Antwort, höchstens eine Nachbesserung, dann das Fallback-Modell. Sortiert eine gültige Antwort ein
   * Angebot für unter Dreijährige aus, sieht der Richter nach (Plan 0101, Nachtrag 4).
   */
  const askPart = async (
    question: Question,
    user: string,
    required: ReadonlySet<number>,
  ): Promise<ReadAnswer | Stop> => {
    const part = question.part && `${question.part.index}/${question.part.count}`;
    const attempt = async (
      step: "extract" | "fallback" | "recheck",
      model: string,
      message: string,
      before?: PlacesBefore,
    ) => {
      const reply = await p.call(model, message);
      const judged =
        reply.abort || reply.truncated || reply.output == null
          ? undefined
          : await judge(reply.output, question, required, before);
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
    const { errors = [], complaints = [], places = [], notes: hints = [] } = last.judged ?? {};
    const questions = last.judged ? questionsOf(last.judged) : [];
    if (errors.length + complaints.length + questions.length > 0) {
      // Zum Ort zuerst: Was davon nicht mehr in die Nachricht passt, dazu setzt auch der Code keinen
      const about = places.map((o) => o.text);
      const findings = [
        ...new Set([...errors, ...about, ...complaints]),
        ...hints.map((h) => `Hinweis, kein Fehler: ${h}`),
      ];
      // Schweigen kann das Modell nur zu dem, was in der Nachricht stand
      const shown = new Set(findings.slice(0, MAX_FEEDBACK_LINES));
      const before = places.map((o) => ({ ...o, isAsked: shown.has(o.text) }));
      last = await attempt("extract", p.model, repairMessage(user, last.reply.output, findings), before);
      stop = stopOf(last);
      if (stop && (stop.kind === "abort" || !best)) return stop;
      // Gelten beide Antworten, zählt die, nach der weniger offen ist, sonst die zweite
      if (last.valid && !(best?.judged && last.judged && leavesMore(last.judged, best.judged))) best = last;
    }
    if (!best && p.fallbackModel !== p.model) {
      last = await attempt("fallback", p.fallbackModel, user);
      stop = stopOf(last);
      if (stop) return stop;
      if (last.valid) best = last;
    }
    if (best?.judged?.answer) {
      models.add(best.model);
      let result = { ...best.judged, answer: best.judged.answer };
      const said: string[] = [];
      if (result.dropped.length > 0 && p.recheckModel !== best.model) {
        const { reply, judged, valid } = await attempt("recheck", p.recheckModel, user);
        if (reply.abort) return { kind: "abort", abort: reply.abort };
        const second = valid ? judged?.answer : undefined;
        const answer = second && withFindsAt(result.answer, second, result.dropped);
        const both = answer && assess(answer, question, required);
        // Ein Kurs, an dem dafür etwas anderes nicht stimmt, ist kein Gewinn
        const isBetter =
          both &&
          both.errors.length === 0 &&
          both.dropped.length < result.dropped.length &&
          otherComplaints(both) <= otherComplaints(result);
        if (isBetter) {
          models.add(p.recheckModel);
          result = { ...both, answer };
        }
        const outcome = !second
          ? "ohne gültige Antwort"
          : !answer
            ? "sieht dort kein weiteres Angebot für uns"
            : isBetter
              ? "Angebot gefunden"
              : "Angebot gefunden, aber es passt nicht zu seinen Zeilen, zählt nicht";
        said.push(`Zweiter Blick (${p.recheckModel}): ${outcome}`);
      }
      doubts += result.complaints.length;
      const open = [...result.complaints, ...questionsOf(result), ...said];
      notes.push(...open.map((c) => (part ? `Teil ${part}: ${c}` : c)));
      return result.answer;
    }
    const reason = last.judged
      ? `ungültig nach Wiederholung: ${last.judged.errors.slice(0, 3).join("; ")}`
      : `Fehler (${last.model}): ${last.reply.error ?? "keine Ausgabe"}`;
    return { kind: "fehler", reason };
  };

  /** Einmal durch die Seite; Teile, in denen es um nichts geht, gehen nicht ans Modell */
  const pass = async (reading: Reading, kind: ReadKind, context?: number): Promise<ReadAnswer[] | Stop> => {
    const placed = placeDetails(p.details ?? "", reading);
    const split = splitRows(withDetailSize(viewOf(reading, context), placed, p.maxChars), p.maxChars, reading.layout);
    notes.push(...split.notes);
    const parts = split.parts.filter((rows) => rows.some((r) => r.hot));
    const questions = parts.map((rows, i) => {
      const part = parts.length > 1 ? { index: i + 1, count: parts.length } : undefined;
      const question: Question = { kind, reading, rows, ...(part ? { part } : {}) };
      return {
        part,
        question,
        user: readMessage(question, { ...p, isUnclear, details: detailsAt(placed, shownIn(rows)) }),
      };
    });
    // Zu groß heißt gescheitert, nie gekürzt
    if (questions.some(({ user }) => user.length > MAX_INPUT_CHARS))
      return placed.some(({ at }) => at.size === 0) ? TOO_MANY : TOO_LARGE;
    const answers: ReadAnswer[] = [];
    for (const { part, question, user } of questions) {
      const where = part ? `Teil ${part.index}/${part.count}: ` : "";
      if (part && p.signal?.aborted) return { kind: "fehler", reason: `Lauf abgebrochen vor Teil ${part.index}` };
      // Auf mehrere Teile verteilt weiß keiner allein, ob ein Angebot fehlt
      // Zu einem Angebot, dessen Seite fehlt, muss keine Antwort kommen
      const expected = new Set([...reading.asked].filter((n) => !reading.missed?.has(n)));
      const required = kind === "Nachfrage" || !part ? expected : new Set<number>();
      const r = await askPart(question, user, required);
      if ("kind" in r) return r.kind === "fehler" ? { ...r, reason: where + r.reason } : r;
      answers.push(r);
    }
    return answers;
  };

  /** Alle Antworten zusammen, mit dem, was der Bericht dazu wissen soll */
  const settle = (answers: readonly ReadAnswer[], reading: Reading): Composed => {
    const ctx = context();
    const state = compose(answers, reading, ctx);
    const read = state.offers.filter((o) => o.answer !== undefined);
    const textOf = (o: Placed) => o.lines.map((n) => reading.lines[n - 1]?.text ?? "").join("\n");
    const places = placeNotes(
      read.map((o) => ({ title: o.event.title, text: textOf(o) })),
      venuesNow(),
    );
    // Nennt ein Teil den einen Ort und einer den anderen, sieht das keiner allein
    const spread =
      answers.length > 1 ? read.flatMap((o) => placeFinding(o, { ...ctx, page: reading.lines })?.text ?? []) : [];
    notes.push(...state.notes, ...places, ...spread.filter((text) => !notes.some((note) => note.endsWith(text))));
    return state;
  };

  let { reading } = p;
  let answers = await pass(reading, reading.since ? "Folgelesung" : "ganze Seite");
  if ("kind" in answers) return { outcome: answers, calls };
  let state = settle(answers, reading);
  const found = new Set(state.found);
  const again = answers.length > 1 && state.missing.length > 0 ? askAgain(reading, state) : undefined;
  if (again) {
    reading = again;
    answers = await pass(reading, "Nachfrage", FOLLOW_UP_CONTEXT);
    if ("kind" in answers) return { outcome: answers, calls };
    state = settle(answers, reading);
    for (const i of state.found) if (i >= again.readCount) found.add(again.origins[i - again.readCount] ?? -1);
  }
  const titles = reading.events.map((e) => e.title);
  notes.push(...state.missing.map((i) => `${knownLabel(i, titles)}: weg`));
  const { errors, warnings } = checkOffers(state.offers, checked());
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
      ...(found.size > 0 ? { found: [...found] } : {}),
      model: [...models].join("+"),
      ...(notes.length + warnings.length > 0 ? { warnings: [...notes, ...warnings] } : {}),
    },
    calls,
  };
}
