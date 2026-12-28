# Contrato Canônico de Value e Heap

## Objetivo
Definir o contrato efetivo de `Value` e do header de heap usado pelo compilador, emitter, runtime e backend ASM.

## Value de 64 bits
- `Value` é low-tagged em 64 bits.
- Classes efetivas:
  - `ref`: ponteiro alinhado com bits baixos `000`
  - `int`: inteiro imediato assinado com bits baixos `001`
  - `imm`: imediatos especiais com bits baixos `010`

## Tags efetivas
- `VALUE_TAG_MASK = 0x7`
- `ref = 0x0`
- `int = 0x1`
- `undefined = 0x02`
- `null = 0x0A`
- `false = 0x12`
- `true = 0x1A`
- `NaN = 0x22` (uso canônico em caminhos numéricos/temporais que propagam inválido)
- `+Infinity = 0x2A` (reservado)
- `-Infinity = 0x32` (reservado)

## Lane numérico
- O lane numérico efetivo desta fase é inteiro imediato.
- Existe um lane fracionário canônico e limitado via `HeapKind.Number`, usado pelos caminhos de `native:performance` e pela aritmética/comparação JS de `number` no subset suportado.
- `f64` completo ainda não está ativo para toda a linguagem; `NaN` imediato existe para propagação canônica de inválido.
- O payload inteiro é transportado com shift de `3` bits.
- Operadores bitwise/shift continuam aplicando coerções explícitas `ToInt32`/`ToUint32` no emitter.
- `0`, `false`, `null` e `undefined` são distintos no runtime; `??` e truthiness não dependem mais do sentinela `0`.

## Header de heap
- Todo objeto de heap usa header fixo:
  - `kind @ +0`
  - `flags @ +8`
  - `shape @ +16`
  - `size @ +24`
  - payload a partir de `+32`
- `flags` de um array é 0, menos no resultado de `exec`, `match` e `matchAll`: um Value, que é o `index` ou, com a flag `d`, a lista `indices`. O coletor o marca. Copiar o array não o leva.

## Heap kinds efetivos
- `1 = Object`
- `2 = Array`
- `3 = Function`
- `4 = Error`
- `5 = String`
- `6 = Number`

## String canônica
- `String` é `ref` canônica de heap.
- Layout:
  - header padrão em `+0..+24`
  - `size @ +24`: bytes UTF-8 do texto, sem tag
  - `length @ +32`: unidades UTF-16, como inteiro com tag
  - `dataPtr @ +40`
- `size == length` só quando o texto é ASCII; aí posição e byte são o mesmo número. No ARMv7 `length` ainda é a conta de bytes (KNOWN_ISSUES §433).
- `flags @ +8`: 1 = literal estática em UTF-8 terminada em zero, que o C pode ler direto; 2 = pode ter metade solta de um par UTF-16, guardada nos três bytes
  que ela teria em UTF-8 (`ED A0..BF xx`). Quem junta ou corta passa a marca 2 adiante. Quem monta bytes que não são texto não a põe.
- Quem escreve os bytes por endereço chama `ntsc_string_seal` no fim: sem isso `length` fica errado.
- Literais estáticas preferem objeto global imutável em `.data`.
- Os bytes de todo literal (`.L.strN`, `addData`) ficam alinhados a 8: os helpers de propriedade
  recebem a chave como C string ou como Value tagueado e distinguem pelos 3 bits baixos, e uma
  C string de chave tem que terminar em `000` (KNOWN_ISSUES §221).
- Concatenação/template produzem `String` canônica.

## Array canônico
- `Array` é `ref` canônica de heap com buffer de dados indireto (como `String`).
- Layout do header:
  - header padrão em `+0..+24` (`kind=2`, `size=elemento count`)
  - `capacity @ +32` (slot 0 — número máximo de elementos no buffer atual)
  - `dataPtr @ +40` (slot 1 — ponteiro para buffer separado de `malloc`)
- Buffer de dados:
  - alocado via `malloc(capacity * 8)`
  - cada elemento ocupa 8 bytes (um `Value`)
  - acesso ao elemento `i`: `*(dataPtr + i * 8)`
- Crescimento (push além da capacidade):
  - `newCap = cap * 2`, novo buffer via `malloc(newCap * 8)`
  - conteúdo copiado via `memcpy`
  - header atualizado com novo `dataPtr` e `capacity`
  - buffer antigo não é liberado nesta fase (sem GC)
- `size` (em `+24`) é o número de elementos atualmente presentes.
- Literais com elementos iniciam com `capacity = max(len, 4)` e buffer pré-alocado.
- O literal VAZIO `[]` nasce SEM backing: `capacity = 0`, `dataPtr = 0` (uma alocação, não duas). Contrato:
  toda escrita cresce pelo teste de capacidade (`push` com piso de 4 slots, escrita além do fim, `splice`,
  `length =`), toda leitura é limitada por `size`, e o GC já ignora `dataPtr` nulo. Código novo que escreve
  elemento NÃO pode supor `capacity >= 4` nem `dataPtr != 0` em um array de tamanho 0.

## Number fracionário canônico
- `Number` é `ref` canônica de heap quando o valor precisa preservar fração (`performance.now()`, `timeOrigin`, `mark/measure`, etc.).
- Layout:
  - header padrão em `+0..+24`
  - `f64 raw @ +32`
- Regras:
  - `int` imediato continua sendo o fast-path dominante.
  - `NaN` e `±Infinity` continuam com imediatos canônicos.
  - `+`, `-`, `*`, `/`, `%`, comparações numéricas e compound assignment sobre `number` preservam `HeapKind.Number` quando o resultado é fracionário.
  - `int` imediato continua sendo o fast-path quando o emitter prova caminho inteiro; `number` dinâmico não pode ser tratado como int-tag cru.

## Lane inteira INLINE (emissão)
- O emitter emite aritmética (`+`, `-`), comparação (`<`, `<=`, `>`, `>=`, `===`, `!==`)
  e as coerções `ToInt32`/`ToUint32` **inline**, sem chamar `ntsc_number_*_runtime`,
  quando os operandos são `int` imediatos em tempo de execução. Ver
  `packages/ts-native-compiler/src/llvm/emitter/number-fastpath.ts`.
- **Invariante de que a guarda depende**: `int` é a ÚNICA classe de `Value` com o bit 0
  ligado — `ref` é alinhada a 8 e todo imediato especial é par (`0x02`, `0x0A`, `0x12`,
  `0x1A`, `0x22`, `0x2A`, `0x32`). Por isso `((a & b) & 1) === 1` decide "os dois são
  `int`" em duas instruções. **Criar um imediato com bit 0 ligado quebra a lane inteira
  em silêncio.**
- A lane **não** amplia o contrato: ela não trata `number` dinâmico como int-tag cru —
  ela TESTA a tag em tempo de execução e cai no helper quando o teste falha
  (fracionário boxeado, string, `undefined`/`null`/booleano, `NaN`/`±Infinity`).
- **Paridade com double.** Os helpers calculam `double(x) op double(y)`; acima de 2^53
  essa conversão arredonda. A lane inline faz a conta exata, então ela também exige que
  a PALAVRA taggeada caiba em `min(wordBits - 1, 55)` bits com sinal (`taggedOperandBits`);
  fora disso desiste. Sem esse teste um inteiro grande sairia mais preciso que o
  JavaScript — divergência silenciosa.
- Aritmética feita direto na palavra taggeada, sem destag/retag:
  `(8x+1) + (8y+1) - 1 = 8(x+y)+1` e `(8x+1) - (8y+1) + 1 = 8(x-y)+1`.
- `NTSC_INLINE_NUMBER_FASTPATH=0` desliga a lane e restaura a emissão anterior.
- Fora do escopo da lane por decisão: `*` (o teste de transbordo precisa da palavra alta),
  `/` e `%` (fracionários por definição) e `+` com operando string (concatenação).

## Coerções ToInt32/ToUint32
- `ToInt32` e `ToUint32` são coerções explícitas de linguagem usadas por operadores bitwise/shift e pelo marshal FFI inteiro.
- A coerção aceita `int` imediato e `HeapKind.Number` fracionário, truncando para inteiro antes do wrap de 32 bits.
- `ntsc_number_normalize_int_runtime` não é conversor geral; ele apenas troca um heap `Number` integral por int-tag quando a representação exata permite.
- Esse suporte não amplia o contrato para semântica `f64` completa em toda a linguagem.
- Módulo ECMAScript completo para finitos enormes fora do intervalo de conversao inteiro do backend permanece fora do subset ate existir fixture dedicada.

## Exception slot
- `_ntsc_exception_value` carrega o `Value` inteiro.
- `_ntsc_exception_type` não faz mais parte do contrato efetivo.
- `throw 42`, `throw "boom"` e `throw new Error("boom")` trafegam pela mesma infraestrutura base.

## Regras operacionais
- Nova semântica dinâmica não deve nascer solta no emitter.
- Mudança de tag, subtag, header, `HeapKind` ou layout de `String` deve atualizar este documento e `ABI_SYMBOLS.md`.
- Hints como `varTypes`, `shapeHintBySlot` e `TypedMIR` podem otimizar emissão, mas não podem redefinir o contrato semântico de `Value`.

## Convenção FP interna de funções privadas
Exceção controlada ao "toda fronteira é `Value`": função PRIVADA (todas as referências são chamadas diretas) pode receber `number` em d{k}/xmm{k} e devolver em d0/xmm0, sem objeto `HeapKind.Number`. A fronteira pública (exportadas, closures, valores de função) continua `Value`. Detalhes e limites: `packages/ts-native-compiler/src/llvm/emitter/README.md`, seção "Convenção FP interna". Desliga com `NTSC_F64_ABI=0`.
