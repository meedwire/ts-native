import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createProgram } from "./program.ts";

const root = resolve(import.meta.dir, "../../..");

// The scene tests register their fonts and drawings themselves: only here is it seen that a compiled app does.
test("the program registers the fonts and the svg files the app names, before the faces that use them", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
  mkdirSync(join(app, "assets"));
  copyFileSync(join(root, "packages/ts-native-ui-app/fonts/Roboto-Regular.ttf"), join(app, "assets/face.ttf"));
  writeFileSync(join(app, "assets/box.svg"), '<svg viewBox="0 0 1 1"><path d="M0 0H1V1Z"/></svg>');
  writeFileSync(join(app, "app.css"), '@font-face { font-family: Own; src: url("assets/face.ttf"); font-weight: 500; }');
  writeFileSync(join(app, "ui.tsx"), 'import "./app.css";\nexport default function App() { return <img src="assets/box.svg" />; }');
  const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
  const ready = /function __ntui_ready\(\): void \{\n([\s\S]*?)\n\}/.exec(program!.source)![1]!;
  const baked = ready.indexOf('__ntui_register_app_font_bake("assets/face.ttf"'), face = ready.indexOf('__ntui_app_face("Own", 500');
  expect(baked).toBeGreaterThanOrEqual(0);
  expect(face).toBeGreaterThan(baked);
  expect(ready).toContain('__ntui_svg_asset_register("assets/box.svg"');
});

// Reading the stylesheet on the device cost more than drawing the first screen.
test("the program has the stylesheet read, not its text", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
  writeFileSync(join(app, "app.css"), ".only-here { padding: 3px 5px }");
  writeFileSync(join(app, "ui.tsx"), 'import "./app.css";\nexport default function App() { return <div className="only-here" />; }');
  const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
  expect(program!.source).toContain("readSheet(");
  expect(program!.source).toContain('".only-here"');
  expect(program!.source).not.toContain("padding: 3px");
});

// `dlsym` sees only what the library of the app is linked to: without this no picture of a file shows on Android, and nothing says why.
test("the Android library is linked to what decodes the pictures", () => {
  const cmake = readFileSync(join(root, "packages/ts-native-ui-android/host/app/CMakeLists.txt"), "utf8");
  expect(/target_link_libraries\(app ([^)]*)\)/.exec(cmake)![1]!.split(" ")).toContain("jnigraphics");
});

// Only `ts-native dev` makes an app that takes code while it runs: any other has no part of it, whatever is said around.
test("a program has what changes it while it runs only when the compiler is asked for that", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-")), key = "0123456789abcdef".repeat(2);
  writeFileSync(join(app, "ui.tsx"), "export default function App() { return <div />; }");
  const of = (platform: "darwin" | "windows", live?: { channel: string }): string =>
    createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: { NTSC_LIVE_CHANNEL: `1:${key}:${key}` }, ...(live ? { live } : {}) })[0]!.source;
  for (const platform of ["darwin", "windows"] as const) expect(of(platform)).not.toMatch(/live/i);
  expect(of("darwin", { channel: `1:${key}:${key}` })).toContain("startLive({\n  port: 1, says:");
  expect(() => of("darwin", { channel: '1:"+evil+":x' })).toThrow();
});

// The compiler takes a folder named `app` for a folder like any other: the routes are of who makes the app, and so is what is wrong with them.
test("an app whose pages are wrong is refused, with the reason", () => {
  const made = (files: readonly string[]) => {
    const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
    mkdirSync(join(app, "app"));
    for (const file of files) writeFileSync(join(app, "app", file), "export default function Page() { return <div />; }");
    writeFileSync(join(app, "ui.tsx"), "export {};");
    return () => createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
  };
  expect(made(["index.tsx", "about.tsx"])()).toHaveLength(1);
  expect(made(["about.tsx"])).toThrow("app/index.tsx");
  expect(made(["index.tsx", "[index].tsx"])).toThrow("conflito");
});

test("what opens a link is in the program of an app that has one, and in no other", () => {
  const of = (page: string): string => {
    const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
    writeFileSync(join(app, "ui.tsx"), `export default function App() { return ${page}; }`);
    return createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} })[0]!.source;
  };
  expect(of("<article><abbr /></article>")).not.toMatch(/openLink|setLinks/);
  expect(of('<a href="/orders">Orders</a>')).toMatch(/import \{ openLink \} from "[^"]*native-app\/src\/index\.ts"/);
  expect(of('<a\n href="/orders">Orders</a>')).toContain("else openLink(address)");
});
