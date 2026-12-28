import http from "native:http";
import * as path from "native:path";

export function shared(): string {
  return path.normalize("a/../b") + " " + http.STATUS_CODES[500];
}
