// Every page of the app, with a person that also goes from one to another: the screen is always what the same state gives when it opens.
import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "@meedwire/ts-native-ui-css";
import { router, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { acts, firstDifference, type Act } from "../../../packages/ts-native-ui-engine/src/box-tree/as-new";
import { RoutedPage, setRoutes, type Route } from "../../../packages/ts-native-ui-engine/src/box-tree/routes";
import Layout from "../app/_layout";

const read = (file: string): string => readFileSync(resolve(import.meta.dir, file), "utf8"), app = resolve(import.meta.dir, "../app");
const sheet = parse(["../../../packages/ts-native-ui-react-native/src/style.css", "../app.css", "../labs.css", "../components/project-row.css"].map(read).join("\n"));
const names = readdirSync(app).filter((file) => file.endsWith(".tsx") && !file.startsWith("_")).map((file) => file.slice(0, -4)).sort();
const addressOf = (name: string): string => name === "index" ? "/" : "/" + name;
const routes: Route[] = await Promise.all(names.map(async (name) => {
  const { default: page }: { default: () => UINode } = await import(resolve(app, name + ".tsx"));
  return { path: addressOf(name), layouts: [Layout], page };
}));
// The page of the codes shows the time.
setSystemTime(new Date("2026-01-01T00:00:10Z"));
const runs = Number(process.env.LAB_RUNS ?? 2), from = Number(process.env.LAB_FROM ?? 1), only = process.env.PAGE ?? "";

function go(a: number): string {
  if (a % 4 === 0 && router.canGoBack()) { router.back(); return "back"; }
  const name = names[a % names.length]!;
  router.push(addressOf(name));
  return "go to " + name;
}
const going = (act: Act): Act => act.what === "point" || act.what === "leave" ? { ...act, what: "wait" } : act;

test("every page, and the way from one to another, is what it would be from the start", () => {
  setRoutes(routes, "");
  const wrong: string[] = [];
  for (const name of names) {
    if (only !== "" && !only.split(",").includes(name)) continue;
    for (let run = from; run < from + runs; run++) {
      const failure = firstDifference({ app: jsx(RoutedPage, {}), sheet, reset: () => router.replace(addressOf(name)), go }, acts(run, 20).map(going));
      if (failure === undefined) continue;
      wrong.push(`${name} ${run}: ${failure.why}\n  ${failure.steps.join("\n  ")}\n  ${JSON.stringify(failure.acts)}`);
      break;
    }
  }
  expect(names.length).toBeGreaterThan(30);
  expect(wrong).toEqual([]);
}, 600_000);
