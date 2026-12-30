import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";
import { createProgram } from "./program.ts";
import { routeTypes, writeRouteTypes } from "./route-types.ts";

const root = resolve(import.meta.dir, "../../.."), page = "export default function Page() { return <div />; }";
function appOf(files: string[]): string {
  const app = mkdtempSync(join(tmpdir(), "ntui-routes-"));
  for (const file of files) { mkdirSync(join(app, file, ".."), { recursive: true }); writeFileSync(join(app, file), page); }
  writeFileSync(join(app, "ui.tsx"), 'import "./app.css";\n');
  writeFileSync(join(app, "app.css"), "");
  return app;
}
const programOf = (app: string): string => createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} })[0]!.source;

test("the pages of the app are its addresses, without the groups and with any text in an open part", () => {
  const app = appOf(["app/(tabs)/index.tsx", "app/(tabs)/orders/[id].tsx", "app/files/[id]/[page].tsx", "app/_not-found.tsx"]);
  expect(readFileSync(writeRouteTypes(app)!, "utf8")).toContain('path:\n      | "/"\n      | `/files/${string}/${string}`\n      | `/orders/${string}`;');
});

test("the compiler checks them only in an app that has the file, and with the pages of now", () => {
  const app = appOf(["app/index.tsx"]);
  expect(programOf(app)).not.toContain("AppRoutes");
  writeRouteTypes(app);
  writeFileSync(join(app, "app/later.tsx"), page);
  expect(programOf(app)).toContain('| "/later"');
  expect(readFileSync(join(app, "routes.d.ts"), "utf8")).toContain('| "/later"');
});

test("the folder of another project around this one is not written in", () => {
  const app = appOf(["app/index.tsx", "inside/main.ts"]);
  expect(writeRouteTypes(join(app, "inside"))).toBeUndefined();
  expect(existsSync(join(app, "routes.d.ts"))).toBe(false);
});

// The lines of TEXT, each with an address, that the types refuse.
function refused(types: string, text: string): number[] {
  const folder = mkdtempSync(join(tmpdir(), "ntui-routes-")), file = join(folder, "use.ts"), own = join(root, "packages/ts-native-ui/src/app-routes.ts");
  writeFileSync(file, `import type { Href, LinkHref } from "@meedwire/ts-native-ui/app-routes";\n${types}\n${text}`);
  const program = ts.createProgram([file], { strict: true, noEmit: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, baseUrl: folder, paths: { "@meedwire/ts-native-ui/app-routes": [own] }, types: [] });
  const source = program.getSourceFile(file)!, first = source.text.split("\n").length - text.split("\n").length;
  return program.getSemanticDiagnostics(source).map((one) => source.getLineAndCharacterOfPosition(one.start!).line - first);
}
const USES = ['const a: Href = "/orders/7";', 'const b: Href = "/orders?open=1";', 'const c: Href = "../";', 'const d: LinkHref = "https://example.com";', 'const e: Href = "/ordres";', 'const f: LinkHref = "/ordres";', 'const g: Href = "https://example.com";',
  "const h = (some: string): Href => some;"].join("\n");

test("a wrong address is an error; without the file any text is an address", () => {
  const types = routeTypes([{ routePath: "/", routeKind: "index" }, { routePath: "/orders", routeKind: "index" }, { routePath: "/orders/[id]", routeKind: "dynamic" }]);
  expect(refused(types, USES)).toEqual([4, 5, 6, 7]);
  expect(refused("", USES)).toEqual([]);
});
