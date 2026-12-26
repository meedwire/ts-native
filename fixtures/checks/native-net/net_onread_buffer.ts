// net.connect({ onread }): reads land in the user's buffer and go to the
// callback instead of 'data'; returning false pauses reading until resume(); a
// generator supplies the buffer of each read. Compared with Node.
import net from "native:net";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

const server = net.createServer((s: Socket) => { s.end("abcdefghij"); });

function decode(buffer: Uint8Array, count: number): string {
  let text = "";
  let index = 0;
  while (index < count) {
    text += String.fromCharCode(buffer[index]!);
    index += 1;
  }
  return text;
}

server.listen(0, () => {
  const port = (server.address() as AddressInfo).port;
  const seen: string[] = [];
  let calls = 0;
  const staticBuffer = new Uint8Array(4);
  const first = net.connect({
    port,
    onread: {
      buffer: staticBuffer,
      callback: (nread: number, buffer: Uint8Array): boolean => {
        calls += 1;
        seen.push(nread + ":" + decode(buffer, nread) + ":" + (buffer === staticBuffer));
        if (calls === 2) {
          setTimeout(() => { seen.push("resume"); first.resume(); }, 50);
          return false;
        }
        return true;
      },
    },
  });
  first.on("data", () => { seen.push("data event"); });
  first.on("end", () => {
    console.log("static: " + seen.join(" "));
    const sizes: number[] = [];
    let made = 0;
    const second = net.connect({
      port,
      onread: {
        buffer: (): Uint8Array => { made += 1; return new Uint8Array(3); },
        callback: (nread: number): void => { sizes.push(nread); },
      },
    });
    second.on("end", () => {
      console.log("generator: reads " + sizes.join(",") + " buffers made " + made);
      server.close();
    });
  });
});
