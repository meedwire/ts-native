// Typed port of Node's test/common/net.js (v22.22.2). Left out:
// hasMultiLocalhost, which binds a raw TCP handle through
// internalBinding('tcp_wrap') (Node internals, no public API): a test that
// needs it is out of reach.
import net from "native:net";
import { console } from "native:console";
import "native:string";

export const options = { port: 0, reusePort: true };

export function checkSupportReusePort(): Promise<void> {
  return new Promise<void>((resolve: () => void, reject: (err: Error) => void): void => {
    const server = net.createServer().listen(options);
    server.on("listening", (): void => {
      server.close(resolve);
    });
    server.on("error", (err: Error): void => {
      console.log("The `reusePort` option is not supported:", err.message);
      server.close();
      reject(err);
    });
  });
}
