import { afterEach, expect, test } from "bun:test";
import { connect, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { LiveWire } from "./server.ts";

let wire: LiveWire | undefined;
const sockets: Socket[] = [], heard: string[] = [];
afterEach(() => { for (const socket of sockets.splice(0)) socket.destroy(); wire?.close(); wire = undefined; heard.length = 0; });

async function listening(): Promise<{ wire: LiveWire; port: number; says: string; hears: string }> {
  const made = new LiveWire((line) => { heard.push(line); });
  wire = made;
  await made.listen();
  const [port = "", says = "", hears = ""] = made.channel.split(":");
  return { wire: made, port: Number(port), says, hears };
}
// What came until nothing more comes, and whether the other side left.
function talk(port: number, first: string, host = "127.0.0.1", wait = 150): Promise<{ text: string; left: boolean }> {
  return new Promise((done, failed) => {
    const socket = connect(port, host, () => socket.write(first));
    let text = "", left = false;
    sockets.push(socket);
    socket.on("data", (bytes) => { text += bytes.toString("latin1"); });
    socket.on("close", () => { left = true; });
    socket.on("error", failed);
    setTimeout(() => done({ text, left }), wait);
  });
}

test("who does not have the key is let go with no answer", async () => {
  const { wire, port, says, hears } = await listening();
  wire.patch(1, Buffer.from("code"));
  for (const wrong of ["\n", "0 0\n", `${"0".repeat(32)} 0\n`, `${says.slice(1)} 0\n`, `${hears} 0\n`, "GET / HTTP/1.1\r\n\r\n"]) expect(await talk(port, wrong)).toEqual({ text: "", left: true });
  expect(wire.connected).toBe(false);
  expect(heard).toEqual([]);
});

test("the keys are of one session", async () => {
  const one = await listening(), other = new LiveWire(() => {});
  await other.listen();
  expect(other.channel.split(":").slice(1)).not.toEqual([one.says, one.hears]);
  expect(one.says).toMatch(/^[0-9a-f]{32}$/);
  expect(one.says).not.toBe(one.hears);
  other.close();
});

test("only this computer gets to it", async () => {
  const { port, says } = await listening();
  const outside = Object.values(networkInterfaces()).flat().find((one) => one !== undefined && !one.internal && one.family === "IPv4");
  // Windows tries three times before it says no, which takes 2 seconds.
  if (outside !== undefined) await expect(talk(port, `${says} 0\n`, outside.address, 4000)).rejects.toThrow();
});

test("an app that comes back takes the changes that it does not have, and what is on the screen now", async () => {
  const { wire, port, says, hears } = await listening();
  wire.patch(1, Buffer.from("first"));
  wire.patch(2, Buffer.from("second"));
  wire.tell("a mistake", true);
  expect(await talk(port, `${says} 1\n`)).toEqual({ text: `${hears}\npatch 2 6\nsecondsay error 9\na mistake`, left: false });
  wire.tell("", false);
  expect(await talk(port, `${says} 2\n`)).toEqual({ text: `${hears}\n`, left: false });
});

test("the next program begins with no change of the last one, where the person was", async () => {
  const { wire, port, says, hears } = await listening();
  wire.patch(1, Buffer.from("old"));
  const open = talk(port, `${says} 1\n`);
  await Bun.sleep(60);
  wire.renew("/\u0001/second");
  expect(await open).toEqual({ text: `${hears}\nleave - 0\n`, left: true });
  expect(await talk(port, `${says} 0\n`)).toEqual({ text: `${hears}\ngo - 9\n/\u0001/second`, left: false });
  expect(await talk(port, `${says} 0\n`)).toEqual({ text: `${hears}\n`, left: false });
});
