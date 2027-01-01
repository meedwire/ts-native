import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hasDrawer, hasTabs, opensRoutesInModals, opensRoutesInWindows, opensWindows, paintsSystemBar, showsFarPictures, showsTables, takesPictures, sourcesOf, writesLinks } from "./app-sources.ts";
import { routeCss } from "./route-css.ts";

const root = mkdtempSync(join(tmpdir(), "ntui-sources-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("what a build wrote in the folder of the app is not a source of the app", () => {
  for (const [file, text] of [["app/index.tsx", "one"], ["ui.tsx", "two"], ["types.d.ts", "no"], ["dist/android/app/page.tsx", '<a href="/">'], ["node_modules/x/index.ts", "no"], [".cache/x.ts", "no"]] as const) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  expect(sourcesOf(root)).toEqual(["one", "two"]);
  expect(writesLinks(sourcesOf(root))).toBe(false);
});

test("only an app that opens windows has what opens them", () => {
  expect(opensWindows(['import { openWindow } from "@meedwire/ts-native-ui";'])).toBe(true);
  expect(opensWindows(["const openWindows = 1;"])).toBe(false);
  for (const own of ['options={{ presentation: "window" }}', "{ presentation: 'window', width: 480 }", 'options.presentation = "window"']) expect([own, opensRoutesInWindows([own])]).toEqual([own, true]);
  for (const other of ['options={{ presentation: "card" }}', 'const presentation = "windows";']) expect([other, opensRoutesInWindows([other])]).toEqual([other, false]);
});

test("only an app that may show a picture of the network has what downloads one", () => {
  for (const own of ['<img src="logo.png" />', "<img src={'logo.png'} />", '<Image source={require("./logo.png")} />', 'fetch("https://a.test/orders")', '<a href="https://a.test">'])
    expect([own, showsFarPictures("", [own])]).toEqual([own, false]);
  for (const far of ['<img src="https://a.test/a.png" />', "<img src={photo} />", "<Image source={{ uri: row.photo }} />", "<img src={`https://a.test/${id}`} />"])
    expect([far, showsFarPictures("", [far])]).toEqual([far, true]);
  expect(showsFarPictures(".a { background: url(https://a.test/a.png); }", [])).toBe(true);
});
test("only an app that takes a picture of its window has what takes one", () => {
  for (const own of ['import { captureWindow } from "@meedwire/ts-native-ui/capture";', "import { captureWindow } from '@meedwire/ts-native-ui/capture';"]) expect([own, takesPictures([own])]).toEqual([own, true]);
  for (const other of ['import { signal } from "@meedwire/ts-native-ui";', 'import { capture } from "./ts-native-ui/capture-page.ts";']) expect([other, takesPictures([other])]).toEqual([other, false]);
});
test("only an app with a table has what lays one out", () => {
  for (const own of ["<table>", '<table className="a">', '<div style={{ display: "table" }}>', "row.style.display = 'table-row';", 'createElement("table", null)', '_jsx("table", {})', '(0, r.jsxs)("table", {})']) expect([own, showsTables("", [own])]).toEqual([own, true]);
  for (const other of ["<TableView />", 'const table = "table";', '<div style={{ display: "flex" }}>', "const tables = [];", 'const display = statusOf(order); <View className="v table" />']) expect([other, showsTables("", [other])]).toEqual([other, false]);
  expect([showsTables(".a { display: inline-table; }", []), showsTables(".table { display: flex; }", [])]).toEqual([true, false]);
});
test("screens in modals", () => {
  for (const own of ['options={{ presentation: "modal" }}', "{ presentation: 'transparentModal' }", 'options.presentation = "modal"']) expect([own, opensRoutesInModals([own])]).toEqual([own, true]);
  for (const other of ['options={{ presentation: "card" }}', "<dialog modal open />", 'const presentation = "modals";']) expect([other, opensRoutesInModals([other])]).toEqual([other, false]);
});

test("only the Tabs and the Drawer of the kit bring their looks", () => {
  for (const own of ['import { Tabs } from "@meedwire/ts-native-ui";', 'import {\n  Link,\n  Tabs,\n} from "@meedwire/ts-native-ui";']) expect(hasTabs([own])).toBe(true);
  for (const other of ['import { Tabs } from "../tabs";', 'import { Link } from "@meedwire/ts-native-ui";\nimport { Tabs } from "./tabs";', 'import { TabsProps } from "@meedwire/ts-native-ui";']) expect([other, hasTabs([other])]).toEqual([other, false]);
  expect([hasDrawer(['import { Drawer } from "@meedwire/ts-native-ui";']), hasDrawer(["<Drawer />"])]).toEqual([true, false]);
  // The kit as npm has it, inside a scope.
  expect([hasTabs(['import { Tabs } from "@any-scope/ts-native-ui";']), hasDrawer(["import { Drawer } from '@any-scope/ts-native-ui';"])]).toEqual([true, true]);
  expect([hasTabs(['import { Tabs } from "my-ts-native-ui";']), hasTabs(['import { Tabs } from "../any/ts-native-ui";'])]).toEqual([false, false]);
});

test("o CSS do framework entra só com o que o app usa", () => {
  const bar = routeCss(['import { AppBar, WindowControls } from "@meedwire/ts-native-ui";']);
  expect(routeCss(['import { Text } from "@meedwire/ts-native-ui";'])).toBe("");
  expect(bar).toContain(".ntui-app-bar{");
  expect(bar).not.toContain("@keyframes");
});

test("only an app that may paint the bar of the system has what does it", () => {
  const kit = 'import { AppBar } from "@meedwire/ts-native-ui";\n';
  for (const own of [[`${kit}<AppBar system title="a" />`], [`${kit}<AppBar className="a" style={{ opacity: 1 }}\n  system />`], [`${kit}<AppBar {...bar} />`, "export const bar = { system: true };"]]) expect([own, paintsSystemBar(own)]).toEqual([own, true]);
  for (const other of [`${kit}<AppBar className="a" />`, `${kit}<AppBar style={{ fontFamily: "system-ui" }} />`, "<AppBar system />"]) expect([other, paintsSystemBar([other])]).toEqual([other, false]);
});
