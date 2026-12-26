# Native Dns Feature Module

Responsabilidade:
- `native:dns` do Node (KNOWN_ISSUES §192), seguindo o `lib/dns.js`: `lookup(hostname, [options,] callback)` com a validação do Node (`family` 0/4/6/`'IPv4'`/`'IPv6'`, `hints` só com `ADDRCONFIG`/`V4MAPPED`/`ALL`, `all`, `verbatim`, `order`), o aviso DEP0118 para hostname vazio, IP literal sem consultar o resolvedor, e o `DNSException` (`getaddrinfo ENOTFOUND host`, com `errno`/`code`/`syscall`/`hostname`);
- `promises.lookup`, `getDefaultResultOrder`/`setDefaultResultOrder` (`verbatim` por padrão, `ipv4first`, `ipv6first`), as flags `ADDRCONFIG`/`V4MAPPED`/`ALL` do sistema e as constantes de código de erro.

Fronteira:
- o resolvedor é o `getaddrinfo` do sistema, pelo `__ntsc_tcp_resolve` do `native:process` (a mesma camada de sockets do net). A chamada bloqueia o loop enquanto roda (o Node usa o thread pool do libuv); o callback vem numa volta seguinte do loop, como no Node;
- o `isIP` é o do `native:process` (`__ntsc_tcp_is_ip`), o mesmo que o net usa;
- fora do contrato por enquanto: `Resolver`, `resolve*`, `reverse`, `lookupService`, `setServers`/`getServers` (consultam servidores DNS).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
