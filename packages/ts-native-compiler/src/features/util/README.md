# Native Util Feature Module

Responsabilidade:
- `native:util` do Node no subconjunto que os programas e os testes portados usam (KNOWN_ISSUES §121):
  - `inspect(value, { depth?, breakLength?, compact? })`: layout do Node (quebra a 80 colunas, arrays com mais de seis entradas agrupados em colunas, profundidade 2, `[Circular *n]`, chaves entre aspas quando não são identificador);
  - `format(fmt, ...args)`: `%s %d %i %f %j %o %O %c %%` e o resto dos argumentos, como `formatWithOptions` sem cores;
  - `debuglog(section)` (e `debug`): imprime `SECTION pid: mensagem` no stderr quando `NODE_DEBUG` cita a seção, com `*` curinga e decidido na primeira chamada;
  - `promisify(fn)`: callback no estilo Node vira Promise; `callbackify(fn)`: o caminho contrário;
  - `isDeepStrictEqual`, `types`, `parseArgs`, `styleText`, `stripVTControlCharacters`, `deprecate` (KNOWN_ISSUES §645).

Fronteira:
- runtime em TS, um arquivo por API (`PIECES` em `index.ts`): o programa leva só os arquivos dos nomes que importa. Os textos e as variáveis de um arquivo ficam no binário
  mesmo quando a função sai, então API nova ganha arquivo próprio. `import * as util` leva todos;
- o export padrão (`runtime/default.ts`) é um objeto com cinco membros, e quem o usa leva os cinco;
- os globais `TextEncoder`/`TextDecoder` (KNOWN_ISSUES §233): `runtime/encoding.ts`, tecido só quando algum fonte nomeia um deles (`TEXT_ENCODING_GLOBALS` em `index.ts`; o lowering troca o identificador livre pela classe do runtime). Codificações utf-8, utf-16le e windows-1252; as outras dão `ERR_ENCODING_NOT_SUPPORTED`;
- `runtime/brand.ts` diz de que espécie da biblioteca é um valor (`Map`, `Set`, data, expressão regular, lista de bytes, promessa); `inspect`, `types` e `isDeepStrictEqual` perguntam só a ele;
- `runtime/tty.ts` e `tty.windows.ts` respondem se a saída é um terminal;
- não transforma IR;
- fora do contrato: nome de classe e de função (o ts-native não tem `name`: `Foo { a: 1 }` sai `{ a: 1 }`, e função sai `[Function (anonymous)]`), getters, `showHidden`, cores no `inspect`, `util.inspect.custom`, `debuglog(...).enabled`, e `stack` de erro (sai `[Error: msg]`).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
