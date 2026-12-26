import { console } from "native:console";
import { isIP, isIPv4, isIPv6, SocketAddress } from "native:net";

// native:net address helpers with Node's results. Checked against Node.

console.log("isIP " + isIP("127.0.0.1") + " " + isIP("::1") + " " + isIP("999.1.1.1") + " " + isIP("1.2.3") + " " + isIP("01.2.3.4") + " " + isIP("x"));
console.log("isIPv4 " + isIPv4("10.0.0.255") + " " + isIPv4("256.0.0.1") + " " + isIPv4(""));
console.log("isIPv6 " + isIPv6("::") + " " + isIPv6("fe80::1") + " " + isIPv6("2001:db8:0:0:0:0:2:1") + " " + isIPv6("::ffff:1.2.3.4") + " " + isIPv6("1:::2") + " " + isIPv6("12345::"));
const address = new SocketAddress({ address: "127.0.0.1", port: 18831 });
console.log("SocketAddress " + address.address + " " + address.port + " " + address.family);
console.log("NET_ADDRESSES_DONE");
