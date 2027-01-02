/**
 * Canonical registry for native feature modules.
 *
 * Order is deterministic and part of compile pipeline behavior.
 */
import { nativeAsyncFeature } from "./async/index.ts";
import { nativeTestFeature } from "./test/index.ts";
import { nativePerformanceFeature } from "./performance/index.ts";
import { nativeMapFeature } from "./map/index.ts";
import { nativeSetFeature } from "./set/index.ts";
import { nativeTimeFeature } from "./time/index.ts";
import { nativeStringFeature } from "./string/index.ts";
import { nativeJsonFeature } from "./json/index.ts";
import { nativeTsFeature } from "./ts/index.ts";
import { nativeConsoleFeature } from "./console/index.ts";
import { nativeObjectsFeature } from "./objects/index.ts";
import { nativeArrayFeature } from "./array/index.ts";
import { nativeFfiFeature } from "./ffi/index.ts";
import { nativeEventsFeature } from "./events/index.ts";
import { nativeBufferFeature } from "./buffer/index.ts";
import { nativeMemFeature } from "./mem/index.ts";
import { nativeU32Feature } from "./u32/index.ts";
import { nativeCryptoFeature } from "./crypto/index.ts";
import { nativeGcFeature } from "./gc/index.ts";
import { nativeStreamFeature } from "./stream/index.ts";
import { nativeJniFeature } from "./jni/index.ts";
import { nativeNetFeature } from "./net/index.ts";
import { nativeRouterFeature } from "./router/index.ts";
import { nativeThreadsFeature } from "./threads/index.ts";
import { nativeTimersFeature } from "./timers/index.ts";
import { nativeLinkFeature } from "./link/index.ts";
import { nativeObjectFeature } from "./native-object/index.ts";
import { exportsFeature } from "./exports/index.ts";
import { androidFeature } from "./android/index.ts";
import { appleFeature } from "./apple/index.ts";
import { cFeature } from "./c/index.ts";
import { nativeReactFeature } from "./react/index.ts";
import { nativeGlobalsFeature } from "./globals/index.ts";
import { nativeProcessFeature } from "./process/index.ts";
import { nativeAssertFeature } from "./assert/index.ts";
import { nativeHttpFeature } from "./http/index.ts";
import { nativeUrlFeature } from "./url/index.ts";
import { nativeUtilFeature } from "./util/index.ts";
import { nativeWebFeature } from "./web/index.ts";
import { nativeTimersPromisesFeature } from "./timers-promises/index.ts";
import { nativePathFeature } from "./path/index.ts";
import { nativeFsFeature } from "./fs/index.ts";
import { nativeChildProcessFeature } from "./child_process/index.ts";
import { nativeOsFeature } from "./os/index.ts";
import { nativeTlsFeature } from "./tls/index.ts";
import { nativeHttpsFeature } from "./https/index.ts";
import { nativeHttp2Feature } from "./http2/index.ts";
import { nativeErrorsFeature } from "./errors/index.ts";
import { nativeQuerystringFeature } from "./querystring/index.ts";
import { nativeDnsFeature } from "./dns/index.ts";
import { nativeDgramFeature } from "./dgram/index.ts";
import { nativeTypedArrayFeature } from "./typedarray/index.ts";
import { nativeRegExpFeature } from "./regexp/index.ts";
import { nativeDateFeature } from "./date/index.ts";
import { nativeIntlFeature } from "./intl/index.ts";
import { nativeBuiltinMethodsFeature } from "./builtin-methods/index.ts";

export {
  nativeAsyncFeature,
  nativeTestFeature,
  nativePerformanceFeature,
  nativeMapFeature,
  nativeSetFeature,
  nativeTimeFeature,
  nativeStringFeature,
  nativeJsonFeature,
  nativeTsFeature,
  nativeConsoleFeature,
  nativeObjectsFeature,
  nativeArrayFeature,
  nativeFfiFeature,
  nativeEventsFeature,
  nativeBufferFeature,
  nativeMemFeature,
  nativeU32Feature,
  nativeCryptoFeature,
  nativeGcFeature,
  nativeStreamFeature,
  nativeJniFeature,
  nativeNetFeature,
  nativeRouterFeature,
  nativeThreadsFeature,
  nativeTimersFeature,
  nativeTimersPromisesFeature,
  nativeLinkFeature,
  nativeObjectFeature,
  androidFeature,
  exportsFeature,
  appleFeature,
  cFeature,
  nativeReactFeature,
  nativeGlobalsFeature,
  nativeProcessFeature,
  nativeAssertFeature,
  nativeHttpFeature,
  nativeUrlFeature,
  nativeUtilFeature,
  nativeWebFeature,
  nativePathFeature,
  nativeFsFeature,
  nativeChildProcessFeature,
  nativeOsFeature,
  nativeTlsFeature,
  nativeHttpsFeature,
  nativeHttp2Feature,
  nativeErrorsFeature,
  nativeQuerystringFeature,
  nativeDnsFeature,
  nativeDgramFeature,
  nativeTypedArrayFeature,
  nativeRegExpFeature,
  nativeDateFeature,
  nativeIntlFeature,
  nativeBuiltinMethodsFeature,
};

/** What the hosts of a library look up by name in the runtime of any feature. */
export const namesCalledByHost = (): ReadonlySet<string> => new Set(featureRegistry.flatMap((feature) => "calledByHost" in feature ? feature.calledByHost ?? [] : []));

// Shared allocator constants must initialize before any feature allocates globals.
export const featureRegistry = [
  nativeGcFeature,
  nativeTestFeature,
  nativePerformanceFeature,
  nativeMapFeature,
  nativeSetFeature,
  nativeTimeFeature,
  nativeStringFeature,
  nativeJsonFeature,
  nativeTsFeature,
  nativeConsoleFeature,
  nativeObjectsFeature,
  nativeArrayFeature,
  nativeEventsFeature,
  // Before buffer: Buffer's class extends Uint8Array, whose class must exist first.
  nativeTypedArrayFeature,
  nativeRegExpFeature,
  nativeBufferFeature,
  nativeMemFeature,
  nativeU32Feature,
  nativeCryptoFeature,
  nativeStreamFeature,
  nativeFfiFeature,
  nativeJniFeature,
  nativeNetFeature,
  nativeRouterFeature,
  nativeThreadsFeature,
  nativeTimersFeature,
  nativeTimersPromisesFeature,
  nativeLinkFeature,
  nativeObjectFeature,
  androidFeature,
  exportsFeature,
  appleFeature,
  cFeature,
  nativeReactFeature,
  nativeGlobalsFeature,
  nativeAssertFeature,
  nativeHttpFeature,
  nativeUrlFeature,
  nativeUtilFeature,
  nativeWebFeature,
  nativePathFeature,
  nativeFsFeature,
  nativeChildProcessFeature,
  nativeOsFeature,
  nativeTlsFeature,
  nativeHttpsFeature,
  nativeHttp2Feature,
  nativeErrorsFeature,
  nativeQuerystringFeature,
  nativeDnsFeature,
  nativeDgramFeature,
  nativeAsyncFeature,   // async transform runs after other intrinsic passes
  nativeProcessFeature, // after async and timers: replaces their end of main with the event loop
  nativeIntlFeature,
  nativeDateFeature,    // after every feature whose runtime answers with a Date (fs, tls, crypto)
  nativeBuiltinMethodsFeature, // what the pass of each type left as a call of a property
] as const;
