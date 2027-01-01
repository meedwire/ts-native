import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { generateAndroid, simpleName } from "./generate.ts";
import { androidFeature } from "./index.ts";
import { readKotlin } from "./kotlin.ts";
import { androidJar, androidSdk, joinLibraries } from "./sdk.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-android-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
let made = 0;
function errorsOf(source: string, artifactMode: "shared" | "executable" = "shared", platform: "darwin" | "android" = "android"): string {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, source);
  return compileToAssembly({ entry, platform, artifactMode, diagnosticsOnly: true }).diagnostics.filter((one) => one.severity === "error").map((one) => one.message).join("\n");
}
const hasSdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), "Library/Android/sdk"), join(homedir(), "Android/Sdk")].some((one) => one !== undefined && existsSync(join(one, "platforms")));

test("a class inside another has the name of both", () => {
  expect(simpleName("android/content/ClipData$Item")).toBe("ClipData_Item");
  expect(simpleName("java/lang/String")).toBe("String");
});

describe.skipIf(!hasSdk)("android:", () => {
  test("only what the program names is written", () => {
    const { classes, modules } = generateAndroid({ library: androidSdk(), packages: ["android.net"], words: new Set(["Uri", "getHost"]), classesPath: "/all.ts" });
    expect(modules.get("android.net")).toBe('export { Uri } from "/all.ts";\n');
    expect(classes).toContain("getHost(): string | null");
    expect(classes).not.toContain("getScheme");
    expect([...classes.matchAll(/^export class (\w+)/gm)].map((one) => one[1])).toEqual(["java_lang_Object", "Uri"]);
  }, 60000);

  test("the types that a number hides go in the name", () => {
    const { classes } = generateAndroid({ library: androidSdk(), packages: ["android.content"], imported: new Set(["Intent"]), classesPath: "/all.ts" });
    for (const name of ["putExtraInt", "putExtraLong", "putExtraDouble"]) expect(classes).toContain(`  ${name}(v0: string | null, v1: number): Intent`);
    expect(classes).toContain("  putExtra(v0: string | null, v1: string | null): Intent");
  }, 60000);

  test("an argument of another class, a wrong name and a forgotten null do not compile", () => {
    const uri = 'import { Uri } from "android:android.net";\nimport { Intent } from "android:android.content";\nconst uri = Uri.parse("a:b"), intent = new Intent();\n';
    expect(errorsOf(`${uri}intent.setData(uri);\nuri?.getHost();\n`)).toBe("");
    expect(errorsOf(`${uri}intent.setData(intent);\n`)).toContain("not assignable to parameter of type 'Uri'");
    expect(errorsOf(`${uri}intent.setFlag(1);\n`)).toContain("Property 'setFlag' does not exist");
    expect(errorsOf(`${uri}uri.getHost();\n`)).toContain("possibly 'null'");
    expect(errorsOf(`${uri}new Intent(5);\n`)).toContain("No overload matches");
    expect(errorsOf('import { Nothing } from "android:android.net";\nNothing.x();\n')).toContain("import não resolvido: Nothing");
  }, 240000);

  test("a function where Java calls the program has the types of what it gets and answers", () => {
    const list = 'import { ArrayList, Comparator, Iterator } from "android:java.util";\nconst list = new ArrayList();\n';
    expect(errorsOf(`${list}list.sort((a, b) => a === b ? 0 : 1);\n`)).toBe("");
    expect(errorsOf(`${list}list.sort((a, b) => "first");\n`)).toContain("'string' is not assignable to type 'number'");
    expect(errorsOf(`${list}Comparator.implement({ compares: () => 1 });\n`)).toContain("'compares' does not exist");
    expect(errorsOf(`${list}Iterator.implement({ hasNext: () => true });\n`)).toContain("Property 'next' is missing");
  }, 240000);

  test("the answer of another Activity goes to a function, and only a program that asks for one has what waits for it", () => {
    const ask = 'import { startForResult } from "android:app";\nimport { Intent } from "android:android.content";\nconst intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);\n';
    expect(errorsOf(`${ask}startForResult(intent, (result, data) => { const text: string | null | undefined = data?.getType(); if (result === -1 && text === "a") intent.getType(); });\n`)).toBe("");
    expect(errorsOf(`${ask}startForResult(intent, (_result, data) => { data.getType(); });\n`)).toContain("possibly 'null'");
    expect(errorsOf(`${ask}startForResult("a", () => {});\n`)).toContain("not assignable to parameter of type 'Intent'");
    const appOf = (...words: string[]): string => androidFeature.systemModules?.generate({ names: ["app"], code: [], words: new Set(words), platform: "android", arch: "arm64", iosDeploymentTarget: "", artifactMode: "shared", path: (name) => `/${name}.ts` }).files.get("/app.ts") ?? "";
    expect(appOf("startForResult")).toContain("answers.ts");
    expect(appOf("activity")).not.toMatch(/answers|Intent|mem/);
  }, 120000);

  test("a program without Java, another system and a package that does not exist are errors", () => {
    const uri = 'import { Uri } from "android:android.net";\nUri.parse("a:b");\n';
    expect(errorsOf(uri, "executable")).toContain("there is no Java in an executable");
    // One that only gives the Activity, as the renderer does, has nobody to receive it, and runs.
    expect(errorsOf('import { provideActivity } from "android:host";\nprovideActivity(0);\n', "executable")).toBe("");
    expect(errorsOf(uri, "shared", "darwin")).toContain("this program is for darwin");
    expect(errorsOf('import { A } from "android:nowhere";\nA.x();\n')).toContain("has no package of this name");
  }, 120000);
});

const hasKotlin = hasSdk && existsSync(join(process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle"), "caches/modules-2/files-2.1/org.jetbrains.kotlin/kotlin-compiler-embeddable"));
test.skipIf(!hasKotlin)("a file of Kotlin shows its own classes, with the nulls it wrote", () => {
  const folder = resolve(import.meta.dir, "../../../../../fixtures/checks/android/kotlin"), battery = join(folder, "Battery.kt"), spares = join(folder, "Spares.kt");
  const kotlin = readKotlin([battery, spares], androidJar());
  expect(kotlin.classes.get(battery)).toEqual(expect.arrayContaining(["dev/nativets/checks/Battery", "dev/nativets/checks/BatteryKt"]));
  expect(kotlin.classes.get(spares)).toEqual(["dev/nativets/checks/Spares"]);
  const { modules, classes } = generateAndroid({ library: joinLibraries(androidSdk(), kotlin.library), packages: [], code: kotlin.classes, imported: new Set(["Battery"]), classesPath: "all" });
  expect(modules.get(battery)).toBe('export { Battery } from "all";\n');
  expect(classes).toContain("getName(): string;");
  expect(classes).toContain("owner(): string | null;");
  expect(classes).toContain("spares(): Spares;");
}, 120_000);

test.skipIf(!hasKotlin)("a class below one of Java is written with what the import asks for", () => {
  const job = 'import { JobServiceCalls, JobServiceOfProgram } from "android:extends/android.app.job.JobService";\n';
  expect(errorsOf(`${job}JobServiceOfProgram.answer(JobServiceCalls.implement({ onStartJob: (service, job) => { service.jobFinished(job, false); return true; }, onStopJob: () => true }));\n`)).toBe("");
  expect(errorsOf(`${job}JobServiceOfProgram.answer(JobServiceCalls.implement({ onStartJob: () => true }));\n`)).toContain("Property 'onStopJob' is missing");
  const service = (more: string): string => `import { ServiceCalls } from "android:extends/android.app.Service${more}";\nServiceCalls.implement({ onBind: () => null, onTimeout: (service) => { service.stopSelf(); } });\n`;
  expect(errorsOf(service("+onTimeout/2"))).toBe("");
  expect(errorsOf(service("+onTimeout"))).toContain("there is more than one onTimeout");
  expect(errorsOf(service("+onTimeouts"))).toContain("it has no onTimeouts");
}, 120_000);

test.skipIf(!hasKotlin)("a class of the app is asked of the app: while the library loads, Java finds only the ones of the system by name", () => {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, 'import { JobServiceCalls, JobServiceOfProgram } from "android:extends/android.app.job.JobService";\nJobServiceOfProgram.answer(JobServiceCalls.implement({ onStartJob: () => true, onStopJob: () => true }));\n');
  expect(compileToAssembly({ entry, platform: "android", artifactMode: "shared" }).assembly).toContain("androidClassOfTheApp");
}, 120_000);

test.skipIf(!hasSdk)("the app itself is there without an Activity", () => {
  expect(errorsOf('import { context } from "android:context";\nexport function folder(): string | undefined { return context.getFilesDir()?.getAbsolutePath(); }\n')).toBe("");
}, 60_000);
