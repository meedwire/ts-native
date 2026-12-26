# Native Child Process Feature Module

Responsabilidade:
- `native:child_process` do Node (KNOWN_ISSUES §147 e §156), seguindo o `lib/child_process.js` e o `internal/child_process.js`:
  - `fork(modulePath, args?, options?)` e stdio `'ipc'`: canal `'json'` (uma mensagem JSON por linha) num par AF_UNIX no `NODE_CHANNEL_FD`; `send`/`disconnect`/`connected`/`channel`, `'message'` (em fila até haver listener), `'disconnect'` (no EOF do canal o fechamento conta para o `'close'` na hora, como o `onread` do Node; KNOWN_ISSUES §161); ordem `'disconnect'` -> `'exit'` -> `'close'` garantida: reapar o filho com o canal ainda aberto segura o status um turno do laço, para o EOF ser lido antes (KNOWN_ISSUES §239). No filho, `process.send`/`disconnect`/`connected`/`channel`, ligados pelo gancho `__ntsc_process_hook_ready`, com o socket aberto no primeiro uso;
  - `spawn(file, args?, options?)`: `cwd`, `env` (padrão: `process.env` lido na hora), `argv0`, `shell`, `stdio` (`'pipe'`, `'inherit'`, `'ignore'`, descritor, ou uma lista);
  - `ChildProcess`:
    - `pid`, `stdin`/`stdout`/`stderr`/`stdio`, `exitCode`, `signalCode`, `killed`, `spawnfile`, `spawnargs`;
    - `kill(signal)`: ESRCH devolve `false`, e sinal desconhecido é `ERR_UNKNOWN_SIGNAL`;
    - `ref`/`unref`;
    - eventos: `'spawn'` no próximo tick; `'error'` quando o spawn falha (`spawn <file> ENOENT`, com `path` e `spawnargs`); `'exit'` (código, sinal); `'close'` depois do `'exit'` e do `'close'` de cada pipe legível;
  - `exec`/`execFile` com `encoding`, `timeout`, `maxBuffer`, `killSignal`, e o erro `Command failed: <cmd>\n<stderr>` com `code`, `killed`, `signal` e `cmd`;
  - `spawnSync`, que devolve `{ pid, output, stdout, stderr, status, signal, error? }` (com `input` e `timeout`, que gera ETIMEDOUT), e `execSync`/`execFileSync`, que lançam o erro do `checkExecSyncError`.

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:child_process`;
- os pipes do filho são pares AF_UNIX, como no libuv. O lado do pai é um `net.Socket` (`__ntsc_net_adopt_pipe`), e o filho recebe só os descritores do seu stdio (`POSIX_SPAWN_CLOEXEC_DEFAULT`), com os sinais no padrão;
- o fim do processo chega ao laço pelo kqueue (`EVFILT_PROC`, `NOTE_EXIT`), pelo `__ntsc_loop_watch_child` do `native:process`. Onde o kernel não vigia, o laço consulta `waitpid(WNOHANG)` a cada 10 ms;
- as chamadas de sistema ficam em `runtime/cp-os.macos.ts` (Darwin) e `runtime/cp-os.linux.ts` (Linux arm64, medido em musl; KNOWN_ISSUES §238; no Linux não há `CLOEXEC_DEFAULT`, então os pares de stdio nascem com `SOCK_CLOEXEC`). No `runtime/cp-os.ts` (Android e demais plataformas), iniciar um processo lança;
- fora do contrato: envio de handles e a serialização `'advanced'`, `execArgv`, `detached`, `uid`/`gid`, `signal` (AbortSignal). Um programa sem `import "native:child_process"` não recebe `process.send`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
