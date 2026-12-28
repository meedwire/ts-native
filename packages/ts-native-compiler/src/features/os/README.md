# Native Os Feature Module

Responsabilidade:
- `native:os` do Node no que os programas e os testes portados usam (KNOWN_ISSUES §148): `EOL`, `devNull`, `endianness()` (`"LE"` em todo alvo suportado), `platform()`, `type()`, `arch()` e `release()` (do `uname`), `hostname()` (`gethostname`), `tmpdir()` (`TMPDIR`, `TMP` ou `TEMP`, senão `/tmp`, sem a barra final, como no Node) e `homedir()` (`HOME`). No Windows valem as respostas do Node de lá: `\r\n`, `\\.\nul`, `TEMP`/`TMP` e `USERPROFILE` (`runtime/places.windows.ts`);
- a máquina, em macOS, Linux, Windows e Android (KNOWN_ISSUES §512 e §555): `uptime()`, `cpus()`, `loadavg()`, `totalmem()`, `freemem()` e `networkInterfaces()`.

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:os`; o ambiente é lido pelo `__ntsc_process_env_value` do `native:process`;
- as chamadas de sistema ficam em `runtime/os-os.macos.ts` (`sysctlbyname` e os contadores do Mach) e `runtime/kernel-linux.ts`, de Linux e Android (`struct utsname` de 65 bytes, `/proc` e `/sys`); `runtime/interfaces-posix.ts` é comum aos dois (`getloadavg`, `getifaddrs`). `runtime/os-os.windows.ts` usa kernel32, ntdll e o registro; `runtime/os-os.android.ts` tira o `uptime` do relógio do sistema. Lançam erro: `networkInterfaces()` no Windows e no Android, e `loadavg()` no Android;
- fora do contrato: `userInfo`, `constants`, `availableParallelism`, `machine` e `version`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
