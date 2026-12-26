# Rede do navegador em programas ts-native

`fetch`, `Headers`, `Request`, `Response`, `WebSocket` e os outros globais de rede do navegador, com os nomes, tipos e erros do
WHATWG. Código: `packages/ts-native-compiler/src/features/web`.

## Decisão

O HTTP e o TLS são **do sistema** em cada plataforma; a parte do padrão (cabeçalhos, corpo, redirecionamento, aborto, eventos) é **uma
camada em TypeScript** igual em todas.

| Caminho | Binário (macOS arm64, `-O2`) | Por que sim ou não |
| --- | ---: | --- |
| programa mínimo (`console.log`) | 50 KB | referência |
| `native:timers` | 131 KB | referência: o laço que a rede reaproveita |
| `native:http` (API do Node) | 3,4 MB | sem TLS |
| `native:https` (API do Node) | 6,4 MB | TLS em TypeScript: só 1.3, P-256 e AES-128; não lê os certificados do sistema; sem auditoria |
| **cliente do sistema, só o transporte** | **225 KB** | TLS, certificados, proxy, HTTP/2 e 3, conexões e descompressão já vêm prontos e atualizados pelo sistema |

| Sistema | Cliente |
| --- | --- |
| macOS, iOS | `NSURLSession`, com Foundation carregada no primeiro pedido |
| Android | `HttpURLConnection` e `SSLSocket`, por JNI, em threads próprias |
| Windows | WinHTTP, em threads próprias |
| Linux | não há cliente comum a todas as distribuições: erro de compilação |

## Como a resposta chega ao programa

1. A thread do sistema copia status, cabeçalhos e bytes para uma **caixa** (`runtime/mailbox.ts`), em memória fora do heap do programa.
   Esse código é `"use raw"`: não cria valor nenhum, logo não disputa com o coletor.
2. Ela sinaliza um timer do `native:timers` (`ntsc_timer_signal`). Todo host e todo laço já esperam por timers, então nenhum deles precisa
   saber que a rede existe, e a thread da interface nunca espera pela rede.
3. A thread do programa esvazia a caixa e resolve as promessas.

Com mais de 1 MB esperando na caixa, o transporte para de ler até o programa consumir.

O fio do `WebSocket` no macOS, iOS e Android é TCP ou TLS do sistema com o protocolo (RFC 6455) em TypeScript
(`runtime/socket-link.ts`, `websocket-frame.ts`); no Windows o protocolo é do WinHTTP (`socket-link.windows.ts`). Os dois entregam os mesmos
acontecimentos (`socket-events.ts`) à classe `WebSocket`, que é uma só.

## Uso

São globais, sem `import`, com os tipos de `packages/ts-native-types/index.d.ts`:

```ts
const response = await fetch("https://exemplo.com/itens", { signal: AbortSignal.timeout(5000) });
if (!response.ok) throw new Error(`status ${response.status}`);
if (response.body !== null) for await (const chunk of response.body) usar(chunk);

const socket = new WebSocket("wss://exemplo.com/fio", ["v1"]);
socket.binaryType = "arraybuffer";
socket.onmessage = (event: MessageEvent): void => receber(event.data);
```

- `fetch`, `Headers`, `Request`, `Response` (`text`, `json`, `arrayBuffer`, `bytes`, `blob`, `formData`, `clone`, `body`), com `redirect`,
  `signal`, e `FormData`, `Blob`, `URLSearchParams`, `ArrayBuffer`, texto ou `ReadableStream` como corpo.
- `ReadableStream`: leitor, `tee`, `cancel`, `for await`.
- `WebSocket`: `ws` e `wss`, protocolos, `binaryType`, `bufferedAmount`, `close(código, razão)`; `MessageEvent` e `CloseEvent`.
- `EventSource`: `id`, `retry`, reconexão, eventos com nome.

### Sessão e cookies

Um programa não é uma página: não tem origem, então todo endereço é "outra origem". Como no navegador, o padrão (`"same-origin"`) não usa cookies com
eles; `"include"` manda os do endereço e guarda os da resposta, em cada passo de um redirecionamento:

```ts
await fetch("https://exemplo.com/entrar", { method: "POST", body, credentials: "include" });
const pedidos = await fetch("https://exemplo.com/pedidos", { credentials: "include" });

guardarSegredo("sessao", cookieStore.save({ session: true }));   // ao entrar
cookieStore.restore(lerSegredo("sessao"));                       // ao abrir o programa
cookieStore.clear();                                             // ao sair
```

- As regras são as da RFC 6265bis: domínio, caminho, `Expires`/`Max-Age` (até 400 dias), `Secure`, `HttpOnly`, prefixos `__Host-` e `__Secure-`, 180
  cookies por domínio e 3.000 no total, com saída do menos usado.
- `EventSource` usa cookies com `withCredentials: true`; `WebSocket`, sempre que o programa tem o pote, como no navegador.
- `cookieStore` é a Cookie Store API (`get`, `getAll`, `set`, `delete`) com `url` obrigatório. `save`, `restore` e `clear` são nossos. O pote vive na
  memória, e o texto de `save()` é um segredo.
- A peça (`runtime/cookies.ts`) só entra no programa que escreve `credentials`, `withCredentials` ou `cookieStore`.
- `SameSite` é guardado e mostrado, mas não segura cookie nenhum (não há site de onde comparar). Não há lista de sufixos públicos: `Domain=com` é
  recusado, `Domain=co.uk` não. No macOS e iOS o sistema junta os `Set-Cookie` numa linha: um cookie sem `=` junto de outros vira parte do vizinho.

O certificado é validado **sempre**, com as autoridades e o nome do host, pelo sistema. Não há opção para desligar.

## Tamanho

macOS arm64, `-O2`, em bytes. Cada linha é um programa inteiro; a peça entra só quando o código a usa.

| Programa | com símbolos | sem (`strip`) |
| --- | ---: | ---: |
| `console.log` | 54.296 | 50.800 |
| `async`, sem rede | 106.408 | 69.592 |
| só `Headers` | 267.208 | 138.560 |
| só `URL`, sem rede | 1.302.328 | 572.728 |
| `fetch` + `text()` | 2.511.272 | 1.199.512 |
| `fetch` + `for await` no corpo | 2.762.136 | 1.321.496 |
| `fetch` + `FormData` e `Blob` | 2.652.552 | 1.268.792 |
| só `WebSocket` | 3.393.480 | 1.637.736 |
| só `EventSource` | 3.489.976 | 1.689.336 |
| tudo junto | 4.380.296 | 2.139.464 |

Windows x86_64, `.exe` sem símbolos: `console.log` 60.416; `fetch` 1.370.624; tudo junto 2.227.712.

Um programa **sem rede não cresce nada**: a montagem gerada para `console`, `async`, `URL`, timers e `EventTarget` é igual, linha a linha, à de
antes desta API. (Medidas de 2026-12-23. Em 2026-12-24 um programa de `fetch` + `text()`
ficou em 952.440 bytes sem símbolos, no lugar de 1.199.512: a `url.Url` antiga do Node só entra com `native:url`.)

## Custo

Mac M, `-O2`, contra servidor local, 40 MB de corpo: `arrayBuffer()` a 530 MB/s (238 antes de 2026-12-24) e pico de memória do programa de 233 MB (988 antes). Os bytes
vão da caixa direto para o texto ou o `ArrayBuffer` final, e o coletor devolve a memória dos `ArrayBuffer`. Um segundo pedido `https` ao mesmo servidor
reaproveita a conexão: 100 → 22 ms no Mac, 274 → 25 ms no Redmi 14C, 125 → 19 ms no PC Windows.

## O que foi conferido, e onde

| | macOS | iOS | Android | Windows |
| --- | --- | --- | --- | --- |
| compila e liga | sim | sim | sim (arm64, armv7 só compila) | sim (com ressalva abaixo) |
| `fetch`, `WebSocket`, `EventSource` executados | fixtures iguais ao Node | simulador, contra servidor Node | emulador arm64, fixtures iguais ao Node | PC de verdade, contra servidor Bun local, saída igual à do macOS |
| cookies (`web_cookies.ts`) | sim | mesmo código do macOS | emulador, saída igual | PC de verdade, saída igual |
| `https` com certificado bom | sim | mesmo código do macOS | Redmi 14C | PC de verdade |
| certificado vencido e de outro nome recusados | sim | mesmo código do macOS | Redmi 14C | PC de verdade |
| certificado autoassinado recusado | sim | mesmo código do macOS | sim | não executado |

- **`https`** foi conferido à mão em 2026-12-24 contra `example.com`, `expired.badssl.com` e `wrong.host.badssl.com`; as fixtures não usam a internet.
  **`wss` com certificado bom não foi executado.**
- **Windows:** executado em 2026-12-23 num PC: 36 linhas de `fetch`, 68 de `WebSocket` e 14 de `EventSource`, mais streams, cabeçalhos e `Blob`,
  iguais às do macOS.
- As fixtures abrem o próprio servidor, em `127.0.0.1`, com `native:http`/`native:net`.

## Fora, de propósito

- **CORS, `mode`, `cache`, `referrer`, `document.cookie`, service worker:** só têm sentido dentro de uma página. `Cookie`, `Origin`, `Referer` e
  `User-Agent` são cabeçalhos comuns aqui; um `Cookie` escrito pelo programa vai antes dos do pote.
- **`XMLHttpRequest`:** o modo síncrono travaria a interface, e sem ele, `upload` e `responseType: "document"` seria uma API que finge.
- **`WritableStream`, `TransformStream`, `pipeTo`, `pipeThrough`, leitor BYOB.**
- **Linux:** não há cliente do sistema; é erro de compilação, com o nome do global.

## Diferenças e limites

Em todas:

- `redirect: "manual"` devolve a própria resposta 3xx (como o Node), não uma `opaqueredirect`.
- Só `http:` e `https:` em `fetch` e `EventSource`; só `ws:`, `wss:` (e os `http` correspondentes) em `WebSocket`.
- Um `ReadableStream` como corpo de **envio** é juntado em memória antes de sair.
- Uma resposta grande que ninguém lê fica aberta até ser lida, cancelada ou abortada.
- `entries()`, `keys()` e `values()` devolvem listas, não iteradores. `Blob` não tem `endings`.
- Um `ReadableStream` só se percorre direto no `for await`; passá-lo como `AsyncIterable` ou a um `yield*` é erro de compilação.
- `WebSocket`: sem `permessage-deflate`; mensagem até 512 MiB (acima, fecha com 1009); `MessageEvent` sem `source` e `ports`. Diferente do
  Node (undici), segue o padrão: `readyState` já é `CLOSED` no `error`.
- `EventSource`: espera 3 s antes de reconectar, se o servidor não disser outra coisa.

Por sistema:

- **macOS e iOS:** `statusText` vem vazio. Num app empacotado, o App Transport Security bloqueia `http://` e `ws://` fora do `Info.plist`.
- **Android:** o app precisa da permissão `INTERNET`, que o `ts-native build` põe sozinho (`TS_NATIVE_CLI.md`, "Permissões do Android"); em outro projeto, leia
  `androidPermissions` de `<saída>.link.json`. Texto claro (`http://`) é bloqueado por padrão. Um corpo sem tipo sai como
  `application/octet-stream`. Com gzip aberto pelo sistema, `content-encoding` some dos cabeçalhos. Endereço e cabeçalho só em ASCII. Um
  programa fora de um processo Java recebe `TypeError`.
- **Windows:** corpo de envio até 4 GiB; usa o proxy configurado no sistema; HTTP/2 e descompressão onde o Windows os tiver.

## Onde mexer

| Arquivo (`features/web/runtime/`) | Papel |
| --- | --- |
| `fetch.ts`, `request.ts`, `response.ts`, `headers.ts`, `body.ts` | o padrão Fetch |
| `stream.ts`, `blob.ts`, `form-data.ts` | corpo |
| `cookies.ts`, `cookie-hooks.ts` | o pote de cookies e onde ele se liga aos pedidos |
| `websocket.ts`, `event-source.ts`, `message-event.ts` | o que chega em eventos |
| `mailbox.ts`, `box.ts`, `records.ts` | a caixa entre as threads e o programa |
| `transport.<sistema>.ts` | um pedido HTTP |
| `wire.<sistema>.ts`, `socket-link*.ts` | o fio do `WebSocket` |
| `threads.ts`, `java.ts`, `winhttp.ts`, `apple-delegate.ts` | o que roda fora da thread do programa (`"use raw"`) |

Os arquivos de uma plataforma são tecidos num escopo só: nome de topo repetido em dois deles não compila. `web.test.ts` confere isso, os
números repetidos entre `mailbox.ts` e `records.ts`, e a compilação para cada sistema.
