// The program's own client with nothing else in the program: no server of its own, only what it asked for, so the connections alone keep the
// loop going. The servers are of another process (own_alone_servers.ts), whose addresses come in OWN_ALONE. web-own.test.ts runs it.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import { setTimeout } from "native:timers";

const [plain, secure, sockets] = String(process.env["OWN_ALONE"]).split(" ");
const wait = (time: number): Promise<void> => new Promise((done): void => { setTimeout(done, time); });

async function tell(label: string, url: string, init?: RequestInit): Promise<void> {
  const answer = await fetch(url, init);
  console.log(label + ": " + answer.status + " " + (await answer.text()));
}

function talk(url: string): Promise<void> {
  return new Promise((done): void => {
    const socket = new WebSocket(url);
    socket.onopen = (): void => { socket.send("alone"); };
    socket.onmessage = (event): void => {
      console.log("socket: " + String(event.data));
      socket.close(1000);
    };
    socket.onerror = (): void => { console.log("socket: error"); };
    socket.onclose = (event): void => {
      console.log("socket closed: " + event.code);
      done();
    };
  });
}

async function main(): Promise<void> {
  await tell("first", plain + "/");
  await tell("again", plain + "/");
  // The server ends it meanwhile. What cannot be sent twice goes in a new one.
  await wait(600);
  await tell("after a rest", plain + "/", { method: "POST", body: "one" });
  await tell("https", secure + "/");
  await talk(sockets!);
  // Nobody reads its body, and the program ends.
  const big = await fetch(plain + "/big");
  console.log("big: " + big.status);
}

main().catch((error: unknown): void => { console.log("failed " + String(error)); });
