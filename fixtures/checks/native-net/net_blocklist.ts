// net.BlockList as in Node: addresses (once each), ranges and subnets of IPv4/IPv6, with an IPv4
// address and its ::ffff: form matching each other; check() of a text that is not an address of the
// family is false; bad arguments throw Node's errors. The `blockList` option of connect() fails with
// ERR_IP_BLOCKED (single address: after 'connectionAttempt'; several: 'connectionAttemptFailed' each, an
// AggregateError), and of createServer() closes a matching peer without 'connection' and without 'drop'.
// Compared with Node.
import net from "native:net";
import { console } from "native:console";
import type { LookupFunction, Server, Socket } from "native:net";
import type { Buffer } from "native:buffer";
import { setTimeout } from "native:timers";
import "native:string";

function attempt(run: () => unknown): string {
  try {
    run();
    return "ok";
  } catch (error) {
    return error instanceof Error && "code" in error ? String(error.code) + ": " + error.message : "other";
  }
}
function portOf(server: Server): number {
  const address = server.address();
  return typeof address === "object" && address !== null ? address.port : 0;
}
function code(error: Error): string {
  return "code" in error ? String(error.code) : "?";
}

const rules = new net.BlockList();
rules.addAddress("::FFFF:5.6.7.8", "ipv6");
rules.addRange("10.0.0.5", "10.0.0.9");
rules.addRange("FE80::1", "fe80::ff", "IPv6");
rules.addSubnet("192.168.0.0", 16);
rules.addSubnet("2001:db8::", 32, "ipv6");
rules.addSubnet("172.16.3.9", 12);
console.log(rules.rules.join(" | "));
const twice = new net.BlockList();
twice.addAddress("1.2.3.4");
twice.addAddress("1.2.3.4");
twice.addSubnet("10.0.0.0", 8);
twice.addSubnet("10.0.0.0", 8);
console.log(twice.rules.join(" | "));

const list = new net.BlockList();
list.addAddress("1.2.3.4");
list.addAddress("::1", "ipv6");
list.addAddress("::ffff:5.6.7.8", "ipv6");
list.addRange("10.0.0.5", "10.0.0.9");
list.addRange("fe80::1", "fe80::ff", "ipv6");
list.addSubnet("192.168.0.0", 16);
list.addSubnet("2001:db8::", 32, "ipv6");
list.addSubnet("172.16.3.9", 12);
const probes: [string, "ipv4" | "ipv6" | "IPv4" | "IPv6"][] = [
  ["1.2.3.4", "ipv4"], ["1.2.3.5", "ipv4"], ["::1", "ipv6"], ["::1", "ipv4"], ["10.0.0.7", "ipv4"], ["10.0.0.10", "ipv4"],
  ["10.0.0.5", "ipv4"], ["10.0.0.9", "ipv4"], ["fe80::80", "ipv6"], ["192.168.5.5", "ipv4"], ["192.169.0.1", "ipv4"],
  ["2001:db8:1::1", "ipv6"], ["2001:db9::", "ipv6"], ["172.16.0.1", "ipv4"], ["172.31.255.255", "ipv4"], ["172.32.0.0", "ipv4"],
  ["::ffff:1.2.3.4", "ipv6"], ["::ffff:5.6.7.8", "ipv6"], ["5.6.7.8", "ipv4"], ["::ffff:192.168.1.1", "ipv6"],
  ["::ffff:10.0.0.7", "ipv6"], ["nope", "ipv4"], ["1.2.3.4", "IPv4"], ["::1", "IPv6"], ["01.1.1.1", "ipv4"], ["1.1.1.1.1", "ipv4"],
];
console.log(probes.map(([address, family]: [string, "ipv4" | "ipv6" | "IPv4" | "IPv6"]): string => (list.check(address, family) ? "1" : "0")).join(""));
console.log("default family " + list.check("1.2.3.4") + " " + list.check("::1"));
const wide = new net.BlockList();
wide.addRange("::", "ffff::", "ipv6");
console.log("wide v6 range " + wide.check("1.1.1.1") + " " + wide.check("::ffff:1.1.1.1", "ipv6") + " " + wide.check("8000::", "ipv6") + " " + wide.check("ffff::1", "ipv6"));
const all4 = new net.BlockList();
all4.addSubnet("0.0.0.0", 0);
console.log("all v4 " + all4.check("9.9.9.9") + " " + all4.check("::ffff:9.9.9.9", "ipv6") + " " + all4.check("::1", "ipv6"));
const all6 = new net.BlockList();
all6.addSubnet("::", 0, "ipv6");
console.log("all v6 " + all6.check("::1", "ipv6") + " " + all6.check("1.1.1.1"));
const mapped = new net.BlockList();
mapped.addSubnet("::ffff:1.2.0.0", 112, "ipv6");
console.log("mapped subnet " + mapped.rules.join("|") + " " + mapped.check("1.2.9.9") + " " + mapped.check("1.3.0.0"));
const single = new net.BlockList();
single.addRange("1.1.1.5", "1.1.1.5");
console.log("one-address range " + single.check("1.1.1.5") + " " + single.check("1.1.1.6"));

const bad = new net.BlockList();
console.log(attempt((): void => bad.addRange("10.0.0.9", "10.0.0.5")));
console.log(attempt((): void => bad.addSubnet("1.2.3.0", 33)));
console.log(attempt((): void => bad.addSubnet("1.2.3.0", 1.5)));
console.log(attempt((): void => bad.addSubnet("1.2.3.0", NaN)));
console.log(attempt((): void => bad.addSubnet("1.2.3.0", -1)));
console.log(attempt((): void => bad.addSubnet("::", 129, "ipv6")));
console.log(attempt((): void => bad.addAddress("nope")));
console.log(attempt((): void => bad.addAddress("1.2.3.4", "ipv6")));
console.log(attempt((): void => bad.addAddress("::1", "ipv4")));
console.log(attempt((): void => bad.addAddress("01.1.1.1")));
// @ts-expect-error: an unknown family on purpose
console.log(attempt((): void => bad.addAddress("1.1.1.1", "ipv9")));
// @ts-expect-error: a number on purpose
console.log(attempt((): void => bad.addAddress(5)));
// @ts-expect-error: a string prefix on purpose
console.log(attempt((): void => bad.addSubnet("1.2.3.0", "8")));
// @ts-expect-error: a number on purpose
console.log(attempt((): void => bad.addRange(1, "10.0.0.1")));
// @ts-expect-error: a number on purpose
console.log(attempt((): void => bad.check(7)));
// @ts-expect-error: a number family on purpose
console.log(attempt((): void => bad.check("1.1.1.1", 5)));
console.log("rules after errors " + bad.rules.length);
console.log(attempt((): void => { net.connect({ port: 1, host: "127.0.0.1", blockList: new net.BlockList() }).on("error", (): void => {}).destroy(); }));
// @ts-expect-error: not a BlockList on purpose
console.log(attempt((): void => { net.connect({ port: 1, blockList: {} }); }));
// @ts-expect-error: not a BlockList on purpose
console.log(attempt((): void => { net.createServer({ blockList: 5 }); }));

const blocked = new net.BlockList();
blocked.addAddress("127.0.0.1");
blocked.addAddress("127.0.0.2");

function singleAddress(next: () => void): void {
  const socket = net.connect({ port: 9, host: "127.0.0.1", blockList: blocked });
  socket.on("connectionAttempt", (address: string): void => { console.log("single attempt " + address); });
  socket.on("connectionAttemptFailed", (): void => { console.log("single attemptFailed (unexpected)"); });
  socket.on("connect", (): void => { console.log("single connect (unexpected)"); });
  socket.on("error", (error: Error): void => { console.log("single error " + code(error) + " " + error.message); });
  socket.on("close", (hadError: boolean): void => {
    console.log("single close " + hadError + " " + socket.destroyed);
    next();
  });
}

// Answers a tick late: Node runs a synchronous lookup (and its blocked attempts) inside connect(), before any listener exists.
const both: LookupFunction = (_host, _options, callback): void => {
  setTimeout((): void => { callback(null, [{ address: "127.0.0.1", family: 4 }, { address: "127.0.0.2", family: 4 }]); }, 1);
};

function manyAddresses(next: () => void): void {
  const socket = net.connect({
    port: 9,
    host: "localhost",
    blockList: blocked,
    lookup: both,
    autoSelectFamily: true,
  });
  socket.on("connectionAttempt", (address: string): void => { console.log("many attempt " + address + " (unexpected)"); });
  socket.on("connectionAttemptFailed", (address: string, _port: number, _family: number, error: Error): void => {
    console.log("many attemptFailed " + address + " " + code(error));
  });
  socket.on("error", (error: Error): void => { console.log("many error " + error.name + " " + code(error)); });
  socket.on("close", (): void => { next(); });
}

function notBlocked(next: () => void): void {
  const other = new net.BlockList();
  other.addAddress("10.0.0.1");
  const server = net.createServer((socket: Socket): void => { socket.end("hello"); });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect({ port: portOf(server), host: "127.0.0.1", blockList: other });
    client.on("data", (chunk: Buffer): void => { console.log("not blocked got " + chunk.toString()); });
    client.on("close", (): void => {
      server.close();
      next();
    });
  });
}

function serverBlocks(next: () => void): void {
  const only = new net.BlockList();
  only.addAddress("127.0.0.1");
  let dropped = false;
  const server = net.createServer({ blockList: only }, (): void => { console.log("server connection (unexpected)"); });
  server.on("drop", (): void => { dropped = true; });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect({ port: portOf(server), host: "127.0.0.1", localAddress: "127.0.0.1" });
    client.on("end", (): void => { console.log("blocked client end"); });
    client.on("close", (): void => {
      console.log("blocked client close, drop fired " + dropped);
      server.close((): void => { serverAllows(next); });
    });
  });
}

function serverAllows(next: () => void): void {
  const other = new net.BlockList();
  other.addSubnet("10.0.0.0", 8);
  const server = net.createServer({ blockList: other }, (socket: Socket): void => {
    console.log("allowed connection from " + socket.remoteAddress);
    socket.end();
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect({ port: portOf(server), host: "127.0.0.1" });
    client.on("close", (): void => {
      server.close();
      next();
    });
  });
}

singleAddress((): void => {
  manyAddresses((): void => {
    notBlocked((): void => {
      serverBlocks((): void => {
        console.log("NET_BLOCKLIST_DONE");
      });
    });
  });
});
