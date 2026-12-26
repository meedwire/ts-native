# Native Https Feature Module

Responsabilidade:
- `native:https` do Node (KNOWN_ISSUES §160), seguindo o `lib/https.js`: `Agent` (um `http.Agent` com porta 443, `'https:'`, `createConnection(port, host, options)` por `tls.connect` e `getName` com as opções TLS), `Server` (um `http.Server` que embrulha cada conexão em TLS e serve HTTP no `secureConnection`, ALPN `['http/1.1']` por padrão, `tlsClientError` como `clientError`), `createServer`, `request`/`get` (o `ClientRequest` do http com o `globalAgent` do https) e `globalAgent`.

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:https`; o HTTP vem dos nomes crus do `native:http`, e o TLS do `native:tls` (`__ntsc_tls_ServerContext`, `__ntsc_tls_connect`);
- fora do contrato: cache e retomada de sessão, proxy (`proxyEnv`, túnel `CONNECT`), `addContext`/`setSecureContext`, e `server instanceof tls.Server` (o `Server` é um `http.Server`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
