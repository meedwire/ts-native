import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { readRnContract, type RnModuleContract } from "./contract.ts";
import { dispatchSource } from "./dispatch.ts";
import { clientSource, clientTypes } from "./client.ts";
import { androidModuleFiles } from "./android.ts";
import { appleModuleFiles } from "./apple.ts";
import { windowsModuleFiles } from "./windows.ts";

export const RN_PLATFORMS = ["android", "ios", "windows", "macos"] as const;
export type RnPlatform = typeof RN_PLATFORMS[number];
export interface RnProject { root: string; name: string; entry: string; platforms: readonly string[] }

export function validateRnPlatforms(platforms: readonly string[]): asserts platforms is readonly RnPlatform[] {
  if (!platforms.length || new Set(platforms).size !== platforms.length || platforms.some(p => !(RN_PLATFORMS as readonly string[]).includes(p))) {
    throw new Error(`rn-module: plataformas devem ser uma lista sem repeticoes de ${RN_PLATFORMS.join(",")}`);
  }
}
function localImport(from: string, target: string): string {
  const path = relative(dirname(from), target).replaceAll("\\", "/");
  return path.startsWith(".") ? path : "./" + path;
}

/** Regeneration owns only recorded generated files; authored source and built binaries survive. */
export function generateRnModule(project: RnProject): RnModuleContract {
  validateRnPlatforms(project.platforms);
  const { root } = project;
  const entry = resolve(root, project.entry);
  if (!entry.startsWith(resolve(root) + "/") && !entry.startsWith(resolve(root) + "\\")) throw new Error("rn-module: entry deve estar dentro do projeto");
  const contract = readRnContract(entry, project.name);
  const generatedRoot = resolve(root, ".ts-native");
  const options = { ...contract, dispatchImport: "../dispatch" };
  const generated: Record<string, string> = {
    "transport.ts": readFileSync(new URL("./transport.ts.template", import.meta.url), "utf8"),
    "dispatch.ts": dispatchSource(contract, localImport(resolve(generatedRoot, "dispatch.ts"), entry)),
    "contract.json": JSON.stringify({ version: 1, ...contract }, null, 2) + "\n",
  };
  if (project.platforms.includes("android")) Object.assign(generated, androidModuleFiles(options));
  if (project.platforms.some(p => p === "ios" || p === "macos")) Object.assign(generated, appleModuleFiles(options));
  if (project.platforms.includes("windows")) Object.assign(generated, windowsModuleFiles({ ...options, library: `${contract.moduleName}Core` }));
  const platforms: Record<string, unknown> = {
    android: project.platforms.includes("android") ? {
      sourceDir: "./.ts-native/android", packageImportPath: `import dev.tsnative.${contract.library}.${contract.moduleName}Package;`,
      packageInstance: `new ${contract.moduleName}Package()`,
    } : null,
    // Apple autolinking discovers a podspec at the package root. `podspecPath`
    // belongs to consumer project config, not dependency.platforms.ios.
    ios: project.platforms.includes("ios") ? {} : null,
    macos: project.platforms.includes("macos") ? {} : null,
    windows: project.platforms.includes("windows") ? {
      sourceDir: "./.ts-native/windows", projects: [{ projectFile: `${contract.moduleName}.vcxproj`, directDependency: true,
        cppHeaders: [`./windows/${contract.moduleName}Provider.h`], cppPackageProviders: [`${contract.moduleName}::ReactPackageProvider`] }],
    } : null,
  };
  generated["react-native.config.cjs"] = `const path = require("path");
const platforms = ${JSON.stringify(platforms, null, 2)};
for (const config of Object.values(platforms)) {
  if (!config) continue;
  for (const project of config.projects || []) project.cppHeaders = project.cppHeaders.map(file => path.resolve(__dirname, file).replace(/\\\\/g, "/"));
}
module.exports = { dependency: { platforms } };
`;
  const files: Record<string, string> = {
    ...Object.fromEntries(Object.entries(generated).map(([path, contents]) => [`.ts-native/${path}`, contents])),
    "dist/index.js": clientSource(contract), "dist/index.d.ts": clientTypes(contract),
  };
  if (project.platforms.some(p => p === "ios" || p === "macos")) {
    files[`${contract.moduleName}.podspec`] = `Pod::Spec.from_file(File.expand_path('.ts-native/apple/${contract.moduleName}.podspec', __dir__))\n`;
  }
  const inventory = resolve(generatedRoot, "generated-files.json");
  const previous: string[] = existsSync(inventory) ? JSON.parse(readFileSync(inventory, "utf8")) : [];
  for (const path of previous) {
    const generatedRootPodspec = /^[A-Za-z0-9_-]+\.podspec$/.test(path);
    if ((path.startsWith(".ts-native/") || path.startsWith("dist/") || generatedRootPodspec) && !path.includes("..") && !(path in files)) {
      rmSync(resolve(root, path), { force: true });
    }
  }
  for (const [path, content] of Object.entries(files)) {
    const target = resolve(root, path);
    if (path.endsWith(".podspec") && existsSync(target) && !previous.includes(path)) {
      throw new Error(`rn-module: refusing to overwrite existing podspec ${target}`);
    }
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target) || readFileSync(target, "utf8") !== content) writeFileSync(target, content);
  }
  writeFileSync(inventory, JSON.stringify(Object.keys(files), null, 2) + "\n");
  return contract;
}
