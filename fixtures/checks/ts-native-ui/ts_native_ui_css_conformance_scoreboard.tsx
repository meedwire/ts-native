// CSS conformance scoreboard — matrix entry point for the diagnostic harness.
//
// Runs every catalog case through the engine, diffs against the browser oracle,
// and prints a machine-readable scoreboard. FAILs are expected (they are the
// known CSS gaps) and do NOT break the matrix; the gate is only:
//   - the run completes (TS_NATIVE_UI_CSS_CONFORMANCE_SCOREBOARD_DONE), and
//   - no case regressed vs the committed baseline (absence of CSS_REGRESSION).
//
// Standalone loop (what a model iterating on a gap runs):
//   bun run cli.ts compile fixtures/checks/ts-native-ui/ts_native_ui_css_conformance_scoreboard.tsx -o /tmp/cssconf && /tmp/cssconf

import { console } from "native:console";
import {
  cssConformanceCaseCount,
  cssConformanceCaseId,
  cssConformanceEvaluate,
  cssConformanceLine,
  cssConformanceLineCount,
  cssConformanceSummaryLine,
} from "../../../fixtures/screens/css-conformance/runner";

// Streams per case: a CSS_EVAL breadcrumb is printed BEFORE each case is
// evaluated, so if a case natively crashes the engine (a fault try/catch can't
// catch) the last CSS_EVAL names the culprit and every prior result survives.
const total = cssConformanceCaseCount();
let index = 0;
while (index < total) {
  console.log("CSS_EVAL id=" + cssConformanceCaseId(index));
  cssConformanceEvaluate(index);
  let lineIndex = 0;
  const lineCount = cssConformanceLineCount();
  while (lineIndex < lineCount) {
    console.log(cssConformanceLine(lineIndex));
    lineIndex += 1;
  }
  index += 1;
}
console.log(cssConformanceSummaryLine());
console.log("TS_NATIVE_UI_CSS_CONFORMANCE_SCOREBOARD_DONE");
