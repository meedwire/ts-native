/**
 * Native time binding discovery.
 */
import ts from "typescript";

export interface NativeTimeBindings {
  hasNativeTime: boolean;
  nowMsNames: Set<string>;
  parseNames: Set<string>;
  fromPartsUtcNames: Set<string>;
  fromPartsLocalNames: Set<string>;
  getPartUtcNames: Set<string>;
  getPartLocalNames: Set<string>;
  timezoneOffsetNames: Set<string>;
  localOffsetSecondsNames: Set<string>;
  formatIsoNames: Set<string>;
  formatUtcNames: Set<string>;
  formatLocalNames: Set<string>;
  formatDateNames: Set<string>;
  formatTimeNames: Set<string>;
  formatLocaleNames: Set<string>;
  formatLocaleDateNames: Set<string>;
  formatLocaleTimeNames: Set<string>;
  nanNames: Set<string>;
}

function collectTimeNamedImport(
  bindings: NativeTimeBindings,
  imported: string,
  localName: string,
): void {
  switch (imported) {
    case "nowMs":
      bindings.nowMsNames.add(localName);
      break;
    case "parse":
      bindings.parseNames.add(localName);
      break;
    case "fromPartsUTC":
      bindings.fromPartsUtcNames.add(localName);
      break;
    case "fromPartsLocal":
      bindings.fromPartsLocalNames.add(localName);
      break;
    case "getPartUTC":
      bindings.getPartUtcNames.add(localName);
      break;
    case "getPartLocal":
      bindings.getPartLocalNames.add(localName);
      break;
    case "timezoneOffset":
      bindings.timezoneOffsetNames.add(localName);
      break;
    case "localOffsetSeconds":
      bindings.localOffsetSecondsNames.add(localName);
      break;
    case "formatIso":
      bindings.formatIsoNames.add(localName);
      break;
    case "formatUtc":
      bindings.formatUtcNames.add(localName);
      break;
    case "formatLocal":
      bindings.formatLocalNames.add(localName);
      break;
    case "formatDate":
      bindings.formatDateNames.add(localName);
      break;
    case "formatTime":
      bindings.formatTimeNames.add(localName);
      break;
    case "formatLocale":
      bindings.formatLocaleNames.add(localName);
      break;
    case "formatLocaleDate":
      bindings.formatLocaleDateNames.add(localName);
      break;
    case "formatLocaleTime":
      bindings.formatLocaleTimeNames.add(localName);
      break;
    case "nan":
      bindings.nanNames.add(localName);
      break;
    default:
      break;
  }
}

export function collectNativeTimeBindings(
  sourceFile: ts.SourceFile,
): NativeTimeBindings {
  const bindings: NativeTimeBindings = {
    hasNativeTime: false,
    nowMsNames: new Set<string>(),
    parseNames: new Set<string>(),
    fromPartsUtcNames: new Set<string>(),
    fromPartsLocalNames: new Set<string>(),
    getPartUtcNames: new Set<string>(),
    getPartLocalNames: new Set<string>(),
    timezoneOffsetNames: new Set<string>(),
    localOffsetSecondsNames: new Set<string>(),
    formatIsoNames: new Set<string>(),
    formatUtcNames: new Set<string>(),
    formatLocalNames: new Set<string>(),
    formatDateNames: new Set<string>(),
    formatTimeNames: new Set<string>(),
    formatLocaleNames: new Set<string>(),
    formatLocaleDateNames: new Set<string>(),
    formatLocaleTimeNames: new Set<string>(),
    nanNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    if (!ts.isStringLiteral(node.moduleSpecifier)) return;
    if (node.moduleSpecifier.text !== "native:time") return;
    bindings.hasNativeTime = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const imported = entry.propertyName?.text ?? entry.name.text;
      collectTimeNamedImport(bindings, imported, entry.name.text);
    }
  });

  return bindings;
}

export function collectGlobalNativeTimeBindings(
  program: ts.Program,
): NativeTimeBindings {
  const acc: NativeTimeBindings = {
    hasNativeTime: false,
    nowMsNames: new Set<string>(),
    parseNames: new Set<string>(),
    fromPartsUtcNames: new Set<string>(),
    fromPartsLocalNames: new Set<string>(),
    getPartUtcNames: new Set<string>(),
    getPartLocalNames: new Set<string>(),
    timezoneOffsetNames: new Set<string>(),
    localOffsetSecondsNames: new Set<string>(),
    formatIsoNames: new Set<string>(),
    formatUtcNames: new Set<string>(),
    formatLocalNames: new Set<string>(),
    formatDateNames: new Set<string>(),
    formatTimeNames: new Set<string>(),
    formatLocaleNames: new Set<string>(),
    formatLocaleDateNames: new Set<string>(),
    formatLocaleTimeNames: new Set<string>(),
    nanNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const next = collectNativeTimeBindings(sf);
    if (!next.hasNativeTime) continue;
    acc.hasNativeTime = true;
    for (const setName of Object.keys(next) as Array<keyof NativeTimeBindings>) {
      const value = next[setName];
      if (value instanceof Set) {
        for (const name of value) {
          (acc[setName] as Set<string>).add(name);
        }
      }
    }
  }
  return acc;
}
