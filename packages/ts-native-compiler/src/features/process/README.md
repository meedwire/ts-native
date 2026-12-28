# native:process

`import process from "native:process"` (ou `import { process }`) dá o `process`
do Node para executáveis, e o laço de eventos que roda depois do código de topo.

Responsabilidade:
- objeto `process`: `platform`, `arch`, `argv`, `execArgv`, `execPath`, `pid`,
  `env`, `exitCode`, `stdout`/`stderr` (`write`), `on`/`once`/`off`/
  `addListener`/`prependListener`/`removeListener`/`removeAllListeners`/`emit`/
  `listenerCount`, `nextTick`, `send`/`disconnect`/`connected`/`channel` (só num filho de `fork`, ligados pelo `native:child_process` no gancho `__ntsc_process_hook_ready`, que roda logo depois de criar o objeto; KNOWN_ISSUES §156), `cwd`, `chdir` (erro do Node: `chdir 'cwd' -> 'dir'`, KNOWN_ISSUES §141), `uptime`, `exit`, `getuid`/`getgid` (libc; macOS e Linux), `hrtime([anterior])` (tupla `[segundos, nanossegundos]` de `clock_gettime`; sem `hrtime.bigint()`, o ts-native não tem bigint) e `memoryUsage()` (só `rss`, em bytes, lido do kernel; sem `heapUsed`/`heapTotal`/`external`/`arrayBuffers`: o alocador não tem contador vivo; KNOWN_ISSUES §241), e em macOS e Linux `ppid`, `cpuUsage([anterior])` e `resourceUsage()` (`getrusage(2)`; KNOWN_ISSUES §512);
- eventos: `exit`, `beforeExit`, `uncaughtException`, `unhandledRejection`, `warning`, e num filho de `fork` `message` e `disconnect`. Ouvir outro nome não
  compila, a menos que o próprio programa o emita com `process.emit` (`strict/process-events.ts`; KNOWN_ISSUES §452);
- sinais (macOS e Linux; KNOWN_ISSUES §511): `process.on("SIGTERM", …)` e `process.kill(pid, sinal)`. O que roda quando o sinal chega só escreve o número dele num pipe
  (`runtime/signals.ts`, `"use raw"`); o laço lê a outra ponta e emite o evento. O primeiro ouvinte instala, a saída do último devolve o efeito do sistema. Ouvir um sinal
  não segura o processo. `SIGKILL`, `SIGSTOP` e as falhas do próprio programa (`SIGSEGV`…) não compilam;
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
  regras do CRT, ambiente, diretório, relógio, memória, escrita e saída; no laço
  só há sockets (ver "TCP no Windows"). `platform.ts` é o
  fallback das demais plataformas: o objeto
  existe, mas as operações de sistema não estão implementadas lá;
- o runtime chega ao microtask queue e aos timers por ganchos fracos que o
  transform da feature preenche só quando aqueles runtimes foram tecidos;
- no executável, o laço substitui o `__ntsc_timers_run_until_idle()` do fim do
  `main`; em `--artifact=shared` (host com laço de quadros) nada é inserido, e
  quem dá as voltas é `runtime/host-loop.ts` (ver "Num programa que um host roda").

`process.argv` segue o layout do Node, `[execPath, script, ...argumentos]`: um
programa nativo é o próprio script, então `argv[1]` repete o executável e os
argumentos começam em `argv[2]`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

## Raw names for other runtimes (2026-10-02)

`__ntsc_process_env_value(name)` (`process.env[name]`, read at the call), `__ntsc_process_pid()` and `__ntsc_process_write_stderr(text)` are exported for the other feature runtimes (native:util's debuglog). Those can import only named functions, and the `process` object does not reach another runtime.

## TCP: IPv4 and IPv6 (2026-10-02)

`tcp.ts` listens dual-stack on `::` for an empty host (0.0.0.0 without IPv6), connects IPv6 literals over `sockaddr_in6`, and reads endpoints from either sockaddr (`__ntsc_tcp_local_family`/`__ntsc_tcp_remote_family`, RFC 5952 text). The platform files add `__NTSC_TCP_AF_INET6`, `IPV6_V6ONLY` and `__ntsc_tcp_os_write_ipv6`/`__ntsc_tcp_os_family` (KNOWN_ISSUES §124).

## Num programa que um host roda (2026-12-27)

Em `--artifact=shared`, o `main` volta e a thread do programa é do host. `runtime/host-loop.ts` dá as voltas do laço:

- `host-wait.ts` (`"use raw"`) é uma thread que dorme no sistema até um descritor vigiado ficar pronto. Ela sinaliza um timer do `native:timers`
  (`ntsc_timer_signal`) e só volta a esperar quando a volta termina, porque até lá a fila continuaria pronta;
- o callback desse timer é a volta: `nextTick` e promessas, os descritores prontos sem esperar, `setImmediate` e os fechamentos. Ela usa no máximo 4 ms por
  vez; se sobrar trabalho, continua 1 ms depois, com a thread devolvida ao host no meio;
- `nextTick`, `setImmediate`, fechamento e mudança do que se vigia, feitos fora de uma volta (num clique, num timer), pedem uma. O transform põe essa
  chamada no início das cinco funções de `index.ts` que os recebem (`HOST_LOOP_HEARS`);
- `host-queue*.ts` diz qual é a fila: o kqueue do próprio laço no macOS e no iOS, um epoll no Linux e no Android, e um evento com `WSAEventSelect` no
  Windows.

O host não tem código para isso: basta servir timers. Só entra em programa cujo runtime chama `__ntsc_loop_watch`; os outros saem byte a byte como antes. Por
isso, sem socket, `nextTick` e `setImmediate` ainda não rodam em biblioteca (KNOWN_ISSUES §541).

## TCP no Windows (2026-12-27)

`tcp.ts` é um só para todos os sistemas. O que muda fica em dois arquivos: `tcp-calls.ts` (as chamadas: a biblioteca C, ou Winsock em
`tcp-calls.windows.ts`, com os mesmos nomes) e `tcp-os.*.ts` (constantes, `sockaddr`, números de erro; no Windows, os do libuv).

- O Winsock começa na primeira chamada que precisa dele, e é aí que ele entrega ao `platform.windows.ts` a função que espera pelos sockets
  (`__ntsc_process_os_serve_sockets`). Um programa sem socket não importa `ws2_32`.
- A espera é `select`, e não `WSAPoll`: até o Windows 10 2004 o `WSAPoll` não avisa de uma conexão que falhou, o caso da impressora desligada. A falha
  chega pelo terceiro conjunto do `select`, que vira `POLLERR`.
- `process.stdin` e `native:child_process` são recusados ao compilar para Windows. Limites em KNOWN_ISSUES §530.
