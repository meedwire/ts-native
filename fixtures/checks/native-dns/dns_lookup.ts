// native:dns lookup over the system resolver, one after the other: localhost
// (family 4, family 6, all, all in ipv4first), IP literals, an empty hostname
// (DEP0118 once), a name that does not exist (ENOTFOUND), promises.lookup, the
// default order and the argument errors Node throws. Compared with Node.
import dns from "native:dns";
import process from "native:process";
import { console } from "native:console";
import "native:string";
import { JSON } from "native:json";

const lines: string[] = [];

function text(value: unknown): string {
  return value === null ? "null" : value === undefined ? "undefined" : typeof value === "string" ? value : "" + value;
}

function list(value: unknown): string {
  if (!Array.isArray(value)) return text(value);
  const items = value as { address: string; family: number }[];
  let out = "[";
  let index = 0;
  while (index < items.length) {
    if (index > 0) out += ",";
    out += items[index]!.address + "/" + items[index]!.family;
    index += 1;
  }
  return out + "]";
}

process.on("warning", (warning: Error): void => {
  lines.push("warning " + warning.name + " " + (warning as Error & { code?: string }).code + ": " + warning.message);
});

function errors(): void {
  const cases: (() => void)[] = [
    // @ts-expect-error: options of the wrong type on purpose
    (): void => { dns.lookup("a", "x", (): void => {}); },
    (): void => { dns.lookup("a", 5, (): void => {}); },
    (): void => { dns.lookup("a", { family: 5 }, (): void => {}); },
    (): void => { dns.lookup("a", { hints: 99999 }, (): void => {}); },
    // @ts-expect-error: an order that does not exist on purpose
    (): void => { dns.lookup("a", { order: "x" }, (): void => {}); },
    // @ts-expect-error: a hostname that is not a string on purpose
    (): void => { dns.lookup(5, (): void => {}); },
    // @ts-expect-error: all that is not a boolean on purpose
    (): void => { dns.lookup("a", { all: 1 }, (): void => {}); },
    // @ts-expect-error: an order that does not exist on purpose
    (): void => { dns.setDefaultResultOrder("x"); },
    // @ts-expect-error: no callback on purpose
    (): void => { dns.lookup("a", {}); },
  ];
  let index = 0;
  while (index < cases.length) {
    try {
      cases[index]!();
      lines.push("no error " + index);
    } catch (error) {
      if (error instanceof Error) lines.push("error " + error.name + " " + (error as Error & { code?: string }).code + " | " + error.message);
    }
    index += 1;
  }
}

function finish(): void {
  errors();
  lines.push("order " + dns.getDefaultResultOrder());
  dns.setDefaultResultOrder("ipv4first");
  lines.push("order " + dns.getDefaultResultOrder());
  dns.setDefaultResultOrder("verbatim");
  lines.push("flags ADDRCONFIG=" + dns.ADDRCONFIG + " V4MAPPED=" + dns.V4MAPPED + " ALL=" + dns.ALL + " NOTFOUND=" + dns.NOTFOUND);
  let index = 0;
  while (index < lines.length) {
    console.log(lines[index]!);
    index += 1;
  }
}

const steps: ((next: () => void) => void)[] = [
  (next) => dns.lookup("localhost", { family: 4 }, (error, address, family): void => {
    lines.push("localhost/4 " + text(error) + " " + text(address) + " " + text(family));
    next();
  }),
  (next) => dns.lookup("localhost", { family: 6 }, (error, address, family): void => {
    lines.push("localhost/6 " + text(error) + " " + text(address) + " " + text(family));
    next();
  }),
  (next) => dns.lookup("localhost", { all: true }, (error, addresses): void => {
    lines.push("localhost all " + text(error) + " " + list(addresses));
    next();
  }),
  (next) => dns.lookup("localhost", { all: true, order: "ipv4first" }, (error, addresses): void => {
    lines.push("localhost all ipv4first " + text(error) + " " + list(addresses));
    next();
  }),
  (next) => dns.lookup("127.0.0.1", (error, address, family): void => {
    lines.push("literal4 " + text(error) + " " + text(address) + " " + text(family));
    next();
  }),
  (next) => dns.lookup("::1", { all: true }, (error, addresses): void => {
    lines.push("literal6 all " + text(error) + " " + list(addresses));
    next();
  }),
  (next) => dns.lookup("", (error, address, family): void => {
    lines.push("empty " + text(error) + " " + text(address) + " " + text(family));
    next();
  }),
  (next) => dns.lookup("", { all: true, family: 6 }, (error, addresses): void => {
    lines.push("empty all " + text(error) + " " + list(addresses));
    next();
  }),
  (next) => dns.lookup("nonexistent.invalid", (error): void => {
    const failure = error as (Error & { code?: string; errno?: number; syscall?: string; hostname?: string }) | null;
    lines.push("missing " + (failure === null ? "no error" : failure.message + " code=" + failure.code + " errno=" + failure.errno +
      " syscall=" + failure.syscall + " hostname=" + failure.hostname));
    next();
  }),
  (next) => {
    dns.promises.lookup("localhost", { family: 4 }).then((result): void => {
      lines.push("promise " + JSON.stringify(result));
      next();
    });
  },
];

function run(index: number): void {
  if (index >= steps.length) {
    finish();
    return;
  }
  steps[index]!((): void => run(index + 1));
}
run(0);
