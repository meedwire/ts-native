/**
 * SourceFiles da biblioteca padrão do TypeScript (`lib.*.d.ts`) parseados uma vez por processo.
 *
 * Uma compilação cria um `ts.Program` por módulo de runtime de feature, e cada
 * Program relia e reparseava os mesmos `lib.*.d.ts`: no test-http-outgoing-finish
 * foram 66 Programs, 4.225 parses para 100 arquivos distintos, ~1,5 s de parse e
 * ~0,5 s de bind em 5,6 s (a checagem de tipos em si: 37 ms).
 *
 * Só entra arquivo da pasta de lib do pacote `typescript` que o compilador carrega:
 * imutável durante o processo e só declaração (nunca vira IR). Fonte do projeto e do
 * runtime continuam lidas e parseadas a cada Program.
 *
 * O SourceFile guarda o resultado do bind (o binder roda uma vez por arquivo), então a
 * chave leva as opções que podem mudar parse ou bind. Opção fora da lista de exclusão
 * entra na chave: uma opção nova custa um reparse, nunca um SourceFile errado.
 *
 * O cache NÃO é zerado entre compilações no mesmo processo: o ganho do worker quente
 * do check vem justamente disso.
 */
import ts from "typescript";
import { dirname } from "path";

/** Opções que só escolhem/resolvem arquivos ou controlam emissão; não mudam parse nem bind. */
const OPTIONS_OUTSIDE_KEY = new Set([
  "moduleSuffixes",
  "lib",
  "types",
  "typeRoots",
  "noEmit",
  "allowImportingTsExtensions",
]);

const libDirectory = dirname(ts.getDefaultLibFilePath({})).replaceAll("\\", "/") + "/";
const libSourceFiles = new Map<string, ts.SourceFile>();
const stats = { hits: 0, misses: 0 };

function isTypeScriptLibFile(fileName: string): boolean {
  const normalized = fileName.replaceAll("\\", "/");
  return normalized.startsWith(libDirectory) && normalized.endsWith(".d.ts");
}

function compilerOptionsKey(options: ts.CompilerOptions): string {
  const entries = Object.keys(options)
    .filter((name) => !OPTIONS_OUTSIDE_KEY.has(name) && options[name] !== undefined)
    .sort()
    .map((name) => [name, options[name]]);
  return JSON.stringify(entries);
}

function createOptionsKey(languageVersionOrOptions: ts.ScriptTarget | ts.CreateSourceFileOptions): string {
  if (typeof languageVersionOrOptions === "number") return String(languageVersionOrOptions);
  const { languageVersion, impliedNodeFormat, jsDocParsingMode } = languageVersionOrOptions;
  return `${languageVersion}:${impliedNodeFormat}:${jsDocParsingMode}`;
}

/** Faz o host entregar o SourceFile já parseado (e bindado) dos `lib.*.d.ts`. */
export function withSharedLibSourceFiles<Host extends ts.CompilerHost>(
  host: Host,
  compilerOptions: ts.CompilerOptions,
): Host {
  const optionsKey = compilerOptionsKey(compilerOptions);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile) => {
    if (shouldCreateNewSourceFile || !isTypeScriptLibFile(fileName)) {
      return getSourceFile(fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile);
    }
    const key = `${fileName}\0${optionsKey}\0${createOptionsKey(languageVersionOrOptions)}`;
    const cached = libSourceFiles.get(key);
    if (cached) {
      stats.hits += 1;
      return cached;
    }
    const text = host.readFile(fileName);
    if (text === undefined) {
      return getSourceFile(fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile);
    }
    // Pais sempre ligados: quem compartilha o arquivo pode ter pedido setParentNodes.
    const sourceFile = ts.createSourceFile(fileName, text, languageVersionOrOptions, true);
    libSourceFiles.set(key, sourceFile);
    stats.misses += 1;
    return sourceFile;
  };
  return host;
}

/** Contadores determinísticos do cache (contrato de custo nos testes). */
export function libSourceFileCacheStats(): { hits: number; misses: number; entries: number } {
  return { hits: stats.hits, misses: stats.misses, entries: libSourceFiles.size };
}
