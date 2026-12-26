import { console } from "native:console";
import net from "native:net";

// listen() with a null/undefined port picks a random one; an options object without a usable port or path is ERR_INVALID_ARG_VALUE.
function listenWith(options: unknown): string {
  try {
    // @ts-expect-error: options of a wrong shape, on purpose
    const server = net.createServer().listen(options, () => {});
    server.close();
    return "listened";
  } catch (error) {
    if (error instanceof Error) return error.name + " " + (error as Error & { code?: string }).code;
    return "other";
  }
}
const cases: [string, unknown][] = [
  ["false", false], ["true", true], ["port false", { port: false }], ["port true", { port: true }], ["fd -1", { fd: -1 }],
  ["path -1", { path: -1 }], ["empty", {}], ["host", { host: "localhost" }], ["host:port", { host: "localhost:3000" }],
  ["host object", { host: { port: 3000 } }], ["exclusive", { exclusive: true }], ["port null", { port: null }],
  ["port undefined", { port: undefined }], ["port 0", { port: 0 }],
];
for (const [label, options] of cases) {
  console.log(label + " " + listenWith(options));
}
console.log("NET_LISTEN_OPTIONS_DONE");
