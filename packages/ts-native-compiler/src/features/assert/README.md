# native:assert

`import assert from "native:assert"` dá o `assert` do Node (`assert(x)` é
`assert.ok(x)`), e `import { strict } from "native:assert"` o modo estrito.

Responsabilidade:
- `ok`, `equal`/`notEqual`, `strictEqual`/`notStrictEqual`,
  `deepEqual`/`notDeepEqual`, `deepStrictEqual`/`notDeepStrictEqual`,
  `throws`/`doesNotThrow`, `rejects`/`doesNotReject`, `ifError`, `fail`,
  `AssertionError` e `assert.strict`;
- comparação profunda pelas chaves próprias enumeráveis (`Object.keys`: não
  vê métodos de classe nem `__class`) e pelos valores lidos por nome (vê também
  propriedades acrescentadas depois da criação); typed arrays, Buffers e
  ArrayBuffers pelos bytes; no modo strict, a mesma classe.

Fronteira:
- o receptor é só de compilação: o transform da feature troca
  `assert.membro(...)`/`assert.strict.membro(...)` do default import pelas
  funções do runtime (`optimizer/resolve-singleton-pass.ts`);
- `throws`/`rejects` validam por função de validação ou por objeto (cada chave
  em deep-strict-equal); validação por `RegExp` falha com mensagem explícita até
  o ts-native ter expressões regulares;
- as mensagens seguem o formato do Node sem o diff colorido.

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.

## `throws`/`rejects` with a class (2026-10-02)

A class as `expected` (`assert.throws(fn, TypeError)`) checks that the error is
an instance of it, as Node's `expectedException`:
- the prelude base class a built-in error is as a value matches a native error
  by its built-in index (any native error is an `Error`);
- any other class follows the instance's `__class` chain;
- a mismatch fails with Node's message
  (`The error is expected to be an instance of "X". Received "Y"`).

Fixture `native_assert_throws_class`.
