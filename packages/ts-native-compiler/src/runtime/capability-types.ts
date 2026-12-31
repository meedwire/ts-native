/**
 * Runtime capability contracts shared by compiler/runtime layers.
 */

export interface NativeTestRuntimeCapabilities {
  describe: boolean;
  it: boolean;
  expect: boolean;
  summary: boolean;
}

export interface NativePerformanceRuntimeCapabilities {
  now: boolean;
  timeOrigin: boolean;
  mark: boolean;
  measure: boolean;
  clearMarks: boolean;
  clearMeasures: boolean;
  getEntries: boolean;
  getEntriesByType: boolean;
  getEntriesByName: boolean;
  observer: boolean;
  fullObject: boolean;
}

export interface NativeMapRuntimeCapabilities {
  constructor: boolean;
  size: boolean;
  set: boolean;
  get: boolean;
  has: boolean;
  delete: boolean;
  clear: boolean;
  keys: boolean;
  values: boolean;
  entries: boolean;
  forEach: boolean;
  iterator: boolean;
  fullObject: boolean;
  /** The program calls `Map.groupBy` (runtime/group-by.ts). */
  groupBy: boolean;
}

export interface NativeSetRuntimeCapabilities {
  constructor: boolean;
  size: boolean;
  add: boolean;
  has: boolean;
  delete: boolean;
  clear: boolean;
  keys: boolean;
  values: boolean;
  entries: boolean;
  forEach: boolean;
  iterator: boolean;
  fullObject: boolean;
}

export interface NativeTimeRuntimeCapabilities {
  nowMs: boolean;
  parse: boolean;
  fromPartsUTC: boolean;
  fromPartsLocal: boolean;
  getPartUTC: boolean;
  getPartLocal: boolean;
  timezoneOffset: boolean;
  formatIso: boolean;
  formatUtc: boolean;
  formatLocal: boolean;
  formatDate: boolean;
  formatTime: boolean;
  formatLocale: boolean;
  formatLocaleDate: boolean;
  formatLocaleTime: boolean;
  nan: boolean;
}

/** Files of features/string/runtime that only the program that calls them carries. */
export type StringUnicodeRuntime = "case" | "code-points" | "normalize" | "normalize-compat" | "collate";

export interface NativeStringRuntimeCapabilities {
  enabled: boolean;
  /** A woven runtime source calls a string method on an any/unknown receiver: weave runtime/dynamic.ts. */
  dynamicMethods: boolean;
  /** Runtimes of `toLowerCase`, `normalize` and `localeCompare` that a source of the program calls (features/string/unicode.ts), and the first two by a woven runtime. */
  unicode: StringUnicodeRuntime[];
}

export interface NativeJsonRuntimeCapabilities {
  stringify: boolean;
  stringifyExtended: boolean;
  parse: boolean;
  parseTyped: boolean;
  parseReviver: boolean;
  valueKind: boolean;
}

export interface NativeArrayRuntimeCapabilities {
  push: boolean;
  pop: boolean;
  splice: boolean;
  /** Spread (`[...xs]`, `f(...xs)`) or an Array.prototype method of the runtime: weave it. */
  runtime: boolean;
  /** The program writes a `[Symbol.iterator]` (runtime/iterator.ts). */
  iterators: boolean;
}

/** The file of each, in `features/globals/runtime`. */
export type LibraryRuntime = "clone" | "error-cause" | "frozen" | "group-by" | "own-property" | "prototype" | "string-concat";

/** The file of each, in `features/intl/runtime`. */
export type IntlRuntime = "collator" | "collator-spanish" | "date" | "instant" | "language-names" | "list" | "locale" | "names" | "number" | "plural" | "relative" | "spanish" | "zone";

export interface NativeIntlRuntimeCapabilities {
  /** The pieces of `Intl` that a source of the program uses. */
  used: IntlRuntime[];
}

export interface NativeGlobalsRuntimeCapabilities {
  /** A source calls Number(), parseInt, parseFloat, isNaN, isFinite, Number.*, Math.abs/round/trunc/sign/sqrt/log/exp/log2/log10/pow or uses `**`. */
  used: boolean;
  /**
   * A program source can make a double:
   * Number::toString of doubles (runtime/number-format.ts, shortest round-trip
   * digits) replaces the runtime core's "%.15g".
   */
  numberFormat: boolean;
  /** A source calls toString(radix)/toFixed/toPrecision/toExponential on a value (runtime/number-methods.ts). */
  numberMethods: boolean;
  /** A source calls Math.sin/cos/tan/asin/acos/atan/atan2/cbrt/hypot/imul/clz32 (runtime/math.ts). */
  mathAngles: boolean;
  /** A source calls Math.sinh/cosh/tanh/asinh/acosh/atanh/expm1/log1p/fround (runtime/math-hyperbolic.ts). */
  mathHyperbolic: boolean;
  /** A source turns a value of object type into text (runtime/value-text.ts: valueOf/toString). */
  valueText: boolean;
  /** The pieces of the standard library that a source uses, each with a runtime of its own (features/globals/library.ts). */
  library: LibraryRuntime[];
}

export interface NativeObjectsRuntimeCapabilities {
  /** A source writes a property through a receiver typed with a string index signature. */
  expando: boolean;
  /** A source writes `get`/`set` in an object literal (features/objects/runtime/accessors.ts). */
  accessors: boolean;
  /** The build is an executable (properties added after creation are not woven into shared builds). */
  executable: boolean;
}

export interface NativeAssertRuntimeCapabilities {
  used: boolean;
}

export interface NativeHttpRuntimeCapabilities {
  used: boolean;
}

export interface NativeUrlRuntimeCapabilities {
  used: boolean;
  /** Node's own API (url.parse, urlToHttpOptions...), not only the WHATWG classes. */
  node: boolean;
}

/** The files of features/util/runtime a program needs. */
export interface NativeUtilRuntimeCapabilities {
  pieces: string[];
}

/** The browser's network globals: the files of features/web/runtime a program needs. */
export interface NativeWebRuntimeCapabilities {
  pieces: string[];
}

/** native:timers/promises: its runtime is woven when the module is imported. */
export interface NativeTimersPromisesRuntimeCapabilities {
  used: boolean;
}

/** native:crypto's Node API (createHash, randomBytes...); the hardware kernels need no runtime. */
export interface NativeCryptoRuntimeCapabilities {
  nodeApi: boolean;
  /** scryptSync is imported by name, or the namespace is. */
  scrypt: boolean;
  /** The default export (or the namespace) is imported: one object with every name. */
  defaultObject: boolean;
}

export interface NativePathRuntimeCapabilities {
  used: boolean;
}

export interface NativeFsRuntimeCapabilities {
  used: boolean;
  /** ReadStream, WriteStream or what creates them is imported by name, or the namespace is. */
  streams: boolean;
  /** The default export (or the namespace) is imported: one object with every name. */
  defaultObject: boolean;
  /** The files of `features/fs/runtime` that the imported names live in, besides those above. */
  pieces: string[];
}

export interface NativeChildProcessRuntimeCapabilities {
  used: boolean;
}

export interface NativeOsRuntimeCapabilities {
  used: boolean;
}

export interface NativeTlsRuntimeCapabilities {
  used: boolean;
}

export interface NativeHttpsRuntimeCapabilities {
  used: boolean;
}

export interface NativeHttp2RuntimeCapabilities {
  used: boolean;
}

export interface NativeErrorsRuntimeCapabilities {
  used: boolean;
}

export interface NativeDnsRuntimeCapabilities {
  used: boolean;
}

export interface NativeDgramRuntimeCapabilities {
  used: boolean;
}

export interface NativeQuerystringRuntimeCapabilities {
  /** A source imports native:querystring (the module, with unescapeBuffer). */
  used: boolean;
  /** A runtime imports the raw parse/stringify (native:url): core.ts only. */
  core: boolean;
}

export interface NativeRegExpRuntimeCapabilities {
  /** A source has a regex literal or names RegExp (or matches a string). */
  used: boolean;
  /** One of them has a `\p{…}`, or a pattern that can have one. */
  properties: boolean;
  /** The program reads `m.groups`. */
  groups: boolean;
}

export interface NativeTypedArrayRuntimeCapabilities {
  /** A source names ArrayBuffer, a typed array or DataView of the standard library. */
  used: boolean;
}

export interface NativeProcessRuntimeCapabilities {
  used: boolean;
  /** A runtime uses the TCP layer (runtime/tcp.ts). */
  tcp: boolean;
  /** A runtime waits for descriptors. */
  watches: boolean;
  /** The program is a library: a host has its thread, and there is no loop of its own at the end of `main`. */
  hosted: boolean;
}

export interface NativeAsyncRuntimeCapabilities {
  hasAsync: boolean;
  /** A source calls the queueMicrotask global (runtime/microtask.ts). */
  microtask: boolean;
  /** A module has an `await` outside of every function (runtime/unsettled.ts). */
  moduleAwait: boolean;
  /** The program writes a `function*` (runtime/generator.ts). */
  generators: boolean;
  /** Or an `async function*`, or a `for await` over what may not be async (runtime/async-generator.ts). */
  asyncGenerators: boolean;
  /** A source calls `Promise.any` (runtime/any.ts). */
  any: boolean;
  /** The program calls `Promise.withResolvers` (runtime/with-resolvers.ts). */
  withResolvers: boolean;
}

export interface NativeThreadsRuntimeCapabilities {
  used: boolean;
}

export interface NativeTimersRuntimeCapabilities {
  enabled: boolean;
  handle: boolean;
  timeout: boolean;
  interval: boolean;
  // When true, the timer kernel is provided by the self-hosted TS module
  // (runtime/kernel.ts) instead of the C file ntsc_timer_runtime.c.
  selfHost: boolean;
  // When true, the timer kernel must be woven even if the user program never
  // touches timers: the Android web host's Kotlin MainActivity unconditionally
  // runs a native waiter thread (nativeTimersWaitReady), so the kernel's waiter
  // symbols must always exist. Set for Android shared builds only — the macOS
  // renderer dlsyms the waiter optionally and tolerates its absence.
  hostWaiter: boolean;
  // setImmediate/clearImmediate (runtime/immediate.ts, over the native:process
  // check phase). Woven only when a source imports them.
  immediate: boolean;
}

export interface NativeGcRuntimeCapabilities {
  // The collector and allocator (runtime/gc/kernel.ts) are woven into the image. True for every program the compiler builds.
  selfHosted: boolean;
}

export interface NativeEventsRuntimeCapabilities {
  enabled: boolean;
  /** The EventTarget runtime (EventTarget, Event, AbortController... globals). */
  eventTarget: boolean;
}

export interface NativeBufferRuntimeCapabilities {
  /** The files of `features/buffer/runtime` to weave. */
  pieces: string[];
}

export interface NativeStreamRuntimeCapabilities {
  enabled: boolean;
}

export interface NativeNetRuntimeCapabilities {
  enabled: boolean;
}

export interface DynamicRuntimeCapabilities {
  heapCore: boolean;
  shapeDescriptors: boolean;
  propertyRead: boolean;
  indexRead: boolean;
  closureObject: boolean;
  objectLiteral: boolean;
  arrayLiteral: boolean;
  closure: boolean;
  errorObject: boolean;
  memberAccess: boolean;
  optionalChain: boolean;
}

export interface RuntimeCapabilityManifest {
  nativeTest: NativeTestRuntimeCapabilities;
  nativePerformance: NativePerformanceRuntimeCapabilities;
  nativeMap: NativeMapRuntimeCapabilities;
  nativeSet: NativeSetRuntimeCapabilities;
  nativeTime: NativeTimeRuntimeCapabilities;
  nativeString: NativeStringRuntimeCapabilities;
  nativeJson: NativeJsonRuntimeCapabilities;
  nativeArray: NativeArrayRuntimeCapabilities;
  nativeAsync: NativeAsyncRuntimeCapabilities;
  nativeGlobals: NativeGlobalsRuntimeCapabilities;
  nativeProcess: NativeProcessRuntimeCapabilities;
  nativeObjects: NativeObjectsRuntimeCapabilities;
  nativeAssert: NativeAssertRuntimeCapabilities;
  nativeHttp: NativeHttpRuntimeCapabilities;
  nativeUrl: NativeUrlRuntimeCapabilities;
  nativeUtil: NativeUtilRuntimeCapabilities;
  nativeWeb: NativeWebRuntimeCapabilities;
  nativeCrypto: NativeCryptoRuntimeCapabilities;
  nativeTimersPromises: NativeTimersPromisesRuntimeCapabilities;
  nativePath: NativePathRuntimeCapabilities;
  nativeFs: NativeFsRuntimeCapabilities;
  nativeChildProcess: NativeChildProcessRuntimeCapabilities;
  nativeOs: NativeOsRuntimeCapabilities;
  nativeTls: NativeTlsRuntimeCapabilities;
  nativeHttps: NativeHttpsRuntimeCapabilities;
  nativeHttp2: NativeHttp2RuntimeCapabilities;
  nativeErrors: NativeErrorsRuntimeCapabilities;
  nativeQuerystring: NativeQuerystringRuntimeCapabilities;
  nativeDns: NativeDnsRuntimeCapabilities;
  nativeDgram: NativeDgramRuntimeCapabilities;
  nativeTypedArray: NativeTypedArrayRuntimeCapabilities;
  nativeRegExp: NativeRegExpRuntimeCapabilities;
  nativeIntl: NativeIntlRuntimeCapabilities;
  nativeThreads: NativeThreadsRuntimeCapabilities;
  nativeTimers: NativeTimersRuntimeCapabilities;
  nativeGc: NativeGcRuntimeCapabilities;
  nativeEvents: NativeEventsRuntimeCapabilities;
  nativeBuffer: NativeBufferRuntimeCapabilities;
  nativeStream: NativeStreamRuntimeCapabilities;
  nativeNet: NativeNetRuntimeCapabilities;
  dynamic: DynamicRuntimeCapabilities;
}

export function createEmptyRuntimeCapabilityManifest(): RuntimeCapabilityManifest {
  return {
    nativeTest: {
      describe: false,
      it: false,
      expect: false,
      summary: false,
    },
    nativePerformance: {
      now: false,
      timeOrigin: false,
      mark: false,
      measure: false,
      clearMarks: false,
      clearMeasures: false,
      getEntries: false,
      getEntriesByType: false,
      getEntriesByName: false,
      observer: false,
      fullObject: false,
    },
    nativeMap: {
      constructor: false,
      size: false,
      set: false,
      get: false,
      has: false,
      delete: false,
      clear: false,
      keys: false,
      values: false,
      entries: false,
      forEach: false,
      iterator: false,
      fullObject: false,
      groupBy: false,
    },
    nativeSet: {
      constructor: false,
      size: false,
      add: false,
      has: false,
      delete: false,
      clear: false,
      keys: false,
      values: false,
      entries: false,
      forEach: false,
      iterator: false,
      fullObject: false,
    },
    nativeTime: {
      nowMs: false,
      parse: false,
      fromPartsUTC: false,
      fromPartsLocal: false,
      getPartUTC: false,
      getPartLocal: false,
      timezoneOffset: false,
      formatIso: false,
      formatUtc: false,
      formatLocal: false,
      formatDate: false,
      formatTime: false,
      formatLocale: false,
      formatLocaleDate: false,
      formatLocaleTime: false,
      nan: false,
    },
    nativeString: {
      enabled: false,
      dynamicMethods: false,
      unicode: [],
    },
    nativeJson: {
      stringify: false,
      stringifyExtended: false,
      parse: false,
      parseTyped: false,
      parseReviver: false,
      valueKind: false,
    },
    nativeArray: {
      push: false,
      pop: false,
      splice: false,
      runtime: false,
      iterators: false,
    },
    nativeGlobals: {
      used: false,
      numberFormat: false,
      numberMethods: false,
      mathAngles: false,
      mathHyperbolic: false,
      library: [],
      valueText: false,
    },
    nativeProcess: {
      used: false,
      tcp: false,
      watches: false,
      hosted: false,
    },
    nativeObjects: {
      expando: false,
      accessors: false,
      executable: false,
    },
    nativeAssert: {
      used: false,
    },
    nativeHttp: {
      used: false,
    },
    nativeUrl: {
      used: false,
      node: false,
    },
    nativeCrypto: {
      nodeApi: false,
      scrypt: false,
      defaultObject: false,
    },
    nativeTimersPromises: {
      used: false,
    },
    nativeWeb: { pieces: [] },
    nativeUtil: { pieces: [] },
    nativePath: {
      used: false,
    },
    nativeFs: {
      used: false,
      streams: false,
      defaultObject: false,
      pieces: [],
    },
    nativeChildProcess: {
      used: false,
    },
    nativeOs: {
      used: false,
    },
    nativeTls: {
      used: false,
    },
    nativeHttps: {
      used: false,
    },
    nativeHttp2: {
      used: false,
    },
    nativeErrors: {
      used: false,
    },
    nativeQuerystring: {
      used: false,
      core: false,
    },
    nativeDns: {
      used: false,
    },
    nativeDgram: {
      used: false,
    },
    nativeTypedArray: {
      used: false,
    },
    nativeIntl: { used: [] },
    nativeRegExp: {
      used: false,
      groups: false, properties: false,
    },
    nativeAsync: {
      hasAsync: false,
      microtask: false,
      moduleAwait: false,
      generators: false,
      asyncGenerators: false,
      any: false,
      withResolvers: false,
    },
    nativeThreads: {
      used: false,
    },
    nativeTimers: {
      enabled: false,
      handle: false,
      timeout: false,
      interval: false,
      selfHost: false,
      hostWaiter: false,
      immediate: false,
    },
    nativeGc: {
      selfHosted: false,
    },
    nativeEvents: {
      enabled: false,
      eventTarget: false,
    },
    nativeBuffer: {
      pieces: [],
    },
    nativeStream: {
      enabled: false,
    },
    nativeNet: {
      enabled: false,
    },
    dynamic: {
      heapCore: false,
      shapeDescriptors: false,
      propertyRead: false,
      indexRead: false,
      closureObject: false,
      objectLiteral: false,
      arrayLiteral: false,
      closure: false,
      errorObject: false,
      memberAccess: false,
      optionalChain: false,
    },
  };
}
