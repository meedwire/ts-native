import ts from "typescript";
import { basename, dirname, extname, relative, resolve as resolvePath } from "path";
import type {
  NativeRouterBindings,
  NativeRouterRouteFile,
} from "./contract.ts";
import type { NativeRouterRouteKind } from "./contract.ts";

const NATIVE_ROUTER_MODULE = "native:router";
// Diretorios reconhecidos como raiz de rotas, em ordem de preferencia. `routes`
// e o nome canonico (diz o que a pasta E); `app` fica por compatibilidade com os
// exemplos que ja existem. Quando os dois existem lado a lado, `routes` vence —
// assim um projeto migra sem quebrar o outro.
const ROUTE_DIRECTORY_NAMES = ["routes", "app"] as const;
const ROUTE_EXTENSIONS = [".ts", ".tsx"] as const;
const MAX_APP_DIR_SCAN_DEPTH = 16;

interface RouteDirectoryState {
  hasIndexRoute: boolean;
  hasDynamicIndexRoute: boolean;
}

interface ParsedRouteLeaf {
  routeKind: NativeRouterRouteKind;
  segment: string;
}

interface RouteFileDescriptor {
  sourcePath: string;
  directorySegments: string[];
  routeKind: NativeRouterRouteKind;
  segment: string;
}

interface LayoutFileDescriptor {
  type: "layout";
  sourcePath: string;
  directorySegments: string[];
}

function isNodeModulesPath(filePath: string): boolean {
  return filePath.replaceAll("\\", "/").includes("/node_modules/");
}

function hasImportSpecifier(
  sourceFile: ts.SourceFile,
  moduleName: string,
): boolean {
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const moduleSpecifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(moduleSpecifier)) continue;
    if (moduleSpecifier.text !== moduleName) continue;
    return true;
  }
  return false;
}

function hasNativeRouterImport(program: ts.Program): boolean {
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    if (hasImportSpecifier(sourceFile, NATIVE_ROUTER_MODULE)) return true;
  }
  return false;
}

export function locateRouterAppDirFromSeed(seed: string): string | null {
  let cursor = ts.sys.resolvePath(seed);

  if (!cursor.endsWith("/")) {
    if (ts.sys.fileExists(cursor) && !ts.sys.directoryExists(cursor)) {
      cursor = ts.sys.resolvePath(dirname(cursor));
    }
  }

  for (let depth = 0; depth < MAX_APP_DIR_SCAN_DEPTH; depth += 1) {
    for (const directoryName of ROUTE_DIRECTORY_NAMES) {
      if (ts.sys.directoryExists(cursor) && basename(cursor) === directoryName) {
        return cursor;
      }
    }

    for (const directoryName of ROUTE_DIRECTORY_NAMES) {
      const siblingRouteDir = resolvePath(cursor, directoryName);
      if (ts.sys.directoryExists(siblingRouteDir)) {
        return siblingRouteDir;
      }
    }

    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  return null;
}

function locateRouterAppDir(program: ts.Program): string | null {
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    if (isNodeModulesPath(sourceFile.fileName)) continue;
    const routeDir = locateRouterAppDirFromSeed(sourceFile.fileName);
    if (routeDir) return routeDir;
  }

  for (const rootName of program.getRootFileNames()) {
    if (isNodeModulesPath(rootName)) continue;
    const routeDir = locateRouterAppDirFromSeed(rootName);
    if (routeDir) return routeDir;
  }

  return null;
}

function parseRouteLeaf(fileName: string): ParsedRouteLeaf | null {
  if (fileName === "_layout") {
    return null;
  }

  if (fileName === "_not-found") {
    return { routeKind: "not-found", segment: "_not-found" };
  }

  if (fileName === "index") {
    return { routeKind: "index", segment: "index" };
  }

  const dynamicMatch = /^\[([A-Za-z0-9_]+)\]$/.exec(fileName);
  if (dynamicMatch) {
    return { routeKind: "dynamic", segment: dynamicMatch[1] };
  }

  if (fileName.startsWith("_")) {
    return null;
  }

  if (fileName.startsWith("[") || fileName.endsWith("]")) {
    return null;
  }

  return { routeKind: "static", segment: fileName };
}

function isGroupSegment(segment: string): boolean {
  return segment.length > 1 && segment.startsWith("(") && segment.endsWith(")");
}

function normalizeRouteDirectorySegments(segments: string[]): string[] {
  return segments.filter((segment) => !isGroupSegment(segment) && segment.length > 0);
}

function normalizeRouteDirectoryKey(segments: string[]): string {
  return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

function normalizeRouteParamSegments(segments: string[]): string[] {
  const out: string[] = [];
  for (const segment of segments) {
    const match = /^\[([A-Za-z0-9_]+)\]$/.exec(segment);
    if (match) out.push(match[1]!);
  }
  return out;
}

function buildRoutePath(params: {
  directorySegments: string[];
  routeKind: NativeRouterRouteKind;
  segment: string;
}): string {
  if (params.routeKind === "not-found") {
    return params.directorySegments.length === 0
      ? "/_not-found"
      : `/${params.directorySegments.concat("_not-found").join("/")}`;
  }

  if (params.routeKind === "index") {
    return params.directorySegments.length === 0
      ? "/"
      : `/${params.directorySegments.join("/")}`;
  }

  const segment =
    params.routeKind === "dynamic"
      ? `[${params.segment}]`
      : params.segment;
  return `/${params.directorySegments.concat(segment).join("/")}`;
}

function collectRouteFileDescriptor(
  routeDir: string,
  sourcePath: string,
): RouteFileDescriptor | LayoutFileDescriptor | null {
  const extension = extname(sourcePath);
  if (!ROUTE_EXTENSIONS.includes(extension as (typeof ROUTE_EXTENSIONS)[number])) {
    return null;
  }

  const fileName = basename(sourcePath, extension);
  const routeRelativePath = relative(routeDir, sourcePath).replaceAll("\\", "/");
  const segments = routeRelativePath.split("/").filter(Boolean);
  if (segments.length === 0) {
    return null;
  }

  if (fileName === "_layout") {
    return { type: "layout", sourcePath, directorySegments: segments.slice(0, -1) };
  }

  const leaf = parseRouteLeaf(fileName);
  if (!leaf) {
    return null;
  }

  return {
    sourcePath,
    directorySegments: segments.slice(0, -1),
    routeKind: leaf.routeKind,
    segment: leaf.segment,
  };
}

export function collectRouterRouteFiles(params: {
  routeDir: string;
}): { routes: NativeRouterRouteFile[]; layoutFiles: string[]; errors: string[] } {
  const sourceFiles = ts.sys.readDirectory(
    params.routeDir,
    [...ROUTE_EXTENSIONS],
    ["node_modules"],
  );

  const discoveredRoutes = new Map<string, NativeRouterRouteFile>();
  const routeDirectoryState = new Map<string, RouteDirectoryState>();
  const layoutFilesByDirectory = new Map<string, string>();
  const routeDescriptors: RouteFileDescriptor[] = [];
  const layoutFiles: string[] = [];
  const errors: string[] = [];

  for (const sourcePath of sourceFiles) {
    const descriptor = collectRouteFileDescriptor(params.routeDir, sourcePath);
    if (!descriptor) continue;

    if ("type" in descriptor && descriptor.type === "layout") {
      layoutFiles.push(sourcePath);
      layoutFilesByDirectory.set(descriptor.directorySegments.join("\0"), sourcePath);
      continue;
    }

    routeDescriptors.push(descriptor);
  }

  for (const descriptor of routeDescriptors) {
    const routeDirectorySegments = normalizeRouteDirectorySegments(
      descriptor.directorySegments,
    );
    const directoryKey = normalizeRouteDirectoryKey(routeDirectorySegments);
    const directoryState = routeDirectoryState.get(directoryKey) ?? {
      hasIndexRoute: false,
      hasDynamicIndexRoute: false,
    };

    if (descriptor.routeKind === "index" && directoryState.hasDynamicIndexRoute) {
      errors.push(
        `[native:router] conflito explícito em ${directoryKey}: arquivo index.tsx conflita com [index].tsx`,
      );
    }
    if (
      descriptor.routeKind === "dynamic" &&
      descriptor.segment === "index" &&
      directoryState.hasIndexRoute
    ) {
      errors.push(
        `[native:router] conflito explícito em ${directoryKey}: arquivo [index].tsx conflita com index.tsx`,
      );
    }

    if (descriptor.routeKind === "index") {
      directoryState.hasIndexRoute = true;
    } else if (descriptor.routeKind === "dynamic" && descriptor.segment === "index") {
      directoryState.hasDynamicIndexRoute = true;
    }
    routeDirectoryState.set(directoryKey, directoryState);

    const routePath = buildRoutePath({
      directorySegments: routeDirectorySegments,
      routeKind: descriptor.routeKind,
      segment: descriptor.segment,
    });
    if (discoveredRoutes.has(routePath)) {
      const existing = discoveredRoutes.get(routePath);
      if (existing && existing.sourcePath !== descriptor.sourcePath) {
        errors.push(
          `[native:router] conflito explícito de rota: ${existing.sourcePath} e ${descriptor.sourcePath} produzem ${routePath}`,
        );
      }
      continue;
    }

    const layoutChain: string[] = [];
    for (let depth = 0; depth <= descriptor.directorySegments.length; depth += 1) {
      const layoutFile = layoutFilesByDirectory.get(
        descriptor.directorySegments.slice(0, depth).join("\0"),
      );
      if (layoutFile !== undefined) layoutChain.push(layoutFile);
    }

    const params = normalizeRouteParamSegments(routeDirectorySegments);
    if (descriptor.routeKind === "dynamic") params.push(descriptor.segment);

    discoveredRoutes.set(routePath, {
      sourcePath: descriptor.sourcePath,
      routePath,
      routeKind: descriptor.routeKind,
      segment: descriptor.segment,
      params,
      layoutChain,
    });
  }

  return {
    routes: [...discoveredRoutes.values()].sort((left, right) => {
      const pathCompare = left.routePath.localeCompare(right.routePath);
      if (pathCompare !== 0) return pathCompare;
      return left.sourcePath.localeCompare(right.sourcePath);
    }),
    layoutFiles: layoutFiles.sort(),
    errors,
  };
}

export function collectNativeRouterBindings(
  program: ts.Program,
): NativeRouterBindings {
  const hasRouterImport = hasNativeRouterImport(program);
  const appDir = locateRouterAppDir(program);
  if (!hasRouterImport && !appDir) {
    return {
      hasNativeRouterImport: false,
      discovery: {
        appDir: null,
        routes: [],
        layoutFiles: [],
        errors: [],
      },
    };
  }

  if (!appDir) {
    return {
      hasNativeRouterImport: hasRouterImport,
      discovery: {
        appDir: null,
        routes: [],
        layoutFiles: [],
        errors: [
          "[native:router] import de `native:router` encontrado, mas pasta `app/` não foi localizada",
        ],
      },
    };
  }

  const discovery = collectRouterRouteFiles({ routeDir: appDir });
  if (!discovery.routes.some((route) => route.routePath === "/")) {
    discovery.errors.push(
      "[native:router] rota raiz ausente: `app/index.tsx` é obrigatória no V1",
    );
  }

  const normalizedAppDir = ts.sys.resolvePath(appDir);
  const normalizedRoutes = discovery.routes.map((route) => ({
    ...route,
    sourcePath: route.sourcePath.replaceAll("\\", "/"),
  }));
  const normalizedLayoutFiles = discovery.layoutFiles.map((layoutFile) =>
    layoutFile.replaceAll("\\", "/"),
  );
  const sortedRoutes = normalizedRoutes.sort((left, right) =>
    left.routePath.localeCompare(right.routePath)
      || left.sourcePath.localeCompare(right.sourcePath)
  );

  return {
    hasNativeRouterImport: hasRouterImport,
    discovery: {
      appDir: normalizedAppDir,
      routes: sortedRoutes,
      layoutFiles: normalizedLayoutFiles,
      errors: discovery.errors,
    },
  };
}
