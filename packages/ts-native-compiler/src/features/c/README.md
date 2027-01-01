# c:

`import { strlen } from "c:string.h"`: as funções e constantes de um cabeçalho de C do SDK, com os tipos que ele declara. macOS, iOS e Android; noutro alvo é
erro de compilação.

## Como funciona

1. `sdk.ts` lê o cabeçalho com o `clang` do SDK (`pipeline/clang-tree.ts`, o mesmo leitor do `apple:`) e guarda um índice por sistema, arquitetura e versão. As
   macros de número e de texto são avaliadas pelo próprio `clang`. A biblioteca de cada função é achada pelo símbolo, nos `.tbd` da Apple ou nas bibliotecas de
   ligação do NDK (API 24), e entra no link sozinha (`c:zlib.h` liga `z`).
2. `generate.ts` escreve TypeScript só com o que o programa nomeia, por cima de `native:ffi`.

## Regras

| Assunto | Regra |
| --- | --- |
| Inteiro | `number`; fora da faixa do tipo de C, ou com fração, lança `RangeError` |
| Inteiro de 64 bits | `number`; o que passa de 2^53 lança `RangeError`, na ida e na volta |
| `const char *` | `string`, copiada. Um texto com zero no meio lança `TypeError`: o C o cortaria ali |
| Outro ponteiro, também `char *` | `ptr` de `native:ffi`: endereço cru, e quem chama responde pela memória |
| Pode ser nulo | sempre `T \| null`, porque o C não diz |
| Erro | é o do C: a função responde `-1` ou nulo. Nada vira exceção |

O nome não tem tradução: `getpid()` é `getpid()`.

## Fora, por ora

Não aparece no módulo: função variádica (`printf`, `open`), sem protótipo, que nenhuma biblioteca do SDK tem, que recebe ou devolve estrutura por valor,
`va_list` ou `long double`, e a que devolve ponteiro de função. Um parâmetro que é ponteiro de função só aceita `null`. Estrutura só pelo endereço, com
`native:mem`. `errno` é macro com chamada dentro; o endereço dele vem de `__error()` (Apple) ou `__errno()` (Android).

## Medidas (2026-12-23, macOS arm64, máquina ocupada)

- **Chamada**, melhor de duas rodadas: `getpid` 11 ns (10 por `native:ffi`), `zlibVersion` 75, `malloc` e `free` 107, `strtol` 151, `strlen` com texto montado 218.
- **Memória:** o texto que uma chamada devolve é copiado para o heap do programa, e o coletor o leva, em executável e em biblioteca. O `ptr` é só um endereço: o que o C alocou continua com quem chama.
- **Tipos:** ler um cabeçalho pela primeira vez leva de 0,2 a 3 s; depois, até 22 ms. `mach/mach.h`, o maior medido, são 121 KB para o editor.
- **Verificado:** `c_call` em macOS arm64 e x86_64 (Rosetta) e no emulador Android arm64. No iOS, só compila e liga.
