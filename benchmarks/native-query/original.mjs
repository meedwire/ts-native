// Runs a program written for this package on the @tanstack/query-core of npm, in Node, to know what it prints there:
//   QUERY_CORE=<folder of query-core> node --experimental-transform-types --no-warnings --import ./benchmarks/native-query/original.mjs <program.ts>
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import "../../scripts/node-compat/register-native.mjs";

const original = pathToFileURL(join(process.env.QUERY_CORE, "build/modern/index.js")).href;
// Three things of ours are said for it: it is not in a server, `now` comes with the timers, and the hour is the one of the clock given.
const source = `
import { environmentManager, timeoutManager } from ${JSON.stringify(original)};
export * from ${JSON.stringify(original)};
export const queryOptions = (options) => options; // of react-query, not of the core
environmentManager.setIsServer(() => false);
const set = timeoutManager.setTimeoutProvider.bind(timeoutManager);
timeoutManager.setTimeoutProvider = (provider) => { set(provider); if (provider.now) Date.now = () => provider.now(); };
`;
registerHooks({
  resolve: (specifier, context, next) => (specifier === "@meedwire/native-query" ? { url: "original:native-query", shortCircuit: true } : next(specifier, context)),
  load: (url, context, next) => (url === "original:native-query" ? { format: "module", source, shortCircuit: true } : next(url, context)),
});
