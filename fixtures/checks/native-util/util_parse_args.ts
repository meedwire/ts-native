// util.parseArgs against Node: short and long options, groups, values glued and apart, lists, defaults, --no-x, tokens, loose mode and each error.
import { console } from "native:console";
import { JSON } from "native:json";
import { parseArgs } from "native:util";

const config = {
  options: {
    port: { type: "string", short: "p" },
    host: { type: "string", default: "localhost" },
    verbose: { type: "boolean", short: "v" },
    define: { type: "string", short: "D", multiple: true },
    level: { type: "boolean", short: "l", multiple: true },
    tag: { type: "string", multiple: true, default: ["x", "y"] },
  },
} as const;

function read(...args: string[]): void {
  try {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, allowNegative: true, tokens: true,
      options: {
        port: { type: "string", short: "p" },
        host: { type: "string", default: "localhost" },
        verbose: { type: "boolean", short: "v" },
        define: { type: "string", short: "D", multiple: true },
        level: { type: "boolean", short: "l", multiple: true },
        tag: { type: "string", multiple: true, default: ["x", "y"] },
      },
    });
    const port: string | undefined = values.port, host: string = values.host, verbose: boolean | undefined = values.verbose;
    const define: string[] | undefined = values.define, level: boolean[] | undefined = values.level, tag: string[] = values.tag;
    console.log(args.join(" "), "=>", port, host, verbose, define?.join("|"), level?.join("|"), tag.join("|"), positionals.join("|"));
  } catch (error) {
    if (error instanceof Error && "code" in error) console.log(args.join(" "), "=>", error.name, error.code, error.message);
  }
}
read();
read("--port", "80", "--host=example.com", "-v", "file");
read("-p80", "-Da=1", "-D", "b=2", "--define", "c", "--define=d");
read("-vlp", "80", "x", "-lll");
read("-vp80");
read("--port=", "--host=a=b");
read("--tag", "z");
read("--no-verbose", "--no-level", "-l");
read("a", "--", "--port", "-v");
read("-", "--port", "-");
read("--port");
read("--port", "--verbose");
read("-p", "-v");
read("--verbose=1");
read("--other");
read("--no-port");
read("--no-other");
read("-x");
read("-vx");
read("--p\"q\\");
read("--é", "ç");
read("--toString");

const { values: strictValues, tokens } = parseArgs({ args: ["-v", "--port=1", "--port", "2", "-D3"], tokens: true, options: { ...config.options, tag: { type: "boolean" } } });
console.log(strictValues.port, strictValues.verbose, strictValues.tag, JSON.stringify(tokens));
try {
  parseArgs({ args: ["loose"], options: { a: { type: "boolean" } } });
} catch (error) {
  if (error instanceof Error && "code" in error) console.log(error.code, error.message);
}
try {
  parseArgs({ args: ["--b"], options: { a: { type: "boolean" } } });
} catch (error) {
  if (error instanceof Error) console.log(error.message);
}
try {
  parseArgs({ args: [], options: { a: { type: "boolean", short: "ab" } } });
} catch (error) {
  if (error instanceof Error && "code" in error) console.log(error.code, error.message);
}
const loose = parseArgs({ args: ["--any", "one", "--port=1", "-xy", "--port"], strict: false, options: { port: { type: "string" } } });
console.log(JSON.stringify(loose.values), loose.positionals.join("|"), loose.values["any"], loose.values["none"]);
const { positionals: own } = parseArgs({ allowPositionals: true }), { tokens: none } = parseArgs({ args: [], tokens: true });
console.log(own.length, none.length);
