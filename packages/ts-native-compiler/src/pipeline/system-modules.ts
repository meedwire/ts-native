/**
 * The program of an entry that imports what the system declares (`apple:AppKit`, `android:android.content`) or a file of the
 * language of the system (`./battery.swift`, `./Battery.kt`).
 *
 * Those modules are written for the program: the first reading finds which it imports and every name it writes, and the
 * second has them. A program without them is read once.
 */
import { dirname, relative, resolve } from "path";
import ts from "typescript";
import type { SystemModules } from "../features/contracts.ts";
import { createWorkspaceAwareCompilerHost } from "./workspace-modules.ts";

/** What an import asks of the system: a module of it, or a file of its language beside the one that imports. */
export function systemImport(providers: readonly SystemModules[], specifier: string, containingFile: string): { provider: SystemModules; name: string; isCode: boolean } | undefined {
  for (const provider of providers) {
    if (specifier.startsWith(`${provider.scheme}:`)) return { provider, name: specifier.slice(provider.scheme.length + 1), isCode: false };
    if (provider.extension !== undefined && specifier.startsWith(".") && specifier.endsWith(provider.extension)) return { provider, name: resolve(dirname(containingFile), specifier), isCode: true };
  }
  return undefined;
}

export function createSystemProgram(params: {
  rootNames: readonly string[];
  compilerOptions: ts.CompilerOptions;
  projectRoot: string;
  virtualFiles: ReadonlyMap<string, string>;
  providers: readonly SystemModules[];
  platform: string;
  artifactMode: "executable" | "shared";
  output?: string;
  arch: string;
  iosDeploymentTarget: string;
  /** The last module of the program, written from the types of all the others. */
  finish?: (program: ts.Program) => { path: string; source: string } | undefined;
}): { program: ts.Program; errors: string[]; javaClasses: string[]; host: ts.CompilerHost; /** The files that only declare. */ declaring: ReadonlySet<string> } {
  const { rootNames, compilerOptions, projectRoot, providers, platform, artifactMode, arch, iosDeploymentTarget } = params;
  const imported = new Map<SystemModules, { names: Set<string>; code: Set<string> }>();
  const pathOf = (provider: SystemModules, name: string): string => ts.sys.resolvePath(resolve(projectRoot, ".native-modules", provider.scheme, `${name.startsWith("/") || /^\w:[\\/]/.test(name) ? `code/${relative(projectRoot, name).replaceAll("..", "_")}` : name}.ts`));
  const read = new Map<string, ts.SourceFile>();
  let host: ts.CompilerHost;
  const create = (files: ReadonlyMap<string, string>, last?: string): ts.Program => {
    host = createWorkspaceAwareCompilerHost({
      compilerOptions,
      projectRoot,
      virtualFiles: new Map([...params.virtualFiles, ...files]),
      systemModulePath(specifier, containingFile) {
        const one = systemImport(providers, specifier, containingFile);
        if (one === undefined) return undefined;
        const known = imported.get(one.provider) ?? { names: new Set(), code: new Set() };
        imported.set(one.provider, known);
        (one.isCode ? known.code : known.names).add(one.name);
        return pathOf(one.provider, one.name);
      },
    });
    const open = host.getSourceFile.bind(host);
    host.getSourceFile = (fileName, options, onError, shouldCreate) => {
      const known = read.get(fileName);
      if (known !== undefined) return known;
      const source = open(fileName, options, onError, shouldCreate);
      if (source !== undefined && !files.has(fileName)) read.set(fileName, source);
      return source;
    };
    return ts.createProgram(last === undefined ? rootNames : [...rootNames, last], compilerOptions, host);
  };
  const finished = (program: ts.Program, files: ReadonlyMap<string, string>): ts.Program => {
    const last = params.finish?.(program);
    return last === undefined ? program : create(new Map([...files, [last.path, last.source]]), last.path);
  };
  const first = create(new Map());
  if (imported.size === 0) return { program: finished(first, new Map()), errors: [], javaClasses: [], host: host!, declaring: new Set() };

  const words = new Set<string>(), errors: string[] = [], javaClasses: string[] = [], files = new Map<string, string>(), declaring = new Set<string>();
  for (const source of first.getSourceFiles()) if (!source.isDeclarationFile) for (const word of source.text.match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []) words.add(word);
  for (const source of first.getSourceFiles()) if (!source.isDeclarationFile) for (const pair of source.text.match(/\p{Lu}[\p{L}\p{N}_$]*\.[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []) words.add(pair);
  for (const [provider, { names, code }] of imported) {
    if (!provider.platforms.includes(platform)) {
      errors.push(`${names.size > 0 ? `${provider.scheme}:${[...names][0]}` : relative(projectRoot, [...code][0] ?? "")} exists on ${provider.platforms.join(" and ")} only, and this program is for ${platform}; import it from a file of its own platform`);
      continue;
    }
    const missing = [...code].find((file) => !ts.sys.fileExists(file));
    if (missing !== undefined) { errors.push(`${relative(projectRoot, missing)} does not exist`); continue; }
    try {
      const made = provider.generate({ names: [...names].sort(), code: [...code].sort(), arch, iosDeploymentTarget, words, platform, artifactMode, output: params.output, path: (name) => pathOf(provider, name) });
      for (const [path, source] of made.files) files.set(path, source);
      for (const path of made.declaring ?? []) declaring.add(path);
      if (made.javaClasses !== undefined) javaClasses.push(made.javaClasses);
    } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); }
  }
  return errors.length > 0 ? { program: first, errors, javaClasses, host: host!, declaring } : { program: finished(create(files), files), errors, javaClasses, host: host!, declaring };
}
