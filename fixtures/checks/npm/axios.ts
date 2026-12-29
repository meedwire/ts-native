// native-axios against a server of this program: what goes over the network, the answers, the errors and the order of the interceptors.
// The expected output is the one of axios 1.20.0 with its fetch adapter, in Node: `node scripts/dev/run-in-node.mjs fixtures/checks/npm/axios.ts native-axios=<folder of axios>`.
// `postForm`, `putForm` and `timeout message` alone follow its http adapter: its fetch adapter sends, in Node, the text `[object FormData]` for a form it
// made itself, and does not look at `timeoutErrorMessage`.
import { console } from "native:console";
import { Date } from "native:date";
import http from "native:http";
import { JSON } from "native:json";
import { process } from "native:process";
import "native:string";
import { setTimeout } from "native:timers";
import axios, { AxiosError, AxiosHeaders, CanceledError, HttpStatusCode, isAxiosError, isCancel, mergeConfig, toFormData } from "@meedwire/native-axios";
import type { AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from "@meedwire/native-axios";

interface Echo { method: string; url: string; type: string; accept: string; auth: string; mine: string; body: string }

const heard: string[] = [];
const server = http.createServer((request, response) => {
  const url = request.url ?? "";
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    heard.push(`${request.method} ${url}`);
    if (url.startsWith("/status/")) {
      response.writeHead(Number(url.slice(8, 11)), { "content-type": "application/json", "x-Reason": "because" });
      response.end('{"problem":"no"}');
    } else if (url === "/text") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("just text");
    } else if (url === "/empty") {
      response.writeHead(204);
      response.end();
    } else if (url === "/cookies") {
      response.writeHead(200, { "set-cookie": ["a=1", "b=2"], "x-one": "1" });
      response.end("[1,2,3]");
    } else if (url === "/form") {
      response.writeHead(200, { "content-type": "application/x-www-form-urlencoded" });
      response.end("a=1&b=x+y");
    } else if (url === "/bytes") {
      response.writeHead(200, { "content-type": "application/octet-stream" });
      response.end(new Uint8Array([1, 2, 250]));
    } else if (url.startsWith("/to/")) {
      response.writeHead(302, { location: url.slice(3) });
      response.end("moved");
    } else if (url === "/slow") {
      setTimeout(() => { response.end("late"); }, 1500);
    } else {
      const type = (request.headers["content-type"] ?? "-").replace(/boundary=.*/, "boundary=B"), mine = `${request.headers["x-a"] ?? "-"}/${request.headers["x-b"] ?? "-"}/${request.headers["x-c"] ?? "-"}`;
      const shown = body.replace(/\r\n/g, "|").replace(/--[-\w]+\|/g, "--B|").replace(/--[-\w]+--\|?/g, "--B--");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ method: request.method ?? "", url, type, accept: request.headers.accept ?? "-", auth: request.headers.authorization ?? "-", mine, body: shown }));
    }
  });
});

const line = ({ data }: AxiosResponse<Echo>): string => `${data.method} ${data.url} type=${data.type} accept=${data.accept} auth=${data.auth} mine=${data.mine} body=${data.body}`;
const show = async (name: string, work: () => Promise<string>): Promise<void> => {
  try {
    console.log(name, "->", await work());
  } catch (error) {
    if (isAxiosError(error)) console.log(name, "-> error", error.name, error.code, error.message, error.status, error.response?.status, error.config?.method, isCancel(error), error.request !== undefined);
    else console.log(name, "-> other", error instanceof Error ? `${error.name} ${error.message}` : String(error));
  }
};
const at = (path: string): string => `http://127.0.0.1:${port}${path}`;
let port = 0;

async function bodies(): Promise<void> {
  await show("get", async () => line(await axios.get<Echo>(at("/a?z=1"), { params: { b: "x y", c: [1, 2] } })));
  await show("call url", async () => line(await axios<Echo>(at("/call"))));
  await show("call config", async () => line(await axios<Echo>({ url: at("/call"), method: "PUT", data: { a: 1 } })));
  await show("call both", async () => line(await axios<Echo>(at("/call"), { method: "patch", data: "raw" })));
  await show("request", async () => line(await axios.request<Echo>({ url: at("/request"), method: "options" })));
  await show("delete", async () => line(await axios.delete<Echo>(at("/d"), { data: { id: 3 } })));
  await show("head", async () => { const { status, data } = await axios.head(at("/h")); return `${status} ${JSON.stringify(data)}`; });
  await show("post object", async () => line(await axios.post<Echo>(at("/p"), { name: "Zé", list: [1, null], when: new Date(0), none: undefined })));
  await show("post list", async () => line(await axios.post<Echo>(at("/p"), [1, "a"])));
  await show("post nothing", async () => line(await axios.post<Echo>(at("/p"))));
  await show("post null", async () => line(await axios.post<Echo>(at("/p"), null)));
  await show("post text", async () => line(await axios.post<Echo>(at("/p"), "a=1")));
  await show("post text as json", async () => line(await axios.post<Echo>(at("/p"), "word", { headers: { "content-type": "application/json" } })));
  await show("post json text", async () => line(await axios.post<Echo>(at("/p"), ' {"a":1} ', { headers: { "Content-Type": "application/json" } })));
  await show("post params", async () => line(await axios.post<Echo>(at("/p"), new URLSearchParams("a=1&b=x y"))));
  await show("post urlencoded", async () => line(await axios.post<Echo>(at("/p"), { a: 1, b: { c: [true] }, d: ["x", "y"] }, { headers: { "Content-Type": "application/x-www-form-urlencoded" } })));
  await show("post bytes", async () => line(await axios.post<Echo>(at("/p"), new Uint8Array([65, 66]), { headers: { "Content-Type": "application/octet-stream" } })));
  await show("post blob", async () => line(await axios.post<Echo>(at("/p"), new Blob(["blob"], { type: "text/x" }))));
  await show("put", async () => line(await axios.put<Echo>(at("/p"), { a: 1 }, { headers: { "X-A": "put" } })));
  await show("patch", async () => line(await axios.patch<Echo>(at("/p"), { a: 1 })));
  await show("postForm", async () => line(await axios.postForm<Echo>(at("/f"), { a: 1, "l[]": ["x", "y"], o: { p: "q" }, "j{}": { k: 1 } })));
  await show("putForm", async () => line(await axios.putForm<Echo>(at("/f"), { a: "é" })));
  await show("empty", async () => { const { status, data } = await axios.get(at("/empty")); return `${status} ${JSON.stringify(data)}`; });
}

async function addresses(): Promise<void> {
  const uri = (config: AxiosRequestConfig): void => {
    try { console.log("uri", axios.getUri(config)); } catch (error) { console.log("uri error", isAxiosError(error) ? error.code : "other"); }
  };
  uri({ url: "/a", baseURL: "http://h/v1/" });
  uri({ url: "a", baseURL: "http://h/v1//" });
  uri({ url: "", baseURL: "http://h/v1/" });
  uri({ url: "https://other/a", baseURL: "http://h" });
  uri({ url: "//other/a", baseURL: "http://h" });
  uri({ url: "https://other/a", baseURL: "http://h", allowAbsoluteUrls: false });
  uri({ url: "https:/other/a" });
  uri({ url: "/a?x=1#part", params: { q: "ação&=+/?:$,@!'()~*" } });
  uri({ url: "/a#part", params: {} });
  uri({ url: "/a", params: { d: new Date(0), n: null, u: undefined, f: false, z: 0, e: "", l: [], x: { y: { z: [1, { w: 2 }] } } } });
  uri({ url: "/a", params: { l: [1, null, 2] }, paramsSerializer: { indexes: true } });
  uri({ url: "/a", params: { l: [1, 2], o: { p: 1 } }, paramsSerializer: { indexes: null, dots: true } });
  uri({ url: "/a", params: { a: "b c" }, paramsSerializer: { encode: (value) => `<${value}>` } });
  uri({ url: "/a", params: { a: 1 }, paramsSerializer: (params) => `all=${Object.keys(params).length}` });
  uri({ url: "/a", params: new URLSearchParams("a=b c&d=é") });
  uri({ url: "/a", params: { "k{}": { a: 1 }, "m[]": 5, " t ": 1 } });
  await show("auth", async () => line(await axios.get<Echo>(at("/auth"), { auth: { username: "zé", password: "p:w" }, headers: { authorization: "Bearer x" } })));
  await show("auth in url", async () => line(await axios.get<Echo>(at("/auth?a=1").replace("127", "me:p%20w@127"))));
}

async function errors(): Promise<void> {
  for (const status of [400, 404, 500, 503]) await show(`status ${status}`, async () => String((await axios.get(at(`/status/${status}`))).status));
  try {
    await axios.get(at("/status/422"));
  } catch (error) {
    if (isAxiosError<{ problem: string }>(error)) {
      console.log(error.response?.data.problem, error.response?.headers["content-type"], error.response?.headers.get("X-REASON"), error instanceof Error, error instanceof AxiosError, error.isAxiosError);
      console.log(String(error), error.code === AxiosError.ERR_BAD_REQUEST, error.config?.url === at("/status/422"), error.status === HttpStatusCode.UnprocessableEntity);
    }
  }
  await show("takes 404", async () => String((await axios.get(at("/status/404"), { validateStatus: (status) => status < 500 })).status));
  await show("takes all", async () => String((await axios.get(at("/status/500"), { validateStatus: null })).status));
  await show("takes undefined", async () => String((await axios.get(at("/status/500"), { validateStatus: undefined })).status));
  await show("network", async () => String((await axios.get("http://127.0.0.1:9/")).status));
  await show("timeout", async () => String((await axios.get(at("/slow"), { timeout: 60 })).status));
  await show("timeout message", async () => String((await axios.get(at("/slow"), { timeout: 60, timeoutErrorMessage: "too slow" })).status));
  const canceled = new AbortController();
  canceled.abort();
  const before = heard.length;
  try { await axios.get(at("/a"), { signal: canceled.signal }); } catch (error) { console.log("canceled before", error instanceof CanceledError, isAxiosError(error) ? error.message : "", heard.length === before); }
  const later = new AbortController();
  setTimeout(() => later.abort(), 40);
  try { await axios.get(at("/slow"), { signal: later.signal }); } catch (error) { console.log("canceled later", isCancel(error), isAxiosError(error) ? error.code : ""); }
  await show("no redirect", async () => String((await axios.get(at("/to/a"), { maxRedirects: 0 })).status));
  await show("no redirect taken", async () => { const r = await axios.get(at("/to/a"), { maxRedirects: 0, validateStatus: null }); return `${r.status} ${String(r.headers.get("location"))}`; });
  await show("redirect", async () => line(await axios.get<Echo>(at("/to/b"), { headers: { Authorization: "Bearer t" } })));
}

async function answers(): Promise<void> {
  await show("text", async () => String((await axios.get(at("/text"))).data));
  await show("json as text", async () => String((await axios.get(at("/cookies"), { responseType: "text" })).data));
  await show("list", async () => { const { data, headers } = await axios.get<number[]>(at("/cookies")); return `${data.length} ${headers["set-cookie"]?.join("+")} ${String(headers.get("X-One"))} ${headers.has("nope")}`; });
  await show("bytes", async () => { const { data } = await axios.get(at("/bytes"), { responseType: "arraybuffer" }); return [...new Uint8Array(data)].join(); });
  await show("blob", async () => { const { data } = await axios.get(at("/bytes"), { responseType: "blob" }); return `${data.size} ${data.type}`; });
  await show("formdata", async () => { const { data } = await axios.get(at("/form"), { responseType: "formdata" }); return `${String(data.get("a"))} ${String(data.get("b"))}`; });
  await show("form options", async () => line(await axios.post<Echo>(at("/f"), { a: { b: 1 }, c: [1, 2] }, { headers: { "Content-Type": "application/x-www-form-urlencoded" }, formSerializer: { dots: true, indexes: null } })));
  await show("stream", async () => {
    const { data } = await axios.get(at("/text"), { responseType: "stream" });
    let length = 0;
    for await (const part of data) length += part.byteLength;
    return String(length);
  });
  await show("progress", async () => {
    let last = "";
    await axios.get(at("/text"), { onDownloadProgress: (event) => { last = `${event.loaded} ${event.lengthComputable}`; } });
    return last;
  });
}

async function chains(): Promise<void> {
  const api = axios.create({ baseURL: at("/api"), headers: { "X-A": "instance" }, timeout: 5000 }), order: string[] = [];
  const mark = (name: string) => (config: InternalAxiosRequestConfig): InternalAxiosRequestConfig => { order.push(name); config.headers.set("X-B", `${String(config.headers.get("X-B") ?? "")}${name}`); return config; };
  api.interceptors.request.use(mark("1"));
  const second = api.interceptors.request.use(async (config) => { await Promise.resolve(); return mark("2")(config); });
  api.interceptors.request.use(mark("3"), null, { runWhen: (config) => config.method === "post" });
  api.interceptors.response.use((response) => { order.push("a"); return response; });
  api.interceptors.response.use((response) => { order.push("b"); response.data = { got: response.data }; return response; });
  await show("chain", async () => JSON.stringify((await api.get("/x")).data) ?? "");
  await show("chain post", async () => String((await api.post("/x", 1)).status));
  api.interceptors.request.eject(second);
  await show("ejected", async () => String((await api.get("/x")).status));
  console.log(order.join(" "));
  api.interceptors.request.clear();
  api.interceptors.response.clear();
  order.length = 0;
  api.interceptors.request.use(undefined, (error) => { order.push(`q-rejected ${String(error)}`); return Promise.reject(error); });
  api.interceptors.request.use(() => { throw new Error("stop"); }, () => { order.push("own"); return Promise.reject(new Error("never")); });
  api.interceptors.response.use((response) => { order.push("skipped"); return response; }, (error) => { order.push(`r-rejected ${String(error)}`); return Promise.reject(error); });
  await show("stopped", async () => String((await api.get("/x")).status));
  console.log(order.join(" | "));
  api.interceptors.request.clear();
  api.interceptors.response.clear();
  let tries = 0;
  api.interceptors.response.use(undefined, async (error) => {
    if (!isAxiosError(error) || error.config === undefined || error.status !== 401 || tries++ > 0) return Promise.reject(error);
    error.config.url = "/again";
    error.config.headers.Authorization = "Bearer new";
    return api(error.config);
  });
  await show("sent again", async () => line(await api.post<Echo>(at("/status/401"), { a: 1 })));
  await show("not again", async () => line(await api.post<Echo>(at("/status/401"), { a: 1 })));
  const now = axios.create({ baseURL: at("") });
  now.interceptors.request.use((config) => { order.push("now"); return config; }, null, { synchronous: true });
  order.length = 0;
  const sent = now.get("/x");
  order.push("after");
  await sent;
  console.log(order.join(" "));
}

async function settings(): Promise<void> {
  const api = axios.create({ baseURL: at("/v1"), headers: { "X-A": "a", post: { "X-B": "only post" }, common: { "X-C": "all" } }, params: { key: "k", deep: { a: 1 } } });
  api.defaults.headers.common.Authorization = "Bearer d";
  api.defaults.headers["X-C"] = "over";
  await show("defaults get", async () => line(await api.get<Echo>("/x", { params: { deep: { b: 2 } } })));
  await show("defaults post", async () => line(await api.post<Echo>("/x", {}, { headers: { "x-a": "request", authorization: "own" } })));
  await show("header off", async () => line(await api.get<Echo>("/x", { headers: { Authorization: undefined, Accept: "text/x", "X-A": null, "X-C": 5 } })));
  const child = api.create({ headers: { "X-B": "child" } });
  child.defaults.baseURL = at("/v2");
  await show("child", async () => line(await child.get<Echo>("y")));
  await show("parent", async () => line(await api.get<Echo>("y")));
  await show("transforms", async () => line(await axios.post<Echo>(at("/t"), { a: 1 }, { transformRequest: [(data, headers) => { headers.set("X-A", "t"); return data; }, (data) => `<${JSON.stringify(data)}>`] })));
  await show("transform answer", async () => JSON.stringify((await axios.get(at("/cookies"), { transformResponse: (data, _headers, status) => ({ data, status }) })).data) ?? "");
  await show("adapter", async () => {
    const { data, status } = await axios.get<{ hello: string }>("/fake", { adapter: async (config) => ({ data: '{"hello":"adapter"}', status: 200, statusText: "OK", headers: new AxiosHeaders(), config }) });
    return `${status} ${data.hello}`;
  });
  const merged = mergeConfig({ url: "/a", timeout: 1, headers: { A: "1", B: "1" }, params: { a: 1 } }, { timeout: 2, headers: { b: "2" }, params: { b: 2 } });
  console.log("merged", merged.url, merged.timeout, JSON.stringify(merged.params), JSON.stringify(merged.headers));
  const form = toFormData({ a: 1, b: { c: ["x", "y"] }, d: [1, 2], e: [{ f: 1 }], g: true, h: null }, new FormData());
  console.log("form", [...form.entries()].map(([name, value]) => `${name}=${typeof value === "string" ? value : "file"}`).join("&"));
}

function headers(): void {
  const all = new AxiosHeaders({ "x-one": "1", "X-Two": ["a", "b"], off: false, none: null });
  all.set("X-ONE", "2").set("Content-Type", "text/html; charset=utf-8").set("off", "on").set("X-One", "3", false);
  console.log(all.get("x-one"), all.has("X-TWO"), all.has("none"), all.get("off"), all.getContentType(), all.hasContentType("html"), all.has("x-one", /^9/));
  console.log(JSON.stringify(all.toJSON()), JSON.stringify(all.toJSON(true)));
  console.log(all.toString().replace(/\n/g, "|"));
  console.log(all.delete("x-two"), all.delete("x-two"), all.normalize(true).toString().split("\n").sort().join("|"));
  all.Authorization = "Bearer z";
  console.log(all.getAuthorization(), all.hasAuthorization(), AxiosHeaders.from(all) === all, AxiosHeaders.concat({ a: "1" }, { A: "2", b: "3" }).toString().replace(/\n/g, "|"));
  console.log(new AxiosHeaders("a: 1\nB: x:y").get("b"), all.clear(), all.toString() === "");
}

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  port = address !== null && typeof address === "object" ? address.port : 0;
  void (async () => {
    await bodies();
    await addresses();
    await errors();
    await answers();
    await chains();
    await settings();
    headers();
    process.exit(0);
  })();
});
