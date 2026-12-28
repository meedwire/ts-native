import * as http from "native:http";
import * as path from "native:path";
import url from "native:url";
import { dirname as pick } from "native:path";

export const early = path.join("early", pick("/m/n.ts"));
export function status(): string {
  return http.STATUS_CODES[404] ?? "none";
}
export function name(file: string): string {
  return path.basename(file) + " " + pick(file);
}
export function text(address: string): string {
  return new url.URL(address).href;
}
