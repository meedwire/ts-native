# Native Os Feature Module

Responsabilidade:
- `native:os` do Node no que os programas e os testes portados usam (KNOWN_ISSUES §148): `EOL`, `devNull`, `endianness()` (`"LE"` em todo alvo suportado), `platform()`, `type()`, `arch()` e `release()` (do `uname`), `hostname()` (`gethostname`), `tmpdir()` (`TMPDIR`, `TMP` ou `TEMP`, senão `/tmp`, sem a barra final, como no Node) e `homedir()` (`HOME`).

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:os`; o ambiente é lido pelo `__ntsc_process_env_value` do `native:process`;
- as chamadas de sistema ficam em `runtime/os-os.macos.ts`. `runtime/os-os.linux.ts` cobre Linux (`struct utsname` de 65 bytes). No `runtime/os-os.ts` (Android e demais plataformas), `uname` e `hostname` lançam;
- fora do contrato: `cpus`, `totalmem`/`freemem`, `networkInterfaces`, `userInfo`, `loadavg`, `uptime`, `constants`, `availableParallelism`, `machine` e `version`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
