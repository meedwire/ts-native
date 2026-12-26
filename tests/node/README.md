# Node tests ported to typed TypeScript

Official Node.js tests (`.cache/node-compat/node/test`, pinned v22.22.2), ported
to strict TypeScript with the same logic: only the imports change —
`require('http')` becomes `import http from "native:http"`, `require('assert')`
becomes `import assert from "native:assert"` (Node's own assert, implemented by
ts-native), the test helpers are `../common/index.ts`, and the built-ins
ts-native imports explicitly (`console`, `native:string`) are imported. A port is valid only when it
passes in Node first (`scripts/node-compat/register-native.mjs` maps
`native:*` to the Node modules for that run).

`bun run scripts/node-compat/node-compat-ported.ts` runs every port in Node and with
ts-native and reports, per module, how many of the upstream tests pass.

Ported modules (2026-10-02): http, net, dns, https, tls, http2 (`scripts/node-compat/port.ts --module=<m>`).
How a port is made, the oracle flags and the out-of-reach marker: `documentation/reference/NODE_COMPAT.md`
("Régua dos portes tipados").
