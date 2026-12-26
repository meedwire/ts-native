// CSS conformance oracle — renders each catalog case in real Chrome (headless,
// via CDP) and bakes the border-box of every selector into
// fixtures/screens/css-conformance/expected.ts. This is the W3C target the engine is
// diffed against.
//
// Usage:
//   bun run scripts/generate/css-conformance-oracle.ts --list-cases   # validate catalog, no Chrome
//   bun run scripts/generate/css-conformance-oracle.ts --json         # print measured boxes as JSON
//   bun run scripts/generate/css-conformance-oracle.ts --write        # regenerate expected.ts (needs Chrome)
//
// Chrome is only needed when adding/editing cases; expected.ts is committed, so
// the day-to-day loop (compile + run the fixture) never touches a browser.

import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { cssConformanceCases, type CssConformanceCase } from "../../fixtures/screens/css-conformance/cases.ts";
import { openTab, startChrome } from "../lib/chrome.ts";

type BrowserBox = { id: string; x: number; y: number; width: number; height: number };
type OracleResult = { id: string; boxes: BrowserBox[] };

const expectedPath = resolve(import.meta.dir, "../../fixtures/screens/css-conformance/expected.ts");
const casesGeneratedPath = resolve(import.meta.dir, "../../fixtures/screens/css-conformance/cases.generated.ts");
const args = new Set(process.argv.slice(2));

async function main(): Promise<void> {
  validateCatalog(cssConformanceCases);
  if (args.has("--list-cases")) {
    for (const entry of cssConformanceCases) console.log(`${entry.area}\t${entry.id}`);
    console.log(`CSS_CONFORMANCE_ORACLE_CATALOG_OK cases=${cssConformanceCases.length}`);
    return;
  }

  // Regenerating the primitive cases module needs no browser.
  if (args.has("--emit-cases")) {
    writeFileSync(casesGeneratedPath, formatCasesGeneratedModule(cssConformanceCases));
    console.log(`wrote ${casesGeneratedPath} (${cssConformanceCases.length} cases)`);
    return;
  }

  const results = await collectBrowserOracle(cssConformanceCases);

  if (args.has("--write")) {
    writeFileSync(casesGeneratedPath, formatCasesGeneratedModule(cssConformanceCases));
    writeFileSync(expectedPath, formatExpectedModule(cssConformanceCases, results));
    console.log(`wrote ${casesGeneratedPath} + ${expectedPath} (${results.length} cases)`);
    return;
  }
  console.log(JSON.stringify({ cases: results }, null, 2));
}

// ---- catalog validation (no browser) --------------------------------------

function validateCatalog(cases: CssConformanceCase[]): void {
  const seen = new Set<string>();
  for (const entry of cases) {
    const where = `caso "${entry.id}"`;
    if (entry.id.length === 0) throw new Error("catálogo contém caso sem id");
    if (seen.has(entry.id)) throw new Error(`catálogo contém id duplicado: ${entry.id}`);
    seen.add(entry.id);
    if (!/^[a-z0-9-]+$/.test(entry.id)) throw new Error(`${where}: id deve ser kebab-case`);
    if (entry.viewportWidth <= 0 || entry.viewportHeight <= 0) throw new Error(`${where}: viewport inválido`);
    if (entry.html.trim().length === 0) throw new Error(`${where}: html vazio`);
    if (entry.css.trim().length === 0) throw new Error(`${where}: css vazio`);
    if (entry.selectors.length === 0) throw new Error(`${where}: sem selectors`);

    // Text must not drive geometry (browser font metrics ≠ engine metrics) — salvo nos casos `text: true`: o Chrome do
    // oraculo carrega a MESMA Roboto do motor (ver buildCaseHtml), entao as metricas coincidem.
    for (const chunk of entry.text === true ? [] : entry.html.split(">")) {
      const text = chunk.split("<")[0] ?? "";
      if (text.trim().length > 0) {
        throw new Error(
          `${where}: casos geométricos não podem ter texto ("${text.trim()}") — as métricas de fonte do browser vazariam para a geometria; use caixas fixas`,
        );
      }
    }

    for (const selector of entry.selectors) {
      if (!selector.startsWith("#")) throw new Error(`${where}: selector "${selector}" deve ser "#id"`);
      const id = selector.slice(1);
      if (!new RegExp(`id="${id}"`).test(entry.html) && !new RegExp(`id='${id}'`).test(entry.html)) {
        throw new Error(`${where}: selector "${selector}" não tem elemento id="${id}" no html`);
      }
    }
  }
}


async function collectBrowserOracle(cases: CssConformanceCase[]): Promise<OracleResult[]> {
  const chrome = await startChrome();
  try {
    const tab = await openTab(chrome.address), results: OracleResult[] = [];
    for (const entry of cases) {
      await tab.send("Emulation.setDeviceMetricsOverride", { width: entry.viewportWidth, height: entry.viewportHeight, deviceScaleFactor: 1, mobile: false });
      results.push({ id: entry.id, boxes: await tab.value<BrowserBox[]>(boxesScript(entry)) });
    }
    return results;
  } finally {
    chrome.stop();
  }
}

function boxesScript(entry: CssConformanceCase): string {
  return `(async () => {
    document.open();
    document.write(${JSON.stringify(caseHtml(entry))});
    document.close();
    await document.fonts.load("16px Roboto");
    await document.fonts.ready;
    const short = (v) => Math.round(v * 1000) / 1000;
    return ${JSON.stringify(entry.selectors)}.map((selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { id: selector.slice(1), x: short(r.left), y: short(r.top), width: short(r.width), height: short(r.height) };
    });
  })()`;
}

// The font the engine has too, so that both measure the same.
const ROBOTO = `data:font/ttf;base64,${readFileSync(resolve(import.meta.dir, "../../packages/ts-native-ui-app/fonts/Roboto-Regular.ttf")).toString("base64")}`;
function caseHtml(entry: CssConformanceCase): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: "Roboto"; src: url("${ROBOTO}"); font-weight: 100 900; }
html, body { margin: 0; padding: 0; font-family: "Roboto"; font-size: 16px; }
${entry.css}</style></head><body>${entry.html}</body></html>`;
}

// Emits flat PRIMITIVE arrays (never object arrays). The compiled runner reads
// these; array-slot codegen is stable across the whole-program shape table,
// unlike cross-module object-property access (which the ts-native codegen
// currently corrupts — see cases.ts header + README).
function formatCasesGeneratedModule(cases: CssConformanceCase[]): string {
  const ids: string[] = [];
  const areas: string[] = [];
  const vw: number[] = [];
  const vh: number[] = [];
  const html: string[] = [];
  const css: string[] = [];
  const tolerance: number[] = []; // -1 => use runner default
  const notes: string[] = [];
  for (const entry of cases) {
    ids.push(entry.id);
    areas.push(entry.area);
    vw.push(entry.viewportWidth);
    vh.push(entry.viewportHeight);
    html.push(entry.html);
    css.push(entry.css);
    tolerance.push(entry.tolerance === undefined ? -1 : entry.tolerance);
    notes.push(entry.notes ?? "");
  }
  const out: string[] = [
    "// GENERATED by scripts/generate/css-conformance-oracle.ts (--emit-cases / --write). Do not edit by hand.",
    "// Flat primitive projection of cases.ts, safe for the compiled runner to read.",
    "",
    "export const caseCount = " + cases.length + ";",
    stringArrayConst("caseIds", ids),
    stringArrayConst("caseAreas", areas),
    numberArrayConst("caseViewportW", vw),
    numberArrayConst("caseViewportH", vh),
    stringArrayConst("caseHtml", html),
    stringArrayConst("caseCss", css),
    numberArrayConst("caseTolerance", tolerance),
    stringArrayConst("caseNotes", notes),
    "",
  ];
  return out.join("\n");
}

function formatExpectedModule(cases: CssConformanceCase[], results: OracleResult[]): string {
  const boxCase: number[] = [];
  const boxIds: string[] = [];
  const boxX: number[] = [];
  const boxY: number[] = [];
  const boxW: number[] = [];
  const boxH: number[] = [];
  for (let caseIndex = 0; caseIndex < cases.length; caseIndex += 1) {
    const caseId = cases[caseIndex]!.id;
    const result = results.find((entry) => entry.id === caseId);
    if (result === undefined) continue;
    for (const box of result.boxes) {
      boxCase.push(caseIndex);
      boxIds.push(box.id);
      boxX.push(box.x);
      boxY.push(box.y);
      boxW.push(box.width);
      boxH.push(box.height);
    }
  }
  const out: string[] = [
    "// GENERATED by scripts/generate/css-conformance-oracle.ts --write. Do not edit by hand.",
    "// W3C target (real Chrome border-boxes), flattened to primitive arrays aligned",
    "// with cases.generated.ts by caseIndex. Regenerate:",
    "//   bun run scripts/generate/css-conformance-oracle.ts --write   (needs Chrome / CHROME_BIN)",
    "",
    "export const expectedBoxCount = " + boxCase.length + ";",
    numberArrayConst("expectedBoxCase", boxCase),
    stringArrayConst("expectedBoxIds", boxIds),
    numberArrayConst("expectedBoxX", boxX),
    numberArrayConst("expectedBoxY", boxY),
    numberArrayConst("expectedBoxW", boxW),
    numberArrayConst("expectedBoxH", boxH),
    "",
  ];
  return out.join("\n");
}

function stringArrayConst(name: string, values: string[]): string {
  const parts: string[] = [];
  for (const value of values) parts.push("  " + JSON.stringify(value) + ",");
  return "export const " + name + ": string[] = [\n" + parts.join("\n") + "\n];";
}

function numberArrayConst(name: string, values: number[]): string {
  const parts: string[] = [];
  for (const value of values) parts.push("  " + value + ",");
  return "export const " + name + ": number[] = [\n" + parts.join("\n") + "\n];";
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
