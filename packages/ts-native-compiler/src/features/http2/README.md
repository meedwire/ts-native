# Native Http2 Feature Module

Responsabilidade:
- `native:http2` do Node (KNOWN_ISSUES §208): `createServer`/`createSecureServer`, `connect`, `Http2Session` (servidor e cliente), `Http2Stream` sobre o `Duplex` do `native:stream` (`ServerHttp2Stream.respond`/`additionalHeaders`/`pushStream`, `ClientHttp2Stream`), `settings`/`ping`/`goaway`/`close`/`destroy`, `getDefaultSettings`/`getPackedSettings`/`getUnpackedSettings`, `constants` e a camada de compatibilidade (`Http2ServerRequest`/`Http2ServerResponse`, o evento `'request'`), seguindo o `lib/internal/http2/core.js`, `util.js` e `compat.js` do Node 22 função por função.

Camadas:
- `runtime/core/frames.ts`, `hpack.ts`, `huffman.ts`: quadros, HPACK (decodificador, o deflater do nghttp2) e Huffman (RFC 9113/7541);
- `runtime/core/engine.ts`: o que o nghttp2 faz para o binding do Node, em TS e sem I/O — estados de stream, controle de fluxo, SETTINGS/PING/GOAWAY, CONTINUATION, checagens de mensagem HTTP; a saída é uma fila de quadros cujos efeitos (fechar o stream depois de enviar RST ou END_STREAM, encerrar depois do GOAWAY) acontecem no envio, como no `nghttp2_session_send`;
- `runtime/session.ts`: o `core.js` (sessões e streams) e o papel do `node_http2.cc` entre eles e o motor: escrita agendada num immediate (`MaybeScheduleWrite`), callbacks do motor que esvaziam a fila de `nextTick` quando vêm do laço (`MakeCallback`), janela devolvida só quando o stream lê;
- `runtime/compat.ts`: o `compat.js` (headers da resposta numa lista, porque propriedade de objeto ainda não se apaga);
- `runtime/http1.ts`: quem atende o HTTP/1 de um servidor com `allowHTTP1`: um `Server` do `native:http` que não escuta e devolve os eventos ao servidor http2, e o pedido e a resposta que respondem ao ouvinte único dos dois protocolos (`http1.test.ts` cobra um par para cada acessor de `compat.ts`). Só existe quando a opção é `true`;
- `runtime/util.ts`: listas de cabeçalhos (`buildNgHeaderString`), objeto de cabeçalhos recebido, validação e empacotamento de settings, erros `ERR_HTTP2_*`;
- `runtime/constants.ts`: gerado por `scripts/generate/gen-http2-tables.mjs` a partir do Node (constantes, nomes dos códigos de erro, mensagens do `nghttp2_strerror`).

Fronteira:
- runtime em TS tecido só quando algum fonte importa `native:http2`; TCP do `native:net`, TLS (ALPN `h2`) do `native:tls`, HTTP/1 de fallback (`allowHTTP1`) do `native:http`;
- `respondWithFile`/`respondWithFD` lêem o arquivo em blocos para os dados do stream (o Node usa um `StreamPipe` sobre um `FileHandle`);
- bytes como os do nghttp2 do Node: HPACK pelo deflater do `nghttp2_hd.c` (`HpackEncoder`: tabela dinâmica, Huffman, indexação), payload de HEADERS e DATA até 16384, DATA juntando as escritas, `paddingStrategy` (`ALIGNED`/`MAX`), e a saída cortada nos buffers do `node_http2.cc` (escritas separadas num stream que não é socket);
- fora do contrato por ora: `FileHandle` em `respondWithFD`, o `Proxy` de `session.socket`/`req.socket` (devolve o socket), `http2.sensitiveHeaders` como `Symbol` (é a chave `"__ntsc_sensitive"`), prioridade além do peso, a ordem entre escritas de dois lados de um `duplexPair` quando há mais de um pedido (agendamento de leitura do `JSStreamSocket`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
