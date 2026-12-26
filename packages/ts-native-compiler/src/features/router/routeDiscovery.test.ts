import { test, expect, describe, afterEach } from "bun:test";
import ts from "typescript";
import { join } from "path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { collectNativeRouterBindings } from "./routeDiscovery.ts";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options.ts";

function createTempRouterProject(
  files: Record<string, string>,
  entryRel: string,
): { dir: string; entry: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-router-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return {
    dir,
    entry: join(dir, entryRel),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function createProgramForEntry(entryPath: string): ts.Program {
  return ts.createProgram([entryPath], createNativeTsCompilerOptions());
}

const tempDirs: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of tempDirs) {
    try { cleanup(); } catch {}
  }
  tempDirs.length = 0;
});

function setup(files: Record<string, string>, entryRel: string) {
  const project = createTempRouterProject(files, entryRel);
  tempDirs.push(project.cleanup);
  const program = createProgramForEntry(project.entry);
  return { project, program };
}

describe("routeDiscovery", () => {
  test("discovers app/index.tsx as root route", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.errors).toHaveLength(0);
    expect(bindings.discovery.routes.length).toBeGreaterThanOrEqual(1);

    const rootRoute = bindings.discovery.routes.find((r) => r.routePath === "/");
    expect(rootRoute).toBeDefined();
    expect(rootRoute!.routeKind).toBe("index");
  });

  test("discovers _layout.tsx as layout file", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/_layout.tsx": `export default function Layout({ children }: any) { return children; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.layoutFiles.length).toBeGreaterThanOrEqual(1);

    const hasLayout = bindings.discovery.layoutFiles.some((f) => f.includes("_layout"));
    expect(hasLayout).toBe(true);

    const layoutAsRoute = bindings.discovery.routes.find((r) =>
      r.sourcePath.includes("_layout"),
    );
    expect(layoutAsRoute).toBeUndefined();
  });

  test("discovers dynamic [id].tsx route", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/_layout.tsx": `export default function RootLayout({ children }: any) { return children; }`,
        "app/notes/_layout.tsx": `export default function NotesLayout({ children }: any) { return children; }`,
        "app/notes/[id].tsx": `export default function Note() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.errors).toHaveLength(0);

    const dynamicRoute = bindings.discovery.routes.find((r) => r.routeKind === "dynamic");
    expect(dynamicRoute).toBeDefined();
    expect(dynamicRoute!.routePath).toBe("/notes/[id]");
    expect(dynamicRoute!.segment).toBe("id");
    expect(dynamicRoute!.params).toEqual(["id"]);
    expect(dynamicRoute!.layoutChain.length).toBe(2);
    expect(dynamicRoute!.layoutChain[0]).toContain("_layout");
    expect(dynamicRoute!.layoutChain[1]).toContain("notes");
  });

  test("discovers static routes", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/about.tsx": `export default function About() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.errors).toHaveLength(0);

    const aboutRoute = bindings.discovery.routes.find((r) => r.routePath === "/about");
    expect(aboutRoute).toBeDefined();
    expect(aboutRoute!.routeKind).toBe("static");
  });

  test("ignores files starting with underscore (other than _layout)", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/_helpers.ts": `export function helper() { return 42; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);

    const helperRoute = bindings.discovery.routes.find((r) =>
      r.sourcePath.includes("_helpers"),
    );
    expect(helperRoute).toBeUndefined();
  });

  test("detects conflict between index.tsx and [index].tsx", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/[index].tsx": `export default function DynIndex() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.errors.length).toBeGreaterThan(0);

    const hasConflictError = bindings.discovery.errors.some((e) =>
      e.includes("conflito"),
    );
    expect(hasConflictError).toBe(true);
  });

  test("discovers app routes without native:router import", () => {
    const { program } = setup(
      {
        "app/index.tsx": `export default function Home() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(false);
    expect(bindings.discovery.appDir).not.toBeNull();
    expect(bindings.discovery.routes.some((route) => route.routePath === "/")).toBe(true);
    expect(bindings.discovery.errors).toHaveLength(0);
  });

  test("returns no bindings when no router import and no app directory exist", () => {
    const { program } = setup(
      {
        "src/main.tsx": `export default function Main() { return null; }`,
      },
      "src/main.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(false);
    expect(bindings.discovery.appDir).toBeNull();
    expect(bindings.discovery.routes).toHaveLength(0);
    expect(bindings.discovery.layoutFiles).toHaveLength(0);
    expect(bindings.discovery.errors).toHaveLength(0);
  });

  test("errors when native:router imported but no app/ directory found", () => {
    const { program } = setup(
      {
        "src/main.tsx": `import { usePathname } from "native:router";\nexport default function Main() { return null; }`,
      },
      "src/main.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);
    expect(bindings.discovery.errors.length).toBeGreaterThan(0);
    expect(bindings.discovery.errors[0]).toContain("app/");
  });

  test("filters group segments from route paths", () => {
    const { program } = setup(
      {
        "app/index.tsx": `import { usePathname } from "native:router";\nexport default function Home() { return null; }`,
        "app/(auth)/login.tsx": `export default function Login() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);

    const loginRoute = bindings.discovery.routes.find((r) =>
      r.sourcePath.includes("login"),
    );
    expect(loginRoute).toBeDefined();
    expect(loginRoute!.routePath).toBe("/login");
  });

  test("errors when root index route is missing", () => {
    const { program } = setup(
      {
        "app/about.tsx": `import { usePathname } from "native:router";\nexport default function About() { return null; }`,
      },
      "app/about.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(true);

    const hasMissingRootError = bindings.discovery.errors.some((e) =>
      e.includes("index.tsx"),
    );
    expect(hasMissingRootError).toBe(true);
  });

  test("discovers _not-found without treating it as a normal route fallback", () => {
    const { program } = setup(
      {
        "app/index.tsx": `export default function Home() { return null; }`,
        "app/_layout.tsx": `export default function Layout({ children }: any) { return children; }`,
        "app/_not-found.tsx": `export default function NotFound() { return null; }`,
      },
      "app/index.tsx",
    );

    const bindings = collectNativeRouterBindings(program);
    expect(bindings.hasNativeRouterImport).toBe(false);
    expect(bindings.discovery.errors).toHaveLength(0);

    const notFoundRoute = bindings.discovery.routes.find((r) => r.routeKind === "not-found");
    expect(notFoundRoute).toBeDefined();
    expect(notFoundRoute!.routePath).toBe("/_not-found");
    expect(notFoundRoute!.layoutChain.length).toBe(1);
  });
});
