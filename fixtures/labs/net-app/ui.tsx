// An app with a window that talks to the server of scripts/windows/net-app-prove.ts, and then prints 3 MB as an app does to a printer.
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Socket } from "native:net";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { Date } from "native:date";
import "./app.css";

const said = signal("starting");
let log = "", lag = 0;
function tell(what: string): void { console.log(what); said.set(what); log += what + ";"; }
// As the app that prints does it: all in one end(), and destroy() when it went.
function print(): void {
  const socket = new Socket();
  socket.on("error", (error: Error): void => { tell("print error " + error.message); });
  socket.on("close", (): void => { tell("print close"); });
  socket.connect(47012, "127.0.0.1", (): void => {
    socket.end(new Uint8Array(3000000).fill(7), (): void => { tell("print sent " + socket.bytesWritten); socket.destroy(); });
  });
}
// The console of an app goes nowhere on Android: the server gets what happened.
function report(): void {
  const socket = new Socket();
  socket.on("error", (error: Error): void => { tell("report " + error.message); });
  socket.connect(47013, "127.0.0.1", (): void => { socket.end(log); });
}
function start(): void {
  const socket = new Socket();
  const ping = (): void => { socket.write(Date.now() + " " + lag); };
  let left = 20;
  socket.on("connect", (): void => { tell("connect"); ping(); });
  // "<the time the app sent> <the last delay> <how long the server kept it>", or a call after a long silence.
  socket.on("data", (data: string | Uint8Array): void => {
    const now = Date.now(), parts = String(data).split(" ");
    if (parts.length !== 3) { socket.write("awake"); tell("woken"); return; }
    lag = now - Number(parts[0]) - Number(parts[2]);
    tell("data " + lag);
    left -= 1;
    if (left > 0) setTimeout(ping, 100);
    else { tell("quiet"); print(); }
  });
  socket.on("end", (): void => { tell("end"); });
  socket.on("error", (error: Error): void => { tell("error " + error.message); });
  socket.on("close", (): void => { tell("close"); report(); });
  tell("connecting");
  socket.connect(47011, "127.0.0.1");
}
setTimeout(start, 1500);
export default function App(): UINode {
  return <div className="page"><button id="go" className="said" onClick={start}>{said}</button></div>;
}
