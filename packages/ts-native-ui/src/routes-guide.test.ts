// The guide of the routes (`documentation/guide/routes.md`) says all there is: a name, an option or a prop that enters without it fails here.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const GUIDE = readFileSync(resolve(import.meta.dir, "../../../documentation/guide/routes.md"), "utf8");
const source = (name: string): string => readFileSync(resolve(import.meta.dir, name), "utf8");
// Of the engine and of who writes the program, not of an app.
const INNER = ["cardsIn", "mainRoute", "registerRouteHost", "screenAt", "setRouteParam", "registerNavigationCallback", "__ntui_set_root_redirect", "isInternalHref", "resolveLinkPathname"];
// What every element has, and what a page is given.
const COMMON = ["children", "onScroll", "onLayout", "target", "rel"];

function missing(names: readonly string[]): string[] { return names.filter((name) => !new RegExp(`\\b${name}\\b`).test(GUIDE)); }

test("the guide of the routes has every name an app can import", () => {
  const index = source("index.ts"), names: string[] = [];
  for (const [, list = ""] of index.matchAll(/export \{([^}]*)\} from "\.\/(?:router|tabs|drawer|windows)\.ts"/g)) names.push(...list.split(",").map((one) => one.trim()).filter((one) => one !== ""));
  expect(names.length).toBeGreaterThan(20);
  expect(missing(names.filter((name) => !INNER.includes(name)))).toEqual([]);
});

test("the guide of the routes has every option of a screen and every prop", () => {
  const names: string[] = [];
  for (const [file, interfaces] of [
    ["router.ts", ["Router", "LinkProps", "StackScreenOptions", "TabsScreenOptions", "DrawerScreenOptions", "TabIconProps", "HeaderButtonProps", "StackProps", "StackScreenProps", "StackProtectedProps"]],
    ["tabs.ts", ["TabsProps"]], ["drawer.ts", ["DrawerProps"]], ["windows.ts", ["WindowOptions", "AppWindow"]],
  ] as const) for (const name of interfaces) {
    const body = new RegExp(`export interface ${name}\\b[^{]*\\{([^]*?)\\}(?:\\n|$)`).exec(source(file))?.[1];
    expect(body, name).toBeDefined();
    for (const [, field = ""] of (body ?? "").matchAll(/(?:^|[;{\n])\s*(?:readonly )?(\w+)\??(?=[:(])/g)) names.push(field);
  }
  expect(names.length).toBeGreaterThan(40);
  expect(missing([...new Set(names)].filter((name) => !COMMON.includes(name)))).toEqual([]);
});
