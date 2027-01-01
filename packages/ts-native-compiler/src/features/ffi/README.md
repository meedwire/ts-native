# native:ffi

Feature built-in para interoperabilidade outbound `ts-native -> C/C++` com surface TS-like via `import { foreign } from "native:ffi"`.

## V1 suportado
- `foreign.lib("c" | "m" | "dl" | "android" | "log" | "jvm" | "EGL" | "GLES" | "GLESv2" | "GLESv3").fn<T>(symbol)`
- `foreign.lib("<dll>").fn<T>(symbol)` no alvo `windows`: qualquer DLL de sistema por nome (sem lista no compilador; outros alvos recusam). O manifesto traz `importLibraries` e o link gera a biblioteca de importação (`zig dlltool`). Ver `documentation/reference/WINDOWS_ABI.md`.
- `foreign.table("jni", { receiver }).fn<T>(symbol)` com catálogo JNI canônico
- `foreign.table("vtable", { receiver }).fn<T>(slot)`: método COM / virtual C++ pelo slot literal; receptor `ptr` obrigatório
- Tipos FFI reais do backend atual:
  - inteiros (`number`, `usize/isize/u8/u16/u32/i8/i16/i32`)
  - inteiros exatos opacos (`i64/u64`): retornos não são Number; input numérico
    exige `i64 | number` ou `u64 | number` e faixa segura em LP64
  - floats escalares (`f32/f64`)
  - `boolean`
  - ponteiros/handles (`ptr`, `opaque`, `voidptr`)
  - strings C null-terminated (`utf8` e aliases equivalentes como `ptr<u8>`)
- Chamadas com argumentos acima do limite de registradores usam stack args ABI para a chamada TS interna do wrapper e para a chamada C/JNI externa.
- retorno `utf8`: os bytes são copiados (`ntsc_string_from_bytes`) antes de o wrapper voltar; o C pode mudar ou liberar os dele em seguida. Quem devolve memória que o chamador libera continua com o chamador
- `utf8 | null`: `null` atravessa como endereço zero, na ida e na volta. Prova: `c_call`
- retorno `utf8` sem texto (NULL): a chamada que não pergunta por `null` lança um `TypeError` que manda declarar `utf8 | null` (`parser/foreign-text.ts`; KNOWN_ISSUES §453)
- `ptr` num parâmetro inteiro menor que um endereço (`i32`, `u32`, `number`…) não compila: use `ptr` ou `usize`
- `string` em `native:ffi` continua significando `utf8`/`char*`; ponteiro para objeto `String` TS usa um alias explícito, registrado pelo pacote que precisa dele (`registerFfiPointerTypeAlias`).

- `lib.fn<T>(symbol, { variadicFixedArity: N })`: prefixo fixo literal de 1 até a aridade, parâmetros integer/pointer/utf8/bool; Apple ARM64 coloca cauda na pilha, AMD64 zera AL. Canary `native_ffi_variadic_integer` executa `snprintf` sem adaptador C. O wrapper TS continua com assinatura fixa.

- callback do sistema (o C chamando TS): `abi.c(nome)` e `foreign.addressOf(nome)`, abaixo em Observações.

## Fora do V1
- `.var<T>(...)`
- `foreign.struct<T>()`
- `foreign.array(...)`
- runtime lookup/dlopen explícito
- variádicas com argumentos float, chamadas indiretas/por tabela e targets fora de POSIX LP64/ARMv7 (Windows)

## Observações
- `@abi("value")` é annotation nativa, não decorator runtime JS. Import de
  `native:ffi` (alias permitido), função nomeada de topo e flags são validados
  pelo mesmo parser antes da fronteira TypeScript e no lowering. Não habilita
  decorators desconhecidos nem exclui erros de tipo do corpo da função.
- Constante inteira de módulo `"use raw"` lida por módulo comum, ou o contrário: a palavra de máquina não
  é um `Value`, então `optimizer/raw-module-names-pass.ts` põe o inteiro no lugar
  do nome; ler outra variável do outro lado é erro de compilação, e chamar uma função do outro lado também.
- Export da ABI C (o C chamando TS: entry de `pthread_create`, JNI cru, callback
  de host, kernel cru chamado por endereço): função nomeada de topo seguida do
  statement `abi.c(nomeDaFuncao);`, em qualquer módulo — lane de Values ou
  `"use raw"`. O compilador confirma a identidade de `abi` pelo import de
  `native:ffi` (também nos módulos de runtime das features, que têm programa TS
  próprio), exige função do mesmo arquivo, rejeita duplicatas e consome o
  statement no lowering. A função conserva sua assinatura TypeScript;
  `foreign.addressOf` e `foreign.indirect` cruzam a ABI C de modo explícito.
  Chamada TS direta é erro. `@abi("c")` foi removido (2026-09-28): o compilador
  recusa e indica o `abi.c(nome)` equivalente (`abi_c_decorator_removed`).
  O plano de rename de símbolos de topo trata a função registrada como export
  ABI fixo e recusa renomeá-la quando há colisão.
  A assinatura declarada de `abi.c` aceita apenas parâmetros `number`/`boolean`
  e retorno `number`/`boolean`/`void`; ponteiros `ptr` são alias de `number`.
  Objetos e arrays falham no `tsc --strict`, e o compilador também rejeita tipos
  raw sem representação inteira como `f32/f64`.
  O `tsc --strict` aprova a estrutura tipada; `"use raw"` conserva aritmética de
  palavra nativa, não todas as regras de `number` do JavaScript. Para shifts e
  wrap portáveis de 32 bits, use `native:u32` explicitamente. O gate
  `scripts/compiler/check-native-abi-c-registration.ts` compara `(i32 >> 31) & 1` com Node.
- Marshaling respeita largura/sinal. LP64 Number exige valor finito seguro;
  unsigned também rejeita negativo. Frações válidas truncam em direção a zero;
  faixa inválida aborta (SIGABRT). ARMv7 i64/u64 ainda são rejeitados.
- `i64/u64` públicos são brands opacas distintas, sem aritmética Number. Aliases
  locais são resolvidos por declaração, não por spelling. Uniões ABI ambíguas
  são rejeitadas. Canários: `native_ffi_integer_width`, `native_ffi_ioctl_socket`
  e os dois canários negativos `native_ffi_i64_*`.
- O V1 gera wrappers top-level no compilador e preserva a ABI atual do `ts-native`.
- Handles e wrappers são `const` de topo, então entram no rename por colisão entre módulos (`X` -> `X__<modulo>`, ver `pipeline/diagnostics.ts`). A coleta guarda a posição de cada declaração (`declKey`) e a passada casa pelo nome renomeado (`topLevelRenames`); o receptor de `.fn` é resolvido primeiro no próprio arquivo. Fixture: `fixtures/checks/module-scope/toplevel_collision_ffi_handle.ts`.
- `foreign.table("jni")` resolve pelo nome os slots de `JNIEnv*` e `JavaVM*`; a tabela vem inteira do `jni.h` do NDK (`scripts/android/generate-jni-table.ts`), sem os membros com `...` ou `va_list`: use os que terminam em `A`.
