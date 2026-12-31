import { expect, it, vi } from "vitest";
import type { Provider } from "../../../src/domain/schema.ts";
import type { Candidate } from "../lib/candidate.ts";
import { fetchInputs } from "./fetch-inputs.ts";

const candidate: Candidate = {
  source: "frankenkids",
  sourceId: "1",
  title: "Krabbelgruppe",
  description: "",
  organizer: "Familienhaus Kastanie",
  location: "Familienhaus Kastanie",
  address: "Kastanienweg 1, 90429 Nürnberg",
  geo: { lat: 49.45, lon: 11.05 },
  detailUrl: "https://kalender.example.net/1",
  cancelled: false,
  soldOut: false,
  waitlist: false,
  weekly: false,
  occurrences: [{ start: "2027-01-12T10:00" }],
};
vi.mock("./sources.ts", () => ({ fetchSource: async () => ({ candidates: [candidate], warnings: [] }) }));

const provider = (id: string, name: string, auto?: string) =>
  ({
    id,
    role: "anbieter",
    region: "nuernberg",
    name,
    url: `https://${id}.example.net/`,
    programme: [{ url: `https://${id}.example.net/kurse`, kind: "html", use: "termine", ...(auto ? { auto } : {}) }],
    venues: [{ id: `${id}-ort`, name, address: "Kastanienweg 1, 90429 Nürnberg", geo: { lat: 49.45, lon: 11.05 } }],
  }) as unknown as Provider;

const matched = async (catalog: Provider[]) => {
  const plan = { providers: [], adapters: [{ id: "kalender", adapter: "frankenkids" as const }], skipped: [] };
  return (await fetchInputs(plan, catalog, "2027-01-05")).adapters["frankenkids"]?.matched;
};

it("Sammelkalender: Termine gehen nie an einen selbst aufgenommenen Anbieter (Plan 0098, D1)", async () => {
  const house = provider("haus", "Familienhaus Kastanie");
  expect(await matched([house])).toBe(1);
  expect(await matched([provider("haus", "Familienhaus Kastanie", "2027-01-04")])).toBe(0);
  // ein neuer Gast unter gleichem Namen macht dem Haus den Termin nicht streitig
  expect(await matched([house, provider("gast", "Familienhaus Kastanie", "2027-01-04")])).toBe(1);
});
