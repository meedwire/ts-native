// CSS conformance runner — lays out each catalog case in the real page (`ScenePage`)
// and diffs the border-box of every selector against the browser oracle.
//
// Soft-fail by design: each case runs in try/catch, so a JS throw becomes an
// "error" result instead of aborting. (A native segfault can't be caught in
// process — the fixture prints a CSS_EVAL breadcrumb before each case so a crash
// localizes.)

import {
  caseAreas,
  caseCount,
  caseCss,
  caseHtml,
  caseIds,
  caseTolerance,
  caseViewportH,
  caseViewportW,
} from "./cases.generated";
import {
  expectedBoxCase,
  expectedBoxCount,
  expectedBoxH,
  expectedBoxIds,
  expectedBoxW,
  expectedBoxX,
  expectedBoxY,
} from "./expected";
import { baselineCount, baselineIds, baselineStatuses } from "./baseline";
import { openHtmlPage } from "@meedwire/ts-native-ui-test/scene-api";

const DEFAULT_TOLERANCE = 0.05;

// Per-case diff detail (primitive columns; reset each evaluation).
const diffSel: string[] = [];
const diffProp: string[] = [];
const diffExpected: number[] = [];
const diffActual: number[] = [];

// Rendered output lines for the just-evaluated case.
const caseLines: string[] = [];

let currentStatus = "pass";
let passCount = 0;
let failCount = 0;
let errorCount = 0;

function absValue(value: number): number {
  return value < 0 ? -value : value;
}

function statusLabel(status: string): string {
  if (status === "pass") return "PASS";
  if (status === "fail") return "FAIL";
  return "ERROR";
}

function baselineStatusForCase(caseIndex: number): string {
  const id = caseIds[caseIndex]!;
  let index = 0;
  while (index < baselineCount) {
    if (baselineIds[index]! === id) return baselineStatuses[index]!;
    index += 1;
  }
  return "unknown";
}

function pushDiff(sel: string, prop: string, expected: number, actual: number): void {
  diffSel.push(sel);
  diffProp.push(prop);
  diffExpected.push(expected);
  diffActual.push(actual);
}

// Renders + compares one case. May throw (caught by the caller). Fills the diff
// columns and sets currentStatus.
function compareCase(caseIndex: number): void {
  diffSel.length = 0;
  diffProp.length = 0;
  diffExpected.length = 0;
  diffActual.length = 0;

  const page = openHtmlPage(caseHtml[caseIndex]!, caseCss[caseIndex]!, caseViewportW[caseIndex]!, caseViewportH[caseIndex]!);
  const rawTolerance = caseTolerance[caseIndex]!;
  const tolerance = rawTolerance < 0 ? DEFAULT_TOLERANCE : rawTolerance;

  for (let boxIndex = 0; boxIndex < expectedBoxCount; boxIndex++) {
    if (expectedBoxCase[boxIndex]! !== caseIndex) continue;
    const sel = "#" + expectedBoxIds[boxIndex]!, found = page.elements(sel), one = found[0];
    if (one === undefined) { pushDiff(sel, "presence", 1, 0); continue; }
    if (found.length > 1) { pushDiff(sel, "ambiguous", 1, found.length); continue; }
    if (absValue(one.box.x - expectedBoxX[boxIndex]!) > tolerance) pushDiff(sel, "x", expectedBoxX[boxIndex]!, one.box.x);
    if (absValue(one.box.y - expectedBoxY[boxIndex]!) > tolerance) pushDiff(sel, "y", expectedBoxY[boxIndex]!, one.box.y);
    if (absValue(one.box.width - expectedBoxW[boxIndex]!) > tolerance) pushDiff(sel, "width", expectedBoxW[boxIndex]!, one.box.width);
    if (absValue(one.box.height - expectedBoxH[boxIndex]!) > tolerance) pushDiff(sel, "height", expectedBoxH[boxIndex]!, one.box.height);
  }
  page.close();

  currentStatus = diffSel.length === 0 ? "pass" : "fail";
}

// Public API — all inputs/outputs are primitives.

export function cssConformanceCaseCount(): number {
  return caseCount;
}

export function cssConformanceCaseId(caseIndex: number): string {
  return caseIndex >= 0 && caseIndex < caseCount ? caseIds[caseIndex]! : "";
}

export function cssConformanceCaseArea(caseIndex: number): string {
  return caseIndex >= 0 && caseIndex < caseCount ? caseAreas[caseIndex]! : "";
}

// Evaluates one case: fills the case's output lines and updates the counters.
// Returns the status ("pass" | "fail" | "error").
export function cssConformanceEvaluate(caseIndex: number): string {
  caseLines.length = 0;
  let errorMessage = "";
  try {
    compareCase(caseIndex);
  } catch (error) {
    currentStatus = "error";
    errorMessage = error instanceof Error ? error.message : "erro desconhecido";
    diffSel.length = 0;
  }

  const id = caseIds[caseIndex]!;
  caseLines.push(
    "CSS_CASE id=" + id + " area=" + caseAreas[caseIndex]! + " status=" + statusLabel(currentStatus) + " diffs=" + diffSel.length,
  );
  if (currentStatus === "error" && errorMessage.length > 0) {
    caseLines.push("CSS_ERROR id=" + id + " message=" + errorMessage);
  }
  let diffIndex = 0;
  while (diffIndex < diffSel.length && diffIndex < 8) {
    caseLines.push(
      "CSS_DIFF id=" + id + " sel=" + diffSel[diffIndex]! + " prop=" + diffProp[diffIndex]! + " expected=" + diffExpected[diffIndex]! + " actual=" + diffActual[diffIndex]!,
    );
    diffIndex += 1;
  }
  if (baselineStatusForCase(caseIndex) === "pass" && currentStatus !== "pass") {
    caseLines.push("CSS_REGRESSION id=" + id);
  }

  if (currentStatus === "pass") passCount += 1;
  else if (currentStatus === "fail") failCount += 1;
  else errorCount += 1;

  return currentStatus;
}

export function cssConformanceLineCount(): number {
  return caseLines.length;
}

export function cssConformanceLine(lineIndex: number): string {
  return lineIndex >= 0 && lineIndex < caseLines.length ? caseLines[lineIndex]! : "";
}

export function cssConformanceSummaryLine(): string {
  return "CSS_CONFORMANCE pass=" + passCount + " fail=" + failCount + " error=" + errorCount + " total=" + caseCount;
}

export function cssConformanceResetTotals(): void {
  passCount = 0;
  failCount = 0;
  errorCount = 0;
}
