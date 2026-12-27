/**
 * Was Code aus der Fundstelle eines Angebots liest (Plan 0071, E8), rein: die Termine einer Kalenderreihe, die Seite, auf
 * der es steht, und den Link. Das Modell muss davon nichts abschreiben.
 */
import { z } from "zod";
import { SOURCES, type Source } from "./candidate.ts";
import type { RawEvent } from "./raw.ts";
import type { Reading } from "./reading.ts";
import { dateLine, isSeriesHead, isTimed, parseDateLine, type When } from "./series.ts";
import { headersOf } from "./split.ts";

/** Was aus dem Kopf einer Reihe zählt: `URL` im Kalender, das Übrige bei Kandidaten */
const Head = z.object({
  detailUrl: z.string().optional().catch(undefined),
  URL: z.string().optional().catch(undefined),
  ticketUrl: z.string().optional().catch(undefined),
  source: z.enum(SOURCES).optional().catch(undefined),
});
type Head = z.infer<typeof Head>;

function parseHead(line: string): Head {
  try {
    return Head.parse(JSON.parse(line));
  } catch {
    return {};
  }
}

/** Sammelkalender nummerieren jeden Termin: Zwei Links, die sich nur in Zahlen unterscheiden, meinen dasselbe Angebot */
const withoutNumbers = (url: string) => url.replace(/\d+/g, "#");

export interface SourceFields {
  /**
   * Termine der Reihe, wenn die Fundstelle Terminzeilen mit Uhrzeit nennt; sonst gilt, was das Modell gelesen hat.
   * `earlier` sind Termine bis heute, die der Kalender vielleicht schon weglässt
   */
  schedule: (lines: readonly number[], earlier?: readonly When[]) => RawEvent["schedule"] | undefined;
  /** Seite über der Fundstelle, bei einem Kandidaten seine eigene Adresse und der Sammelkalender, aus dem er kommt */
  origin: (lines: readonly number[]) => { sourceUrl: string; via?: Source };
  /** Link, der zum ersten Termin von heute passt; ein anderer als der im Kalender bleibt, wie er ist */
  url: (current: string, lines: readonly number[]) => string;
}

export function sourceFields({ lines: page, layout }: Pick<Reading, "lines" | "layout">): SourceFields {
  const texts = page.map((l) => l.text);
  const headers = headersOf(texts, layout);
  const textOf = (n: number) => texts[n - 1] ?? "";

  /** Köpfe der Reihen, zu denen die Zeilen gehören */
  const headsOf = (lines: readonly number[]): Head[] => {
    const heads = new Set<number>();
    for (const n of lines) {
      if (isSeriesHead(textOf(n))) heads.add(n);
      else if (parseDateLine(textOf(n))) heads.add(texts.findLastIndex((t, i) => i < n && isSeriesHead(t)) + 1);
    }
    return [...heads].map((n) => parseHead(textOf(n)));
  };

  return {
    schedule: (lines, earlier = []) => {
      const days = lines.flatMap((n) => parseDateLine(textOf(n)) ?? []);
      if (days.length === 0 || !days.every(isTimed)) return undefined;
      const unique = new Map([...earlier, ...days].map((d) => [dateLine(d), d]));
      return { kind: "dates", dates: [...unique.values()].sort((a, b) => a.start.localeCompare(b.start)) };
    },
    origin: (lines) => {
      const first = Math.min(...lines);
      if (headers.candidates === undefined || first <= headers.candidates) {
        const page = headers.pages.findLastIndex((at) => at < first);
        return { sourceUrl: layout.pageUrls[Math.max(page, 0)] ?? "" };
      }
      const [head] = headsOf(lines);
      return { sourceUrl: head?.detailUrl ?? "", ...(head?.source ? { via: head.source } : {}) };
    },
    url: (current, lines) => {
      const links = headsOf(lines).flatMap((h) => [h.detailUrl, h.URL, h.ticketUrl].flatMap((link) => link ?? []));
      if (links.includes(current)) return current;
      return links.find((link) => withoutNumbers(link) === withoutNumbers(current)) ?? current;
    },
  };
}
