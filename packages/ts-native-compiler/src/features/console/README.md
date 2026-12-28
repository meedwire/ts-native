# Native Console Feature Module

Responsabilidade:
- coletar binding canônico de `native:console` para uso no pipeline de compilação.

Fronteira:
- não injeta runtime;
- não transforma IR.

Saída (`llvm/emitter/runtime-console.ts`):
- `log`, `info` e `debug` escrevem na saída padrão; `warn`, `error`, `exception`, `trace` e `assert`, na de erros. O texto é o do Node, sem prefixo e sem cor;
- `trace` diz o lugar da chamada numa linha, sem a pilha do Node; `assert` só escreve a mensagem que é um texto literal.
Conferido contra o Node, uma saída de cada vez: `llvm/emitter/runtime-console.test.ts`; fixture `native_console_streams` (+`_o2`).
