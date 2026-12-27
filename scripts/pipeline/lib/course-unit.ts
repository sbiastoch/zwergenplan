/**
 * Einheit mit festem Leser (Plan 0069, E4–E8; ADR 0047), rein bis auf die Frage, die der Aufrufer stellt: Kurse der
 * Seite → Antworten zu neuen Texten → Events. `io/refresh.ts` ruft sie an der Stelle des Extraktors; Einbruchschutz,
 * Rückhalten und ID-Gate gelten danach wie bei jeder Einheit.
 */
import type { Anbieter } from "../../../src/domain/schema.ts";
import { addMonths } from "../../../src/domain/time.ts";
import { answerKey, isCurrent, storeAnswers, type Texts } from "./answers.ts";
import { HORIZON_MONTHS } from "./build-offers.ts";
import { courseEvents, currentCourses, NO_ANSWER, verdictOf } from "./course-events.ts";
import type { Describe } from "./describe.ts";
import { checkExtraction, type ExtractKeyParts, type ExtractResult } from "./extract.ts";
import type { RawEvent } from "./raw.ts";
import { brokenPage, type CourseAnswer, coursesOf, type SourceCourse } from "./source-course.ts";

export interface ReadInput {
  provider: Anbieter;
  /** Version des Lesers (`readers.ts`); steht als `model` an der Einheit */
  reader: string;
  /** Seite der Einheit: `sourceUrl` der Events */
  url: string;
  allowedUrls: readonly string[];
  /** Ausgabe des Lesers (`renderCourses`) */
  text: string;
  /** Events der letzten Nacht (E8) */
  previous: readonly RawEvent[];
  texts: Texts;
  /** YYYY-MM-DD, Europe/Berlin */
  today: string;
  /** Abrufzeit mit Offset */
  now: string;
}

/** `texts` gilt auch bei Fehler und Abbruch: Was beantwortet ist, wird nicht noch einmal gefragt. */
type ReadResult = ExtractResult & { texts: Texts };

/** Was der Nachtlauf für Seiten mit festem Leser braucht (`createCourseReading` in `io/describe.ts`) */
export interface CourseReading {
  /** Prompt, Schema und Modell der Frage: Teile des Schlüssels dieser Einheiten */
  keyParts: ExtractKeyParts;
  /** Fassung der Frage (`questionVersion`) */
  version: string;
  read: (input: ReadInput, signal: AbortSignal) => Promise<ReadResult>;
}

/** Zeile für den Bericht, wenn Kurse nach der Antwort nicht oder nur vielleicht hierher gehören (E6) */
function noteOf(courses: readonly SourceCourse[], a: CourseAnswer): string | undefined {
  const [c] = courses;
  const { refused, unsure } = c ? verdictOf(c, a) : { unsure: [] };
  if (!c || (refused === undefined && unsure.length === 0)) return undefined;
  const what = refused === undefined ? `: ${unsure.join(", ")}` : ` erscheint nicht: ${refused}`;
  return `„${c.title}“ (${courses.map((x) => x.key).join(", ")})${what}${a.reason ? ` – ${a.reason}` : ""}`;
}

export async function readCourseUnit(
  p: ReadInput & {
    /** Fassung der Frage (`questionVersion`) */
    version: string;
    /** Modell der Frage */
    model: string;
    describe: Describe;
    signal: AbortSignal;
  },
): Promise<ReadResult> {
  const courses = currentCourses(coursesOf(p.text), p.provider, p.today);
  /** Kurse je Text: Viele Kurse tragen denselben, gefragt wird er einmal */
  const groups = new Map<string, SourceCourse[]>();
  for (const c of courses) groups.set(answerKey(c), [...(groups.get(answerKey(c)) ?? []), c]);
  const items = [...groups].flatMap(([key, [course]]) =>
    course && !isCurrent(p.texts[key], p.version) ? [{ key, course }] : [],
  );
  const asked = await p.describe({ providerId: p.provider.id, items }, p.signal);
  const by = { model: p.model, question: p.version, at: p.now, today: p.today };
  const texts = storeAnswers(p.texts, groups, asked.answers, by);
  const done = (outcome: ReadResult["outcome"]): ReadResult => ({ outcome, calls: asked.calls, texts });
  if (asked.outcome.kind === "abort") return done(asked.outcome);
  // Umstellung: Die Events der Vornacht tragen noch keine Nummer, ein Kurs ohne Antwort fände seines also nicht wieder
  const withoutKeys = p.previous.length > 0 && p.previous.every((e) => e.sourceKey === undefined);
  if (asked.outcome.kind === "fehler" && withoutKeys) return done(asked.outcome);

  // dieselbe Prüfung wie nach einer Extraktion: Ein ungültiges Event kostete sonst den Build der ganzen Nacht
  const check = (events: readonly RawEvent[]) =>
    checkExtraction(
      { events: events.map(({ providerId: _p, via: _v, keepIds: _k, ...e }) => e) },
      {
        provider: p.provider,
        allowedUrls: p.allowedUrls,
        candidates: [],
        horizon: { from: p.today, to: addMonths(p.today, HORIZON_MONTHS) },
        freeDays: {},
        text: p.text,
      },
    );
  const { events, problems, contradictions } = courseEvents({
    provider: p.provider,
    courses,
    sourceUrl: p.url,
    answerOf: (c) => texts[answerKey(c)],
    previous: p.previous,
    invalid: (e) => {
      const r = check([e]);
      return r.ok ? undefined : r.errors.join("; ");
    },
  });
  const broken = brokenPage(contradictions, courses.length);
  if (broken !== undefined) return done({ kind: "fehler", reason: broken });
  const checked = check(events.sort((a, b) => ((a.sourceKey ?? "") < (b.sourceKey ?? "") ? -1 : 1)));
  if (!checked.ok) return done({ kind: "fehler", reason: checked.errors.slice(0, 3).join("; ") });
  const open = new Set(problems.map((x) => x.key));
  const warnings = [
    ...(asked.outcome.kind === "fehler" ? [asked.outcome.reason] : []),
    ...[...asked.answers].flatMap(
      ([key, a]) =>
        noteOf(
          (groups.get(key) ?? []).filter((c) => !open.has(c.key)),
          a,
        ) ?? [],
    ),
    // Kurse ohne Antwort nennt schon der Grund darüber
    ...problems.flatMap((x) => (x.problem === NO_ANSWER ? [] : [`„${x.title}“ (${x.key}): ${x.problem}`])),
    ...checked.warnings,
  ];
  return done({
    kind: "ok",
    events: checked.events,
    model: p.reader,
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(problems.length > 0 ? { problems } : {}),
  });
}
