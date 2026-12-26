/**
 * process.stdin as Node's getStdin makes it: a net.Socket over a pipe, a socket
 * or a terminal (read only when asked: manualStart), an fs.ReadStream over a
 * file (autoClose false), an empty Readable when fd 0 is not open. Woven only
 * when a source reads process.stdin; the process runtime reaches it through the
 * weak hook __ntsc_process_hook_stdin.
 */
import { __ntsc_tcp_guess_handle } from "native:process";
import { __ntsc_net_adopt_stdin } from "native:net";
import { __ntsc_fs_ReadStream } from "native:fs";
import { __ntsc_stream_Readable } from "native:stream";

function __ntsc_stdin_set(target: Record<string, unknown>, name: string, value: unknown): void {
  target[name] = value;
}

export function __ntsc_process_stdin_open(): unknown {
  const fd = 0;
  const kind = __ntsc_tcp_guess_handle(fd);
  let stdin: __ntsc_stream_Readable;
  if (kind === "FILE") {
    stdin = new __ntsc_fs_ReadStream(null, { fd, autoClose: false });
  } else if (kind === "UNKNOWN") {
    // Node's dummy contentless input.
    stdin = new __ntsc_stream_Readable({ read: (): void => {} });
    stdin.push(null);
  } else {
    stdin = __ntsc_net_adopt_stdin(fd, kind);
  }
  // Node keeps the descriptor here for the legacy API.
  __ntsc_stdin_set(stdin as unknown as Record<string, unknown>, "fd", fd);
  return stdin;
}
