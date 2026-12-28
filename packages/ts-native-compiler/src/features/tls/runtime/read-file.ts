/** A file of certificates, whole. Not readFileSync, which asks for the size first: native:fs has no `stat` for Linux on x86_64. */
import { __ntsc_buffer_byte_string } from "native:buffer";
import { __ntsc_fs_closeSync, __ntsc_fs_openSync, __ntsc_fs_readSync } from "native:fs";

/** Its bytes as a byte string. Throws what native:fs throws when it cannot be read. */
export function __ntsc_tls_read_file(path: string): string {
  const file = __ntsc_fs_openSync(path);
  try {
    const piece = new Uint8Array(65536);
    let text = "";
    while (true) {
      const count = __ntsc_fs_readSync(file, piece);
      if (count <= 0) return text;
      text += __ntsc_buffer_byte_string(piece.subarray(0, count));
    }
  } finally {
    __ntsc_fs_closeSync(file);
  }
}
