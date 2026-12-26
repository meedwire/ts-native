/**
 * The JSX runtime a `.tsx` does not import by itself: `jsxImportSource` of the nearest tsconfig.json, as TypeScript and the bundlers do.
 * The import, of the module and of no name, goes after the last line, so every position of the file stays where it was.
 */
import ts from "typescript";
import { dirname, join } from "node:path";
import { noteAutomaticJsxRuntime, readTsxRuntimeBindings, sourceFileContainsJsx } from "./tsx.ts";

/** One per compilation: folders share what their tsconfig.json says. */
export function createJsxRuntimeImporter(readFile: (path: string) => string | undefined): (source: ts.SourceFile) => ts.SourceFile {
  const known = new Map<string, string | null>();

  const importSourceOf = (folder: string): string | null => {
    const before = known.get(folder);
    if (before !== undefined) return before;
    const config = join(folder, "tsconfig.json"), text = readFile(config), parent = dirname(folder);
    const found = text !== undefined ? configuredImportSource(config, text) : parent === folder ? null : importSourceOf(parent);
    known.set(folder, found);
    return found;
  };

  return (source) => {
    if (!source.fileName.endsWith(".tsx") || source.isDeclarationFile || !sourceFileContainsJsx(source)) return source;
    const own = readTsxRuntimeBindings(source);
    if (own.jsxLocalName !== null) return source;
    const from = importSourceOf(dirname(ts.sys.resolvePath(source.fileName)));
    if (from === null) return source;
    const runtime = `${from}/jsx-runtime`, made = ts.createSourceFile(source.fileName, `${source.text}\nimport ${JSON.stringify(runtime)};\n`, source.languageVersion, true);
    noteAutomaticJsxRuntime(made, runtime);
    return made;
  };
}

function configuredImportSource(path: string, text: string): string | null {
  const { config } = ts.parseConfigFileTextToJson(path, text);
  const { options } = ts.parseJsonConfigFileContent(config ?? {}, { ...ts.sys, readDirectory: () => [] }, dirname(path));
  return options.jsxImportSource ?? null;
}
