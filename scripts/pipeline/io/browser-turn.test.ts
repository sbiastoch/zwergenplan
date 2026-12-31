import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SeenRequest } from "../lib/turn-requests.ts";
import { type LivePage, type Turned, turner } from "./browser-turn.ts";
import { RobotsError } from "./http.ts";

/**
 * Der Ablauf eines Klicks an einer nachgebauten Seite (Plan 0103, E4): jede Verbindung von Antworten und Ausfällen. Wie
 * sich ein echter Browser verhält, prüft `browser-turn.browser.test.ts`.
 */
beforeEach(() => void vi.useFakeTimers({ now: 0 }));
afterEach(() => void vi.useRealTimers());

const HOST = "https://verein.example.org";
const NAMES = ["Turnen", "Singen", "Malen", "Tanzen", "Kochen"];
const course = (n: number) => `<li>${NAMES[n - 1]}, 1${n}.01.2027, ${8 + n}:00 Uhr</li>`;
const pager = (...buttons: string[]) => `<ul class="pagination">${buttons.join("")}</ul>`;
const NEXT = "<button>›</button>";
type Ends = Exclude<SeenRequest["state"], "offen">;

/** Eine Seite, deren Knöpfe tun, was `onPress` sagt; Antworten kommen erst, wenn die Uhr so weit ist */
function site(onPress: (label: string, page: Site) => void, start = `<ul>${course(1)}</ul>${pager(NEXT)}`) {
  const requests: SeenRequest[] = [];
  let keys = 0;
  const page = {
    body: start,
    at: `${HOST}/kurse`,
    requests,
    pressed: [] as string[],
    ask(
      path: string,
      state: Ends = "beantwortet",
      o: { ms?: number; done?: () => void; isMove?: boolean; status?: number; heldMs?: number } = {},
    ) {
      const url = new URL(path, HOST).href;
      const r: SeenRequest = {
        url,
        method: "GET",
        isMove: o.isMove ?? false,
        state: "offen",
        isHeld: Boolean(o.heldMs),
      };
      requests.push(r);
      const status = o.status ?? 500;
      if (o.heldMs) setTimeout(() => Object.assign(r, { isHeld: false }), o.heldMs);
      setTimeout(() => {
        Object.assign(r, {
          state,
          endedAt: requests.length,
          ...(state === "beantwortet" ? {} : { reason: `HTTP ${status}` }),
          ...(state === "gescheitert" ? { status } : {}),
        });
        o.done?.();
      }, o.ms ?? 100);
    },
  };
  const number = () => {
    let n = 0;
    // Der Name bleibt am Element, solange die Seite es nicht neu baut; Unsichtbares bekommt keinen
    page.body = page.body.replace(
      /<(ul class="pagination"|button)(?! hidden| data)/g,
      (tag) => `${tag} data-zp-key="k${keys++}"`,
    );
    return page.body.replace(/<button(?! hidden)/g, () => `<button data-zp="${n++}"`);
  };
  let shown = "";
  const text = () => page.body.replace(/<ul style="display:none">.*?<\/ul>/g, "").replace(/<[^>]+>/g, "\n");
  const live: LivePage = {
    url: () => page.at,
    marked: async () => {
      shown = number();
      return `<html><body><main>${shown}</main></body></html>`;
    },
    press: async (ref) => {
      const label = new RegExp(`data-zp="${ref}"[^>]*>([^<]*)`).exec(shown)?.[1];
      if (label === undefined || !page.body.includes(`>${label}</button>`)) return false;
      page.pressed.push(label);
      onPress(label, page);
      return true;
    },
    visibleText: async () => text(),
    back: async () => {
      page.at = `${HOST}/kurse`;
    },
    wait: async (ms) => void (await vi.advanceTimersByTimeAsync(ms)),
    requests,
  };
  return { page, live };
}
type Site = ReturnType<typeof site>["page"];
/** Ersetzt die Liste, die Leiste bleibt */
const show = (page: Site, ...n: number[]) => {
  page.body = page.body.replace(/<ul>.*?<\/ul>/, `<ul>${n.map(course).join("")}</ul>`);
};
const say = (page: Site, message: string) => {
  page.body = page.body.replace(/<ul>.*?<\/ul>/, `<ul><li>${message}</li></ul>`);
};

/** Drückt so oft und nennt je Klick, was geschah; bei einer Seite die Kurse darauf */
async function turns(
  { live }: { live: LivePage },
  times: number,
  over: Partial<Pick<Parameters<typeof turner>[0], "slot" | "check">> = {},
) {
  const turn = turner({
    live,
    html: await live.marked(),
    first: `${HOST}/kurse`,
    number: 1,
    slot: (_, fn) => fn(),
    check: async () => undefined,
    ...over,
  });
  const out: string[] = [];
  for (let i = 0; i < times; i++) {
    const r: Turned = await turn(false);
    if (r.kind === "seite") out.push(NAMES.filter((n) => String(r.page.body).includes(n)).join(" ") || "ohne Kurs");
    else out.push([r.kind, "reason" in r ? r.reason : "left" in r ? r.left : undefined].filter(Boolean).join(": "));
  }
  return out;
}

describe("turner: Scheitert die Liste, sagt er das (Plan 0103, E4)", () => {
  /** Jeder Klick holt die Liste und einen Zähler; auf Seite 3 scheitert die Liste */
  const failing = (state: Ends, ms: number, message: string) => {
    let at = 1;
    return site((_, page) => {
      const n = ++at;
      page.ask("/zaehler", "beantwortet", { ms: 50 });
      if (n === 3) {
        say(page, "Lädt …");
        page.ask(`/api?seite=${n}`, state, { ms, done: () => say(page, message) });
      } else page.ask(`/api?seite=${n}`, "beantwortet", { done: () => show(page, n) });
    });
  };

  it("mitten in der Liste, auch wenn ein Zähler antwortet und die Seite jetzt etwas anderes zeigt", async () => {
    expect(await turns(failing("gescheitert", 100, "Fehler beim Laden"), 2)).toEqual(["Singen", "gestoert: HTTP 500"]);
    expect(await turns(failing("gesperrt", 100, "Fehler beim Laden"), 2)).toEqual(["Singen", "gesperrt: HTTP 500"]);
  });

  it("antwortet sie gar nicht, ebenso; er wartet, solange sie offen ist", async () => {
    const slow = failing("beantwortet", 60_000, "zu spät");
    expect(await turns(slow, 2)).toEqual(["Singen", "gestoert: keine Antwort nach dem Klick"]);
    expect(Date.now()).toBeGreaterThan(15_000);
  });

  it("zeigte der erste Klick nur Mitgeliefertes, ist die Liste danach trotzdem kein Nebengeräusch", async () => {
    let at = 1;
    const s = site((_, page) => {
      const n = ++at;
      page.ask("/zaehler", "beantwortet", { ms: 50 });
      if (n === 2) show(page, 2);
      if (n === 3) page.ask("/api?seite=3", "beantwortet", { ms: 6000, done: () => show(page, 3) });
      if (n === 4) page.ask("/api?seite=4", "gescheitert");
    });
    expect(await turns(s, 3)).toEqual(["Singen", "Malen", "gestoert: HTTP 500"]);
  });

  it("Liste und Zähler an derselben Adresse", async () => {
    let at = 1;
    const s = site((_, page) => {
      const n = ++at;
      page.ask("/admin-ajax.php?action=zaehler", "beantwortet", { ms: 300 });
      page.ask(`/admin-ajax.php?action=mehr&s=${n}`, n < 3 ? "beantwortet" : "gescheitert", {
        done: () => n < 3 && show(page, n),
      });
    });
    expect(await turns(s, 2)).toEqual(["Singen", "gestoert: HTTP 500"]);
  });

  it("eine gesperrte Statistik neben jedem Klick stört nicht, auch nicht beim letzten", async () => {
    let at = 1;
    const s = site((_, page) => {
      page.ask("/statistik", "gesperrt");
      if (at < 3) page.ask(`/api?seite=${++at}`, "beantwortet", { done: () => show(page, at) });
    });
    expect(await turns(s, 3)).toEqual(["Singen", "Malen", "leiste-zu-ende"]);
  });
});

describe("turner: Es steht etwas Neues da, und doch fehlt die Liste (Plan 0103, E4)", () => {
  /** Der Kopf der Woche wechselt sofort, die Kurse holt `ask` */
  const weekly = (ask: (page: Site, n: number) => void, last = 9) => {
    let at = 1;
    return site(
      (_, page) => {
        if (at >= last) return;
        at++;
        page.body = page.body.replace(/<p>.*?<\/p>/, `<p>Woche vom ${at}. Februar 2027</p>`);
        say(page, "");
        ask(page, at);
      },
      `<p>Woche vom 1. Februar 2027</p><ul>${course(1)}</ul>${pager(NEXT)}`,
    );
  };
  const list =
    (state: (n: number) => Ends, ms: (n: number) => number = () => 100) =>
    (page: Site, n: number) =>
      page.ask(`/api?woche=${n}`, state(n), { ms: ms(n), done: () => state(n) === "beantwortet" && show(page, n) });

  it("hängt sie mitten im Kalender, ist er gestört; was dasteht, bleibt", async () => {
    const s = weekly(
      list(
        () => "beantwortet",
        (n) => (n === 3 ? 60_000 : 100),
      ),
    );
    expect(await turns(s, 3)).toEqual(["Singen", "ohne Kurs", "gestoert: keine Antwort nach dem Klick"]);
    expect(s.page.pressed).toHaveLength(2);
  });

  it("scheitert sie vom ersten Klick an, steht am Ende da, was fehlte, auch neben einem Zähler", async () => {
    const failing = weekly(
      list(() => "gescheitert"),
      3,
    );
    expect(await turns(failing, 4)).toEqual(["ohne Kurs", "ohne Kurs", "leiste-zu-ende", "fertig: HTTP 500"]);
    const banned = weekly((page, n) => {
      page.ask("/zaehler", "beantwortet");
      list(() => "gesperrt")(page, n);
    }, 3);
    expect((await turns(banned, 4)).at(-1)).toBe("fertig: HTTP 500");
  });

  it("eine laufende Uhr ist nichts Neues", async () => {
    let clock = 10;
    const s = site(
      (_, page) => {
        page.body = page.body.replace(/14:05:\d\d/, `14:05:${clock++}`);
      },
      `<p>Stand 14:05:09</p><ul>${course(1)}</ul>${pager(NEXT)}`,
    );
    expect(await turns(s, 1)).toEqual(["leiste-zu-ende"]);
  });

  it("fällt neben neuen Kursen eine zweite Quelle aus, liest er zu Ende und meldet es dann", async () => {
    let at = 1;
    const words = (n: number) => ["Ort", "Raum", "Leitung", "Preis", "Alter"].map((w) => `<li>${w} ${NAMES[n]}</li>`);
    const s = site((_, page) => {
      if (at >= 4) return;
      const n = ++at;
      page.ask(`/treffs?s=${n}`, n === 3 ? "gescheitert" : "beantwortet", { ms: 50 });
      page.ask(`/kurse?s=${n}`, "beantwortet", {
        done: () => {
          page.body = page.body.replace(/<ul>.*?<\/ul>/, `<ul>${course(n)}${words(n).join("")}</ul>`);
        },
      });
    });
    const r = await turns(s, 5);
    expect(r.slice(3)).toEqual(["leiste-zu-ende", "gestoert: HTTP 500"]);
    expect(s.page.pressed).toHaveLength(4);
  });

  it("antwortet die Liste hinter ihrer letzten Seite mit 404, ist sie zu Ende, und das steht im Bericht", async () => {
    const past = (status: number) => {
      let at = 1;
      return site((_, page) => {
        const n = ++at;
        page.ask(`/api?seite=${n}`, n < 3 ? "beantwortet" : "gescheitert", {
          status,
          done: () => n < 3 && show(page, n),
        });
      });
    };
    expect(await turns(past(404), 3)).toEqual([
      "Singen",
      "leiste-zu-ende",
      "fertig: Hinter der letzten Seite: HTTP 404",
    ]);
    expect(await turns(past(429), 2)).toEqual(["Singen", "gestoert: HTTP 429"]);
  });

  it("fragt der Lauf noch die robots.txt eines anderen Hosts, zählt das nicht zur Wartezeit", async () => {
    let at = 1;
    const s = site((_, page) => {
      if (at === 1)
        page.ask(`/api?seite=${++at}`, "beantwortet", { heldMs: 25_000, ms: 27_000, done: () => show(page, 2) });
    });
    expect(await turns(s, 2)).toEqual(["Singen", "leiste-zu-ende"]);
  });

  it("steht in einem anderen Reiter noch ein Knopf, endet die Liste nicht still", async () => {
    let at = 1;
    const more = "<button>Weitere Termine laden</button>";
    const s = site(
      (_, page) =>
        page.ask(`/api?seite=${++at}`, "beantwortet", {
          done: () => {
            show(page, at);
            if (at === 3) page.body = page.body.replace(/<button[^>]*>Weitere Termine laden<\/button>/, "");
          },
        }),
      `<ul>${course(1)}</ul>${more}<ol>${more.replace("<button", "<button hidden")}</ol>`,
    );
    expect(await turns(s, 3)).toEqual(["Singen", "Malen", "fertig: Ein Knopf ist nicht sichtbar"]);
  });
});

describe("turner: ein anderes Dokument nach dem Klick (Plan 0103, E4)", () => {
  const LINK = pager("<button>Nächste Seite</button>");
  const moving = (to: string, state: Ends, then: (page: Site) => void) =>
    site(
      (_, page) => {
        page.ask(to, state, {
          isMove: true,
          done: () => {
            page.at = new URL(to, HOST).href;
            then(page);
          },
        });
      },
      `<ul>${course(1)}</ul>${LINK}`,
    );

  it("eine Fehlerseite, die selbst etwas nachlädt, ist gestört und keine Seite 2", async () => {
    const s = moving("/kurse?page=2", "gescheitert", (page) => {
      say(page, "Nicht gefunden, Sommerfest 01.06.2027");
      page.ask("/menue", "beantwortet");
    });
    expect(await turns(s, 1)).toEqual(["gestoert: HTTP 500"]);
  });

  it("robots.txt gilt auch, wo er landet", async () => {
    const s = moving("/kurse?page=2", "beantwortet", (page) => show(page, 2));
    const check = async (url: string) => {
      throw new RobotsError(`gesperrt: ${url}`, "gesperrt");
    };
    await expect(turns(s, 1, { check })).rejects.toThrow("gesperrt: https://verein.example.org/kurse?page=2");
  });

  it("führt er aus der Liste, geht es zurück und mit dem Rest weiter", async () => {
    const s = moving("/blog", "beantwortet", (page) => say(page, "Blog 20.01.2027, 10:00 Uhr"));
    const back = s.live.back;
    s.live.back = async () => {
      await back();
      show(s.page, 1);
    };
    expect(await turns(s, 2)).toEqual(["leiste-zu-ende", "fertig"]);
  });

  it("geht es nicht zurück, bleibt das Ende offen", async () => {
    const s = moving("/blog", "beantwortet", (page) => say(page, "Blog 20.01.2027, 10:00 Uhr"));
    expect(await turns(s, 2)).toEqual(["leiste-zu-ende", "fertig: Der Klick führte weg, und zurück geht es nicht"]);
  });
});

describe("turner: der Knopf im Augenblick des Klicks (Plan 0103, E4)", () => {
  /** Während der Lauf auf den Host wartet, ändert sich die Seite */
  const meanwhile =
    (s: ReturnType<typeof site>, change: (page: Site) => void) =>
    async <T>(_: string, fn: () => Promise<T>) => {
      change(s.page);
      return fn();
    };

  it("baute die Seite sich neu auf, drückt er den Knopf, der jetzt dasteht", async () => {
    let at = 1;
    const s = site((_, page) => page.ask(`/api?seite=${++at}`, "beantwortet", { done: () => show(page, at) }));
    const slot = meanwhile(s, (page) => {
      page.body = `<button>Suchen</button>${page.body}`;
    });
    expect(await turns(s, 2, { slot })).toEqual(["Singen", "Malen"]);
    expect(s.page.pressed).toEqual(["›", "›"]);
  });

  it("ist er weg, ist das eine Störung und nicht das Ende der Liste", async () => {
    const s = site(() => undefined);
    const slot = meanwhile(s, (page) => {
      page.body = `<ul>${course(1)}</ul>`;
    });
    expect(await turns(s, 1, { slot })).toEqual(["gestoert: Der Knopf verschwand vor dem Klick"]);
  });

  it("kommt die Liste von einem anderen Host, wartet jeder weitere Klick auch auf dessen Platz", async () => {
    let at = 1;
    const s = site((_, page) =>
      page.ask(`https://kurse.example.net/api?seite=${++at}`, "beantwortet", { done: () => show(page, at) }),
    );
    const slots: string[] = [];
    const slot = async <T>(url: string, fn: () => Promise<T>) => {
      slots.push(new URL(url).host);
      return fn();
    };
    await turns(s, 2, { slot });
    expect(slots).toEqual(["verein.example.org", "kurse.example.net", "verein.example.org"]);
  });
});

describe("turner: zwei Leisten (Plan 0103, E3)", () => {
  /** Oben ein Pfeil, der auf der letzten Seite verschwindet, unten „1 2“ mit einer eigenen Liste */
  const two = (rebuild: boolean) => {
    let at = 1;
    const upper = `<ul class="pagination">${NEXT}</ul>`;
    const lower = `<ul class="pagination"><button>1</button><button>2</button></ul>`;
    const build = () => `<ul>${course(at)}</ul>${at < 3 ? upper : ""}<ol>${course(4)}</ol>${lower}`;
    return site((label, page) => {
      if (label === "›") {
        at++;
        page.ask(`/a?seite=${at}`, "beantwortet", {
          done: () => {
            if (rebuild) page.body = build();
            else {
              show(page, at);
              if (at === 3)
                page.body = page.body.replace(/<ul class="pagination"[^>]*><button[^>]*>›<\/button><\/ul>/, "");
            }
          },
        });
      } else {
        page.ask(`/b?seite=${label}`, "beantwortet", {
          done: () => {
            page.body = page.body.replace(/<ol>.*?<\/ol>/, `<ol>${course(label === "2" ? 5 : 4)}</ol>`);
          },
        });
      }
    }, build());
  };

  it("verschwindet die obere, fängt die untere trotzdem bei ihrer Seite 2 an", async () => {
    const r = await turns(two(false), 4);
    expect(r).toEqual(["Singen Tanzen", "Malen Tanzen", "leiste-zu-ende", "Malen Kochen"]);
  });

  it("baut die Seite dabei beide neu, ist nicht sicher, welche übrig ist, und das steht im Bericht", async () => {
    const r = await turns(two(true), 5);
    expect(r.slice(0, 2)).toEqual(["Singen Tanzen", "Malen Tanzen"]);
    expect(r.at(-1)).toBe("fertig: Eine Blätterleiste verschwand, und welche übrig ist, ist unklar");
  });
});

describe("turner: Der Knopf, wie er jetzt dasteht (Plan 0103, E4)", () => {
  const MORE = "<button>Weitere Termine laden</button>";
  const folded = (n: number) => `<ul style="display:none">${course(n)}</ul>`;

  it("klappt er erst auf und lädt dann nach, drückt der Lauf ihn weiter", async () => {
    const s = site(
      (_, page) => {
        if (page.body.includes("display:none")) {
          page.body = page.body.replace(' style="display:none"', "");
          return;
        }
        page.ask("/mehr?seite=2", "beantwortet", {
          done: () => {
            page.body = page.body.replace(/<button.*/, `<ul>${course(4)}</ul>`);
          },
        });
      },
      `<ul>${course(1)}</ul>${folded(2)}${folded(3)}${MORE}`,
    );
    expect(await turns(s, 2)).toEqual(["Turnen Singen Malen Tanzen", "fertig"]);
    expect(s.page.pressed).toHaveLength(3);
  });

  it("klappt der Knopf einer Karte nur sie auf, drückt er nicht jede einzeln, und der Bericht sagt es", async () => {
    const card = (n: number) => `${folded(n)}<button>Mehr anzeigen</button>`;
    const s = site((_, page) => {
      page.body = page.body.replace(' style="display:none"', "").replace(/<button.*?<\/button>/, "");
    }, [1, 2, 3].map(card).join(""));
    expect(await turns(s, 2)).toEqual([
      "leiste-zu-ende",
      expect.stringMatching(/^fertig: 2 Knöpfe .* nicht gedrückt$/),
    ]);
    expect(s.page.pressed).toHaveLength(1);
  });

  it("ein Karussell, das nur Vorhandenes zeigt, dreht er einmal ganz herum", async () => {
    let at = 1;
    const show1 = (n: number) =>
      [1, 2, 3].map((i) => (i === n ? `<ul>${course(i)}</ul>` : folded(i))).join("") + pager(NEXT);
    const s = site((_, page) => {
      at = (at % 3) + 1;
      page.body = show1(at);
    }, show1(1));
    expect(await turns(s, 2)).toEqual(["leiste-zu-ende", "fertig"]);
    expect(s.page.pressed).toHaveLength(3);
  });

  it("baut sich die Seite beim Warten auf den Host neu auf, sucht er den Knopf noch einmal", async () => {
    const s = site((_, page) => page.ask("/kurse?seite=2", "beantwortet", { done: () => show(page, 2) }));
    const slot = async <T>(_: string, fn: () => Promise<T>) => {
      s.page.body = s.page.body.replace("›", "»");
      return fn();
    };
    expect(await turns(s, 1, { slot })).toEqual(["Singen"]);
  });

  it("ohne Antwort dauert ein Klick, der nichts bewirkt, nur ein paar Takte; mit Antwort wartet er auf die Kurse", async () => {
    await turns(
      site(() => undefined),
      1,
    );
    expect(Date.now()).toBeLessThanOrEqual(2000);
    const slow = site((_, page) =>
      page.ask("/liste?s=2", "beantwortet", { done: () => void setTimeout(() => show(page, 2), 8000) }),
    );
    expect(await turns(slow, 1)).toEqual(["Singen"]);
  });

  it("drückt er nichts, weil der Knopf ein Formular absendet, steht das da", async () => {
    const form = `<form method="post"><ul>${course(1)}</ul><button>Weitere Termine laden</button></form>`;
    expect(
      await turns(
        site(() => undefined, form),
        1,
      ),
    ).toEqual(["fertig: Der Knopf sendet ein Formular ab"]);
  });
});
