// native-axios where it is not axios on purpose: `data` has the form of the `T` that was asked for, nothing secret leaves for another
// origin or for a log, and what cannot be done is an error.
import { console } from "native:console";
import http from "native:http";
import { JSON } from "native:json";
import type { JsonReader } from "native:json";
import { process } from "native:process";
import "native:string";
import axios, { AxiosHeaders, isAxiosError } from "@meedwire/native-axios";
import type { AxiosResponse } from "@meedwire/native-axios";

interface User { id: number; name: string; tags?: string[] }
interface Problem { problem: string }

const ports: number[] = [];
const asked: string[] = [];
const make = (name: string): http.Server => http.createServer((request, response) => {
  const url = request.url ?? "";
  let size = 0;
  request.on("data", (chunk) => { size += chunk.length; });
  request.on("end", () => {
    asked.push(`${name} ${request.method} ${url.replace(/\d{4,}/, "PORT")} auth=${request.headers.authorization ?? "-"} cookie=${request.headers.cookie ?? "-"} mine=${request.headers["x-mine"] ?? "-"} bytes=${size}`);
    if (url.startsWith("/to/")) response.writeHead(302, { location: url.slice(4) }).end();
    else if (url === "/bad") response.writeHead(422).end('{"problem":"name"}');
    else if (url === "/bad-text") response.writeHead(500).end("broken");
    else if (url === "/enter") response.writeHead(200, { "set-cookie": "session=1; Path=/" }).end("{}");
    else if (url === "/text") response.end("words");
    else if (url === "/empty") response.writeHead(204).end();
    else if (url === "/list") response.end('[{"id":1,"name":"a"},{"id":2,"name":"b"}]');
    else if (url === "/wrong") response.end('{"id":"1","name":"a"}');
    else response.end('{"id":7,"name":"Zé","tags":["x"],"more":true}');
  });
});

const show = async (name: string, work: () => Promise<string>): Promise<void> => {
  try {
    console.log(name, "->", await work());
  } catch (error) {
    if (isAxiosError(error)) console.log(name, "-> error", error.code, error.message, error.response?.status, error.cause instanceof Error);
    else console.log(name, "-> other", error instanceof Error ? error.name : String(error));
  }
};
const at = (path: string, server = 0): string => `http://127.0.0.1:${ports[server] ?? 0}${path}`;

/** The function of an app over axios hands on the reader of its caller. */
async function load<T>(path: string, read?: JsonReader<T>): Promise<T> {
  const { data } = await axios.get(at(path), {}, read);
  return data;
}

async function forms(): Promise<void> {
  await show("object", async () => { const { data } = await axios.get<User>(at("/user")); return `${data.id + 1} ${data.name.toUpperCase()} ${data.tags?.join()}`; });
  await show("list", async () => { const { data } = await axios.get<User[]>(at("/list")); return data.map((one) => one.name).join(); });
  await show("wrong", async () => (await axios.get<User>(at("/wrong"))).data.name);
  await show("not json", async () => (await axios.get<User>(at("/text"))).data.name);
  await show("text", async () => (await axios.get<string>(at("/text"))).data.toUpperCase());
  await show("nothing", async () => (await axios.get<User>(at("/empty"))).data.name);
  await show("void", async () => String((await axios.delete<void>(at("/empty"))).status));
  await show("through a function", async () => (await load<User>("/user")).name);
  await show("wrong through a function", async () => (await load<User>("/wrong")).name);
  const api = axios.create({ baseURL: at("") });
  api.interceptors.response.use((response) => { response.data = { id: 1, name: `by interceptor ${JSON.stringify(response.data)?.length ?? 0}` }; return response; });
  await show("interceptor", async () => (await api.get<User>("/list")).data.name);
  await show("interceptor wrong", async () => String((await api.get<number[]>("/list")).data.length));
  await show("transform", async () => String((await axios.get<number>(at("/list"), { transformResponse: (data) => String(data).length })).data + 1));
  try { await axios.get<User>(at("/bad")); } catch (error) {
    if (isAxiosError<User>(error)) console.log("a problem taken for a user");
    else if (isAxiosError<Problem>(error)) console.log("problem", error.response?.data.problem, error.response?.status);
  }
  await show("error of text", async () => String((await axios.get<User>(at("/bad-text"))).status));
  await show("adapter wrong", async () =>
    (await axios.get<User>("/x", { adapter: async (config) => ({ data: [1], status: 200, statusText: "OK", headers: new AxiosHeaders(), config }) })).data.name);
}

async function secrets(): Promise<void> {
  const headers = { Authorization: "Bearer secret", Cookie: "a=1", "X-Mine": "1" };
  await show("same origin", async () => String((await axios.get(at(`/to/${at("/user")}`), { headers })).status));
  await show("other origin", async () => String((await axios.get(at(`/to/${at("/user", 1)}`), { headers })).status));
  await show("other origin, auth", async () => String((await axios.get(at(`/to/${at("/user", 1)}`), { auth: { username: "u", password: "p" } })).status));
  for (const line of asked.splice(0)) console.log(" ", line);
  await show("line break", async () => String((await axios.get(at("/user"), { headers: { "X-Mine": "1\r\nX-Other: 2" } })).status));
  await show("line break in a name", async () => String((await axios.get(at("/user"), { headers: { "X-Mine: 1\r\nX": "2" } })).status));
  try { new AxiosHeaders().set("a", "b\u0000c"); } catch (error) { console.log("nul", isAxiosError(error) ? error.code : "other"); }
  console.log("asked", asked.length);
  try {
    await axios.post(at("/bad?token=secret"), { password: "secret" }, { headers, auth: { username: "secret", password: "secret" }, params: { key: "secret" } });
  } catch (error) {
    const said = JSON.stringify(isAxiosError(error) ? error.toJSON() : null) ?? "";
    console.log("log", said.includes("secret"), said.includes("ERR_BAD_REQUEST"), said.includes("/bad"), isAxiosError(error) && String(error).includes("secret"));
  }
  asked.length = 0;
}

async function edges(): Promise<void> {
  const whole = new Uint8Array([1, 2, 3, 4, 5, 6]);
  await axios.post(at("/view"), whole.subarray(2, 4));
  console.log(asked.splice(0).join());
  await show("form as json", async () => String((await axios.post(at("/user"), new FormData(), { headers: { "Content-Type": "application/json" } })).status));
  await show("body in a get", async () => String((await axios.get(at("/user"), { data: { a: 1 } })).status));
  await show("function as a body", async () => String((await axios.post(at("/user"), () => 1)).status));
  await show("bytes as a user", async () => { const answer: AxiosResponse<ArrayBuffer> = await axios.get(at("/user"), { responseType: "arraybuffer" }); return String(answer.data.byteLength); });
  const reason = new AbortController();
  reason.abort(new Error("the page closed"));
  try { await axios.get(at("/user"), { signal: reason.signal }); } catch (error) { console.log(isAxiosError(error) ? `${error.message} because ${error.cause instanceof Error ? error.cause.message : "?"}` : "other"); }
}

/** The cookies of the program go and are kept only when the request says so. */
async function cookies(): Promise<void> {
  const withCredentials = true;
  await axios.get(at("/enter"));
  await axios.get(at("/user"), { withCredentials });
  await axios.get(at("/enter"), { withCredentials });
  await axios.get(at("/user"));
  await axios.get(at("/user"), { withCredentials });
  for (const line of asked.splice(0)) console.log("cookies", line);
}

const listen = (server: http.Server): Promise<void> => new Promise((done) => {
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    ports.push(address !== null && typeof address === "object" ? address.port : 0);
    done();
  });
});
void (async () => {
  await listen(make("one"));
  await listen(make("two"));
  await forms();
  asked.length = 0;
  await secrets();
  await edges();
  asked.length = 0;
  await cookies();
  process.exit(0);
})();
