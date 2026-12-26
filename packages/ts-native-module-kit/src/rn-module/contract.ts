import ts from "typescript";
import { readFileSync } from "node:fs";

export type RnValueType = "string" | "number" | "boolean";
export interface RnMethod {
  name: string;
  parameters: { name: string; type: RnValueType }[];
  result: RnValueType | "void";
}
export interface RnModuleContract {
  moduleName: string;
  library: string;
  methods: RnMethod[];
}

/** Stable native identities, independently of the package's filesystem location. */
export function moduleIdentity(name: string): Pick<RnModuleContract, "moduleName" | "library"> {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error("create-rn-module: use nome npm sem escopo, em kebab-case (ex.: totp ou secure-totp)");
  }
  const moduleName = "TsNative" + name.split("-").map(part => /^\d/.test(part) ? "_" + part : part[0]!.toUpperCase() + part.slice(1)).join("");
  return { moduleName, library: `rn_${name.replaceAll("-", "_")}` };
}

function scalar(node: ts.TypeNode | undefined, location: string, allowVoid = false): RnValueType | "void" {
  if (node?.kind === ts.SyntaxKind.StringKeyword) return "string";
  if (node?.kind === ts.SyntaxKind.NumberKeyword) return "number";
  if (node?.kind === ts.SyntaxKind.BooleanKeyword) return "boolean";
  if (allowVoid && node?.kind === ts.SyntaxKind.VoidKeyword) return "void";
  throw new Error(`${location}: declare tipo explicito string, number, boolean${allowVoid ? " ou void" : ""}; objetos, Promise, overloads e parametros opcionais nao pertencem ao contrato RN atual`);
}

/** Public methods come from ordinary typed exports; no second handwritten ABI schema. */
export function readRnContract(entry: string, name: string): RnModuleContract {
  const source = ts.createSourceFile(entry, readFileSync(entry, "utf8"), ts.ScriptTarget.Latest, true);
  const methods: RnMethod[] = [];
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) || ts.isExportAssignment(statement)) {
      throw new Error(`${entry}: exponha funcoes nomeadas diretamente na entry; reexports/default nao sao suportados`);
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    if (!modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue;
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body || statement.asteriskToken || statement.typeParameters?.length ||
        modifiers.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword || modifier.kind === ts.SyntaxKind.DefaultKeyword)) {
      throw new Error(`${entry}: a API RN aceita apenas funcoes exportadas, nomeadas, sincronas e com corpo`);
    }
    const methodName = statement.name.text;
    if (names.has(methodName) || ["then", "__proto__", "constructor", "prototype", "globalThis"].includes(methodName)) {
      throw new Error(`${entry}: nome de metodo duplicado ou reservado: ${methodName}`);
    }
    names.add(methodName);
    const parameters = statement.parameters.map(parameter => {
      if (!ts.isIdentifier(parameter.name) || parameter.questionToken || parameter.dotDotDotToken || parameter.initializer) {
        throw new Error(`${entry}:${methodName}: parametros devem ser nomeados e obrigatorios, sem destructuring/rest/default`);
      }
      return { name: parameter.name.text, type: scalar(parameter.type, `${entry}:${methodName}.${parameter.name.text}`) as RnValueType };
    });
    methods.push({ name: methodName, parameters, result: scalar(statement.type, `${entry}:${methodName}`, true) });
  }
  if (!methods.length) throw new Error(`${entry}: exporte ao menos uma funcao para o modulo RN`);
  return { ...moduleIdentity(name), methods };
}
