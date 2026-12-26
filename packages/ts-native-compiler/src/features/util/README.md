# Native Util Feature Module

Responsabilidade:
- `native:util` do Node no subconjunto que os programas e os testes portados usam (KNOWN_ISSUES §121):
  - `inspect(value, { depth?, breakLength?, compact? })`: layout do Node (quebra a 80 colunas, arrays com mais de seis entradas agrupados em colunas, profundidade 2, `[Circular *n]`, chaves entre aspas quando não são identificador);
  - `format(fmt, ...args)`: `%s %d %i %f %j %o %O %c %%` e o resto dos argumentos, como `formatWithOptions` sem cores;
  - `debuglog(section)` (e `debug`): imprime `SECTION pid: mensagem` no stderr quando `NODE_DEBUG` cita a seção, com `*` curinga e decidido na primeira chamada;
  - `promisify(fn)`: callback no estilo Node vira Promise.

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:util`;
- os globais `TextEncoder`/`TextDecoder` (KNOWN_ISSUES §233): `runtime/encoding.ts`, tecido só quando algum fonte nomeia um deles (`TEXT_ENCODING_GLOBALS` em `index.ts`; o lowering troca o identificador livre pela classe do runtime). Codificações utf-8, utf-16le e windows-1252; as outras dão `ERR_ENCODING_NOT_SUPPORTED`;
- não transforma IR. O export padrão é um objeto com as funções, e os exports nomeados são as próprias funções;
- fora do contrato: nome de classe e de função (o ts-native não tem `name`: `Foo { a: 1 }` sai `{ a: 1 }`, e função sai `[Function (anonymous)]`), conteúdo de Map/Set/Buffer, getters, `showHidden`, cores, `util.inspect.custom`, `debuglog(...).enabled`, e `stack` de erro (sai `[Error: msg]`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
