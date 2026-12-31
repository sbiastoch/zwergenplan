import { describe, expect, it } from "vitest";
import { type News, requestLog, type SeenRequest, sourceOf } from "./turn-requests.ts";

const HOST = "https://verein.example.org";
type State = SeenRequest["state"];

/** Eine Seite, die nacheinander anfragt; `ask` gibt die Anfrage zurück, `end` beendet sie */
function browser() {
  const requests: SeenRequest[] = [];
  const log = requestLog(requests, new URL(HOST).host);
  const end = (r: SeenRequest, state: State) => void Object.assign(r, { state, endedAt: requests.length });
  const ask = (path: string, state: State = "beantwortet", over: Partial<SeenRequest> = {}) => {
    const r: SeenRequest = { url: `${HOST}${path}`, method: "GET", isMove: false, state: "offen", ...over };
    requests.push(r);
    if (state !== "offen") end(r, state);
    return r;
  };
  const click = (...asked: Array<[string, State?]>) => {
    log.begin();
    return asked.map(([path, state]) => ask(path, state));
  };
  return { log, ask, end, click, failed: (news: News = "nichts") => log.failed(news)?.url.slice(HOST.length) };
}

describe("sourceOf: welche Anfragen an dieselbe Stelle gehen (Plan 0103, E4)", () => {
  const of = (path: string, over: Partial<SeenRequest> = {}) =>
    sourceOf({ url: `${HOST}${path}`, method: "GET", ...over });
  const post = (body: string) => of("/wp-admin/admin-ajax.php", { method: "POST", body });

  it("Seite 2 und 3 sind eine Stelle: Zahl im Pfad, in der Abfrage, als Kennung", () => {
    expect(of("/api/kurse/2")).toBe(of("/api/kurse/3"));
    expect(of("/api?seite=2&von=2027-01-04")).toBe(of("/api?seite=3&von=2027-02-01"));
    expect(of("/api?nach=ey4Kx9")).toBe(of("/api?nach=Zz81bQ"));
  });

  it("„mehr laden“ und ein Zähler sind zwei, auch an derselben Adresse", () => {
    expect(post("action=mehr_laden&seite=2")).toBe(post("action=mehr_laden&seite=3"));
    expect(post("action=mehr_laden&seite=2")).not.toBe(post("action=zaehler"));
    expect(post('{"operationName":"Kurse","variables":{"p":2}}')).toBe(
      post('{"operationName":"Kurse","variables":{"p":3}}'),
    );
    expect(post('{"operationName":"Kurse"}')).not.toBe(post('{"operationName":"Statistik"}'));
    const part = (action: string) => `--x\r\nContent-Disposition: form-data; name="action"\r\n\r\n${action}\r\n--x--`;
    expect(post(part("mehr"))).not.toBe(post(part("zaehler")));
    expect(of("/api")).not.toBe(of("/api", { method: "POST" }));
  });

  it("ein kaputter Inhalt wirft nicht", () => {
    expect(post("{kaputt")).toBe(post("[1"));
  });
});

describe("requestLog: Kam die Liste, oder fehlte etwas? (Plan 0103, E4)", () => {
  it("die Liste scheitert, ein Zähler antwortet: gestört, auch wenn die Seite jetzt anders aussieht", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/zaehler"]);
    b.log.learn("sicher");
    for (const state of ["gescheitert", "gesperrt", "offen", "abgebrochen"] as const) {
      b.click(["/liste?s=3", state], ["/zaehler"]);
      expect(b.failed()).toBe("/liste?s=3");
    }
  });

  it("schon beim ersten Klick, solange nichts Neues dasteht", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"], ["/zaehler"]);
    expect(b.failed()).toBe("/liste?s=2");
  });

  it("scheitert eine von zwei Quellen, zählt das auch neben neuen Terminen", () => {
    const b = browser();
    b.click(["/kurse?s=2"], ["/treffs?s=2"]);
    b.log.learn("sicher");
    b.click(["/kurse?s=3"], ["/treffs?s=3", "gescheitert"]);
    expect(b.failed("sicher")).toBe("/treffs?s=3");
  });

  it("was bei neuen Terminen fehlte, stört auch beim letzten Klick nicht", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/statistik", "gesperrt"], ["/chat", "offen"]);
    expect(b.failed("sicher")).toBeUndefined();
    b.log.learn("sicher");
    b.click(["/statistik", "gesperrt"], ["/chat", "offen"]);
    expect([b.failed(), b.log.isWaiting()]).toEqual([undefined, false]);
  });

  it("nur bei neuen Terminen: Sonst war es vielleicht die Liste", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"]);
    b.log.learn("nichts");
    b.click(["/liste?s=3", "gescheitert"]);
    expect(b.failed()).toBe("/liste?s=3");
  });

  it("kommt die Liste erst beim zweiten Klick vom Server, wartet er auf sie", () => {
    const b = browser();
    b.click(["/zaehler"]);
    b.log.learn("sicher");
    const [list] = b.click(["/liste?s=3", "offen"], ["/zaehler"]);
    expect(b.log.isWaiting()).toBe(true);
    if (list) b.end(list, "beantwortet");
    b.log.learn("sicher");
    b.click(["/liste?s=4", "gescheitert"], ["/zaehler"]);
    expect(b.failed()).toBe("/liste?s=4");
  });

  it("eine spätere Antwort derselben Stelle macht es wett, eine frühere nicht", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"], ["/liste?s=2"]);
    expect(b.failed()).toBeUndefined();
    b.click(["/liste?s=2"], ["/liste?s=3", "gescheitert"]);
    expect(b.failed()).toBe("/liste?s=3");
  });

  it("fragt die Seite zwei Räume zugleich, macht der eine den anderen nicht wett", () => {
    const both = () => {
      const b = browser();
      b.click(["/raum?id=1&s=1"], ["/raum?id=2&s=1"]);
      b.log.learn("sicher");
      b.log.begin();
      return { b, one: b.ask("/raum?id=1&s=2", "offen"), two: b.ask("/raum?id=2&s=2", "offen") };
    };
    const failing = both();
    failing.b.end(failing.one, "gescheitert");
    failing.b.end(failing.two, "beantwortet");
    expect(failing.b.failed("sicher")).toBe("/raum?id=1&s=2");
    const slow = both();
    slow.b.end(slow.two, "beantwortet");
    expect(slow.b.log.isWaiting()).toBe(true);
    // Wer nach dem Fehler noch einmal fragt, bekommt sie doch, und wer sich selbst überholt, braucht sie nicht mehr
    failing.b.ask("/raum?id=1&s=2");
    expect(failing.b.failed("sicher")).toBeUndefined();
    // Mit anderer Adresse noch einmal, oder dieselbe Frage doppelt
    const retried = both();
    retried.b.end(retried.one, "gescheitert");
    retried.b.end(retried.two, "beantwortet");
    retried.b.ask("/raum?id=1&s=22");
    expect(retried.b.failed("sicher")).toBeUndefined();
    const doubled = both();
    doubled.b.end(doubled.two, "beantwortet");
    doubled.b.ask("/raum?id=1&s=2");
    expect(doubled.b.log.isWaiting()).toBe(false);
    const typed = browser();
    const [old] = typed.click(["/liste?s=2", "offen"], ["/liste?s=3"]);
    if (old) typed.end(old, "abgebrochen");
    expect(typed.failed()).toBeUndefined();
  });

  it("blättert eine Liste nach Unix-Zeit, ist das jedes Mal eine andere Frage", () => {
    const b = browser();
    const at = (n: number) => `/kalender?start=${1_767_225_600 + n * 604_800}`;
    b.click([at(1)], [at(2)], [at(3)], [at(4), "offen"]);
    expect(b.log.isWaiting()).toBe(true);
  });

  it("wer dauernd dasselbe fragt, hält niemanden auf, auch mit Zeitstempel", () => {
    const b = browser();
    b.click(["/neues?_=1767560000001"], ["/neues?_=1767560000002"], ["/neues?_=1767560000003", "offen"]);
    expect([b.failed(), b.log.isWaiting()]).toEqual([undefined, false]);
    b.log.learn("sicher");
    expect(b.log.hosts()).toEqual([]);
  });

  it("wer nach einem Fehler noch einmal fragt, ist die Liste", () => {
    const b = browser();
    const retried = (n: number) => Array.from({ length: 4 }, (): [string, State] => [`/liste?s=${n}`, "gescheitert"]);
    b.click(...retried(2));
    expect(b.failed()).toBe("/liste?s=2");
    b.click(["/liste?s=2"]);
    b.log.learn("sicher");
    b.click(...retried(3));
    expect(b.failed()).toBe("/liste?s=3");
    // Auch nicht, wenn sie dreimal Antwort bekam: Danach wartete der Lauf nie mehr auf sie
    b.click(["/liste?s=4"], ["/liste?s=4"], ["/liste?s=4"]);
    expect(b.log.isWaiting()).toBe(false);
    b.click(["/liste?s=5", "offen"]);
    expect(b.log.isWaiting()).toBe(true);
  });

  it("eine Liste, die bei jedem Klick dasselbe fragt, ist keine solche", () => {
    const b = browser();
    for (let n = 0; n < 4; n++) {
      b.click(["/weiter"]);
      b.log.learn("sicher");
    }
    b.click(["/weiter", "gescheitert"]);
    expect(b.failed()).toBe("/weiter");
  });

  it("steht nur ein neuer Tag da, zählt auch, dass die Liste noch hängt", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/zaehler"]);
    b.log.learn("vielleicht");
    b.click(["/liste?s=3", "offen"], ["/zaehler"]);
    expect([b.failed("vielleicht"), b.failed("sicher")]).toEqual(["/liste?s=3", "/liste?s=3"]);
  });

  it("fällt ein Zähler aus, stört das weder mitten in der Liste noch an ihrem Ende", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/zaehler"]);
    b.log.learn("sicher");
    b.click(["/liste?s=3"], ["/zaehler", "gescheitert"]);
    expect([b.failed("vielleicht"), b.failed("sicher"), b.failed()]).toEqual([undefined, undefined, undefined]);
  });

  describe("doubt: Fehlte von Anfang an vielleicht die Liste?", () => {
    const doubtOf = (clicks: Array<Array<[string, State?]>>, news: News, status?: number) => {
      const b = browser();
      for (const asked of clicks) {
        for (const r of b.click(...asked)) if (r.state === "gescheitert" && status) r.status = status;
        b.log.learn(news);
      }
      return b.log.doubt();
    };
    const twice = (...paths: Array<[string, State?]>) =>
      [2, 3].map((n) => paths.map(([p, s]) => [p.replace("?", `?s=${n}`), s] as [string, State?]));

    it("ja, wenn nur ein neuer Tag dasteht und nur ein Zähler antwortet", () => {
      expect(doubtOf(twice(["/liste?", "gesperrt"], ["/zaehler"]), "vielleicht")).toBe("keine Antwort nach dem Klick");
    });

    it("nein, wenn daneben etwas nach jeder Seite gefragt wird und antwortet, oder wenn genug Neues dasteht", () => {
      expect(doubtOf(twice(["/liste?"], ["/statistik", "gesperrt"]), "vielleicht")).toBeUndefined();
      const b = browser();
      b.log.begin();
      b.ask("", "gesperrt", { url: "https://statistik.example.net/" });
      b.log.learn("sicher");
      expect(b.log.doubt()).toBeUndefined();
    });

    it("ja, wenn die Website selbst etwas nicht hergibt und nichts anderes die Liste war", () => {
      // Der Klick zeigt, was schon mitkam, und fragt die Seite danach an; die sperrt robots.txt
      expect(doubtOf([[["/liste?s=3", "gesperrt"]]], "sicher")).toBeDefined();
      // Nach einem einzigen Klick sagt eine Antwort noch nicht, ob sie die Liste oder ein Zähler war
      expect(doubtOf([[["/zaehler"], ["/liste?s=3", "gesperrt"]]], "sicher")).toBeDefined();
      expect(doubtOf(twice(["/liste?"], ["/statistik", "gesperrt"]), "sicher")).toBeUndefined();
      // Der Zähler wurde nur einmal etwas Neues gefragt, bei drei Klicks
      const counted = [2, 3, 3].map((n): Array<[string, State?]> => [[`/zaehler?n=${n}`], ["/liste", "gesperrt"]]);
      expect(doubtOf(counted, "sicher")).toBeDefined();
    });

    it("ja, wenn die Liste diesmal schwieg und dafür eine neue Stelle fehlte", () => {
      const pages = twice(["/liste?"]);
      expect(doubtOf([...pages, [["/archiv", "offen"]], [["/liste?s=5"]]], "vielleicht")).toBeDefined();
      expect(doubtOf([...pages, [["/liste?s=4"], ["/chat", "offen"]]], "vielleicht")).toBeUndefined();
    });

    it("immer, wenn die Website selbst mit einem Fehler antwortet", () => {
      expect(doubtOf(twice(["/kurse?"], ["/treffs?", "gescheitert"]), "sicher", 500)).toBeDefined();
    });
  });

  it("isPastEnd: 404 heißt nur bei der Liste, dass die Seiten zu Ende sind", () => {
    const b = browser();
    b.click(["/liste?s=2"]);
    b.log.learn("sicher");
    const [end, busy] = b.click(["/liste?s=3", "gescheitert"], ["/liste?s=3", "gescheitert"]);
    const [other] = b.click(["/anderes", "gescheitert"]);
    const past = (r: SeenRequest | undefined, status: number) => r && b.log.isPastEnd({ ...r, status });
    expect([past(end, 404), past(end, 400), past(busy, 429), past(other, 404)]).toEqual([true, true, false, false]);
  });

  it("nennt je Host eine Adresse und das Dokument, das zuletzt laden sollte", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/liste?s=3"]);
    b.ask("", "beantwortet", { url: "https://kurse.example.net/api" });
    b.log.learn("nichts");
    expect(b.log.hosts()).toEqual([`${HOST}/liste?s=2`, "https://kurse.example.net/api"]);
    expect(b.log.move()).toBeUndefined();
    b.ask("/a", "gescheitert", { isMove: true });
    b.ask("/b", "beantwortet", { isMove: true });
    expect(b.log.move()?.url).toBe(`${HOST}/b`);
  });
});
