/**
 * native:dns runtime: Node's lib/dns.js `lookup` over the system resolver
 * (getaddrinfo, `__ntsc_tcp_resolve` of native:process), with Node's argument
 * validation, the DEP0118 warning for an empty hostname, the result order
 * (`verbatim` by default, `ipv4first`, `ipv6first`) and DNSException
 * (`getaddrinfo ENOTFOUND host`, errno/code/syscall/hostname). Also
 * `promises.lookup`, `get/setDefaultResultOrder` and the getaddrinfo flags.
 *
 * The resolver call blocks the loop while it runs (Node runs it in the libuv
 * thread pool); its callback runs on a later turn, as Node's does. Not here
 * yet: Resolver, resolve*, reverse, lookupService (they query DNS servers).
 * Top-level names carry the __ntsc_dns_ prefix.
 */
import {
  __ntsc_process_emit_warning,
  __ntsc_process_queue_tick,
  __ntsc_process_set_immediate,
  __ntsc_tcp_ai_addrconfig,
  __ntsc_tcp_ai_all,
  __ntsc_tcp_ai_v4mapped,
  __ntsc_tcp_is_ip,
  __ntsc_tcp_resolve,
  __ntsc_tcp_resolve_error_name,
} from "native:process";
import { __ntsc_errors_received } from "native:errors";
import { __ntsc_json_plain_get_property_api } from "native:ts";

type __NtscDnsCallback = (...args: unknown[]) => void;

/** One address of `lookup(..., { all: true })`. */
interface __NtscDnsAddress {
  address: string;
  family: number;
}

const __ntsc_dns_state: { order: string; warned: boolean } = { order: "verbatim", warned: false };

function __ntsc_dns_set_code(target: Record<string, unknown>, key: string, value: unknown): void {
  target[key] = value;
}

function __ntsc_dns_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_dns_set_code(error as unknown as Record<string, unknown>, "code", code);
  return error;
}

function __ntsc_dns_arg_type(name: string, expected: string, value: unknown): TypeError {
  return __ntsc_dns_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" argument must be " + expected + ". Received " + __ntsc_errors_received(value));
}

function __ntsc_dns_property_type(name: string, expected: string, value: unknown): TypeError {
  return __ntsc_dns_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" property must be " + expected + ". Received " + __ntsc_errors_received(value));
}

/** Node's validateOneOf message: `must be one of: 0, 4, 6. Received ...`. */
function __ntsc_dns_one_of(name: string, allowed: string, value: unknown): TypeError {
  const kind = name.byteIndexOf(".") >= 0 ? "property" : "argument";
  const shown = typeof value === "string" ? "'" + value + "'" : "" + value;
  return __ntsc_dns_type_error("ERR_INVALID_ARG_VALUE", "The " + kind + " '" + name + "' must be one of: " + allowed + ". Received " + shown);
}

function __ntsc_dns_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_dns_valid_family(family: unknown): boolean {
  return family === 0 || family === 4 || family === 6;
}

// libuv's numbers for getaddrinfo failures (Node's errno of a DNSException).
function __ntsc_dns_uv_errno(name: string): number {
  if (name === "EAI_ADDRFAMILY") return -3000;
  if (name === "EAI_AGAIN") return -3001;
  if (name === "EAI_BADFLAGS") return -3002;
  if (name === "EAI_FAMILY") return -3005;
  if (name === "EAI_MEMORY") return -3006;
  if (name === "EAI_NODATA") return -3007;
  if (name === "EAI_NONAME") return -3008;
  if (name === "EAI_OVERFLOW") return -3009;
  if (name === "EAI_SERVICE") return -3010;
  if (name === "EAI_SOCKTYPE") return -3011;
  if (name === "EAI_BADHINTS") return -3013;
  if (name === "EAI_PROTOCOL") return -3014;
  return -3004;
}

/** Node's DNSException for a getaddrinfo failure: NONAME and NODATA are 'ENOTFOUND'. */
export function __ntsc_dns_exception(name: string, syscall: string, hostname: string): Error {
  const code = name === "EAI_NONAME" || name === "EAI_NODATA" ? "ENOTFOUND" : name;
  const error = new Error(syscall + " " + code + (hostname.byteLength > 0 ? " " + hostname : ""));
  const target = error as unknown as Record<string, unknown>;
  __ntsc_dns_set_code(target, "errno", __ntsc_dns_uv_errno(name));
  __ntsc_dns_set_code(target, "code", code);
  __ntsc_dns_set_code(target, "syscall", syscall);
  if (hostname.byteLength > 0) __ntsc_dns_set_code(target, "hostname", hostname);
  return error;
}

/** The system resolver in the requested order; the failure's EAI name, or "" with the lists filled. */
function __ntsc_dns_resolve(hostname: string, family: number, hints: number, order: string, addresses: string[], families: number[]): string {
  const status = __ntsc_tcp_resolve(hostname, family, hints, addresses, families);
  if (status !== 0) return __ntsc_tcp_resolve_error_name(status);
  if (order === "verbatim" || addresses.length < 2) return "";
  const first = order === "ipv4first" ? 4 : 6;
  const sortedAddresses: string[] = [];
  const sortedFamilies: number[] = [];
  let pass = 0;
  while (pass < 2) {
    const want = pass === 0 ? first : first === 4 ? 6 : 4;
    let index = 0;
    while (index < addresses.length) {
      if (families[index] === want) {
        sortedAddresses.push(addresses[index]!);
        sortedFamilies.push(want);
      }
      index += 1;
    }
    pass += 1;
  }
  let index = 0;
  while (index < sortedAddresses.length) {
    addresses[index] = sortedAddresses[index]!;
    families[index] = sortedFamilies[index]!;
    index += 1;
  }
  return "";
}

/** Node's dns.lookup(hostname, [options,] callback). */
export function __ntsc_dns_lookup(hostname: unknown, optionsArg?: unknown, callbackArg?: unknown): Record<string, unknown> {
  let hints = 0;
  let family = 0;
  let all = false;
  let order = __ntsc_dns_state.order;
  let callback: unknown = callbackArg;
  if (hostname && typeof hostname !== "string") throw __ntsc_dns_arg_type("hostname", "of type string", hostname);
  if (typeof optionsArg === "function") {
    callback = optionsArg;
  } else if (typeof optionsArg === "number") {
    if (typeof callback !== "function") throw __ntsc_dns_arg_type("callback", "of type function", callback);
    if (!__ntsc_dns_valid_family(optionsArg)) throw __ntsc_dns_one_of("family", "0, 4, 6", optionsArg);
    family = optionsArg;
  } else if (optionsArg !== undefined && typeof optionsArg !== "object") {
    const fn = callbackArg === undefined ? optionsArg : callbackArg;
    if (typeof fn !== "function") throw __ntsc_dns_arg_type("callback", "of type function", fn);
    throw __ntsc_dns_arg_type("options", "of type object or integer", optionsArg);
  } else {
    if (typeof callback !== "function") throw __ntsc_dns_arg_type("callback", "of type function", callback);
    const hintsOption = __ntsc_dns_option(optionsArg, "hints");
    if (hintsOption !== null && hintsOption !== undefined) {
      if (typeof hintsOption !== "number") throw __ntsc_dns_property_type("options.hints", "of type number", hintsOption);
      hints = hintsOption >>> 0;
      if ((hints & ~(__ntsc_tcp_ai_addrconfig() | __ntsc_tcp_ai_all() | __ntsc_tcp_ai_v4mapped())) !== 0) {
        throw __ntsc_dns_type_error("ERR_INVALID_ARG_VALUE", "The argument 'hints' is invalid. Received " + hints);
      }
    }
    const familyOption = __ntsc_dns_option(optionsArg, "family");
    if (familyOption !== null && familyOption !== undefined) {
      if (familyOption === "IPv4") family = 4;
      else if (familyOption === "IPv6") family = 6;
      else if (__ntsc_dns_valid_family(familyOption)) family = familyOption as number;
      else throw __ntsc_dns_one_of("options.family", "0, 4, 6", familyOption);
    }
    const allOption = __ntsc_dns_option(optionsArg, "all");
    if (allOption !== null && allOption !== undefined) {
      if (typeof allOption !== "boolean") throw __ntsc_dns_property_type("options.all", "of type boolean", allOption);
      all = allOption;
    }
    const verbatim = __ntsc_dns_option(optionsArg, "verbatim");
    if (verbatim !== null && verbatim !== undefined) {
      if (typeof verbatim !== "boolean") throw __ntsc_dns_property_type("options.verbatim", "of type boolean", verbatim);
      order = verbatim ? "verbatim" : "ipv4first";
    }
    const orderOption = __ntsc_dns_option(optionsArg, "order");
    if (orderOption !== null && orderOption !== undefined) {
      if (orderOption !== "verbatim" && orderOption !== "ipv4first" && orderOption !== "ipv6first") {
        throw __ntsc_dns_one_of("options.order", "'verbatim', 'ipv4first', 'ipv6first'", orderOption);
      }
      order = orderOption;
    }
  }
  const done = callback as __NtscDnsCallback;
  if (!hostname) {
    if (!__ntsc_dns_state.warned) {
      __ntsc_dns_state.warned = true;
      __ntsc_process_emit_warning("The provided hostname \"" + hostname + "\" is not a valid hostname, and is supported in the dns module solely for compatibility.", "DeprecationWarning", "DEP0118");
    }
    if (all) __ntsc_process_queue_tick(done, [null, []]);
    else __ntsc_process_queue_tick(done, [null, null, family === 6 ? 6 : 4]);
    return {};
  }
  const host = hostname as string;
  const literal = __ntsc_tcp_is_ip(host);
  if (literal !== 0) {
    if (all) __ntsc_process_queue_tick(done, [null, [{ address: host, family: literal }]]);
    else __ntsc_process_queue_tick(done, [null, host, literal]);
    return {};
  }
  const addresses: string[] = [];
  const families: number[] = [];
  const failure = __ntsc_dns_resolve(host, family, hints, order, addresses, families);
  __ntsc_process_set_immediate((): void => {
    if (failure.byteLength > 0) {
      done(__ntsc_dns_exception(failure, "getaddrinfo", host));
      return;
    }
    if (all) {
      const list: __NtscDnsAddress[] = [];
      let index = 0;
      while (index < addresses.length) {
        list.push({ address: addresses[index]!, family: family !== 0 ? family : families[index]! });
        index += 1;
      }
      done(null, list);
      return;
    }
    if (addresses.length === 0) {
      done(__ntsc_dns_exception("EAI_NONAME", "getaddrinfo", host));
      return;
    }
    done(null, addresses[0], family !== 0 ? family : families[0]);
  }, []);
  return {};
}

/** Node's dns.promises.lookup: the same lookup, settled as a promise ({ address, family } or the list). */
export function __ntsc_dns_promises_lookup(hostname: unknown, options?: unknown): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const all = __ntsc_dns_option(options, "all") === true;
    __ntsc_dns_lookup(hostname, typeof options === "number" || (options !== null && typeof options === "object") ? options : {}, (error: unknown, address?: unknown, family?: unknown): void => {
      if (error !== null && error !== undefined) {
        reject(error);
        return;
      }
      if (all) resolve(address);
      else resolve({ address, family });
    });
  });
}

function __ntsc_dns_setDefaultResultOrder(value: unknown): void {
  if (value !== "verbatim" && value !== "ipv4first" && value !== "ipv6first") {
    throw __ntsc_dns_one_of("dnsOrder", "'verbatim', 'ipv4first', 'ipv6first'", value);
  }
  __ntsc_dns_state.order = value;
}

function __ntsc_dns_getDefaultResultOrder(): string {
  return __ntsc_dns_state.order;
}

const __ntsc_dns_promises = {
  lookup: __ntsc_dns_promises_lookup,
  getDefaultResultOrder: __ntsc_dns_getDefaultResultOrder,
  setDefaultResultOrder: __ntsc_dns_setDefaultResultOrder,
};

const __ntsc_dns_ADDRCONFIG = __ntsc_tcp_ai_addrconfig();
const __ntsc_dns_V4MAPPED = __ntsc_tcp_ai_v4mapped();
const __ntsc_dns_ALL = __ntsc_tcp_ai_all();

const __ntsc_dns = {
  lookup: __ntsc_dns_lookup,
  getDefaultResultOrder: __ntsc_dns_getDefaultResultOrder,
  setDefaultResultOrder: __ntsc_dns_setDefaultResultOrder,
  ADDRCONFIG: __ntsc_dns_ADDRCONFIG,
  V4MAPPED: __ntsc_dns_V4MAPPED,
  ALL: __ntsc_dns_ALL,
  NODATA: "ENODATA",
  FORMERR: "EFORMERR",
  SERVFAIL: "ESERVFAIL",
  NOTFOUND: "ENOTFOUND",
  NOTIMP: "ENOTIMP",
  REFUSED: "EREFUSED",
  BADQUERY: "EBADQUERY",
  BADNAME: "EBADNAME",
  BADFAMILY: "EBADFAMILY",
  BADRESP: "EBADRESP",
  CONNREFUSED: "ECONNREFUSED",
  TIMEOUT: "ETIMEOUT",
  EOF: "EOF",
  FILE: "EFILE",
  NOMEM: "ENOMEM",
  DESTRUCTION: "EDESTRUCTION",
  BADSTR: "EBADSTR",
  BADFLAGS: "EBADFLAGS",
  NONAME: "ENONAME",
  BADHINTS: "EBADHINTS",
  NOTINITIALIZED: "ENOTINITIALIZED",
  CANCELLED: "ECANCELLED",
  promises: __ntsc_dns_promises,
};

export {
  __ntsc_dns_ADDRCONFIG as ADDRCONFIG,
  __ntsc_dns_ALL as ALL,
  __ntsc_dns_V4MAPPED as V4MAPPED,
  __ntsc_dns_getDefaultResultOrder as getDefaultResultOrder,
  __ntsc_dns_lookup as lookup,
  __ntsc_dns_promises as promises,
  __ntsc_dns_setDefaultResultOrder as setDefaultResultOrder,
};
export default __ntsc_dns;
