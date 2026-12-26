// The same as labs.test.ts, compiled: random acts on the pages of situations, each compared with the page made from the start.
// bun run cli.ts compile examples/ts-native-ui-example/tests/labs-native.tsx -o <out> && <out>, from the root of the repository.
import { console } from "native:console";
import { readFileSync } from "native:fs";
import { parse } from "@meedwire/ts-native-ui-css";
import { type UINode } from "@meedwire/ts-native-ui";
import { acts, firstDifference } from "../../../packages/ts-native-ui-engine/src/box-tree/as-new";
import RootLayout from "../app/_layout";
import DrawerLabPage, { resetDrawerLab } from "../app/drawer-lab";
import FormLabPage, { resetFormLab } from "../app/form-lab";
import ListLabPage, { resetListLab } from "../app/list-lab";
import StateLabPage, { resetStateLab } from "../app/state-lab";
import TouchLabPage, { resetTouchLab } from "../app/touch-lab";

const RUNS = 40;
const files: string[] = ["packages/ts-native-ui-react-native/src/style.css", "examples/ts-native-ui-example/app.css", "examples/ts-native-ui-example/labs.css", "examples/ts-native-ui-example/components/project-row.css"];
let css = "";
for (const file of files) css += readFileSync(file, "utf8") + "\n";
const sheet = parse(css);

function check(name: string, app: UINode, reset: () => void): void {
  for (let run = 1; run <= RUNS; run++) {
    const failure = firstDifference({ app, sheet, reset }, acts(run, 25));
    if (failure === undefined) continue;
    console.log(name + " run " + run + ": " + failure.why);
    for (const step of failure.steps) console.log("  " + step);
    return;
  }
  console.log(name + " " + RUNS + " runs ok");
}
check("touch", <RootLayout><TouchLabPage /></RootLayout>, resetTouchLab);
check("drawer", <RootLayout><DrawerLabPage /></RootLayout>, resetDrawerLab);
check("list", <RootLayout><ListLabPage /></RootLayout>, resetListLab);
check("form", <RootLayout><FormLabPage /></RootLayout>, resetFormLab);
check("state", <RootLayout><StateLabPage /></RootLayout>, resetStateLab);
