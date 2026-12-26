// net.isIP / isIPv4 / isIPv6 as Node: the input is converted to a string first
// (an object's toString, a number); IPv6 takes a zone (`%eth0`), rejects a
// single colon at either end and an IPv4 tail with leading zeros. Compared with Node.
import net from "native:net";
import { console } from "native:console";
import "native:string";

const samples: string[] = [
  "::1", "fe80::7:8%eth0", "fe80::7:8%1", "fe80::1%", "1111::5555:", ":1111::5555", "::",
  "::ffff:127.0.0.1", "fe80:0000:0000:0000:0204:61ff:254.157.241.086", "1.2.3.4", "01.2.3.4", "1:2:3:4:5:6:7:8:9",
];
for (const sample of samples) console.log(sample + " " + net.isIP(sample) + " " + net.isIPv4(sample) + " " + net.isIPv6(sample));
const fromObject = { toString: (): string => "::2001:db8:0:1" };
// @ts-expect-error: an object with toString on purpose (Node converts it)
console.log("object " + net.isIP(fromObject));
// @ts-expect-error: a number on purpose
console.log("number " + net.isIPv4(127));
