# native:web

The network API of the browser as globals: `fetch`, `Headers`, `Request`, `Response`, `FormData`, `Blob`, `File`, `ReadableStream`,
`WebSocket`, `EventSource`, `MessageEvent`, `CloseEvent`. HTTP and TLS are the system's, but on Linux, where the program carries its own; the rules
of the standards are in `runtime/`.

- Each global weaves only its own piece (`index.ts`, `WEB_GLOBALS`), and a program that uses none gets nothing.
- The threads that wait for the network never touch the program's heap: they are `"use raw"`, and hand bytes over in a box
  (`runtime/mailbox.ts`) that wakes the program through a timer (`features/timers/runtime/signal.ts`).
- The names of the top level start with `__ntsc_web_` (or `web` in a raw file) and are unique among the files of one platform.
- Certificates are always checked; there is no way to turn that off.
- The client of Linux (`runtime/own-*.ts`, over `native:net` and `native:tls`) names no platform, so `web-own.test.ts` runs it on macOS against Node.

Use, sizes, limits and what was checked where: `documentation/reference/WEB_NETWORK.md`. The contract is `feature.contract.json`.
