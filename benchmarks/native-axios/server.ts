// server server <port> | server fetch|axios <port> <n>: whole requests to a server of this computer, one after the other, and the memory in five moments.
import { console } from "native:console";
import http from "native:http";
import { JSON } from "native:json";
import { process } from "native:process";
import "native:string";
import axios from "@meedwire/native-axios";

interface User { id: number; name: string; tags: string[] }

const kind = process.argv[2] ?? "", port = Number(process.argv[3] ?? "0"), count = Number(process.argv[4] ?? "0");
const url = `http://127.0.0.1:${port}/user`;

async function byFetch(): Promise<number> {
  const response = await fetch(url, { headers: { Accept: "application/json, text/plain, */*" } });
  if (!response.ok) throw new Error("status");
  return JSON.parse<User>(await response.text()).id;
}
async function byAxios(): Promise<number> { return (await axios.get<User>(url)).data.id; }

async function run(): Promise<void> {
  const one = kind === "fetch" ? byFetch : byAxios, memory: string[] = [];
  let sum = 0;
  for (let i = 1; i <= count; i++) {
    sum += await one();
    if (i % (count / 5) === 0) memory.push((process.memoryUsage().rss / 1048576).toFixed(1));
  }
  console.log(kind, sum, "rss MB", memory.join(" "));
  process.exit(0);
}

if (kind === "server") {
  let id = 0;
  const server = http.createServer((request, response) => {
    request.on("data", () => {});
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: ++id, name: "someone", tags: ["a", "b", "c"] }));
    });
  });
  server.listen(port, "127.0.0.1", () => { console.log("ready"); });
} else void run();
