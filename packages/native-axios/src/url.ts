import "native:string";
import { isAbsolute, joinPath, lacksSlashes } from "./address.ts";
import { AxiosError } from "./error.ts";
import { eachPair, textOf } from "./form.ts";
import type { CustomParamsSerializer, InternalAxiosRequestConfig, ParamsSerializerOptions } from "./types.ts";

/** What a query leaves as it is, for whoever reads the address: `:`, `$` and `,`. */
const encode = (value: string): string => {
  const out = encodeURIComponent(value);
  return out.includes("%") ? out.replaceAll("%3A", ":").replaceAll("%24", "$").replaceAll("%2C", ",").replaceAll("%20", "+") : out;
};

export function buildURL(url: string, params: object | undefined, how: ParamsSerializerOptions | CustomParamsSerializer | undefined): string {
  if (params === undefined || params === null) return url;
  const options = typeof how === "function" ? undefined : how, serialize = typeof how === "function" ? how : how?.serialize;
  let query: string;
  if (serialize !== undefined) query = serialize(params, options);
  else if (params instanceof URLSearchParams) query = params.toString();
  else {
    const custom = options?.encode, write = custom === undefined ? encode : (value: string): string => custom(value, encode);
    const pairs: string[] = [];
    eachPair(params, (name, value) => pairs.push(`${write(name)}=${write(textOf(name, value))}`), options);
    query = pairs.join("&");
  }
  if (query === "") return url;
  const hash = url.indexOf("#"), base = hash < 0 ? url : url.slice(0, hash);
  return base + (base.includes("?") ? "&" : "?") + query;
}

function refuseWithoutSlashes(url: string, config: InternalAxiosRequestConfig): void {
  if (lacksSlashes(url)) throw new AxiosError('Invalid URL: missing "//" after protocol', AxiosError.ERR_INVALID_URL, config);
}

/** The whole address of a request: over the `baseURL`, with the `params`. */
export function fullURL(config: InternalAxiosRequestConfig): string {
  const url = config.url ?? "", base = config.baseURL ?? "";
  refuseWithoutSlashes(url, config);
  let path = url;
  if (base !== "" && (config.allowAbsoluteUrls === false || !isAbsolute(url))) {
    refuseWithoutSlashes(base, config);
    path = url === "" ? base : joinPath(base, url);
  }
  return buildURL(path, config.params, config.paramsSerializer);
}
