/** Abruf ohne Netz für Tests des Nachtlaufs */
import type { Provider } from "../../../src/domain/schema.ts";
import type { PageOutcome } from "../lib/fetch.ts";
import type { FetchPlan } from "../lib/select.ts";
import { type FetchResult, unitInputs } from "./fetch-inputs.ts";

/**
 * Abruf ohne Netz: jede Seite liefert „Programm <url>“; `fails` (Anbieter-ID oder Seiten-URL) fallen aus, mit 404
 * dauerhaft, sonst 503. Die Einheiten entstehen wie im echten Abruf (`unitInputs`).
 */
export const fakeFetch =
  (fails: readonly string[] = [], text: string | ((url: string) => string) = "Programm", status = 503) =>
  async (plan: FetchPlan, catalog: readonly Provider[]): Promise<FetchResult> => {
    const out: FetchResult = { providers: {}, texts: {}, adapters: {}, inputs: {} };
    for (const p of plan.providers) {
      const owner = catalog.find((c) => c.id === p.id);
      if (owner?.role !== "anbieter") continue;
      const outcomes: PageOutcome[] = p.pages.map((t) =>
        fails.includes(p.id) || fails.includes(t.url)
          ? {
              url: t.url,
              art: "html",
              ok: false,
              reason: `HTTP ${status}`,
              ms: 1,
              klasse: status === 404 ? "dauerhaft" : "voruebergehend",
            }
          : {
              url: t.url,
              art: "html",
              ok: true,
              text: typeof text === "string" ? `${text} ${t.url}` : text(t.url),
              ms: 1,
            },
      );
      const failed = outcomes.some((o) => !o.ok);
      const okPages = outcomes.flatMap((o) => (o.ok ? [{ url: o.url, text: o.text }] : []));
      out.providers[p.id] = { status: failed ? "fehler" : "ok", chars: 0, candidates: 0, pages: [] };
      out.texts[p.id] = `${text} ${p.id}`;
      out.inputs[p.id] = {
        status: failed ? "fehler" : okPages.length > 0 ? "ok" : "leer",
        ...(failed ? { reason: `HTTP ${status}` } : {}),
        text: `${text} ${p.id}`,
        pages: okPages,
        candidates: [],
        via: p.via,
        adapterIssues: {},
        ...unitInputs(owner, outcomes, []),
      };
    }
    return out;
  };
