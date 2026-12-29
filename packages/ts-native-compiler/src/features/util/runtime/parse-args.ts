/**
 * `util.parseArgs`, woven only when a source imports it: lib/internal/util/parse_args of Node. The shape of the options is proven by the types
 * (a `default` of the kind of its option, a list when it is `multiple`), so only what a type cannot say is looked at here.
 */
import { __ntsc_process_arguments } from "native:process";

type __NtscArgsValue = string | boolean;

interface __NtscArgsOption {
  type: "string" | "boolean";
  short?: string;
  multiple?: boolean;
  default?: __NtscArgsValue | __NtscArgsValue[];
}

interface __NtscArgsConfig {
  args?: readonly string[];
  options?: Record<string, __NtscArgsOption>;
  strict?: boolean;
  allowPositionals?: boolean;
  allowNegative?: boolean;
  tokens?: boolean;
}

interface __NtscArgsToken {
  kind: "option" | "positional" | "option-terminator";
  index: number;
  name?: string;
  rawName?: string;
  value?: string | undefined;
  inlineValue?: boolean | undefined;
}

interface __NtscArgsResult {
  values: Record<string, __NtscArgsValue | __NtscArgsValue[]>;
  positionals: string[];
  tokens?: __NtscArgsToken[];
}

function __ntsc_args_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

/** The option of `name`, or undefined: only what the program declared, never what every object has. */
function __ntsc_args_option(options: Record<string, __NtscArgsOption>, names: string[], name: string): __NtscArgsOption | undefined {
  return names.includes(name) ? options[name] : undefined;
}

function __ntsc_args_takes_value(options: Record<string, __NtscArgsOption>, names: string[], name: string): boolean {
  return __ntsc_args_option(options, names, name)?.type === "string";
}

function __ntsc_args_long_name(options: Record<string, __NtscArgsOption>, names: string[], short: string): string {
  for (const name of names) if (options[name]!.short === short) return name;
  return short;
}

function __ntsc_args_tokens(args: readonly string[], options: Record<string, __NtscArgsOption>, names: string[]): __NtscArgsToken[] {
  const tokens: __NtscArgsToken[] = [];
  // What is left to read, the next one last: a group of short options goes back in pieces.
  const rest: string[] = [];
  for (let at = args.length - 1; at >= 0; at--) rest.push(args[at]!);
  let index = -1;
  let group = 0;
  while (rest.length > 0) {
    const arg = rest.pop()!;
    if (group > 0) group -= 1;
    else index += 1;
    if (arg === "--") {
      tokens.push({ kind: "option-terminator", index });
      while (rest.length > 0) {
        index += 1;
        tokens.push({ kind: "positional", index, value: rest.pop()! });
      }
      break;
    }
    const long = arg.byteLength > 2 && arg.startsWith("--");
    const short = !long && arg.byteLength >= 2 && arg.startsWith("-");
    if (!long && !short) {
      tokens.push({ kind: "positional", index, value: arg });
      continue;
    }
    const equals = long ? arg.byteIndexOf("=", 3) : -1;
    if (equals >= 0) {
      const name = arg.byteSlice(2, equals);
      tokens.push({ kind: "option", name, rawName: "--" + name, index, value: arg.byteSlice(equals + 1), inlineValue: true });
      continue;
    }
    const name = long ? arg.byteSlice(2) : __ntsc_args_long_name(options, names, arg.charAt(1));
    const takesValue = __ntsc_args_takes_value(options, names, name);
    if (short && arg.length > 2) {
      if (takesValue) {
        tokens.push({ kind: "option", name, rawName: "-" + arg.charAt(1), index, value: arg.slice(2), inlineValue: true });
        continue;
      }
      const pieces: string[] = [];
      for (let at = 1; at < arg.length; at++) {
        const letter = arg.charAt(at);
        if (at < arg.length - 1 && __ntsc_args_takes_value(options, names, __ntsc_args_long_name(options, names, letter))) {
          pieces.push("-" + arg.slice(at));
          break;
        }
        pieces.push("-" + letter);
      }
      group = pieces.length;
      while (pieces.length > 0) rest.push(pieces.pop()!);
      continue;
    }
    if (takesValue && rest.length > 0) {
      tokens.push({ kind: "option", name, rawName: arg, index, value: rest.pop()!, inlineValue: false });
      index += 1;
    } else tokens.push({ kind: "option", name, rawName: arg, index, value: undefined, inlineValue: undefined });
  }
  return tokens;
}

/** Refuses an option that is not declared, one without its value or with a value it does not take, and a value that looks like an option. */
function __ntsc_args_check(token: __NtscArgsToken, options: Record<string, __NtscArgsOption>, names: string[], allowPositionals: boolean, allowNegative: boolean): void {
  const raw = token.rawName!, value = token.value;
  let name = token.name!;
  if (allowNegative && !names.includes(name) && name.startsWith("no-") && __ntsc_args_option(options, names, name.byteSlice(3))?.type === "boolean") name = name.byteSlice(3);
  const option = __ntsc_args_option(options, names, name);
  if (option === undefined) {
    const quoted = "\"" + raw.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"") + "\"";
    const hint = allowPositionals ? ". To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- " + quoted : "";
    throw __ntsc_args_error("ERR_PARSE_ARGS_UNKNOWN_OPTION", "Unknown option '" + raw + "'" + hint);
  }
  const shown = (option.short ? "-" + option.short + ", " : "") + "--" + name;
  if (option.type === "string" && value === undefined) throw __ntsc_args_error("ERR_PARSE_ARGS_INVALID_OPTION_VALUE", "Option '" + shown + " <value>' argument missing");
  if (option.type === "boolean" && value !== undefined) throw __ntsc_args_error("ERR_PARSE_ARGS_INVALID_OPTION_VALUE", "Option '" + shown + "' does not take an argument");
  if (token.inlineValue !== true && value !== undefined && value.byteLength > 1 && value.startsWith("-")) {
    const example = raw.startsWith("--") ? "'" + raw + "=-XYZ'" : "'--" + token.name! + "=-XYZ' or '" + raw + "-XYZ'";
    throw __ntsc_args_error("ERR_PARSE_ARGS_INVALID_OPTION_VALUE", "Option '" + raw + "' argument is ambiguous.\nDid you forget to specify the option argument for '" + raw +
      "'?\nTo specify an option argument starting with a dash use " + example + ".");
  }
}

export function __ntsc_util_parseArgs(config: __NtscArgsConfig = {}): __NtscArgsResult {
  const args = config.args ?? __ntsc_process_arguments();
  const strict = config.strict ?? true, allowPositionals = config.allowPositionals ?? !strict, allowNegative = config.allowNegative ?? false;
  const options = config.options ?? {};
  const names = Object.keys(options);
  for (const name of names) {
    const short = options[name]!.short;
    if (short !== undefined && short.length !== 1) {
      throw __ntsc_args_error("ERR_INVALID_ARG_VALUE", "The property 'options." + name + ".short' must be a single character. Received '" + short + "'");
    }
  }
  const tokens = __ntsc_args_tokens(args, options, names);
  const values: Record<string, __NtscArgsValue | __NtscArgsValue[]> = {};
  const lists: Record<string, __NtscArgsValue[]> = {};
  const positionals: string[] = [];
  for (const token of tokens) {
    if (token.kind === "positional") {
      if (!allowPositionals) {
        throw __ntsc_args_error("ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL", "Unexpected argument '" + token.value! + "'. This command does not take positional arguments");
      }
      positionals.push(token.value!);
    } else if (token.kind === "option") {
      if (strict) __ntsc_args_check(token, options, names, allowPositionals, allowNegative);
      let value: __NtscArgsValue = token.value ?? true;
      if (allowNegative && token.value === undefined && token.name!.startsWith("no-")) {
        token.name = token.name!.byteSlice(3);
        value = false;
      }
      const name = token.name!;
      if (name === "__proto__") continue;
      if (__ntsc_args_option(options, names, name)?.multiple === true) {
        const list = Object.hasOwn(lists, name) ? lists[name]! : [];
        list.push(value);
        lists[name] = list;
        values[name] = list;
      } else values[name] = value;
    }
  }
  for (const name of names) {
    const fallback = options[name]!.default;
    if (fallback !== undefined && name !== "__proto__" && !Object.hasOwn(values, name)) values[name] = fallback;
  }
  return config.tokens === true ? { values, positionals, tokens } : { values, positionals };
}

export { __ntsc_util_parseArgs as parseArgs };
