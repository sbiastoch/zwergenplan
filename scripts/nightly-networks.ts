/** Netze des Nachtlaufs für die Matrix in nightly.yml (Plan 0078, E6): `--netz <id>|"" --only a,b` → `netze=[…]` */
import { appendFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { nightlyNetworks } from "./lib/nightly-networks.ts";

const { values } = parseArgs({ options: { netz: { type: "string" }, only: { type: "string" } } });
try {
  const networks = nightlyNetworks(readFileSync(new URL("../data/providers.yaml", import.meta.url), "utf8"), {
    netz: values.netz ?? "",
    only: (values.only ?? "").split(",").filter(Boolean),
  });
  const line = `netze=${JSON.stringify(networks)}`;
  console.log(line);
  const output = process.env["GITHUB_OUTPUT"];
  if (output) appendFileSync(output, `${line}\n`);
} catch (e) {
  console.error(`::error::${(e as Error).message}`);
  process.exit(1);
}
