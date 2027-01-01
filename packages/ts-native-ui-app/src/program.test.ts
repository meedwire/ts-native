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

test("the files of one face are registered as one font, by the name its face asks for", () => {
  const [program] = createProgram({ entryPath: join(root, "fixtures/screens/icon-fonts/ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
  const fonts = [...program!.source.matchAll(/^  __ntui_register_app_font_bake\("([^"]*)"/gm)].map((found) => found[1]!), faces = [...program!.source.matchAll(/^  __ntui_app_face\("([^"]*)", 400, "normal", "([^"]*)"\)/gm)];
  expect(faces.map((found) => found[1]!)).toEqual(["Icons", "Icons Woff", "Icons Ttf", "Parts", "Both"]);
  expect(faces.map((found) => found[2]!)).toEqual(fonts);
  expect(fonts[4]).toBe("./assets/fonts/text-latin.ttf + ./assets/fonts/text-latin-ext.woff2");
  expect(program!.source.indexOf("  showIconWords();")).toBeLessThan(program!.source.indexOf("  __ntui_register_app_font_bake("));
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

// A name that the library does not have stops the app only when the Activity first calls it.
test("the Android library has every function that the Activity declares", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-")), java = join(root, "packages/ts-native-ui-android/host/app/src/main/java");
  writeFileSync(join(app, "ui.tsx"), "export default function App() { return <div />; }");
  const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "android", env: { NTUI_ANDROID_JAVA_ROOT: java } });
  const declared = [...readFileSync(join(java, "dev/nativets/ui/MainActivity.kt"), "utf8").matchAll(/external fun (\w+)/g)].map(([, name]) => name ?? "");
  expect(declared).toContain("nativeTick");
  // Only a program that waits for the answer of another Activity has `nativeActivityResult`, and the host goes on without it.
  expect(declared.filter((name) => name !== "nativeActivityResult" && !(program?.source.includes(` static ${name}(`) || program?.source.includes(`_${name}(`)))).toEqual([]);
});

// `dlsym` sees only what the library of the app is linked to: without this no picture of a file shows on Android, and nothing says why.
test("the Android library is linked to what decodes the pictures", () => {
  const cmake = readFileSync(join(root, "packages/ts-native-ui-android/host/app/CMakeLists.txt"), "utf8");
  // The app is `app` by itself and `version` behind the launcher of the updates: the same line links both.
  expect(cmake).toMatch(/set\(program version\)[\s\S]*set\(program app\)/);
  expect(/target_link_libraries\(\$\{program\} ([^)]*)\)/.exec(cmake)![1]!.split(" ")).toContain("jnigraphics");
});

// Only `ts-native dev` makes an app that takes code while it runs: any other has no part of it, whatever is said around.
test("a program has what changes it while it runs only when the compiler is asked for that", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-")), key = "0123456789abcdef".repeat(2);
  writeFileSync(join(app, "ui.tsx"), "export default function App() { return <div />; }");
  const of = (platform: "darwin" | "windows", live?: { channel: string }): string =>
    createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: { NTSC_LIVE_CHANNEL: `1:${key}:${key}` }, ...(live ? { live } : {}) })[0]!.source;
  for (const platform of ["darwin", "windows"] as const) expect(of(platform)).not.toMatch(/live/i);
  expect(of("darwin", { channel: `1:${key}:${key}` })).toContain(`startLive({\n  channel: "1:${key}:${key}",`);
  // On the Mac the program is the same in the next session: it says where the keys are, and not which.
  expect(of("darwin", { channel: "/app/.kept/channel" })).toContain('startLive({\n  channel: "/app/.kept/channel",');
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

// On iOS the app is one program, and `runWindow` never comes back: nothing after it runs.
test("the program of iOS ends by giving the thread to its window, and the other systems have no part of it", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
  writeFileSync(join(app, "ui.tsx"), "export default function App() { return <div />; }");
  const of = (platform: "ios" | "ios-simulator" | "darwin" | "windows" | "android"): string =>
    createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: { NTUI_ANDROID_JAVA_ROOT: join(root, "packages/ts-native-ui-android/host/app/src/main/java") } })[0]?.source ?? "";
  expect(of("ios").trim().split("\n").at(-1)).toMatch(/^runWindow\(shown, /);
  expect(of("ios-simulator")).toBe(of("ios"));
  for (const platform of ["darwin", "windows", "android"] as const) expect(of(platform)).not.toContain("ts-native-ui-ios");
});

test("the bar of the system is painted only in an app that asks for it, and by each system its way", () => {
  const programOf = (bar: string, platform: "darwin" | "windows" | "ios"): string => {
    const app = mkdtempSync(join(tmpdir(), "ntui-program-"));
    writeFileSync(join(app, "ui.tsx"), `import { AppBar } from "@meedwire/ts-native-ui";\nexport default function App() { return ${bar}; }`);
    return createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: {} })[0]!.source;
  };
  const has = (source: string): boolean[] => ["@meedwire/ts-native-ui-macos/src/system-bar.ts", "@meedwire/ts-native-ui-windows/src/system-bar.ts", "startSystemBar(shown);", "shown.strips = barStrips;"].map((part) => source.includes(part));
  expect(has(programOf("<AppBar system />", "darwin"))).toEqual([true, false, true, false]);
  expect(has(programOf("<AppBar system />", "windows"))).toEqual([false, true, true, false]);
  expect(has(programOf("<AppBar system />", "ios"))).toEqual([false, false, false, true]);
  expect(has(programOf("<AppBar />", "darwin"))).toEqual([false, false, false, false]);
});

test("a table, a <select> or a list that only a package draws goes in, and a package that draws none brings nothing", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-program-")), grid = join(app, "node_modules/some-grid");
  mkdirSync(join(grid, "src"), { recursive: true });
  writeFileSync(join(app, "package.json"), '{ "dependencies": { "some-grid": "*" } }');
  writeFileSync(join(grid, "src/index.ts"), 'export { Grid } from "./grid";');
  writeFileSync(join(app, "ui.tsx"), 'import { signal } from "@meedwire/ts-native-ui";\nimport { Grid } from "some-grid";\nexport default function App() { return <Grid />; }');
  const lays = (tag: string, uses = "@meedwire/ts-native-ui", call = "useTables"): boolean => {
    writeFileSync(join(grid, "package.json"), JSON.stringify({ name: "some-grid", main: "./src/index.ts", peerDependencies: { [uses]: "*" } }));
    writeFileSync(join(grid, "src/grid.tsx"), `export function Grid() { return <${tag} />; }`);
    const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
    return program!.source.includes(`  ${call}();`);
  };
  // One that does not use the UI is not read: an app has many of them.
  expect([lays("table"), lays("table", "@any-scope/ts-native-ui"), lays("div"), lays("table", "zod")]).toEqual([true, true, false, false]);
  expect([lays("select", "react", "useSelects"), lays("ol", "react", "useLists"), lays("div", "react", "useSelects"), lays("div", "react", "useLists"), lays("legend", "react", "useLegends"), lays("div", "react", "useLegends")]).toEqual([true, true, false, false, true, false]);
  // A date field asks for both, with the words of the language; a field whose type is written elsewhere, for nothing.
  const fields = (input: string): string => {
    writeFileSync(join(grid, "src/grid.tsx"), `export function Grid() { return ${input}; }`);
    const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
    return ["useDates(", "useSelects()", 'DateTimeFormat("en-GB")'].map((said) => String(program!.source.includes(said))).join();
  };
  expect([fields('<input type="date" />'), fields('<><input type="time" /><select /></>'), fields('<input type={"text"} />'), fields('<input type="date" title={new Intl.NumberFormat("pt-BR").format(1)} />')]).toEqual(["true,false,true", "true,false,true", "false,false,false", "true,false,false"]);
});

test("what redoes the letters goes in for a `text-transform` in the CSS, in a style or in a package", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-case-")), kit = join(app, "node_modules/some-kit");
  mkdirSync(kit, { recursive: true });
  writeFileSync(join(app, "package.json"), '{ "dependencies": { "some-kit": "*" } }');
  writeFileSync(join(kit, "package.json"), '{ "name": "some-kit", "main": "./index.tsx", "peerDependencies": { "@meedwire/ts-native-ui": "*" } }');
  const goesIn = (css: string, style = "", ofKit = ""): boolean => {
    writeFileSync(join(app, "app.css"), css);
    writeFileSync(join(kit, "index.tsx"), `export function Kit() { return <p style={{ ${ofKit} }} />; }`);
    writeFileSync(join(app, "ui.tsx"), `import "./app.css";\nimport { Kit } from "some-kit";\nexport default function App() { return <p style={{ ${style} }}><Kit /></p>; }`);
    const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
    return program!.source.includes("  useLetterCases();") && program!.source.includes("import { useLetterCases }");
  };
  expect([goesIn("p:active{text-transform:uppercase}"), goesIn("", 'textTransform: "uppercase"'), goesIn("", "", 'textTransform: "uppercase"'), goesIn("p:active{color:red}")]).toEqual([true, true, true, false]);
});

test("the service worker of the web opens the app with no window only where the package that gives it is there", () => {
  const app = mkdtempSync(join(tmpdir(), "ntui-unseen-"));
  writeFileSync(join(app, "ui.tsx"), 'void navigator.serviceWorker.ready;\nexport default function App() { return <p />; }');
  const unseen = (dependencies: Record<string, string>): boolean => {
    writeFileSync(join(app, "package.json"), JSON.stringify({ dependencies }));
    const [program] = createProgram({ entryPath: join(app, "ui.tsx"), compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform: "darwin", env: {} });
    return program!.source.includes("ntui_host_unseen");
  };
  expect([unseen({ "@meedwire/native-background": "*" }), unseen({})]).toEqual([true, false]);
});
