# Native Net

`native:net` é o módulo `net` do Node sobre TCP real: a camada TCP não
bloqueante e o laço de eventos do `native:process` (`process/runtime/tcp.ts`).

Responsabilidade:
- `Socket` é um `Duplex` do `native:stream`, como no Node: `_read` passa a
  vigiar o descritor e empurra o que chega (`push` cheio para a leitura até o
  consumidor pedir mais), `_write` entrega os bytes ao kernel e chama de volta
  quando todos saíram, `_writev` manda numa escrita só tudo o que foi acumulado
  com `cork` (o `writevGeneric` do Node; KNOWN_ISSUES §143), `_final` desliga o lado de escrita a partir da fase de
  poll (como o libuv), `_destroy` fecha o descritor e o `'close'` (com
  `hadError`) sai na fase de fechamento do laço. Escritas e `_final` feitos
  durante a conexão esperam o `'connect'`. Também: `readyState`/`pending`/
  `bufferSize` como getters, `setEncoding`, `pipe`, `pause`/`resume`,
  `allowHalfOpen`, escrita depois do FIN do outro lado (`EPIPE`, o
  `writeAfterFIN` do Node), `setTimeout` ocioso (timer sem ref, reiniciado por
  leitura/escrita), `destroySoon`, `ref`/`unref`, `address`;
- `Server` (`listen` em todas as formas, `address`, `close`, `getConnections`,
  `maxConnections`, `ref`/`unref`, evento `connection`, os campos públicos
  `allowHalfOpen`/`pauseOnConnect`, KNOWN_ISSUES §197; `listen` com
  `ipv6Only`/`reusePort` e o `captureRejection` do Node, §205), `createServer`
  (`allowHalfOpen`, `pauseOnConnect`), `connect`/`createConnection` (com `localAddress`/
  `localPort`: bind antes do connect, falha como erro `bind`); `bytesWritten`
  soma o que já foi enviado e o que está na fila, como no Node;
- `isIP`/`isIPv4`/`isIPv6`, `SocketAddress`, `BlockList`.

Fronteira:
- os pipes de stdio de um filho (`native:child_process`) são `Socket`s sobre o lado do pai de um par AF_UNIX (`__ntsc_net_adopt_pipe(fd, readable)`, o `net.Socket({ handle, readable })` do Node);
- pipes (AF_UNIX, KNOWN_ISSUES §142): `listen(path)`/`{ path }`, `connect(path)`/`{ path }`, `address()` é o caminho, sem endereços nas pontas, o `close` do servidor apaga o arquivo; o erro de `listen` tem a forma `listen CODE: texto endereço` do Node;
- IPv4 e IPv6 (KNOWN_ISSUES §124): `listen(port)` sem host é `::` dual-stack, literal IPv6 conecta por IPv6;
- host que não é IP (KNOWN_ISSUES §194): `options.lookup` ou o `dns.lookup` do `native:dns`; com `autoSelectFamily`, todos os endereços, tentados um de cada vez com as famílias alternadas (`'connectionAttempt'`, `'connectionAttemptFailed'`, `'connectionAttemptTimeout'`, `autoSelectFamilyAttemptedAddresses`), e `AggregateError` se todos falham;
- `isIP`/`isIPv4`/`isIPv6` usam os validadores do `native:process` (`__ntsc_tcp_is_*`), a cópia que o `native:dns` também usa;
- `resetAndDestroy` fecha sem RST; `setNoDelay`/`setKeepAlive` e as opções `noDelay`/`keepAlive`/`keepAliveInitialDelay` de `connect`/`createServer` chamam `setsockopt` (TCP_NODELAY, SO_KEEPALIVE, TCP_KEEPIDLE/INTVL/CNT como o libuv; o valor é lembrado até o descritor existir), KNOWN_ISSUES §261;
- `BlockList` guarda endereço, faixa e sub-rede IPv4/IPv6 (IPv4 comparado como `::ffff:a.b.c.d`); a opção `blockList` falha o `connect` com `ERR_IP_BLOCKED` e faz o servidor fechar o par bloqueado sem `'connection'` nem `'drop'` (como o Node); `listen({ fd })` adota o descritor (`__ntsc_tcp_listen_fd`), com EINVAL/ENOTSOCK como o Node;
- `native:http` constrói sobre o `Socket`/`Server` daqui e lê os pedaços como
  bytes (`__ntsc_buffer_byte_string`);
- getters do `Duplex` são lidos daqui pelas funções `__ntsc_stream_is_readable`/
  `__ntsc_stream_is_writable` do `native:stream`: num runtime, a classe de outro
  runtime não tem tipo e `this.readable` seria uma leitura de campo (`undefined`);
- o nome de um erro do sistema vem de `errno.ts` (números do macOS e do Linux) ou `errno.windows.ts` (os do libuv); no Windows os sockets são do
  Winsock (`process/README.md`, KNOWN_ISSUES §530), sem pipes (`path`);
- não há alias com o prefixo de módulo do Node: o ts-native só expõe módulos `native:*`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
