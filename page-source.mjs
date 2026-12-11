import { readFileSync } from "node:fs";

// Keep presentation data in one place. Build and source-level tests must see
// the same template; preserve the JSON text so the deployed page stays identical.
export function readPageSource() {
  let page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const [marker, file] of [
    ["AWARD_LAYER_ART", "settlement-art.json"],
    ["AWARD_COPY_V21", "settlement-copy.json"],
  ]) {
    const token = `/* %%${marker}%% */ {}`;
    if (page.split(token).length !== 2) throw new Error(`Expected one ${marker} placeholder`);
    const source = readFileSync(new URL(file, import.meta.url), "utf8").trim();
    JSON.parse(source);
    page = page.replace(token, () => source);
  }
  return page;
}
