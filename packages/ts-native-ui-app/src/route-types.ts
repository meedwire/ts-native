// The addresses of the app as a type, from the files of its pages: `push("/ordres")` is then an error of the compiler and of the editor. An app
// asks for it by having `routes.d.ts` beside `app/` (`ts-native types` writes it). Each build brings it up to date, and checks with what the pages are now.
import { existsSync, readFileSync, writeFileSync } from "fs";
import { dirname, join, relative } from "path";
import { collectRouterRouteFiles, locateRouterAppDirFromSeed } from "@meedwire/ts-native-compiler/provider";

export interface RouteAddress { routePath: string; routeKind: string }

/** `/orders/[id]` is `/orders/${string}`. The page of an address that is no other's has none. */
export function routeTypes(routes: readonly RouteAddress[]): string {
  const paths = routes.filter((route) => route.routeKind !== "not-found").map((route) => route.routePath.split("/").map((part) => part.startsWith("[") ? "${string}" : part).join("/"));
  const all = [...new Set(paths)].sort().map((path) => path.includes("${") ? `\`${path}\`` : JSON.stringify(path));
  return `declare module "@meedwire/ts-native-ui/app-routes" {\n  interface AppRoutes {\n    path:\n${all.map((path) => `      | ${path}`).join("\n")};\n  }\n}\n`;
}

const HEAD = "// Written by ts-native from the pages in app/. The addresses that `push`, `replace` and `<Link>` take.\nexport {};\n";
const fileFor = (appDir: string): string => join(dirname(appDir), "routes.d.ts");
function write(appDir: string, routes: readonly RouteAddress[]): string {
  const file = fileFor(appDir), text = HEAD + routeTypes(routes);
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) writeFileSync(file, text);
  return file;
}
/** For an app that asked for them. */
export function routeTypesOf(appDir: string, routes: readonly RouteAddress[]): string {
  if (!existsSync(fileFor(appDir))) return "";
  write(appDir, routes);
  return routeTypes(routes);
}
/** For `ts-native types`: the file, or nothing when the project in ROOT has no pages in `app/`. */
export function writeRouteTypes(root: string): string | undefined {
  const appDir = locateRouterAppDirFromSeed(join(root, "index.tsx"));
  // It is looked for further up too, where it is of another project.
  if (!appDir || relative(root, appDir).startsWith("..")) return undefined;
  const { routes } = collectRouterRouteFiles({ routeDir: appDir });
  return routes.length === 0 ? undefined : write(appDir, routes);
}
