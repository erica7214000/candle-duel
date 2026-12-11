import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readPageSource } from "./page-source.mjs";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

function loadMarket(directory, file, marketType, names = {}) {
  const [header, ...lines] = readFileSync(directory + "/" + file, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const columns = header.split(",").map(label => label.replaceAll('"', "").toLowerCase());
  const indices = ["date", "open", "high", "low", "close", "volume"].map(name => columns.indexOf(name === "date" && columns[0] === "" ? "" : name));
  if (indices.includes(-1)) throw new Error("Unexpected data columns in " + file);
  const rows = lines.map(line => {
    const values = line.split(",").map(value => value.replaceAll('"', "").trim());
    return [values[indices[0]], ...indices.slice(1).map(index => Number(values[index]))];
  }).filter(([day, o, h, l, c, v]) => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    [o, h, l, c].every(value => Number.isFinite(value) && value > 0) &&
    Number.isFinite(v) && v > 0 && h >= Math.max(o, c) && l <= Math.min(o, c));
  rows.sort(([a], [b]) => a.localeCompare(b));
  const symbol = file.match(/\d{6}/)[0];
  return { symbol, marketType, name: names[symbol], rows: rows.slice(-1251) };
}

function loadPool(directory, marketType, names, minimum = 5) {
  const pool = readdirSync(directory).filter(file => file.endsWith(".csv")).sort()
    .map(file => loadMarket(directory, file, marketType, names))
    .filter(market => market.rows.length >= 71);
  if (pool.length < minimum) throw new Error("Missing historical data for " + marketType);
  return pool;
}

const etfs = loadPool("data", "etf");
const stockNames = JSON.parse(readFileSync("data/stocks/names.json", "utf8"));
const stocks = loadPool("data/stocks", "stock", stockNames, 0);
const expanded = existsSync("data/expanded-stocks.json")
  ? JSON.parse(readFileSync("data/expanded-stocks.json", "utf8"))
  : readdirSync("data/stock-series").filter(file => file.endsWith(".json")).sort()
      .flatMap(file => JSON.parse(readFileSync("data/stock-series/" + file, "utf8")))
      .map(([symbol, name, rows]) => [symbol, name, gzipSync(JSON.stringify(rows)).toString("base64")]);
const stockCount = stocks.length + expanded.length;
if (stockCount < 5) throw new Error("Missing historical data for stock");
const markets = [...etfs, ...stocks];
const cookieGlyphs = readFileSync("fonts/KNMaiyuan-cookie-glyphs.svg", "utf8").trim();
const cookieFontLicense = readFileSync("fonts/KNMaiyuan-OFL.txt", "utf8").trim();
const roundReview = readFileSync("round-review.js", "utf8");
const settlementArt = Object.fromEntries(readdirSync("art/tiles").filter(f=>f.endsWith(".webp")).map(f => [f.slice(0,-5),readFileSync("art/tiles/"+f).toString("base64")]));
const settlementArtVersions = Object.fromEntries(Object.entries(settlementArt).map(([k,v])=>[k,createHash("sha256").update(Buffer.from(v,"base64")).digest("hex").slice(0,16)]));
const page = readPageSource()
  .replace("<!-- %%COOKIE_GLYPHS%% -->", () => cookieGlyphs)
  .replace("%%COOKIE_FONT_LICENSE%%", () => "\n" + cookieFontLicense + "\n")
  .replace("/* %%ROUND_REVIEW%% */", () => roundReview)
  .replace("/* %%SETTLEMENT_ART_VERSIONS%% */ {}", () => JSON.stringify(settlementArtVersions))
  .replace("%%SITE_WORDMARK_VERSION%%", () => settlementArtVersions["site-wordmark"])
  ;
const worker = readFileSync("worker.js", "utf8");
mkdirSync("dist/server", { recursive: true });
writeFileSync("dist/server/index.js", "const PAGE = " + JSON.stringify(page) + ";\nconst SETTLEMENT_ASSETS = " + JSON.stringify(settlementArt) + ";\nconst MARKETS = " +
  JSON.stringify(markets) + ";\nconst EXPANDED_STOCKS = " + JSON.stringify(expanded) +
  ";\n" + roundReview + "\n" + worker);
console.log("Packaged", stockCount, "stock and", etfs.length, "ETF daily series");
