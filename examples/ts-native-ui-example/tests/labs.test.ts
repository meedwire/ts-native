// The pages of situations: whatever a person does in them, the screen has to be what the same state gives when the page opens.
import { expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "@meedwire/ts-native-ui-css";
import { type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { acts, firstDifference, outline, Visit } from "../../../packages/ts-native-ui-engine/src/box-tree/as-new";
import RootLayout from "../app/_layout";
import DrawerLabPage, { resetDrawerLab } from "../app/drawer-lab";
import FormLabPage, { resetFormLab } from "../app/form-lab";
import ListLabPage, { resetListLab } from "../app/list-lab";
import StateLabPage, { resetStateLab } from "../app/state-lab";
import TouchLabPage, { resetTouchLab } from "../app/touch-lab";
import AsyncLabPage, { resetAsyncLab } from "../app/async-lab";
import FilterLabPage, { resetFilterLab } from "../app/filter-lab";
import NativeLabPage, { resetNativeLab } from "../app/native-lab";
import OtpLabPage, { resetOtpLab } from "../app/otp-lab";
import ThreadsLabPage, { resetThreadsLab } from "../app/threads-lab";

const read = (file: string): string => readFileSync(resolve(import.meta.dir, file), "utf8");
const sheet = parse(["../../../packages/ts-native-ui-react-native/src/style.css", "../app.css", "../labs.css", "../components/project-row.css"].map(read).join("\n"));
const LABS: [string, () => UINode, () => void][] = [
  ["touch", TouchLabPage, resetTouchLab], ["drawer", DrawerLabPage, resetDrawerLab], ["list", ListLabPage, resetListLab], ["form", FormLabPage, resetFormLab], ["state", StateLabPage, resetStateLab],
  ["async", AsyncLabPage, resetAsyncLab], ["filter", FilterLabPage, resetFilterLab], ["native", NativeLabPage, resetNativeLab], ["otp", OtpLabPage, resetOtpLab], ["threads", ThreadsLabPage, resetThreadsLab],
];
// The page of the codes shows the time.
setSystemTime(new Date("2026-01-01T00:00:10Z"));
const runs = Number(process.env.LAB_RUNS ?? 25), from = Number(process.env.LAB_FROM ?? 1);

for (const [name, page, reset] of LABS) {
  test(`${name}: after anything a person does, the page is what it would be from the start`, () => {
    // However many pages were open before, it opens the same.
    const site = { app: jsx(RootLayout, { children: jsx(page, {}) }), sheet, reset };
    const opened = (): string[] => { const visit = new Visit(site); try { return outline(visit.screen); } finally { visit.close(); } };
    try {
      const first = opened();
      for (let run = from; run < from + runs; run++) {
        const failure = firstDifference(site, acts(run, 25));
        if (failure !== undefined) throw new Error(`run ${run}: ${failure.why}\n  ${failure.steps.join("\n  ")}\n  ${JSON.stringify(failure.acts)}`);
        expect([run, ...opened()]).toEqual([run, ...first]);
      }
    } finally { reset(); }
    expect(true).toBe(true);
  }, 120_000);
}
