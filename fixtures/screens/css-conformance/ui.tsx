// Visual face of the CSS conformance harness: one colored row per case
// (green=pass, red=fail, amber=error) with its area, id and status. Renders via
//   bun run scripts/run-example.ts --example=css-conformance --shot=out/css-conformance.png
// It also dogfoods the engine (the grid itself is laid out by ts-native-ui).
//
// Cases are evaluated at module load (before App runs) so the per-case sub-renders
// don't nest inside the grid render.

import { type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
import {
  cssConformanceCaseArea,
  cssConformanceCaseCount,
  cssConformanceCaseId,
  cssConformanceEvaluate,
} from "./runner";

const total = cssConformanceCaseCount();
const statuses: string[] = [];
let passN = 0;
let failN = 0;
let errN = 0;
let evalIndex = 0;
while (evalIndex < total) {
  const status = cssConformanceEvaluate(evalIndex);
  statuses.push(status);
  if (status === "pass") passN += 1;
  else if (status === "fail") failN += 1;
  else errN += 1;
  evalIndex += 1;
}

export default function App(): UINode {
  const rows: UINode[] = [];
  let i = 0;
  while (i < total) {
    const status = statuses[i]!;
    const tone = status === "pass" ? "rp" : (status === "fail" ? "rf" : "re");
    rows.push(
      <div className={"row " + tone}>
        <div className="area" value={cssConformanceCaseArea(i)} />
        <div className="id" value={cssConformanceCaseId(i)} />
        <div className="stat" value={status} />
      </div>,
    );
    i += 1;
  }
  return (
    <div id="root">
      <div className="header" value={"CSS conformance   pass " + passN + "   fail " + failN + "   err " + errN} />
      <div className="list">{rows}</div>
    </div>
  );
}
