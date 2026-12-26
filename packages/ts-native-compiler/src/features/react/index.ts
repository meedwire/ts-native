/**
 * native:react feature orchestrator.
 *
 * A React Native module is declared once in TypeScript. The declaration is
 * consumed by the compiler and emitted in the link manifest; it is removed
 * from the native program, so the module does not carry a runtime bridge.
 */
import ts from "typescript";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule } from "../contracts.ts";

export type NativeReactParameterType = "string" | "double";
export type NativeReactResultType = "boolean" | "string";

export interface NativeReactMethod {
  name: string;
  parameters: Array<{ name: string; type: NativeReactParameterType }>;
  result: NativeReactResultType;
  nativeSymbol: string;
}

export interface NativeReactModule {
  moduleName: string;
  library: string;
  methods: NativeReactMethod[];
}

export interface NativeReactBindings {
  hasNativeReact: boolean;
  moduleLocalNames: string[];
  modules: NativeReactModule[];
  errors: string[];
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const LIBRARY = /^[A-Za-z0-9_]+$/;

function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | null {
  for (const entry of object.properties) {
    if (!ts.isPropertyAssignment(entry)) continue;
    const key = ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)
      ? entry.name.text
      : null;
    if (key === name) return entry.initializer;
  }
  return null;
}

function stringValue(node: ts.Expression | undefined, field: string): string {
  if (node && ts.isStringLiteralLike(node)) return node.text;
  throw new Error(`native:react ${field} deve ser string literal`);
}

function arrayValue(node: ts.Expression | undefined, field: string): ts.Expression[] {
  if (node && ts.isArrayLiteralExpression(node)) return [...node.elements];
  throw new Error(`native:react ${field} deve ser array literal`);
}

function parseModule(node: ts.CallExpression): NativeReactModule {
  if (node.arguments.length !== 1 || !ts.isObjectLiteralExpression(node.arguments[0])) {
    throw new Error("native:react module() recebe um unico objeto literal");
  }

  const definition = node.arguments[0];
  const moduleName = stringValue(property(definition, "name") ?? undefined, "name");
  const library = stringValue(property(definition, "library") ?? undefined, "library");
  if (!IDENTIFIER.test(moduleName)) {
    throw new Error(`native:react name invalido: ${moduleName}`);
  }
  if (!LIBRARY.test(library)) {
    throw new Error(`native:react library invalida: ${library}`);
  }

  const methods = arrayValue(property(definition, "methods") ?? undefined, "methods")
    .map((entry, index) => {
      if (!ts.isObjectLiteralExpression(entry)) {
        throw new Error(`native:react methods[${index}] deve ser objeto literal`);
      }
      const name = stringValue(property(entry, "name") ?? undefined, `methods[${index}].name`);
      if (!IDENTIFIER.test(name)) {
        throw new Error(`native:react nome de metodo invalido: ${name}`);
      }
      const parameters = arrayValue(
        property(entry, "parameters") ?? undefined,
        `methods[${index}].parameters`,
      ).map((parameter, parameterIndex) => {
        if (!ts.isObjectLiteralExpression(parameter)) {
          throw new Error(`native:react methods[${index}].parameters[${parameterIndex}] deve ser objeto literal`);
        }
        const parameterName = stringValue(
          property(parameter, "name") ?? undefined,
          `methods[${index}].parameters[${parameterIndex}].name`,
        );
        const type = stringValue(
          property(parameter, "type") ?? undefined,
          `methods[${index}].parameters[${parameterIndex}].type`,
        ) as NativeReactParameterType;
        if (!IDENTIFIER.test(parameterName)) {
          throw new Error(`native:react nome de parametro invalido: ${parameterName}`);
        }
        if (type !== "string" && type !== "double") {
          throw new Error(`native:react tipo de parametro invalido: ${type}`);
        }
        return { name: parameterName, type };
      });
      const result = stringValue(
        property(entry, "result") ?? undefined,
        `methods[${index}].result`,
      ) as NativeReactResultType;
      if (result !== "boolean" && result !== "string") {
        throw new Error(`native:react tipo de retorno invalido: ${result}`);
      }
      return { name, parameters, result, nativeSymbol: `${library}_${name}` };
    });

  if (methods.length === 0) throw new Error("native:react module() precisa de ao menos um metodo");
  const methodNames = new Set<string>();
  for (const method of methods) {
    if (methodNames.has(method.name)) throw new Error(`native:react metodo duplicado: ${method.name}`);
    methodNames.add(method.name);
  }
  return { moduleName, library, methods };
}

function declarationNames(program: ts.Program): {
  localNames: Set<string>;
  hasImport: boolean;
} {
  const localNames = new Set<string>();
  let hasImport = false;
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const statement of sourceFile.statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      if (!ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "native:react") continue;
      hasImport = true;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      for (const specifier of bindings.elements) {
        if (specifier.isTypeOnly) continue;
        const imported = (specifier.propertyName ?? specifier.name).text;
        if (imported === "module") localNames.add(specifier.name.text);
      }
    }
  }
  return { localNames, hasImport };
}

function isDeclarationStatement(statement: TopLevelStmt, localNames: Set<string>): boolean {
  if (statement.kind !== "expr" || statement.ir.kind !== "Call") return false;
  return statement.ir.callee.kind === "Identifier" && localNames.has(statement.ir.callee.name);
}

export const nativeReactFeature: FeatureModule<NativeReactBindings, Record<string, never>> = {
  id: "native:react",
  collectBindings(program): NativeReactBindings {
    const declaration = declarationNames(program);
    const modules: NativeReactModule[] = [];
    const errors: string[] = [];
    if (declaration.hasImport && declaration.localNames.size === 0) {
      errors.push('native:react exige import de { module }');
    }
    for (const sourceFile of program.getSourceFiles()) {
      if (sourceFile.isDeclarationFile) continue;
      for (const statement of sourceFile.statements) {
        if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue;
        const call = statement.expression;
        if (!ts.isIdentifier(call.expression) || !declaration.localNames.has(call.expression.text)) continue;
        try {
          modules.push(parseModule(call));
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
    }
    const names = new Set<string>();
    for (const module of modules) {
      if (names.has(module.moduleName)) errors.push(`native:react modulo duplicado: ${module.moduleName}`);
      names.add(module.moduleName);
    }
    if (declaration.hasImport && modules.length === 0 && errors.length === 0) {
      errors.push("native:react nao encontrou declaracao module(...)");
    }
    return {
      hasNativeReact: declaration.hasImport,
      moduleLocalNames: [...declaration.localNames],
      modules,
      errors,
    };
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest(): Record<string, never> {
    return {};
  },
  validatePrerequisites(params): string[] {
    return params.bindings.errors;
  },
  runtimeModules(): [] {
    return [];
  },
  transformStatements(params): TopLevelStmt[] {
    if (!params.bindings.hasNativeReact) return params.statements;
    return params.statements.filter((statement) => !isDeclarationStatement(statement, new Set(params.bindings.moduleLocalNames)));
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const name of bindings.moduleLocalNames) namesToSkip.add(name);
  },
};
