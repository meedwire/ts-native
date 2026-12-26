// pages.test.ts compiled: writes the program with every page of the app imported, compiles it and runs it.
// bun examples/ts-native-ui-example/tests/run-native.ts [runs of each page] [first run] [page,page], from the root of the repository.
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const [runs = "3", from = "1", only = ""] = process.argv.slice(2), here = resolve(import.meta.dir), app = resolve(here, "../app"), root = resolve(here, "../../..");
const names = readdirSync(app).filter((file) => file.endsWith(".tsx") && !file.startsWith("_")).map((file) => file.slice(0, -4)).sort();
const chosen = only === "" ? names : only.split(",");
const source = `import { console } from "native:console";
import { readFileSync } from "native:fs";
import { parse } from "@meedwire/ts-native-ui-css";
import { router } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { acts, firstDifference, type Act } from "${root}/packages/ts-native-ui-engine/src/box-tree/as-new";
import { RoutedPage, setRoutes, type Route } from "${root}/packages/ts-native-ui-engine/src/box-tree/routes";
import Layout from "${app}/_layout";
${names.map((name, i) => `import Page${i} from "${app}/${name}";`).join("\n")}
const files: string[] = ${JSON.stringify(["packages/ts-native-ui-react-native/src/style.css", "examples/ts-native-ui-example/app.css", "examples/ts-native-ui-example/labs.css", "examples/ts-native-ui-example/components/project-row.css"].map((file) => resolve(root, file)))};
let css = "";
for (const file of files) css += readFileSync(file, "utf8") + "\\n";
const sheet = parse(css);
const names: string[] = ${JSON.stringify(names)};
const addressOf = (name: string): string => name === "index" ? "/" : "/" + name;
const routes: Route[] = [
${names.map((name, i) => `  { path: "${name === "index" ? "/" : "/" + name}", layouts: [Layout], page: Page${i} },`).join("\n")}
];
function go(a: number): string {
  if (a % 4 === 0 && router.canGoBack()) { router.back(); return "back"; }
  const name = names[a % names.length]!;
  router.push(addressOf(name));
  return "go to " + name;
}
const going = (act: Act): Act => act.what === "point" || act.what === "leave" ? { ...act, what: "wait" } : act;
setRoutes(routes, "");
let wrong = 0;
const chosen: string[] = ${JSON.stringify(chosen)};
for (const name of chosen) {
  for (let run = ${from}; run < ${Number(from) + Number(runs)}; run++) {
    const failure = firstDifference({ app: <RoutedPage />, sheet, reset: () => router.replace(addressOf(name)), go }, acts(run, 20).map(going));
    if (failure === undefined) continue;
    wrong++;
    console.log("WRONG " + name + " " + run + ": " + failure.why);
    for (const step of failure.steps) console.log("  " + step);
    break;
  }
}
console.log("PAGES " + chosen.length + ", wrong " + wrong);
`;
const out = resolve(root, ".cache/example-pages");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "pages-native.tsx"), source);
const built = spawnSync("bun", ["run", "cli.ts", "compile", resolve(out, "pages-native.tsx"), "-o", resolve(out, "pages-native"), "-O2"], { cwd: root, encoding: "utf8" });
if (built.status !== 0) {
  console.log((built.stdout + built.stderr).split("\n").filter((line) => !line.includes(" mod")).slice(-8).join("\n"));
  process.exit(1);
}
const run = spawnSync(resolve(out, "pages-native"), [], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
console.log(run.stdout.split("\n").filter((line) => !line.startsWith("NTUI_")).join("\n"));
if (run.status !== 0) console.log("exit " + (run.status ?? run.signal) + " " + run.stderr.slice(-400));
process.exit(run.status === 0 && run.stdout.includes("wrong 0") ? 0 : 1);
