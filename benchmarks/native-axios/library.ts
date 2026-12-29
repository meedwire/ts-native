// library none|get|typed|open|round|answer <interceptors> <n>: what the library costs, with an adapter that answers at once.
import { console } from "native:console";
import { JSON } from "native:json";
import { process } from "native:process";
import axios, { AxiosHeaders } from "@meedwire/native-axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "@meedwire/native-axios";

interface User { id: number; name: string; tags: string[] }

const kind = process.argv[2] ?? "get", many = Number(process.argv[3] ?? "0"), count = Number(process.argv[4] ?? "1000");
// JSON.parse<T> keeps the copy of the last text it read: the texts vary.
const texts: string[] = [];
for (let i = 0; i < 64; i++) texts.push(`{"id":${100 + i},"name":"someone ${i}","tags":["a","b"]}`);
let turn = 0, sum = 0;
const next = (): string => texts[turn++ % 64] ?? "";
const adapter = (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => Promise.resolve({ data: next(), status: 200, statusText: "OK", headers: new AxiosHeaders(), config });
const api = axios.create({ adapter });
for (let i = 0; i < many; i++) {
  if (kind === "answer") api.interceptors.response.use((response) => response);
  else api.interceptors.request.use((config) => config);
}

async function run(): Promise<void> {
  for (let i = 0; i < count; i++) {
    if (kind === "none") sum += 1;
    else if (kind === "typed") sum += JSON.parse<User>(next()).id;
    else if (kind === "open") sum += JSON.parse(next()) === null ? 0 : 1;
    else if (kind === "round") sum += (JSON.stringify(JSON.parse(next())) ?? "").length;
    else sum += (await api.get<User>("https://a.test/users")).data.id;
  }
  console.log(kind, many, sum);
}
void run();
