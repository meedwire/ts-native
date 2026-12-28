/** The authorities of a system that keeps them in PEM files: system-bundle.ts says which, this reads them. */
import { __ntsc_fs_readdirSync } from "native:fs";
import { __ntsc_process_env_value } from "native:process";
import { __ntsc_x509_pem_blocks } from "../../crypto/runtime/x509";
import type { Bytes } from "./core/bytes";
import { __ntsc_tls_read_file } from "./read-file";
import { systemBundle } from "./system-bundle";

export function __ntsc_tls_system_ders(): Bytes[] {
  const texts = systemBundle({
    read: (path) => {
      try { return __ntsc_tls_read_file(path); }
      catch (error) { return null; }
    },
    list: (path) => {
      const names: string[] = [];
      try {
        for (const name of __ntsc_fs_readdirSync(path)) if (typeof name === "string") names.push(name);
      } catch (error) { /* A directory that is not there has none. */ }
      return names;
    },
    variable: (name) => {
      const value = __ntsc_process_env_value(name);
      return value === undefined ? "" : value;
    },
  });
  const out: Bytes[] = [];
  for (const text of texts) for (const der of __ntsc_x509_pem_blocks(text, "CERTIFICATE")) out.push(der);
  return out;
}
