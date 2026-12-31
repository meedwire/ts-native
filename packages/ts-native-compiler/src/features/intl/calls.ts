/**
 * The uses of `Intl` in a program, each with the call of the runtime that it becomes. The checks of the language (`strict/library-forms.ts`) and the
 * lowering (`parser/lower.ts`) ask here, so what is accepted is what is compiled.
 */
import ts from "typescript";
import type { IntlRuntime } from "../../runtime/capability-types.ts";
import { isNativeModuleType } from "../../optimizer/native-typed-receiver.ts";
import { readDateFormat, type DateDefaults } from "./date.ts";
import { isIntl } from "./locales.ts";
import { readNumberFormat } from "./number.ts";
import { collationMode, isSpanishCompare } from "../string/unicode.ts";
import { readCollator, readDisplayNames } from "./names.ts";
import { IntlProblem, isPlan, isUndefined, type IntlArgument, type IntlPlan } from "./plan.ts";
import { readListFormat, readPluralRules, readRelativeFormat } from "./words.ts";

interface Service {
  /** The file in `runtime/`. */
  readonly runtime: IntlRuntime;
  /** What makes the object, and its arguments, or a call of another one that makes it. */
  readonly maker: string;
  readonly make: (locale: ts.Expression | undefined, options: ts.Expression | undefined, checker: ts.TypeChecker, of: string) => readonly IntlArgument[] | IntlPlan;
  /** The methods, by the function of the runtime that takes the object and the arguments. */
  readonly methods: Readonly<Record<string, string>>;
  /** What a method takes, from what is written. */
  readonly values: (written: readonly ts.Expression[], checker: ts.TypeChecker, of: string) => readonly IntlArgument[];
  /** The method that may be read as a function too, what gives it, and the file that has it. */
  readonly bound?: readonly [method: string, runtime: string, file: IntlRuntime];
}

const isNumber = (type: ts.Type): boolean => (type.flags & ts.TypeFlags.NumberLike) !== 0 || type.isUnion() && type.types.every(isNumber);
const isDate = (type: ts.Type): boolean => !type.isUnion() && isNativeModuleType(type, ["Date"], "native:date");

function numberValue([written]: readonly ts.Expression[], checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  if (written !== undefined && !isNumber(checker.getTypeAtLocation(written))) throw new IntlProblem(`${of} de um \`Intl.NumberFormat\` só recebe \`number\` no ts-native; converta antes com \`Number(texto)\``);
  return [written];
}

function listValue([written]: readonly ts.Expression[], checker: ts.TypeChecker, of: string): readonly IntlArgument[] {
  const type = written === undefined ? undefined : checker.getTypeAtLocation(written);
  if (type !== undefined && !(type.isUnion() ? type.types : [type]).every((one) => checker.isArrayType(one) || checker.isTupleType(one))) throw new IntlProblem(`${of} de um \`Intl.ListFormat\` só recebe uma lista no ts-native; escreva \`[...valores]\``);
  return [written];
}

/** The time of a `Date`, a number as it is, and a value that may be one or the other asked when the program runs. */
function dateValue([written]: readonly ts.Expression[], checker: ts.TypeChecker): readonly IntlArgument[] {
  if (written === undefined || isUndefined(written)) return [undefined];
  const type = checker.getTypeAtLocation(written);
  if (isNumber(type)) return [written];
  return [{ runtime: isDate(type) ? "__ntsc_date_get_time" : "__ntsc_intl_instant", args: [written] }];
}

const SERVICES: Readonly<Record<string, Service>> = {
  NumberFormat: {
    runtime: "number",
    maker: "__ntsc_intl_number_new",
    make: readNumberFormat,
    methods: { format: "__ntsc_intl_number_format", formatToParts: "__ntsc_intl_number_parts" },
    values: numberValue,
    bound: ["format", "__ntsc_intl_number_bound", "number"],
  },
  DateTimeFormat: {
    runtime: "date",
    maker: "__ntsc_intl_date_new",
    make: (locale, options, checker, of) => readDateFormat(locale, options, checker, of, "Intl"),
    methods: { format: "__ntsc_intl_date_format", formatToParts: "__ntsc_intl_date_parts" },
    values: dateValue,
    bound: ["format", "__ntsc_intl_date_bound", "instant"],
  },
  PluralRules: { runtime: "plural", maker: "__ntsc_intl_plural_new", make: readPluralRules, methods: { select: "__ntsc_intl_plural_select" }, values: (written) => written },
  RelativeTimeFormat: {
    runtime: "relative",
    maker: "__ntsc_intl_relative_new",
    make: readRelativeFormat,
    methods: { format: "__ntsc_intl_relative_format", formatToParts: "__ntsc_intl_relative_parts" },
    values: (written) => written,
  },
  ListFormat: {
    runtime: "list",
    maker: "__ntsc_intl_list_new",
    make: readListFormat,
    methods: { format: "__ntsc_intl_list_format", formatToParts: "__ntsc_intl_list_parts" },
    values: listValue,
  },
  Collator: {
    runtime: "collator",
    maker: "__ntsc_intl_collator_new",
    make: readCollator,
    methods: { compare: "__ntsc_intl_collator_compare" },
    values: (written) => written,
    bound: ["compare", "__ntsc_intl_collator_bound", "collator"],
  },
  DisplayNames: { runtime: "names", maker: "__ntsc_intl_names_new", make: readDisplayNames, methods: { of: "__ntsc_intl_names_of" }, values: (written) => written },
};
/** The methods of a `Date` with the language written, by the fields that each one has when none is written. */
const DATE_METHODS: ReadonlyMap<string, DateDefaults> = new Map([["toLocaleString", "all"], ["toLocaleDateString", "date"], ["toLocaleTimeString", "time"]]);
const METHODS: ReadonlySet<string> = new Set(Object.values(SERVICES).flatMap(({ methods }) => Object.keys(methods)));

/** What works of an object of each service, for `strict/lib-members.ts`. */
export const INTL_MEMBERS: readonly (readonly [string, { called: ReadonlySet<string>; read: ReadonlySet<string> }])[] =
  Object.entries(SERVICES).map(([name, { methods, bound }]) => [name, { called: new Set(Object.keys(methods)), read: new Set(bound === undefined ? [] : [bound[0]]) }]);

/** The service that an object of this type is of, or undefined. */
function serviceOf(type: ts.Type): Service | undefined {
  const { symbol } = type;
  return symbol?.declarations?.some((one) => one.getSourceFile().hasNoDefaultLib && ts.isModuleBlock(one.parent) && one.parent.parent.name.getText() === "Intl") === true ? SERVICES[symbol.name] : undefined;
}

/** Each argument, one by one: no more than `most`, and none with `...`. */
function argumentsOf(node: ts.CallExpression | ts.NewExpression, most: number, of: string): readonly ts.Expression[] {
  const written = node.arguments ?? [];
  if (written.some(ts.isSpreadElement)) throw new IntlProblem(`${of} com \`...\` não é suportado no ts-native; escreva cada argumento`);
  return written.slice(0, most);
}

function planOf(node: ts.Node, checker: ts.TypeChecker): IntlPlan | null {
  if (ts.isPropertyAccessExpression(node)) {
    if (!METHODS.has(node.name.text) || ts.isCallExpression(node.parent) && node.parent.expression === node) return null;
    const service = serviceOf(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)));
    return service?.bound?.[0] === node.name.text ? { runtime: service.bound[1], args: [node.expression] } : null;
  }
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null;
  const { expression: from, name: { text: name } } = node.expression;
  if (isIntl(from, checker)) {
    const service = SERVICES[name], of = `\`Intl.${name}\``;
    if (service === undefined) return null;
    const [locale, options] = argumentsOf(node, 2, of);
    const made = service.make(locale, options, checker, of);
    return "runtime" in made ? made : { runtime: service.maker, args: made };
  }
  if (ts.isNewExpression(node)) return null;
  if (METHODS.has(name)) {
    const service = serviceOf(checker.getNonNullableType(checker.getTypeAtLocation(from))), runtime = service?.methods[name];
    if (service === undefined || runtime === undefined) return null;
    const of = `\`${name}\``;
    return { runtime, args: [from, ...service.values(argumentsOf(node, 2, of), checker, of)] };
  }
  if (name === "localeCompare" && isSpanishCompare(node, checker)) {
    const [other, , options] = argumentsOf(node, 3, "`localeCompare`"), mode = collationMode(options);
    if (typeof mode === "string") throw new IntlProblem(mode);
    return { runtime: "__ntsc_intl_spanish_compare", args: [from, other, mode] };
  }
  const defaults = DATE_METHODS.get(name);
  // Without a language, a `Date` answers as `features/date` says.
  if (defaults !== undefined && node.arguments.length > 0 && isDate(checker.getNonNullableType(checker.getTypeAtLocation(from)))) {
    const [locale, options] = argumentsOf(node, 2, `\`${name}\``);
    return { runtime: "__ntsc_intl_date_text", args: [{ runtime: "__ntsc_date_get_time", args: [from] }, ...readDateFormat(locale, options, checker, `\`${name}\``, defaults)] };
  }
  if (name === "toLocaleString" && (checker.getNonNullableType(checker.getTypeAtLocation(from)).flags & ts.TypeFlags.NumberLike) !== 0) {
    const [locale, options] = argumentsOf(node, 2, "`toLocaleString`");
    if (locale === undefined) throw new IntlProblem("`toLocaleString` de um número precisa do idioma: `n.toLocaleString(\"pt-BR\")`; sem ele o texto mudaria de uma máquina para outra");
    return { runtime: "__ntsc_intl_number_text", args: [from, ...readNumberFormat(locale, options, checker, "`toLocaleString`")] };
  }
  return null;
}

/** The call that takes the place of `node`, or null when it is not of `Intl`. */
export function intlPlan(node: ts.Node, checker: ts.TypeChecker): IntlPlan | null {
  return planOf(node, checker);
}

/** Why this use does not work, or null. */
export function refusedIntl(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (ts.isPropertyAccessExpression(node) && isIntl(node.expression, checker) && !ts.isPropertyAccessExpression(node.parent)) {
    const { text: name } = node.name, service = SERVICES[name];
    if (service === undefined) return `\`Intl.${name}\` não é suportado no ts-native; há ${Object.keys(SERVICES).map((one) => `\`Intl.${one}\``).join(", ")}`;
    if (!(ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent)) || node.parent.expression !== node) return `\`Intl.${name}\` como valor não é suportado no ts-native; escreva \`new Intl.${name}(…)\` onde precisar`;
  }
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && serviceOf(checker.getTypeAtLocation(node.parent)) !== undefined) {
    return "tirar um método de um objeto de `Intl` com `{ … }` não é suportado no ts-native; leia pelo nome: `const format = moeda.format`";
  }
  try {
    planOf(node, checker);
    return null;
  } catch (error) {
    if (error instanceof IntlProblem) return error.said;
    throw error;
  }
}

/** The file of `runtime/` that has each function that a plan calls; the others are of features that the program already has. */
const FILES: ReadonlyMap<string, IntlRuntime> = new Map<string, IntlRuntime>([
  ["__ntsc_intl_locale", "locale"], ["__ntsc_intl_zone", "zone"], ["__ntsc_intl_instant", "instant"], ["__ntsc_intl_number_text", "number"], ["__ntsc_intl_date_text", "date"],
  ["__ntsc_intl_collator_spanish", "collator-spanish"], ["__ntsc_intl_spanish_compare", "spanish"], ["__ntsc_intl_names_language", "language-names"],
  ...Object.values(SERVICES).flatMap(({ runtime, maker, methods, bound }): [string, IntlRuntime][] => [
    [maker, runtime], ...Object.values(methods).map((method): [string, IntlRuntime] => [method, runtime]), ...(bound === undefined ? [] : [[bound[1], bound[2]] satisfies [string, IntlRuntime]]),
  ]),
]);

/** What a source with a use of `Intl` has somewhere in its text. */
const NAMED = new RegExp(`\\b(?:Intl|toLocale\\w+|localeCompare)\\b|\\.\\s*(?:${[...METHODS].join("|")})\\b`);

/** The runtimes that a source needs. A formatter only comes from a `new` somewhere, but its type can be alone in a file. */
export function intlRuntimes(source: ts.SourceFile, checker: ts.TypeChecker): Set<IntlRuntime> {
  const found = new Set<IntlRuntime>();
  if (!NAMED.test(source.text)) return found;
  const add = (plan: IntlPlan): void => {
    const file = FILES.get(plan.runtime);
    if (file !== undefined) found.add(file);
    for (const one of plan.args) if (isPlan(one)) add(one);
  };
  const visit = (node: ts.Node): void => {
    const plan = planOf(node, checker);
    if (plan !== null) add(plan);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
