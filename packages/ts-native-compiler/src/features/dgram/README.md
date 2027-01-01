# Native Dgram

`native:dgram` é o módulo `dgram` do Node sobre UDP real (IPv4 e IPv6), no laço
de eventos do `native:process` (`__ntsc_loop_watch`, o mesmo do TCP: não há um
segundo laço). Quem não importa `native:dgram` não paga nada (o runtime só é
tecido quando há o import).

Responsabilidade (`runtime/index.ts`, na ordem de eventos do `lib/dgram.js`):
- `createSocket(type | { type, reuseAddr?, recvBufferSize?, sendBufferSize? }, listener?)`
  com `type` `'udp4'` ou `'udp6'`; `ERR_SOCKET_BAD_TYPE` para o resto;
- `bind(port?, address?, cb?)`, `bind(cb)`, `bind({ port, address }, cb?)`:
  literal IP passa por um tick (o lookup) e é nele que o bind acontece e que
  sai `'listening'`; nome passa pelo `dns.lookup` do `native:dns`; erro de bind
  é `'error'` (`bind EADDRINUSE 127.0.0.1:9`), com o socket de volta a não
  ligado; `ERR_SOCKET_ALREADY_BOUND` é síncrono;
- `send(msg, port, address?, cb?)`, `send(msg, offset, length, port, address?, cb?)`
  e, em socket conectado, `send(msg, cb?)`/`send(msg, offset, length, cb?)`;
  `msg` é `string` ou `Uint8Array`/`Buffer` (um datagrama de zero byte é
  enviado); bind implícito na primeira `send`, que espera o `'listening'`;
  callback com `(null, bytes)` num tick; erro do sistema só vai ao callback
  (sem callback é descartado, como no Node); kernel cheio (`EAGAIN`) enfileira
  e espera o descritor ficar gravável; `close` com envio na fila falha o
  callback com `ECANCELED`;
- `'message'` `(msg: Buffer, rinfo: { address, family, port, size })`, `'error'`,
  `'close'` (um tick depois do `close()`), `'connect'`;
- `connect(port, address?, cb?)`, `disconnect()`, `remoteAddress()`, `address()`;
- `close(cb?)`, `ref()`/`unref()` (o processo termina quando só restam sockets
  `unref`); `setRecvBufferSize`/`setSendBufferSize`/`getRecvBufferSize`/
  `getSendBufferSize` (no Linux o kernel devolve o dobro do pedido).

Não existe (e por isso não está no `d.ts`: API ausente dá erro de compilação,
nunca aceita-e-ignora): multicast e `add/dropMembership` (inclusive
source-specific), `setBroadcast`, `setTTL`, `setMulticastTTL`/`Loopback`/
`Interface`, `bindSync`/`connectSync`, `exclusive`, `fd`, `signal`
(`AbortSignal`), `lookup`, `ipv6Only`, `reusePort`, `receiveBlockList`/
`sendBlockList`, `send` de lista de buffers, `DataView` e views que não são
bytes, `getSendQueueSize/Count`, `Symbol.asyncDispose`, cluster. Endereços IPv6
com zona (`fe80::1%eth0`) não são aceitos.

Fronteira e invariantes:
- `runtime/udp.ts` são as chamadas de sistema (`socket`, `bind`, `sendto`,
  `recvfrom`, `connect`, `getsockname`/`getpeername`, `setsockopt`): resultado
  `>= 0`, `-1` (bloquearia) ou `-2` (falhou, errno em `__ntsc_udp_last_error()`).
  Um bloco é alocado na primeira abertura e vive o processo todo: o buffer de
  recepção (64 KiB, um só para todos os sockets: o datagrama é lido e copiado
  antes da leitura seguinte), o sockaddr do remetente, o do destino e uma
  célula de `socklen`. Por pacote o runtime aloca só o `Buffer` entregue, o
  objeto `rinfo` e o texto do endereço; o envio de `Uint8Array` não copia
  (`__ntsc_buffer_view_address`), o de `string` copia uma vez para bytes UTF-8;
- o descritor nasce no bind e é fechado uma vez, por `close()`, depois de sair
  do laço; no máximo 32 leituras por volta do laço, para os
  outros descritores não esperarem;
- `runtime/udp-os*.ts`: constantes e layout de `sockaddr` por plataforma.
  Linux (musl arm64) medido; **macOS, iOS (o mesmo do macOS) e Android pela
  leitura dos cabeçalhos, NÃO validados em máquina**; as demais plataformas usam `udp-os.ts` (UDP
  indisponível: `bind` falha com `EAFNOSUPPORT`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
