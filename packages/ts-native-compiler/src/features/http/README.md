# native:http

`import http from "native:http"` dá o módulo `http` do Node (HTTP/1.1),
construído como o do Node, sobre o `Socket` do `native:net` (um `Duplex` do
`native:stream`) e o laço de eventos do `native:process`.

Módulos do runtime (`runtime/`):
- `parser.ts` — o parser de mensagens com o comportamento do llhttp (o do
  Node): mesma gramática aceita, mesmos códigos `HPE_*`, mesmas razões e mesmos
  `bytesParsed`, conferidos caso a caso contra o `HTTPParser` do Node
  (77 de 79 casos iguais; as duas diferenças são o valor de cabeçalho com bytes
  altos, que aqui fica em bytes e no Node em latin1, e um caso leniente).
  Incremental, com upgrade/CONNECT parando no fim do cabeçalho e `maxHeaderSize`
  contado como no binding do Node (URL, status, nomes e valores);
- `common.ts` — `METHODS`, `STATUS_CODES`, validação de token e de valor de
  cabeçalho, cabeçalho `Date` em cache por segundo, erros do Node;
- `incoming.ts` — `IncomingMessage` é um `Readable`: cabeçalhos duplicados
  unidos como no `matchKnownFields` do Node (`set-cookie` em array, `cookie`
  com `"; "`, os de valor único descartados), trailers, `aborted`, `_dump`;
- `outgoing.ts` — `OutgoingMessage` (`_storeHeader` com Date, Connection,
  Keep-Alive, Content-Length ou chunked (extensões de chunk estritas como o
  llhttp, até 16 KiB por chunk; acima disso o servidor responde 413, KNOWN_ISSUES §202); escrita antes do socket em fila; cork
  com chunks agrupados; trailers; `strictContentLength`; `finish`);
- `server.ts` — `Server` sobre `net.Server`: parser por conexão, filas de
  pipelining, `clientError` com as respostas automáticas 400/431/408,
  `Host` obrigatório em HTTP/1.1, `checkContinue`/`checkExpectation`,
  `maxRequestsPerSocket`, upgrade e CONNECT, `headersTimeout`/`requestTimeout`
  (verificados em intervalo, como a lista de conexões do Node), `keepAliveTimeout`,
  `closeIdleConnections`/`closeAllConnections`; `ServerResponse`;
- `client.ts` — `ClientRequest`: opções por URL/objeto, validação de método,
  caminho e protocolo, `Host`/`Authorization`, `setHost`/`setDefaultHeaders`
  (false: sem `Host`/`Connection`/`Content-Length`/`Transfer-Encoding` próprios),
  agent ou `createConnection`,
  respostas 1xx (`information`/`continue`), upgrade/CONNECT, HEAD/304,
  keep-alive com `'free'`, `socket hang up`, `abort`/`destroy`, timeouts;
- `agent.ts` — `Agent` com o pool por origem, reuso lifo/fifo,
  `maxSockets`/`maxFreeSockets`/`maxTotalSockets`, fila de requisições e a dica
  `Keep-Alive: timeout=` do servidor (menos `agentKeepAliveTimeoutBuffer`, 1 s); `globalAgent` como o do Node
  (keep-alive, lifo, 5 s); `defaultPort`/`protocol` das opções (`|| 80`, `|| 'http:'`).
- Para o `native:https` (KNOWN_ISSUES §160): nomes crus exportados (`__ntsc_http_Agent`,
  `__ntsc_http_ClientRequest`, `__ntsc_http_Server`, `__ntsc_http_connection_listener`,
  `__ntsc_http_copy_options`), o gancho `Server.__ntsc_on_connection` e o
  `Agent.__ntsc_new_agent()` do `agent: false` (`new defaultAgent.constructor()` do Node).

Fronteira:
- IPv4 e IPv6 (ver `process/runtime/tcp.ts`, KNOWN_ISSUES §124); sem `insecureHTTPParser` completo
  (o parser leniente cobre só parte das tolerâncias do llhttp);
- sem `ServerResponse.setHeaders(Headers | Map)`; `socketPath`, `lookup` e `signal`
  funcionam;
- objetos vindos do usuário (opções, erros) são lidos pelo nome
  (`__ntsc_http_get`): um cast para interface leria os slots dela
  (KNOWN_ISSUES §61); valores de outros runtimes chegam sem tipo e são anotados
  (nota de memória `runtime-cross-module-getter-untyped`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

## uniqueHeaders on both sides; Node's "Received" text (2026-10-02)

`uniqueHeaders` (lowercased by `__ntsc_http_unique_headers` in common.ts) is
read by the Server and, now, by the ClientRequest: a header listed there goes
out on one line with its values joined by `"; "`. `ERR_INVALID_ARG_TYPE`
messages describe the received value with `__ntsc_errors_received` (native:errors, shared by the runtimes), Node’s
`determineSpecificType`. Fixture `native_http_client_unique_headers`.

## captureRejections handlers (2026-10-02)

`Server.__ntsc_capture_rejection`: a rejected 'request' listener gets a 500
(`Internal Server Error`, the headers it set removed) or, once the response
started, a destroyed response. `OutgoingMessage.__ntsc_capture_rejection`
destroys the message with the error. As Node's `[Symbol.for('nodejs.rejection')]`.

## writeHead with any status value (2026-10-02)

`ServerResponse.writeHead` takes the status as `unknown`, as Node does. `__ntsc_http_to_int32` applies `statusCode |= 0`. On a code outside 100..999 it throws RangeError `ERR_HTTP_INVALID_STATUS_CODE`, whose message shows the original value via `__ntsc_http_format_s`, util.format's `%s` (KNOWN_ISSUES §117).
