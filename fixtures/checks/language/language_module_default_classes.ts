// The classes of a module's default object are the classes themselves:
// `net.Socket`, `url.URL`, `http.Agent` construct, `instanceof` and `===`
// work through the object, and `typeof` of a class is "function" (a class
// object is not a plain object). Compared with Node.
import { console } from "native:console";
import url from "native:url";
import net from "native:net";
import http from "native:http";
import { Socket } from "native:net";

const socket = new net.Socket();
const parsed = new url.URL("http://x.y/p?q=2");
console.log(String(socket instanceof net.Socket) + " " + String(socket instanceof Socket) + " " + String(net.Socket === Socket) + " " + String(net.Stream === net.Socket));
console.log(String(parsed instanceof url.URL) + " " + parsed.pathname + " " + String(new url.URLSearchParams("a=1&b=2").get("b")));
class Local { value = 1; }
console.log(typeof Local + " " + typeof new Local() + " " + typeof net.Socket + " " + typeof net.Server + " " + typeof http.Agent + " " + typeof url.URL + " " + typeof net.createServer);
socket.destroy();
