import { mkdirSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { androidNdkBin, createModuleKit, generateRnModule, type ApplePlatform } from "@meedwire/ts-native-module-kit";
import type { BuildOptions, BuildOutput, Platform, ProjectContext } from "./project.ts";

/** All platform build machinery stays here; a generated module contains only product source/config. */
export function buildRnModule(ctx: ProjectContext, platforms: Platform[], options: BuildOptions): BuildOutput[] {
  if (!platforms.length || platforms.some(platform => !ctx.manifest.platforms.includes(platform))) {
    throw new Error("rn-module: build so aceita plataformas declaradas no ts-native.json");
  }
  const contract = generateRnModule({ root: ctx.root, ...ctx.manifest });
  const kit = createModuleKit(ctx.root);
  const outputs: BuildOutput[] = [];
  const failures: string[] = [];
  const generated = resolve(ctx.root, ".ts-native");
  if (platforms.includes("android")) {
    try {
      const ndk = androidNdkBin();
      for (const target of [
        { abi: "arm64-v8a", arch: "arm64" as const, triple: "aarch64-linux-android24" },
        { abi: "x86_64", arch: "x86_64" as const, triple: "x86_64-linux-android24" },
      ]) {
        const built = kit.compile({ entry: ".ts-native/android/entry.ts", out: `.ts-native/android/assembly/${target.abi}.s`,
          artifact: "shared", platform: "android", arch: target.arch, link: false, optimize: options.optLevel });
        const outDir = resolve(generated, "android/src/main/jniLibs", target.abi);
        mkdirSync(outDir, { recursive: true });
        const binary = resolve(outDir, `lib${contract.library}.so`);
        kit.runOrFail([resolve(ndk, target.triple + "-clang" + (process.platform === "win32" ? ".cmd" : "")),
          "-shared", "-O2", "-Wl,-z,defs", "-Wl,-z,max-page-size=16384", built.assembly,
          ...built.manifest!.nativeRuntimeSources, ...built.manifest!.linkRequirements,
          ...(built.manifest!.linkPthread ? ["-pthread"] : []), "-o", binary]);
      }
      outputs.push({ platform: "android", kind: "shared", artifact: resolve(generated, "android/src/main/jniLibs"), notes: ["arm64-v8a + x86_64; JNI direto, sem adaptador C++"] });
    } catch (error) { failures.push(`android: ${error instanceof Error ? error.message : error}`); }
  }
  const apple = platforms.filter(platform => platform === "ios" || platform === "macos");
  if (apple.length) {
    const previousDeployment = process.env.MACOSX_DEPLOYMENT_TARGET;
    try {
      if (process.platform !== "darwin") throw new Error("Apple exige macOS com Xcode e seus SDKs");
      process.env.MACOSX_DEPLOYMENT_TARGET = "12.0";
      // Framework packaging uses a separate output root; source remains the original package.
      const appleKit = createModuleKit(generated);
      const slices: ApplePlatform[] = [];
      // Apple targets share one XCFramework: every rebuild must retain the
      // complete declared slice set, including when only one target was asked.
      if (ctx.manifest.platforms.includes("macos")) slices.push("darwin");
      if (ctx.manifest.platforms.includes("ios")) slices.push("ios", "ios-simulator");
      const pkg = JSON.parse(readFileSync(resolve(ctx.root, "package.json"), "utf8"));
      const artifact = appleKit.buildXcframework({ name: `${contract.moduleName}Core`, platforms: slices,
        bundleIdentifier: `dev.tsnative.${ctx.manifest.name}`, version: pkg.version ?? "0.1.0", minimumMacos: "12.0", minimumIos: "15.1",
        build(platform, executable) {
          kit.compile({ entry: ".ts-native/apple/entry.ts", out: executable, artifact: "shared", platform, arch: "arm64", optimize: options.optLevel });
        },
      });
      for (const platform of apple) outputs.push({ platform, kind: "shared", artifact, notes: ["registro RN implementado em TypeScript; Apple ARM64"] });
    } catch (error) { failures.push(`apple: ${error instanceof Error ? error.message : error}`); }
    finally {
      if (previousDeployment === undefined) delete process.env.MACOSX_DEPLOYMENT_TARGET;
      else process.env.MACOSX_DEPLOYMENT_TARGET = previousDeployment;
    }
  }
  if (platforms.includes("windows")) {
    try {
      const artifact = kit.linkWindowsLibrary({ entry: ".ts-native/windows/entry.ts", name: `${contract.moduleName}Core`, shared: true,
        outputDirectory: ".ts-native/windows", optimize: options.optLevel });
      outputs.push({ platform: "windows", kind: "shared", artifact, notes: ["Windows x64; provider WinRT TypeScript, registro RNW gerado"] });
    } catch (error) { failures.push(`windows: ${error instanceof Error ? error.message : error}`); }
  }
  for (const output of outputs) {
    if (!existsSync(output.artifact)) throw new Error(`build nao produziu ${output.artifact}`);
    console.log(`[ts-native] ${output.platform}: ${output.artifact}`);
  }
  if (failures.length) throw new Error(`build RN falhou:\n${failures.join("\n")}`);
  return outputs;
}
