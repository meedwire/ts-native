/**
 * Leitura de argumentos do `ts-native`. Aceita `--flag=valor`, `--flag valor`
 * e listas separadas por virgula ("macos, android"), porque e assim que a
 * pessoa digita na hora.
 */
export interface ParsedArgs {
  positional: string[];
  flags: Map<string, string | true>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    if (eq >= 0) {
      flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const name = arg.slice(2);
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      // `--platform macos, android` chega como ["macos,", "android"]: junta ate
      // o proximo `--`.
      let value = next;
      let cursor = index + 1;
      while (value.trimEnd().endsWith(",") && argv[cursor + 1] !== undefined && !(argv[cursor + 1] as string).startsWith("--")) {
        cursor += 1;
        value += argv[cursor] as string;
      }
      flags.set(name, value);
      index = cursor;
      continue;
    }
    flags.set(name, true);
  }
  return { positional, flags };
}

export function flagString(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

export function flagBoolean(args: ParsedArgs, name: string): boolean {
  return args.flags.has(name);
}

export function flagList(args: ParsedArgs, name: string): string[] | undefined {
  const raw = flagString(args, name);
  if (raw === undefined) return undefined;
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
