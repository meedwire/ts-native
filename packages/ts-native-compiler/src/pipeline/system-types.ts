/**
 * What an editor needs to know about the modules of the system that a project imports (`apple:AppKit`, `android:android.net`).
 *
 * The compiler writes those modules while it compiles, and an editor has no compiler: this writes their types in one file. A
 * class that the project imports has every member there, so that the editor can offer one that was not written yet.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import ts from "typescript";
import type { SystemModules } from "../features/contracts.ts";
import { systemImport } from "./system-modules.ts";

const SKIPPED = new Set(["node_modules", "dist", "build", "artifacts"]);

function sourcesOf(place: string): string[] {
  if (!statSync(place).isDirectory()) return [place];
  return readdirSync(place, { withFileTypes: true }).flatMap((one) => {
    if (one.name.startsWith(".") || SKIPPED.has(one.name)) return [];
    return one.isDirectory() ? sourcesOf(join(place, one.name)) : /\.tsx?$/.test(one.name) && !one.name.endsWith(".d.ts") ? [join(place, one.name)] : [];
  });
}

/** Undefined when nothing in `places` imports a module of the system. */
export function systemTypes(places: readonly string[], providers: readonly SystemModules[]): string | undefined {
  const asked = new Map<SystemModules, { names: Set<string>; code: Set<string>; imported: Set<string> }>();
  for (const file of places.flatMap(sourcesOf)) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const one = systemImport(providers, statement.moduleSpecifier.text, resolve(file));
      if (one === undefined) continue;
      const bindings = statement.importClause?.namedBindings, mine = asked.get(one.provider) ?? { names: new Set(), code: new Set(), imported: new Set() };
      asked.set(one.provider, mine);
      (one.isCode ? mine.code : mine.names).add(one.name);
      if (bindings !== undefined && ts.isNamedImports(bindings)) for (const name of bindings.elements) mine.imported.add((name.propertyName ?? name.name).text);
    }
  }
  if (asked.size === 0) return undefined;
  const written = ["// Written by `ts-native types`. The modules of the system that this project imports, for the editor."];
  for (const [provider, { names, code, imported }] of asked) {
    const [platform = ""] = provider.platforms;
    let files: Map<string, string>;
    // An editor finds a file by the end of its path: `./battery.swift` and `../battery.swift` are the same.
    const path = (name: string): string => isAbsolute(name) ? `*/${basename(name)}` : `${provider.scheme}:${name}`;
    try { ({ files } = provider.generate({ names: [...names].sort(), code: [...code].sort(), arch: "arm64", iosDeploymentTarget: "15.1", imported, platform, artifactMode: "shared", path })); }
    // A machine has the SDK of its own system: the types of the others stay out.
    catch (error) { written.push(`// ${provider.scheme}: ${error instanceof Error ? error.message.split("\n")[0] : "not here"}`); continue; }
    for (const [name, source] of files) written.push(`declare module "${name}" {`, source.replace(/^export declare /gm, "export ").trimEnd(), "}");
  }
  return written.join("\n") + "\n";
}
