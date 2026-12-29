/** Node's DOMException (lib/internal/per_context/domexception.js), apart from EventTarget: `atob` throws it and needs nothing else of events. */
import { __ntsc_json_plain_get_property_api } from "native:ts";

export function __ntsc_events_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

export function __ntsc_events_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

/** The legacy codes DOMException names carry (WebIDL). */
const __ntsc_events_DOM_EXCEPTION_CODES: { name: string; code: number }[] = [
  { name: "IndexSizeError", code: 1 }, { name: "DOMStringSizeError", code: 2 }, { name: "HierarchyRequestError", code: 3 },
  { name: "WrongDocumentError", code: 4 }, { name: "InvalidCharacterError", code: 5 }, { name: "NoDataAllowedError", code: 6 },
  { name: "NoModificationAllowedError", code: 7 }, { name: "NotFoundError", code: 8 }, { name: "NotSupportedError", code: 9 },
  { name: "InUseAttributeError", code: 10 }, { name: "InvalidStateError", code: 11 }, { name: "SyntaxError", code: 12 },
  { name: "InvalidModificationError", code: 13 }, { name: "NamespaceError", code: 14 }, { name: "InvalidAccessError", code: 15 },
  { name: "ValidationError", code: 16 }, { name: "TypeMismatchError", code: 17 }, { name: "SecurityError", code: 18 },
  { name: "NetworkError", code: 19 }, { name: "AbortError", code: 20 }, { name: "URLMismatchError", code: 21 },
  { name: "QuotaExceededError", code: 22 }, { name: "TimeoutError", code: 23 }, { name: "InvalidNodeTypeError", code: 24 },
  { name: "DataCloneError", code: 25 },
];

/** Node's DOMException(message, nameOrOptions): an Error whose code comes from its name. */
export class __ntsc_events_DOMException extends Error {
  code: number;

  constructor(message?: unknown, options?: unknown) {
    super(message === undefined ? "" : "" + message);
    let name = "Error";
    if (options !== null && options !== undefined && typeof options === "object") {
      name = "" + __ntsc_events_option(options, "name");
      const cause = __ntsc_events_option(options, "cause");
      if (cause !== undefined) __ntsc_events_set(this, "cause", cause);
    } else if (options !== undefined) {
      name = "" + options;
    }
    this.name = name;
    let code = 0;
    let index = 0;
    while (index < __ntsc_events_DOM_EXCEPTION_CODES.length) {
      if (__ntsc_events_DOM_EXCEPTION_CODES[index]!.name === name) code = __ntsc_events_DOM_EXCEPTION_CODES[index]!.code;
      index += 1;
    }
    this.code = code;
  }
}
