/** android: the packages of Android and of its Java as modules of TypeScript, written from the classes of the SDK, and the files of Kotlin of the program. */
import { resolve } from "node:path";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule, SystemModuleFiles, SystemModulesParams } from "../contracts.ts";
import { NATIVE_OBJECT_SOURCE } from "../native-object/index.ts";
import { extendedFile, EXTENDS } from "./extends.ts";
import { generateAndroid } from "./generate.ts";
import { readKotlin } from "./kotlin.ts";
import { androidJar, androidSdk, joinLibraries } from "./sdk.ts";

export { compileKotlin, joinJars, KOTLIN_MAIN, kotlinCompiler } from "./kotlin.ts";
export { androidJar } from "./sdk.ts";

const HOST = resolve(import.meta.dir, "runtime/host.ts"), RUNTIME = resolve(import.meta.dir, "runtime/android.ts"), ANSWERS = resolve(import.meta.dir, "runtime/answers.ts"), APPLICATION = resolve(import.meta.dir, "runtime/application.ts"), CONTEXT = "android/content/Context", ACTIVITY = "android/app/Activity", INTENT = "android/content/Intent", LISTENER = resolve(import.meta.dir, "runtime/Listener.kt");

/** Opens another Activity, and `done` gets what it answers. Only a program that names it has it. */
const START = "startForResult", START_TYPE = "(intent: Intent, done: (result: number, data: Intent | null) => void): void";
function startModule(classesPath: string): string {
  return `import { Intent } from "${classesPath}";
import { askAnotherActivity } from "${ANSWERS}";
export function ${START}${START_TYPE} {
  askAnotherActivity(intent.nativeReference, (result: number, data: ptr): void => { done(result, mem.addr(data) === 0 ? null : Intent.nativeWrap(data)); });
}
`;
}

/** The Activity of the app is whichever the host handed over when a member of it is called. */
function appModule(classesPath: string, starts: boolean): string {
  return `import type { ptr } from "native:ffi";
${starts ? 'import { mem } from "native:mem";\n' : ""}import { NativeObject } from "${NATIVE_OBJECT_SOURCE}";
import { Activity } from "${classesPath}";
import { AndroidHeld } from "${RUNTIME}";
import { providedActivity } from "${HOST}";
class ActivityOfTheApp extends Activity {
  constructor() { super(new AndroidHeld(0)); }
  override get nativeReference(): ptr { return providedActivity(); }
  override get nativeCounted(): ptr | null { return null; }
  override nativeRelease(): void {}
}
export const activity: Activity = new ActivityOfTheApp();
${starts ? startModule(classesPath) : ""}`;
}

/** `android:context`: the app itself, which is there also when the system started it for work with no Activity. */
function contextModule(classesPath: string): string {
  return `import type { ptr } from "native:ffi";
import { NativeObject } from "${NATIVE_OBJECT_SOURCE}";
import { Context } from "${classesPath}";
import { AndroidHeld } from "${RUNTIME}";
import { applicationOfTheProcess } from "${APPLICATION}";
class ContextOfTheApp extends Context {
  constructor() { super(new AndroidHeld(0)); }
  override get nativeReference(): ptr { return applicationOfTheProcess(); }
  override get nativeCounted(): ptr | null { return null; }
  override nativeRelease(): void {}
}
export const context: Context = new ContextOfTheApp();
`;
}
const OWN = new Set(["host", "app", "context"]);

export const androidFeature: FeatureModule<null, null> = {
  id: "android",
  systemModules: {
    scheme: "android",
    platforms: ["android"],
    extension: ".kt",
    generate({ names, code: imports, words, imported, artifactMode, output, path }: SystemModulesParams): SystemModuleFiles {
      // An executable that only gives an Activity (a test of the renderer) has nobody to receive it: what asks for one is refused below.
      const asks = names.find((name) => name !== "host") ?? imports[0];
      if (artifactMode !== "shared" && asks === undefined) return { files: new Map([[path("host"), "export function provideActivity(_host: number): void {}\n"]]) };
      if (artifactMode !== "shared") throw new Error(`${names.includes(asks ?? "") ? `android:${asks}` : asks}: there is no Java in an executable; build the app, or a library with --artifact=shared`);
      const files = new Map<string, string>(), classesPath = path("all/classes"), packages = names.filter((name) => !OWN.has(name) && !name.startsWith(EXTENDS));
      // The classes below others are files of Kotlin like the ones that the program brings, only that they are written here.
      const extended = new Map(names.filter((name) => name.startsWith(EXTENDS)).map((name) => [extendedFile(androidSdk(), name.slice(EXTENDS.length), output), name])), code = [...imports, ...extended.keys()];
      if (names.includes("host")) files.set(path("host"), words === undefined ? "export function provideActivity(host: number): void;\n" : `export { provideActivity } from "${HOST}";\n`);
      if (packages.length === 0 && code.length === 0 && !names.includes("app") && !names.includes("context")) return { files };
      const sdk = androidSdk(), kotlin = code.length === 0 ? undefined : readKotlin(code, androidJar()), library = kotlin === undefined ? sdk : joinLibraries(sdk, kotlin.library), known = new Set([...sdk.names].map((name) => name.slice(0, name.lastIndexOf("/")).replaceAll("/", ".")));
      for (const one of packages) if (!known.has(one)) throw new Error(`android:${one}: the Android SDK has no package of this name`);
      const starts = names.includes("app") && (words === undefined || words.has(START));
      const { modules, classes, listens } = generateAndroid({ library, packages, code: kotlin?.classes, words, imported, classesPath, roots: [...names.includes("app") ? [ACTIVITY] : [], ...names.includes("context") ? [CONTEXT] : [], ...starts ? [INTENT] : []] });
      const pathOf = (name: string): string => path(extended.get(name) ?? name);
      for (const [name, source] of modules) files.set(pathOf(name), source);
      if (names.includes("app")) files.set(path("app"), words === undefined ? `import { Activity, Intent } from "${classesPath}";\nexport const activity: Activity;\n/** Opens another Activity, and \`done\` gets what it answers: \`Activity.RESULT_OK\` and its Intent. */\nexport function ${START}${START_TYPE};\n` : appModule(classesPath, starts));
      if (names.includes("context")) files.set(path("context"), words === undefined ? `import { Context } from "${classesPath}";\n/** The app itself, also with no Activity. */\nexport const context: Context;\n` : contextModule(classesPath));
      // Java gives the program what it calls as functions, and never asks for one of these classes: they are cut like those of Apple. `app` makes an object, and is not.
      return { declaring: [classesPath, ...[...modules.keys()].map(pathOf)], files: files.set(classesPath, classes), javaClasses: listens === true ? readKotlin([...code, LISTENER], androidJar()).jar : kotlin?.jar };
    },
  },
  collectBindings: () => null,
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest: () => null,
  runtimeModules: () => [],
  transformStatements: (params): TopLevelStmt[] => params.statements,
  extendSkipNames(): void {},
};
