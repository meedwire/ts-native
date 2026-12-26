/**
 * Contracts and data structures for the native router feature.
 */
export const NATIVE_ROUTER_FEATURE_ID = "native:router";

export type NativeRouterRouteKind = "index" | "static" | "dynamic" | "not-found";

export interface NativeRouterRouteFile {
  sourcePath: string;
  routePath: string;
  routeKind: NativeRouterRouteKind;
  segment: string;
  params: string[];
  layoutChain: string[];
}

export interface NativeRouterDiscoveryResult {
  appDir: string | null;
  routes: NativeRouterRouteFile[];
  layoutFiles: string[];
  errors: string[];
}

export interface NativeRouterBindings {
  hasNativeRouterImport: boolean;
  discovery: NativeRouterDiscoveryResult;
}
