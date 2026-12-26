import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { collectRouterRouteFiles, type NativeRouterRouteFile } from "../../packages/ts-native-compiler/src/features/router/routeDiscovery.ts";

// The pages of `app/`, or of `routes/`, next to the entry.
export function routesOf(entry: string): NativeRouterRouteFile[] {
  const dir = ["app", "routes"].map((name) => resolve(dirname(entry), name)).find((one) => existsSync(one));
  return dir === undefined ? [] : collectRouterRouteFiles({ routeDir: dir }).routes;
}
