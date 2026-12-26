# native:process

`import process from "native:process"` (ou `import { process }`) dá o `process`
do Node para executáveis, e o laço de eventos que roda depois do código de topo.

Responsabilidade:
- objeto `process`: `platform`, `arch`, `argv`, `execArgv`, `execPath`, `pid`,
  `env`, `exitCode`, `stdout`/`stderr` (`write`), `on`/`once`/`off`/
  `addListener`/`prependListener`/`removeListener`/`removeAllListeners`/`emit`/
  `listenerCount`, `nextTick`, `send`/`disconnect`/`connected`/`channel` (só num filho de `fork`, ligados pelo `native:child_process` no gancho `__ntsc_process_hook_ready`, que roda logo depois de criar o objeto; KNOWN_ISSUES §156), `cwd`, `chdir` (erro do Node: `chdir 'cwd' -> 'dir'`, KNOWN_ISSUES §141), `uptime`, `exit`, `getuid`/`getgid` (libc; macOS e Linux), `hrtime([anterior])` (tupla `[segundos, nanossegundos]` de `clock_gettime`; sem `hrtime.bigint()`, o ts-native não tem bigint) e `memoryUsage()` (só `rss`, em bytes, lido do kernel; sem `heapUsed`/`heapTotal`/`external`/`arrayBuffers`: o alocador não tem contador vivo; KNOWN_ISSUES §241);
- eventos: `exit`, `beforeExit`, `uncaughtException`, `unhandledRejection`, `warning`, e num filho de `fork` `message` e `disconnect`. Ouvir outro nome, ou um sinal, não
  compila, a menos que o próprio programa o emita com `process.emit` (`strict/process-events.ts`; KNOWN_ISSUES §452);
- laço de eventos com a ordem do Node: depois do código de topo e de cada
  callback, os jobs de `nextTick` e depois as continuações de promise; timers;
  e os observadores de I/O que outros runtimes registram
  (`__ntsc_loop_watch`/`__ntsc_loop_unwatch`/`__ntsc_loop_set_ref`) e os processos
  filhos (`__ntsc_loop_watch_child`/`__ntsc_loop_set_child_ref`: fim pelo kqueue,
  `EVFILT_PROC`, ou por `waitpid` a cada 10 ms onde o kernel não vigia; KNOWN_ISSUES §147). A
  saída informada pelo kernel roda depois do I/O da espera seguinte (timeout 0), para que o que o
  filho escreveu e fechou antes de sair chegue antes do `'exit'`, como no Node (KNOWN_ISSUES §161);
- `argv`: o programa nativo é o próprio script (`[exe, exe, ...args]`); chamado como o Node chama um script, com o próprio caminho como primeiro argumento (`fork`, `spawn(process.execPath, [process.argv[1], ...])`), esse argumento é o script (KNOWN_ISSUES §156);
- fim do processo: quando nada mais mantém o processo vivo, `beforeExit` (que
  pode agendar mais trabalho), depois `exit` e o término com `process.exitCode`.

Fronteira:
- as chamadas de sistema ficam nos arquivos de plataforma do runtime
  (`platform.macos.ts`, `platform.linux.ts`, `platform.android.ts`; `posix.ts` é
  comum aos três). O laço de E/S registra os descritores por
  `__ntsc_process_os_watch` e espera por `__ntsc_process_os_wait`: kqueue no
  macOS (prontos na ordem em que ficaram prontos, como no libuv) e `poll(2)` no
  Linux e no Android (ordem do vetor; KNOWN_ISSUES §139). `platform.ios.ts`
  reexporta o do macOS. `platform.windows.ts` usa kernel32: argumentos pelas
  regras do CRT, ambiente, diretório, relógio, memória, escrita e saída, sem
  descritores no laço (KNOWN_ISSUES §350). `platform.ts` é o
  fallback das demais plataformas: o objeto
  existe, mas as operações de sistema não estão implementadas lá;
- o runtime chega ao microtask queue e aos timers por ganchos fracos que o
  transform da feature preenche só quando aqueles runtimes foram tecidos;
- no executável, o laço substitui o `__ntsc_timers_run_until_idle()` do fim do
  `main`; em `--artifact=shared` (host com laço de quadros) nada é inserido.

`process.argv` segue o layout do Node, `[execPath, script, ...argumentos]`: um
programa nativo é o próprio script, então `argv[1]` repete o executável e os
argumentos começam em `argv[2]`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

## Raw names for other runtimes (2026-10-02)

`__ntsc_process_env_value(name)` (`process.env[name]`, read at the call), `__ntsc_process_pid()` and `__ntsc_process_write_stderr(text)` are exported for the other feature runtimes (native:util's debuglog). Those can import only named functions, and the `process` object does not reach another runtime.

## TCP: IPv4 and IPv6 (2026-10-02)

`tcp.ts` listens dual-stack on `::` for an empty host (0.0.0.0 without IPv6), connects IPv6 literals over `sockaddr_in6`, and reads endpoints from either sockaddr (`__ntsc_tcp_local_family`/`__ntsc_tcp_remote_family`, RFC 5952 text). The platform files add `__NTSC_TCP_AF_INET6`, `IPV6_V6ONLY` and `__ntsc_tcp_os_write_ipv6`/`__ntsc_tcp_os_family` (KNOWN_ISSUES §124).
