/**
 * Was eine offene Seite nach einem Klick anfragt (Plan 0103, E4), rein: worauf der Lauf wartet, und ob eine gescheiterte
 * Anfrage heißt, dass die Liste nicht weiterkam. Welche Anfrage die Liste ist, sagt niemand; deshalb zählt jede einzeln,
 * und als Nebengeräusch gilt nur, was bei einem Klick mit neuen Terminen fehlte.
 */

import { CACHE_BREAKER } from "./normalize.ts";

/** Anfrage der offenen Seite: `xhr`, `fetch`, ein Skript oder ein Dokument */
export interface SeenRequest {
  url: string;
  method: string;
  body?: string;
  /** lädt ein anderes Dokument in das Fenster */
  isMove: boolean;
  /** `gescheitert`: auch HTTP ab 400; `gesperrt`: gar nicht erst gesendet; `abgebrochen`: von der Seite selbst */
  state: "offen" | "beantwortet" | "gescheitert" | "gesperrt" | "abgebrochen";
  reason?: string;
  /** HTTP-Status der Antwort */
  status?: number;
  /** Der Lauf fragt noch `robots.txt`; das zählt nicht zur Wartezeit nach einem Klick */
  isHeld?: boolean;
  /** So viele Anfragen hatten begonnen, als sie endete */
  endedAt?: number;
}

/** Warum eine Seite der Liste fehlt */
export const reasonOf = (r: SeenRequest): string => r.reason ?? "keine Antwort nach dem Klick";

/** So oft bekam eine Seite zwischen zwei Klicks auf dieselbe Frage schon Antwort, wenn sie dauernd nachfragt */
const REPEATS = 2;

/** `action=mehr_laden`, `LoadEvents`: Worte sagen, worum es geht; Zahlen, Daten und Kennungen wechseln mit jeder Seite */
const isWord = (value: string) => /^\p{L}[\p{L}_.-]{0,40}$/u.test(value);

function fieldsOf(body: string): Array<[string, string]> {
  if (/^\s*[[{]/.test(body)) {
    try {
      const data: unknown = JSON.parse(body);
      const first: unknown = Array.isArray(data) ? data[0] : data;
      return Object.entries(first ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : ""]);
    } catch {
      return [];
    }
  }
  const parts = [...body.matchAll(/name="([^"]*)"\r?\n\r?\n([^\r\n]*)/g)];
  if (parts.length > 0) return parts.map((m) => [m[1] ?? "", m[2] ?? ""]);
  return [...new URLSearchParams(body)];
}

/**
 * Stelle, an die eine Anfrage geht: Seite 2 und Seite 3 kommen von derselben, „mehr laden“ und ein Zähler von zweien,
 * auch wenn beide `/wp-admin/admin-ajax.php` heißen
 */
export function sourceOf({ url, method, body }: Pick<SeenRequest, "url" | "method" | "body">): string {
  const { host, pathname, searchParams } = new URL(url);
  const fields = [...searchParams, ...fieldsOf(body ?? "")].map(([k, v]) => (isWord(v) ? `${k}=${v}` : k));
  return `${method} ${host}${pathname.replace(/\d+/g, "0")} ${[...new Set(fields)].sort().join("&")}`;
}

/** Dieselbe Anfrage noch einmal, bis auf einen Zeitstempel. „start=1767225600“ ist keiner: So blättert mancher Kalender */
const exactOf = (r: SeenRequest) => `${r.method} ${r.url} ${r.body ?? ""}`.replace(CACHE_BREAKER, "$1");

/**
 * Brachte der Klick die nächste Seite? „vielleicht“ ist ein neuer Tag oder ein paar neue Zeilen: Den Kopf „18.01. –
 * 24.01.“ stellt manches Skript um, bevor die Liste da ist. „sicher“ sind so viele neue Worte, wie ein Kurs hat
 */
export type News = "nichts" | "vielleicht" | "sicher";

/** So zeigt mancher Server, dass hinter der letzten Seite keine mehr kommt */
const PAST_END: ReadonlySet<number | undefined> = new Set([400, 404, 410]);

/**
 * `requests` wächst, während der Browser läuft; `begin` heißt: Jetzt kommt der nächste Klick. `host` ist der der Seite
 */
export function requestLog(requests: readonly SeenRequest[], host: string) {
  /** Stellen, die bei einem erfolgreichen Klick antworteten, mit allem, was sie gefragt wurden: Eine davon ist die Liste */
  const sources = new Map<string, { url: string; asked: Set<string> }>();
  /** Stellen, die bei einem Klick mit neuen Terminen fehlten, etwa eine gesperrte Statistik */
  const noise = new Set<string>();
  /** Fragen, die eine Seite von selbst immer wieder stellt */
  const polls = new Set<string>();
  /** Was bei einem Klick mit neuen Terminen fehlte: sicher eine Lücke auf der Website selbst, oder nur vielleicht */
  const doubts: { firm?: string; weak?: string } = {};
  let since = 0;
  /** Klicks, die etwas Neues brachten */
  let turned = 0;

  const findPolls = () => {
    const rows = requests.slice(since).map((r, i) => ({ r, at: since + i, exact: exactOf(r), key: sourceOf(r) }));
    for (const { r, at, exact, key } of rows) {
      // Nach einer Antwort: Wer nach einem Fehler noch einmal fragt, will die Liste. Ein Dokument fragt nie von selbst
      const before = rows.filter((b) => b.exact === exact && b.r.state === "beantwortet" && (b.r.endedAt ?? at) <= at);
      if (!r.isMove && !sources.has(key) && before.length >= REPEATS) polls.add(exact);
    }
  };
  const sinceClick = () => {
    findPolls();
    return requests
      .slice(since)
      .map((r, i) => ({ r, at: since + i, key: sourceOf(r) }))
      .filter(({ r }) => !polls.has(exactOf(r)));
  };
  /**
   * Ohne Antwort, auch nicht auf einen neuen Versuch: dieselbe Frage oder eine, die erst danach kam. Fragt die Seite nach
   * zwei Räumen zugleich, sind es zwei, auch wenn beide an dieselbe Stelle gehen
   */
  const missing = () => {
    const all = sinceClick();
    return all.filter(({ r, key }, i) => {
      if (r.state === "beantwortet" || (noise.has(key) && !sources.has(key))) return false;
      const isRetry = (o: (typeof all)[number]) =>
        exactOf(o.r) === exactOf(r) || r.state === "abgebrochen" || (r.endedAt !== undefined && o.at >= r.endedAt);
      return !all.slice(i + 1).some((o) => o.key === key && o.r.state === "beantwortet" && isRetry(o));
    });
  };
  /** Dieselbe Frage wurde schon einmal beantwortet: ein Zähler, denn die Liste fragt jedes Mal nach einer anderen Seite */
  const isRepeat = (r: SeenRequest): boolean => {
    const exact = exactOf(r);
    return requests.slice(0, requests.indexOf(r)).some((b) => b.state === "beantwortet" && exactOf(b) === exact);
  };
  const worstOf = (left: ReadonlyArray<{ r: SeenRequest }>): SeenRequest | undefined =>
    (["gesperrt", "gescheitert", "abgebrochen", "offen"] as const).flatMap(
      (state) => left.find(({ r }) => r.state === state)?.r ?? [],
    )[0];
  /** Lieferte in diesem Klick eine Stelle, die jedes Mal etwas anderes gefragt wird, fehlt höchstens ein Zähler */
  const cameThrough = () =>
    sinceClick().some(({ r, key }) => r.state === "beantwortet" && sources.has(key) && !isRepeat(r));

  return {
    begin(): void {
      since = requests.length;
    },
    /** Läuft noch etwas, auf das es ankommt? */
    isWaiting: (): boolean => missing().some(({ r }) => r.state === "offen"),
    /** Bekam die Seite auf eine neue Frage Antwort? Dann kommt vielleicht gleich noch, was sie daraus macht */
    isAnswered: (): boolean => sinceClick().some(({ r }) => r.state === "beantwortet" && !isRepeat(r)),
    /** Das Dokument, das der Klick zuletzt laden wollte */
    move: (): SeenRequest | undefined => requests.slice(since).findLast((r) => r.isMove),
    /**
     * Die Anfrage, deretwegen eine Seite fehlt. Brachte der Klick etwas Neues, zählt nur eine Stelle, die schon einmal
     * lieferte: Von zwei Quellen einer Liste kann eine ausfallen
     */
    failed(news: News): SeenRequest | undefined {
      const left = missing();
      if (news === "nichts") return worstOf(cameThrough() ? left.filter(({ r }) => !isRepeat(r)) : left);
      return worstOf(left.filter(({ r, key }) => sources.has(key) && r.state !== "abgebrochen" && !isRepeat(r)));
    },
    /** Heißt der Fehler, dass die Seiten zu Ende sind? Nur bei einer Stelle, die schon einmal lieferte */
    isPastEnd: (r: SeenRequest): boolean => PAST_END.has(r.status) && sources.has(sourceOf(r)),
    /** Der Klick gelang */
    learn(news: News): void {
      const left = missing();
      // Bisher kam die Liste von einer bekannten Stelle, diesmal schwieg sie
      const isSilent = sources.size > 0 && !cameThrough();
      for (const { r, key } of sinceClick()) {
        if (r.state !== "beantwortet") continue;
        const { url, asked } = sources.get(key) ?? { url: r.url, asked: new Set() };
        sources.set(key, { url, asked: asked.add(exactOf(r)) });
      }
      if (news === "nichts") return;
      turned++;
      for (const { r, key } of left) {
        noise.add(key);
        // Antwortet die Website selbst mit einem Fehler, fehlt vielleicht jedes Mal ein Teil der Liste
        const isOwn = new URL(r.url).host === host;
        if ((isOwn && r.status !== undefined) || (news === "vielleicht" && isSilent)) doubts.firm ??= reasonOf(r);
        // Zeigte der Klick, was schon mitkam, war das Gesperrte vielleicht die Seite danach
        else if (news === "vielleicht" || isOwn) doubts.weak ??= reasonOf(r);
      }
    },
    /**
     * Fehlte bei jedem Klick etwas, das vielleicht die Liste war? Nicht, wenn eine andere Stelle bei jedem Klick, der
     * etwas brachte, nach einer anderen Seite gefragt wurde und antwortete: Dann war sie es, und es fehlte eine Statistik
     */
    doubt(): string | undefined {
      const isProven = turned > 1 && [...sources.values()].some(({ asked }) => asked.size >= turned);
      return doubts.firm ?? (isProven ? undefined : doubts.weak);
    },
    /** Je Host eine Adresse, von der die Liste kommen kann */
    hosts: (): string[] => [...new Map([...sources.values()].map(({ url }) => [new URL(url).host, url])).values()],
  };
}
