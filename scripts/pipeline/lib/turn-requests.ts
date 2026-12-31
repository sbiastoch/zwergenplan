/**
 * Was eine offene Seite nach einem Klick anfragt (Plan 0103, E4), rein: worauf der Lauf wartet, und ob eine gescheiterte
 * Anfrage heißt, dass die Liste nicht weiterkam. Welche Anfrage die Liste ist, sagt niemand; deshalb zählt jede einzeln,
 * und als Nebengeräusch gilt nur, was bei einem Klick mit neuen Terminen fehlte.
 */

/** Anfrage der offenen Seite: `xhr`, `fetch` oder ein Dokument */
export interface SeenRequest {
  url: string;
  method: string;
  body?: string;
  /** lädt ein anderes Dokument in das Fenster */
  isMove: boolean;
  /** `gescheitert`: auch HTTP ab 400; `gesperrt`: gar nicht erst gesendet; `abgebrochen`: von der Seite selbst */
  state: "offen" | "beantwortet" | "gescheitert" | "gesperrt" | "abgebrochen";
  reason?: string;
  /** So viele Anfragen hatten begonnen, als sie endete */
  endedAt?: number;
}

/** So oft fragt eine Seite zwischen zwei Klicks dasselbe noch einmal, wenn sie dauernd nachfragt */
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

/** Dieselbe Anfrage noch einmal, bis auf einen Zeitstempel */
const exactOf = (r: SeenRequest) => `${r.method} ${r.url} ${r.body ?? ""}`.replace(/\d{10,}/g, "0");

/** `requests` wächst, während der Browser läuft; `begin` heißt: Jetzt kommt der nächste Klick */
export function requestLog(requests: readonly SeenRequest[]) {
  /** Stellen, die bei einem erfolgreichen Klick antworteten, mit einer Adresse: Eine davon ist die Liste */
  const sources = new Map<string, string>();
  /** Stellen, die bei einem Klick mit neuen Terminen fehlten, etwa eine gesperrte Statistik */
  const noise = new Set<string>();
  /** Stellen, die von selbst immer wieder dasselbe fragen */
  const polls = new Set<string>();
  let since = 0;

  const findPolls = () => {
    const rows = requests.slice(since).map((r, i) => ({ r, at: since + i, exact: exactOf(r) }));
    for (const { r, at, exact } of rows) {
      const before = rows.filter((b) => b.exact === exact && b.r.endedAt !== undefined && b.r.endedAt <= at);
      // Ein Dokument fragt nie von selbst nach
      if (!r.isMove && before.length >= REPEATS) polls.add(sourceOf(r));
    }
  };
  const sinceClick = () => {
    findPolls();
    return requests.slice(since).map((r) => ({ r, key: sourceOf(r) }));
  };
  /** Ohne Antwort, auch nicht auf eine spätere Anfrage an dieselbe Stelle */
  const unanswered = () => {
    const all = sinceClick().filter(({ key }) => !polls.has(key));
    return all.filter(
      ({ r, key }, i) =>
        r.state !== "beantwortet" && !all.slice(i + 1).some((o) => o.key === key && o.r.state === "beantwortet"),
    );
  };
  const isSource = (key: string) => sources.has(key);
  const isNoise = (key: string) => noise.has(key) && !isSource(key);

  return {
    begin(): void {
      since = requests.length;
    },
    /** Läuft noch etwas, auf das es ankommt? */
    isWaiting: (): boolean => unanswered().some(({ r, key }) => r.state === "offen" && !isNoise(key)),
    /** Das Dokument, das der Klick zuletzt laden wollte */
    move: (): SeenRequest | undefined => requests.slice(since).findLast((r) => r.isMove),
    /**
     * Die Anfrage, deretwegen der Klick als gestört gilt. `isFresh`: Es stehen Termine da, die vorher fehlten. Dann
     * zählt nur eine Stelle, die schon einmal lieferte: Von zwei Quellen einer Liste kann eine ausfallen
     */
    failed(isFresh: boolean): SeenRequest | undefined {
      const left = unanswered().filter(({ r, key }) =>
        isFresh ? isSource(key) && (r.state === "gescheitert" || r.state === "gesperrt") : !isNoise(key),
      );
      const [worst] = (["gesperrt", "gescheitert", "abgebrochen", "offen"] as const).flatMap(
        (state) => left.find(({ r }) => r.state === state) ?? [],
      );
      return worst?.r;
    },
    /** Der Klick gelang */
    learn(isFresh: boolean): void {
      for (const { r, key } of sinceClick())
        if (r.state === "beantwortet" && !polls.has(key) && !sources.has(key)) sources.set(key, r.url);
      if (isFresh) for (const { key } of unanswered()) noise.add(key);
    },
    /** Je Host eine Adresse, von der die Liste kommen kann */
    hosts: (): string[] => [
      ...new Map([...sources].flatMap(([key, url]) => (polls.has(key) ? [] : [[new URL(url).host, url]]))).values(),
    ],
  };
}
