# Native Path Feature Module

Responsabilidade:
- `native:path` do Node: o `path.posix` inteiro do `lib/path.js`, com o mesmo algoritmo (KNOWN_ISSUES §140):
  - `resolve`, `normalize`, `isAbsolute`, `join`, `relative`, `toNamespacedPath`, `dirname`, `basename(path, suffix?)`, `extname`, `parse`, `format`;
  - `sep` (`/`), `delimiter` (`:`) e `posix` (o próprio módulo);
  - argumento que não é string: `TypeError` com `code` `ERR_INVALID_ARG_TYPE` e a mensagem do Node (`The "path" argument must be of type string. Received ...`).

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:path`;
- `resolve` sem caminho absoluto parte do `process.cwd()`, lido a cada chamada pelo `__ntsc_process_cwd` do runtime de `native:process`;
- caminho é string de bytes (contrato de string do ts-native), e só `/` separa;
- não transforma IR. O export padrão é um objeto com as funções, e os exports nomeados são as próprias funções;
- fora do contrato: `path.win32` (as regras de drive e UNC do Windows) e `matchesGlob`.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
