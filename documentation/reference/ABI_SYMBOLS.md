# Contrato de ABI e Símbolos

## Tipos inteiros foreign

Marshaling inteiro respeita largura e sinal: i8/u8/i16/u16 estendem corretamente,
i32 usa ToInt32 e u32 usa ToUint32. `isize/usize` usam o tamanho da palavra do
target; em LP64 preservam Numbers finitos na faixa segura IEEE-754, truncando
frações em direção a zero. Entrada unsigned negativa e valores fora da faixa
segura abortam (SIGABRT). O retorno LP64 é validado antes de virar Number.

`native:ffi` exporta `i64` e `u64` como tipos opacos distintos. Retornos desses
tipos são Values ForeignInt64 exatos e podem ser encaminhados a outra função
foreign; não admitem aritmética Number, conversão implícita ou troca signedness.
Um parâmetro `i64 | number` ou `u64 | number` declara conversão numérica de entrada
explícita, com a mesma validação de faixa. Retornos em união e parâmetros
`i64 | u64` são ambíguos e rejeitados. Aliases são resolvidos por declaração e
proveniência; declarar localmente `type i64 = number` não muda uma ABI de 32 bits
para 64. O contrato legado `jlong/JLong: bigint` permanece preservado.

ARMv7 i64/u64 são rejeitados até existir contrato de pares de registradores
AAPCS32. Canários `native_ffi_integer_width` e `native_ffi_ioctl_socket` executam
em ARM64 e x86_64 Darwin; esse aceite não estabelece execução Linux/Windows.

`native:u32` é uma API TS nominal separada do alias de parâmetro FFI `u32`.
Suas operações aritméticas e comparações são intrínsecos inline, sem novo
símbolo de ABI externo. Valores cruzam a fronteira TS como inteiros tagged;
os loads de 8/16 bits têm extensão por zero e os stores truncam para a largura;
`from` converte um Number finito, inteiro e na faixa 0..2^32-1 (`-0` vira `0`),
e `to` devolve o mesmo valor numérico. A implementação validada nesta etapa
cobre ARM64 e x86_64; ARMv7 recebe erro de compilação explícito.

### Annotation de entrada nativa

`@abi("c")` e `@abi("value", "raw-return", "raw-param")` são annotations
de funções nomeadas de topo, importadas de `native:ffi` (alias permitido).
Flags raw só são válidas em modo value. Collector e lowering compartilham o
mesmo parser/validador; o checker admite o placement somente do nó comprovado.
Um decorator vizinho desconhecido conserva o erro TS1206 do grupo inteiro,
e metadata nativa nunca remove TS2322 ou outro erro no corpo. Os canários
`abi_annotation_*` verificam essas fronteiras.

O nome público de uma `@abi("value")` é a entrada para o assembly, com os argumentos a partir do primeiro
registrador. O programa que a chama, ou a guarda como valor, usa `__ntsc_fn_<nome>`: a mesma função com o
ambiente antes dos argumentos, emitida só quando citada (`abi_value_program_call`).

Uma export da ABI C é uma função TS nomeada de topo registrada com
`abi.c(nomeDaFuncao);` como statement de topo no mesmo arquivo, em qualquer
módulo (lane de Values ou `"use raw"`). `abi` deve ser o símbolo importado de
`native:ffi` (alias de import é aceito). O compilador valida o alvo, consome o
registro na compilação e emite a entrada C; nenhum código de registro roda no
executável. Registro duplicado, função de outro módulo e uso fora do topo são
erros. `@abi("c")` foi removido em 2026-09-28: o compilador recusa e indica o
`abi.c(nome)` equivalente; `@abi` só declara a ABI de Values (`@abi("value")`).
O host de uma biblioteca acha por nome (`dlsym`, `GetProcAddress`) só o que é `abi.c`. Uma função do runtime sem `abi.c` que um host procure tem de estar
em `calledByHost` da feature dona dela: o que ninguém cita sai do binário (`pipeline/host-names.test.ts` cobra; KNOWN_ISSUES §721).
Uma função registrada é export ABI fixo: o plano de colisões de símbolos de
topo não pode renomeá-la silenciosamente; deve reportar a colisão.
Sua assinatura TypeScript aceita parâmetros `number`/`boolean` e retorno
`number`/`boolean`/`void`; `ptr` é alias numérico. Objetos e arrays são
rejeitados pelo `tsc --strict`, e floats raw são rejeitados na emissão.
O registro tipado define a fronteira ABI, não redefine os operadores de
`"use raw"`. Nesse módulo, `number` é palavra inteira na largura do alvo:
aritmética faz wrap de palavra e shifts usam o backend da palavra. Os operadores
`+=`, `-=`, `*=` e `/=` de identificadores usam as mesmas operações cruas que
`x = x + y`, sem helper `ntsc_number_*` ou boxing; o canário
`abi_raw_compound_arithmetic` cobre ARM64 e x86_64. Comparações
de ordem de `number` raw legado, `ptr`, `usize` e aliases unsigned permanecem
sem sinal; operandos com proveniência de `i32`/`isize` (inclusive variável local
inicializada por aritmética a partir deles) usam comparação com sinal. Se um
operando é ponteiro/unsigned e o outro é signed, unsigned prevalece, evitando
tratar endereço ARM32 acima de 2^31 como negativo. A aprovação por `tsc --strict` verifica sintaxe e tipos,
mas não prova equivalência de toda expressão com JavaScript `Number`; em
particular, `>>> 63` no TS mascara a contagem para 31, enquanto o raw lane
opera na palavra de 64 bits. Código que precisa da semântica TS de 32 bits deve
usar operações explícitas de `native:u32`. O canário `abi.c` compara com Node o
subset compartilhado `(i32 >> 31) & 1` para valores com e sem bit alto.

Uma função registrada com `abi.c` num módulo `"use raw"` recebe argumentos
inteiros/ponteiros como palavras nativas e devolve a palavra nativa sem
marshaling de `Value`, inclusive quando o módulo é importado por um entrypoint
TS normal. `f32/f64` e strings não pertencem a esse lane. Para invocá-la de TS,
use `foreign.addressOf` com `foreign.indirect<T>()`; uma chamada TS direta,
inclusive por alias, é erro de compilação porque seu protocolo de argumentos
inclui um env TS e valores tagueados. O canário
`scripts/compiler/check-native-abi-raw-import.ts` cobre ARM64/x86_64, inteiro acima de
29 bits, ponteiro, escrita de três valores de memória por três argumentos em
loops `for` com `++` e `--`, ausência
de helpers numéricos/boxing na função e rejeição da chamada direta. O lane da
função governa seus statements internos; o emitter não pode voltar ao lane
Value ao emitir um `for` cujo IR foi sintetizado por um pass. Incremento e
decremento de variável escalar raw operam na palavra sem unbox/box.

`const invoke = foreign.indirect<(argument: ptr) => i32>()` declara um
invocador de ABI C em tempo de compilação. `invoke(address, argument)` chama
o endereço nativo usando o mesmo marshaling de `foreign.lib().fn()`.
O endereço é o primeiro argumento do wrapper TS e não é repassado ao callee.
O chamador deve fornecer endereço válido, assinatura exata e manter vivos os
recursos nativos durante a chamada. Não cria closure nativa, thread ou registro
de callbacks; as restrições existentes de entrada no runtime continuam válidas.
O canário `native_ffi_indirect` executa funções externas e callback C ABI local,
incluindo UTF8, retorno negativo, f64 e overflow de argumentos para a pilha.

Windows x86_64 COFF mantém símbolos internos prefixados `_` e ABI SysV.
Exports públicos Windows precisam de facade Microsoft x64 ABI; detalhes em
[WINDOWS_ABI.md](WINDOWS_ABI.md).

Android/Linux x86_64 ELF serializa a convenção interna do builder para nomes
SysV sem decoração Mach-O, preservando literais e labels privados `__*`.
Shared ELF inicializa o módulo por `.init_array`, sem entrada de processo;
ARM64 e x86_64 mantêm `main` hidden e o host não deve reinicializá-lo manualmente;
símbolos privados ficam hidden para relocations RIP-relative locais. Helpers
numéricos usam `.rodata`, clocks usam `clock_gettime` e escrita usa syscall Linux.
Canário: `packages/ts-native-asm/src/arch/elf.test.ts`. O link NDK real do módulo
RN cobre arm64-v8a e x86_64; execução Android/ART é validação separada.

JNI metadata e lowering compartilham `features/jni/symbols.ts`: separadores de
classe viram `_`, underscore literal vira `_1`, e demais caracteres são codificados
por unidade UTF-16 (`_0xxxx`, incluindo `$` e pares substitutos). O canário
`native_jni_symbol_mangling.ts` cobre pacote/método com underscore e classe nested.
Contrato conforme [JNI Resolving Native Method Names](https://docs.oracle.com/en/java/javase/24/docs/specs/jni/design.html#resolving-native-method-names).

## Convenção de Símbolos

### Labels locais
- Formato: `.L.*`
- Uso: blocos internos, labels de controle de fluxo e dados locais.
- Optimizer O2 usa prefixos locais `.L_opt_*` para loops contados.
- Nunca devem receber prefixo `_` no backend.
- Moldes de literais: `.L_ntsc_array_mold_N` / `.L_ntsc_object_mold_N`, locais, em `__DATA_CONST,__const` (Mach-O) ou `.data.rel.ro` (ELF); imutáveis, fora do intervalo `_ntsc_gc_roots_start/_end` (ver ARCHITECTURE).
- No link Mach-O o `cli.ts` passa `-Wl,-x`: rótulos locais, funções internas e `.private_extern` promovido entre partes NÃO ficam na tabela de símbolos do dylib (só os exportados). `--keep-symbols` / `NTSC_KEEP_SYMBOLS=1` preserva os nomes para profilers (KNOWN_ISSUES §331).

### Símbolos globais
- Formato lógico: nome sem ponto (`main`, `ntsc_strcat`, etc).
- Em assembly Mach-O, backends convertem para `_nome`.
- Em assembly ELF, backends preservam o nome lógico sem prefixo adicional.
- `loadGlobalAddress` aceita:
  - `.L.*` (usa como está)
  - nome global sem underscore (backend aplica `_`)
  - nome já prefixado com underscore (usa como está)

### Materialização PIC de símbolos ARMv7

No modo ARM, `loadGlobalAddress`, `loadMem` e `storeMem` usam um literal próximo
com o deslocamento completo de 32 bits `symbol - (addAnchor + 8)`: `ldr`,
`add dst, pc, dst` e branch sobre `.word`. O `+8` corresponde ao PC observado
pela instrução ARM. O literal permanece a quatro bytes do PC do `ldr`, mesmo
quando o símbolo está a mais de 64 KiB em qualquer direção; referências entre
seções geram `R_ARM_REL32`, sem relocação absoluta ou endereço de carga fixo.
Só o destino é modificado, sem alterar flags, stack ou convenção de chamada.

Custo por endereço: três instruções e um literal (16 bytes), uma leitura de
literal e um branch; o antigo par MOVW/MOVT PREL seguido de ADD ocupava 12 bytes
mas clang rejeitava diferenças de endereço acima de 64 KiB. O canário
`packages/ts-native-asm/src/arch/armv7-address.test.ts` assembla símbolos a
±70.000/140.000 bytes, verifica o endereço calculado pelos bytes ELF e exige
REL32 nos três caminhos entre seções. Validação ARMv7 é compile/assemble;
execução em host ARMv7 não faz parte desse canário.

## Seções e Alinhamento
- Dados inicializados: `.section __DATA,__data`
- BSS: `.section __DATA,__bss`
- Em ELF, os equivalentes canônicos são `.section .data` e `.section .bss`.
- Alinhamento mínimo de símbolos BSS: `.p2align 4` (16 bytes)

## Convenção de Chamada

### x86_64 (System V / Darwin)
- Args: `%rdi`, `%rsi`, `%rdx`, `%rcx`, `%r8`, `%r9`
- Retorno: `%rax`
- Entrada do programa: no Linux é `main`, chamado pelo `_start` da libc (x86_64 e arm64); no macOS:
  - `_start` chama `_main`
  - syscall de saída no fim de `_start`

### arm64 (AAPCS / Darwin)
- Args: `x0` a `x7`
- Retorno: `x0`
- Entradas JNI `jint` sao valores assinados de 32 bits; o wrapper raw JNI deve aplicar sign-extension antes de boxar como `Value(number)` para preservar deltas negativos e demais inteiros Java/Kotlin.
- Entrada do programa:
  - `_start` chama `_main`
  - syscall de saída no fim de `_start`

### Chamada TS: `this` e contagem de argumentos (2026-10-01)

Uma função TS recebe `env` em `arg0` e os parâmetros a partir de `arg1`. A função
que lê o `this` da chamada (`bindsThis`) ou tem parâmetro rest (`restIndex`)
recebe também um **bloco de chamada** de duas palavras — `[0]` o `this`
(Value; `undefined` numa chamada solta), `[1]` a contagem de argumentos (Value
inteiro). Quem chama reserva o bloco na pilha ACIMA dos argumentos de pilha, e
passa o endereço num registrador que nenhum stub de linker, prólogo ou sequência
de chamada toca:

| arch | registrador | bloco |
|------|-------------|-------|
| arm64 | `x8` | 16 bytes |
| x86_64 | `%r10` | 16 bytes |
| ARMv7 | `s15` (VFP) | 8 bytes |

O bloco é passado em toda chamada por valor (closure) quando o programa tem
alguma função que o lê, e em chamada direta a uma função que o lê. O prólogo
copia as duas palavras para o próprio frame logo após `enterFrame`. Entrada
vinda de C (abi.c, ABI value, JNI) não traz bloco: essas funções não podem usar
`this` nem rest (erro de compilação).

`ntsc_apply_call(code, env, this, lista)` (helper local, só emitido quando
usado): chama uma função TS com os elementos de `lista` como argumentos — em
registradores, depois na pilha, `undefined` até o maior número de parâmetros
declarado no programa — e preenche o bloco com `this` e a contagem. Serve
`f(...xs)` e `fn.apply(t, xs)`.

## Símbolos de Runtime Reservados
- `_ntsc_apply_call` (ver acima)
- `_ntsc_exception_value`
- `_ntsc_current_jmp_buf`
- `_ntsc_strcat` — junta dois textos; se os dois têm metade solta, a do fim de um com a do começo do outro formam o caractere
- `_ntsc_utf16_units`, `_ntsc_utf16_units_any` — (endereço, bytes) → unidades UTF-16; o primeiro pede endereço múltiplo de 8 num bloco também múltiplo de 8, o segundo aceita qualquer endereço
- `_ntsc_string_seal` — conta e grava o `length` de uma string preenchida por endereço
- `_ntsc_string_out` — o texto como sai do programa: a própria string, ou uma cópia com U+FFFD no lugar de cada metade solta
- `_itoa_buf`
- `_ntsc_perf_timeval`
- `_ntsc_perf_origin_initialized`
- `_ntsc_perf_origin_mono_ns`
- `_ntsc_perf_origin_real_ns`
- `_ntsc_perf_now_runtime`
- `_ntsc_perf_time_origin_runtime`
- `_ntsc_number_add_runtime`
- `_ntsc_number_sub_runtime`
- `_ntsc_number_mul_runtime`
- `_ntsc_number_div_runtime`
- `_ntsc_number_mod_runtime` — em ARM64, dois inteiros imediatos de 0 a
  2⁵³−1 com divisor positivo permitem calcular o resto antes de criar o
  frame. A divisão usa os operandos escalados por oito e a subtração do
  produto preserva a tag do dividendo. Os demais valores seguem pela
  conversão numérica normal, inclusive múltiplos negativos com resto −0.
  Para operandos finitos com divisor não nulo, ARM64 reduz magnitudes por
  potências de dois e x86-64 repete FPREM até C2 zerar, removendo ambos os
  operandos da pilha x87 antes da próxima chamada. Isso evita arredondar o
  produto entre o quociente truncado e o divisor antes da subtração.
- `_ntsc_number_lt_runtime`
- `_ntsc_number_le_runtime`
- `_ntsc_number_gt_runtime`
- `_ntsc_number_ge_runtime` — os quatro relacionais: duas strings comparam o
  conteúdo (ordem das unidades UTF-16, depois comprimento, pela rotina local
  `L_ntsc_value_string_order`/`.L_a7_string_order`, sem libc); qualquer outro
  par vai por ToNumber (`ntsc_value_to_double`). Devolvem o booleano Value.
- `_ntsc_number_truthy_flag_runtime`
- `_ntsc_number_to_string_runtime`
- `_ntsc_value_strict_eq_runtime` — duas strings são iguais com o mesmo comprimento e os mesmos bytes (`L_ntsc_value_string_order`); uma string pode ter NUL, então nada de `strcmp` (KNOWN_ISSUES §100)
- `_ntsc_value_strict_ne_runtime`
- `_ntsc_alloc_heap`
- `_ntsc_alloc_raw`
- `_ntsc_memory_snapshot_allocations`
- `_ntsc_memory_snapshot_bytes`
- `_ntsc_memory_snapshot_heap_allocations`
- `_ntsc_memory_snapshot_heap_bytes`
- `_ntsc_memory_snapshot_raw_allocations`
- `_ntsc_memory_snapshot_raw_bytes`
- `_ntsc_memory_snapshot_live_allocations`
- `_ntsc_memory_snapshot_live_bytes`
- `_ntsc_gc_collect` — synchronous full drain; also completes an in-progress cooperative cycle
- `_ntsc_gc_collect_auto_frame()` — raw collected byte count, zero when skipped or only requested. The first frame caps the inherited threshold at 24 MiB. Subsequent frames use the scheduled live-byte threshold. All frames check 12 MiB of allocation churn independently. Cooperative hosts query `_ntsc_gc_pending` to decide whether to drain. See [frame pacing](GC_COOPERATIVE_COLLECTION.md#frame-pacing-and-memory-bounds).
- `_ntsc_gc_set_cooperative(enabled)` — raw `usize -> usize`; opt-in (`1`) makes allocator/frame pacing request-only, while `0` drains an active cycle and restores legacy synchronous behavior
- `_ntsc_gc_request` — no-arg request-only entry; returns pending status (`1`)
- `_ntsc_gc_pending` — no-arg raw `0/1` pending view
- `_ntsc_gc_phase` — no-arg raw phase: `0` idle, `1` mark-pending, `2` sweep, `3` release, `4` rebuild, `5` mark halfway
- `_ntsc_gc_live_bytes`, `_ntsc_gc_auto_threshold_bytes` — no-arg raw live-set and current auto-request threshold diagnostics
- `_ntsc_gc_step(maxWork)` — raw `usize -> usize`; returns `0` idle, `1` pending, `2` completed. Mark is one atomic unit; later work units are allocation headers (sweep/rebuild) or chunks (release or fully occupied chunk skipped in rebuild). A skipped chunk contributes to selector 13 only, never to header count 14
- `ntsc_jni_env(cell)` — `JNIEnv*` da thread que chama (`0` sem máquina Java; `cell` são 8 bytes só dela); `ntsc_jni_ready(find)` — se há máquina, com `JNI_GetCreatedJavaVMs` para a primeira volta do programa. Só em biblioteca Android que chama Java (`features/jni/runtime/vm.ts`, dona da única `JNI_OnLoad`)
- `_ntsc_gc_watch(object)` — watches the death of a managed object and returns the address of its 8-byte note, or `0` without memory; `_ntsc_gc_watch_count()` — watched objects still alive; `_ntsc_gc_watch_take()` — the note of one that died, `0` when there is none. The notes are outside of the heap and the collector never reads them; `native:object` keeps the reference of the system there and gives it back outside of the collection
- `_ntsc_gc_step_still(maxWork, entries)` — the same for a host with nothing else to do: the mark goes in pieces of `maxWork` words. `entries` is how many times the program was entered for this call (1 from a host, 0 from a loop inside it); if it was entered more than that since the last piece, the mark starts again
- `_ntsc_host_entries` — how many times the system entered the program (`abi.c` and `jni.method` wrappers, counted by `ntsc_host_entered`, atomic)
- `_ntsc_gc_telemetry(selector)` — raw selector view of the last/current cycle phase timing and work counters (`1..14`; unknown selectors return `0`)
- `_ntsc_gc_last_mark_us`, `_ntsc_gc_last_sweep_us`, `_ntsc_gc_last_release_us`, `_ntsc_gc_last_rebuild_us` — no-arg raw phase timing getters
- `_ntsc_gc_last_root_words`, `_ntsc_gc_last_mark_values`, `_ntsc_gc_last_marked_allocations`, `_ntsc_gc_last_mark_slots`, `_ntsc_gc_last_sweep_headers`, `_ntsc_gc_last_dead_headers`, `_ntsc_gc_last_release_chunks`, `_ntsc_gc_last_released_chunks`, `_ntsc_gc_last_rebuild_chunks`, `_ntsc_gc_last_rebuild_headers` — no-arg raw work getters
- `_ntsc_gc_expando_take()` — raw address of the first descriptor of the dead objects that gained keys (linked by `descriptor - 16`), or `0`; the list becomes the caller's. The sweep only fills it after the first call
- `_ntsc_gc_cycles`
- `_ntsc_gc_collected_bytes`
- `_ntsc_gc_roots_start` — start of the module variables: the constant data (literals, shapes, numbers) is outside the roots
- `_ntsc_gc_roots_end`
- `_ntsc_gc_register_root_range` — register a contiguous C-managed range holding live TS Values as a GC root (P1.B/B5)
- `_ntsc_gc_unregister_root_range`
- `_ntsc_gc_register_root_range_raw(start, bytes)` — raw pointer/`usize` companion for native FFI hosts; returns `1` when the range was registered/updated and `0` on invalid input/capacity exhaustion
- `_ntsc_gc_unregister_root_range_raw(start)` — raw pointer companion; returns `1` when the range existed and was removed, otherwise `0`
- `_ntsc_map_new`
- `_ntsc_map_set`
- `_ntsc_map_get`
- `_ntsc_map_has`
- `_ntsc_map_delete`
- `_ntsc_map_clear`
- `_ntsc_map_size`
- `_ntsc_map_entries`
- `_ntsc_map_keys`
- `_ntsc_map_values`
- `_ntsc_map_iter_next`
- `_ntsc_time_now_native`
- `_ntsc_time_nan_native`
- `_ntsc_time_parse_native`
- `_ntsc_time_to_iso_native`
- `_ntsc_time_to_utc_string_native`
- `_ntsc_time_to_local_string_native`
- `_ntsc_time_to_date_string_native`
- `_ntsc_time_to_time_string_native`
- `_ntsc_time_to_locale_string_native`
- `_ntsc_time_to_locale_date_string_native`
- `_ntsc_time_to_locale_time_string_native`
- `_ntsc_time_get_part_native`
- `_ntsc_time_get_timezone_offset_native`
- `_ntsc_time_utc_from_parts_native`
- `_ntsc_time_local_from_parts_native`
- `_ntsc_get_property`
- `_ntsc_set_property`
- `_ntsc_get_index`
- `_ntsc_get_property_at` (arg2: endereço das duas palavras do lugar) e `_ntsc_set_property_at` (arg3): respondem e ensinam a forma ao lugar
- `_ntsc_array_grow` (lista, lugares pedidos): espaço novo com o dobro da capacidade, no mínimo 4 e no mínimo o pedido; o que a lista ainda não preencheu fica zerado, porque o coletor lê o espaço até o fim. Emitido só quando algum ponto do programa faz uma lista crescer.
- `_ntsc_text_join` (pedaço, pedaço, ...): os pedaços um depois do outro, num texto só. Recebe até seis, o que couber nos registradores de argumento (quatro no Windows); os que faltam, sempre no fim, vão zero. Um pedaço que é a resposta inteira volta como está. Só em 64 bits, e só no programa que soma três textos ou mais.
- `_ntsc_string_append` (texto, parte): `texto + parte`. Um texto com a marca `STRING_FLAG_GROWING` (bit 2 de flags) recebe os bytes no fim, num bloco que dobra quando enche, e é a resposta; qualquer outro dá um texto novo, marcado. Só o emissor chama, no `Assignment` marcado `append` (IR_SPEC).
- `_ntsc_string_settle` (texto): o mesmo texto sem a marca; o que sobra de mais de 48 bytes e de um quarto do texto é devolvido. Nenhum texto com a marca sai da variável que o monta. Os dois são emitidos só quando algum ponto do programa monta um texto em laço.
- `_ntsc_method_environment` (método, receptor): o ambiente de um método de classe; o próprio receptor quando a função tem `ReceiverEnvironment`
- `_ntsc_method_object` (código, ambiente, flags): a função de um método de classe, com o lugar do `super` em `undefined`. Emitido só quando o programa cria uma.
- `_ntsc_trap_not_function` (arg0: string estática da mensagem, só com try/throw no programa; nunca retorna: lança `TypeError` ou aborta com exit 1)
- `_ntsc_timer_reserve_runtime`
- `_ntsc_timer_arm_runtime`
- `_ntsc_timer_cancel_runtime`
- `_ntsc_timer_refresh_runtime`
- `_ntsc_timer_pop_ready_runtime`
- `_ntsc_timer_wait_ready_or_empty_runtime`
- `_ntsc_timer_active_count_runtime`
- `_ntsc_timer_shutdown_runtime`
- `_ntsc_timer_wait_ready_host`
- `_ntsc_timer_shutdown_waiters`
- `.L_ntsc_shape_*`

## Objetos, funções e módulos nativos (2026-10-02)

- `ntsc_object_add_key_runtime(objectAddress, keyAddress) -> index` (ABI
  `value`, `features/objects/runtime/expando.ts`): acrescenta a chave (string
  C terminada em NUL) a um objeto Object/Error e devolve seu índice no
  descritor próprio do objeto. Chamada por `ntsc_set_property` quando o shape
  não tem a chave. Existe só em executável que escreve por receptor com
  assinatura de índice ou que chama `__ntsc_json_plain_set_property_api` ou
  `__ntsc_json_set_property_api` (o `Object.assign` e o spread de objeto).
  Ao gravar por nome uma chave que tem bit de presença (campo opcional de um
  layout tipado), `ntsc_set_property` também liga o bit, como faz a escrita do
  campo. Descritor dinâmico: `descriptor - word` = buffer dos
  valores externos (um Value por chave acrescentada); a partir de `descriptor`,
  o formato do shape estático (contagem, pares `(keyPtr, keyObject)`, ponteiro
  da tabela de presença e a tabela, com `-1` para as chaves acrescentadas).
  Índice `>= size` do header = valor externo.
  Antes do descritor, por palavra: `- 4` diferente de 0 se um lugar do programa aprendeu o endereço (nunca é devolvido), `- 3` bloco do descritor
  que este substituiu, `- 2` a palavra mágica, `- 1` os valores externos (a palavra antes deles é o buffer que eles substituíram).
  A chave de um nome privado (`__ntsc_#x@<classe>`) tem `keyObject` 0: o acesso por texto a acha, e `__ntsc_json_object_keys_api` a pula (esse
  pulo só é emitido em programa que tem algum nome privado).
  O par de `get b`/`set b` de um object literal são duas chaves vizinhas: `__ntsc_get_b`, com `keyObject` = "b", e `__ntsc_set_b`, com `keyObject` 0.
- `ntsc_object_accessor_pair(object, key) -> endereço do par | 0`, `ntsc_object_accessor_slots(object, key)` (a mesma, com ABI C, para o `delete`), `ntsc_object_accessor_name(object, key)` (palavras cruas,
  `features/objects/runtime/accessor-pair.ts`), `ntsc_object_accessor_get(object, getter)`, `ntsc_object_accessor_set(object, setter, value)` e
  `ntsc_object_accessor_no_setter(key)` (TS, ABI de Value, `runtime/accessors.ts`): `ntsc_get_property`,
  `ntsc_set_property` e `ntsc_has_property` as chamam depois de nenhum lugar ter o nome, só em programa que escreve `get`/`set` em object literal.
- `__ntsc_object_delete(target, key) -> true` (TS, `expando.ts`): o `delete`
  (KNOWN_ISSUES §114). Remove do descritor próprio uma chave acrescentada
  (descritor novo, valores externos seguintes uma casa abaixo; o trocado
  espera a morte do objeto). Desliga o bit de presença de campo
  opcional, ou põe `undefined` em chave do shape estático. Tecido em executável
  que usa `delete`.
- `__ntsc_fnval_<n>_<nome>` (BSS, 8 bytes): o objeto-função único de uma
  função de topo usada como valor; criado no primeiro uso. Fica na faixa de
  raízes do GC.
- `__ntsc_default_<arquivo>_<hash>`: binding do `export default <expressão>`
  de um módulo.
- `__ntsc_mem_value_address_native(value)` (intrínseco): endereço de um Value
  de heap como inteiro com tag (os runtimes leem headers com `mem.*`).
- `__ntsc_mem_heap_block_native(bytes)` (intrínseco): bloco novo do heap com esse
  tamanho, header incluído, como Value. Quem pede o preenche inteiro antes de
  alocar outra coisa. Usado por `__ntsc_object_twin`.
- `native:process`: `__ntsc_process_run_loop` (laço de eventos, no fim do
  `main` do executável, no lugar de `__ntsc_timers_run_until_idle`),
  `__ntsc_process_finish` (`exit` e término), `__ntsc_process_queue_tick`,
  `__ntsc_process_drain_jobs`, `__ntsc_loop_watch`/`__ntsc_loop_unwatch`/
  `__ntsc_loop_set_ref` (observadores de descritor; a plataforma os registra no
  kernel por `__ntsc_process_os_watch` e espera por `__ntsc_process_os_wait`, com
  kqueue no macOS e `poll(2)` no Linux/Android), `__ntsc_tcp_*` (camada TCP e
  AF_UNIX, tecida sob demanda; pipes por `__ntsc_tcp_listen_unix`/
  `__ntsc_tcp_connect_unix`/`__ntsc_tcp_is_unix`/`__ntsc_tcp_unlink`). Os ganchos fracos `__ntsc_process_hook_*` recebem
  corpo do transform da feature quando o runtime de async/timers existe.
- `native:assert`/`native:http`: nomes de topo `__ntsc_assert_*`/`__ntsc_http_*`,
  exportados com os nomes do Node (o escopo de topo do programa é global).
- `ntsc_process_uncaught_runtime(error)` (ABI `value`, `native:process`):
  chamada pelo trap `ntsc_trap_uncaught_exception` com `_ntsc_exception_value`
  quando o runtime existe; leva a exceção ao `'uncaughtException'` (e roda o
  laço) ou ao stderr e `exit(1)`. Não retorna.
- `ntsc_async_uncaught_place_runtime()` (ABI `value`, `native:async`): a linha que o trap escreve sob o erro quando ele veio de uma promise que ninguém
  tratou (`    in a promise that nothing handled, at src/api.ts:12`), ou `""`. Só existe quando o runtime de async existe.
- `ntsc_number_format_runtime(x)` / `ntsc_number_format_console_runtime(x)`
  (ABI `value`, `features/globals/runtime/number-format.ts`, em executável e biblioteca):
  Number::toString de um double (dígitos mínimos de ida e volta, layout do JS);
  o console imprime `-0`. O emitter chama para todo double e para inteiro
  taggeado com |n| >= 10^15; abaixo disso fica `ntsc_number_to_string_runtime`.
- `__ntsc_timers_phase_begin`/`__ntsc_timers_phase_next`/`__ntsc_timers_phase_active`/
  `__ntsc_timers_phase_wait`: fase de timers do laço do `native:process`;
  `__ntsc_process_set_immediate`/`__ntsc_process_clear_immediate`: fila da fase check.
- `__ntsc_math_pow` (runtime de globais): o operador `**` e `Math.pow`.
- `native:url`: nomes de topo `__ntsc_url_*`, exportados com os nomes do Node.
- `native:child_process`: nomes de topo `__ntsc_cp_*`, exportados com os nomes do
  Node; chamadas de sistema em `__ntsc_cp_os_*` (`cp-os.<plataforma>.ts`). Do
  `native:process` usa `__ntsc_loop_watch_child`/`__ntsc_loop_set_child_ref` (fim do
  filho no laço; `__ntsc_process_os_watch_child` registra `EVFILT_PROC` no kqueue) e
  `__ntsc_process_env_pairs`; no filho de `fork`, `__ntsc_process_install_ipc`/
  `__ntsc_process_set_connected`/`__ntsc_process_emit_event`/`__ntsc_process_env_clear`,
  chamados de `__ntsc_cp_fork_child` pelo gancho fraco `__ntsc_process_hook_ready`; do
  `native:net`, `__ntsc_net_adopt_pipe`.
- `native:os`: nomes de topo `__ntsc_os_*`; chamadas de sistema em `__ntsc_os_os_*`.
- `native:tls`: nomes de topo `__ntsc_tls_*`, exportados com os nomes do Node, e
  em cru `__ntsc_tls_TLSSocket`/`__ntsc_tls_Server`/`__ntsc_tls_connect` (para o
  `native:https`). Estende os crus `__ntsc_net_Socket`/`__ntsc_net_Server` do
  `native:net`. O núcleo (`runtime/core`) usa nomes de módulo comuns (`Bytes`,
  `ClientHandshake`, `ServerHandshake`, `Tls13Traffic`...), sem prefixo: entra por
  import relativo do próprio runtime, sem nome de topo exportado. Em cru também
  `__ntsc_tls_ServerContext` (certificado, chave, ALPN e o embrulho de cada
  conexão aceita, usado pelo `tls.Server` e pelo `https.Server`).
- `__ntsc_layout_is_native<T>(v)` (`native:ts`, intrínseco): booleano, `v` é objeto do heap com o shape do layout de `T`, sem leitura por nome; usado pelos predicados de `native:set`/`native:map` (KNOWN_ISSUES §178).
- `native:globals`: `__ntsc_encode_uri_component`, `__ntsc_encode_uri`, `__ntsc_decode_uri_component`, `__ntsc_decode_uri`, para onde o lowering leva os globais `encodeURIComponent`/`encodeURI`/`decodeURIComponent`/`decodeURI` da lib (KNOWN_ISSUES §180).
- `native:string`: `__ntsc_string_utf8_sequence(text, index)` e `__ntsc_string_well_formed_utf8(text)`, a cópia única da validação de UTF-8 (o `Buffer#toString` utf8, o `decodeURIComponent` e o `unescape` do querystring usam).
- `native:async`: `__ntsc_queue_microtask` (`runtime/microtask.ts`, para onde o lowering leva o global `queueMicrotask`) e `__ntsc_async_enqueue_callback(callback)` (um callback na fila de microtarefas) (KNOWN_ISSUES §182).
- `native:dns` (KNOWN_ISSUES §192): `__ntsc_dns_lookup` (o `dns.lookup`, cru para o `native:net`), `__ntsc_dns_promises_lookup`, `__ntsc_dns_exception` (o DNSException do Node).
- `native:dgram` (KNOWN_ISSUES §268): `__ntsc_dgram_*` (o runtime, `features/dgram/runtime/index.ts`) e `__ntsc_udp_*`/`__NTSC_UDP_*` (as chamadas de sistema, `runtime/udp.ts` e `udp-os{,.linux,.macos,.android}.ts`: `open`, `bind`, `connect`, `disconnect`, `send`, `recv`, `recv_address`, `name`, `peer_address/port/family`, `buffer_size`, `close`, `last_error`, `error_code`); `native:buffer` exporta para ele `__ntsc_buffer_from_native(address, length)` (um `Buffer` com a cópia dos bytes de um endereço nativo) e `__ntsc_buffer_view_address(view)` (o endereço do primeiro byte de uma view, para `sendto` sem cópia).
- `native:process`, camada TCP (`runtime/tcp.ts`): `__ntsc_tcp_resolve(host, family, flags, addresses, families)` (getaddrinfo), `__ntsc_tcp_resolve_error_name` (o nome libuv do status), `__ntsc_tcp_ai_addrconfig`/`_v4mapped`/`_all` (as flags do sistema), `__ntsc_tcp_etimedout`, e os validadores `__ntsc_tcp_is_ipv4_text`, `__ntsc_tcp_is_ipv6_text`, `__ntsc_tcp_is_ip` que o net e o dns usam. Opções de socket e `listen({ fd })` (KNOWN_ISSUES §261): `__ntsc_tcp_set_no_delay(fd, enable)`, `__ntsc_tcp_set_keep_alive(fd, enable, delaySeconds)`, `__ntsc_tcp_listen_fd(fd, backlog)` (-2 com o erro em `__ntsc_tcp_last_error`), `__ntsc_tcp_enotsock()`; por plataforma, as constantes `__NTSC_TCP_IPPROTO_TCP`/`_TCP_NODELAY`/`_SO_KEEPALIVE`/`_KEEPIDLE`/`_KEEPINTVL`/`_KEEPCNT`/`_ENOTSOCK`. Por plataforma (`tcp-os.*.ts`): `__ntsc_tcp_os_addrinfo_addr_offset`/`_next_offset` (struct addrinfo BSD ou glibc), `__ntsc_tcp_os_eai_name`, `__ntsc_tcp_os_ai_*`, `__ntsc_tcp_os_etimedout` (funções, não constantes: outro runtime as lê na sua inicialização).
- `native:globals`: `__ntsc_string_of`/`__ntsc_boolean_of` (`String`/`Boolean` como valor, KNOWN_ISSUES §187); `__ntsc_aggregate_error_init(errors, error)`, para onde o lowering leva `new AggregateError(errors, message)` (KNOWN_ISSUES §193).
- `native:querystring`: `__ntsc_querystring_parse`, `__ntsc_querystring_stringify` (nomes crus que o `native:url` importa, de `runtime/core.ts`), `__ntsc_querystring_escape`, `__ntsc_querystring_unescape`, `__ntsc_querystring_unescape_bytes`, `__ntsc_querystring_unescapeBuffer` e o estado `__ntsc_querystring_state` (o objeto do módulo, lido na hora da chamada).
- `native:events`, runtime do EventTarget (KNOWN_ISSUES §201): as classes `__ntsc_events_Event`, `__ntsc_events_CustomEvent`, `__ntsc_events_EventTarget`, `__ntsc_events_DOMException`, `__ntsc_events_AbortSignal`, `__ntsc_events_AbortController` (os globais do Node, pelo lowering do identificador livre), `__ntsc_events_abort_signal`, `__ntsc_events_target_listeners` e as primitivas do sinal `__ntsc_events_signal_state`/`_reason`/`__ntsc_events_on_abort`. Ganchos fracos preenchidos pela feature events: `__ntsc_events_hook_target_listeners` (`getEventListeners`) e `__ntsc_stream_hook_signal_state`/`_signal_reason`/`_on_abort`.
- `native:errors` (interno, sem d.ts): `__ntsc_errors_received` (o `determineSpecificType` do Node) e `__ntsc_errors_inspect_string`, a cópia única que buffer, path, fs, net, http e tls importam (KNOWN_ISSUES §174); `__ntsc_errors_json_string` (o `JSON.stringify` de uma string) e os construtores dos validadores do Node, `__ntsc_errors_invalid_arg_type(name, expected, value)`, `__ntsc_errors_invalid_arg_value(name, inspected, reason?)` e `__ntsc_errors_out_of_range(name, range, value)` (KNOWN_ISSUES §195).
- `native:tls` também: `__ntsc_tls_bundled_roots` (`runtime/root-certificates.ts`, gerado) e, do `native:fs`, o cru `__ntsc_fs_readFileSync` (para `NODE_EXTRA_CA_CERTS`).
- `native:https`: nomes de topo `__ntsc_https_*`, exportados com os nomes do Node.
  Usa do `native:http` os crus `__ntsc_http_Agent`, `__ntsc_http_ClientRequest`,
  `__ntsc_http_Server`, `__ntsc_http_connection_listener` e
  `__ntsc_http_copy_options`; sobrescreve `__ntsc_on_connection` (gancho de
  conexão do `http.Server`) e `__ntsc_new_agent` (o `agent: false` do
  `ClientRequest`).
- `native:http2` (KNOWN_ISSUES §208): nomes de topo `__ntsc_http2_*`, exportados
  com os nomes do Node, e crus `__ntsc_http2_ClientHttp2Session`,
  `__ntsc_http2_ClientHttp2Stream`, `__ntsc_http2_Http2Server`,
  `__ntsc_http2_Http2SecureServer`. O motor e o núcleo (`runtime/core/`) usam
  nomes sem prefixo com classes `Http2Engine*` e funções `h2e*`/`H2E_*`; o
  núcleo de quadros exporta `frameRead32`/`frameWrite32` (o TLS já tem
  `read32`/`write32` de outra assinatura, e nomes de runtime são um escopo
  plano). Usa do `native:http` os crus `__ntsc_http_is_token`,
  `__ntsc_http_utc_date` e `__ntsc_http_connection_listener` (o http também
  exporta cru `__ntsc_http_STATUS_CODES`); do `native:stream`,
  `__ntsc_stream_is_readable`/`_is_writable` (getter de outro runtime não é
  alcançável por leitura de campo); do `native:fs`, `__ntsc_fs_open`/`fstat`/
  `readSync`/`close`/`closeSync` (`respondWithFile`).
- Classe de topo de módulo: a função `__class_construct_<Nome>_<id>`
  (`__ntsc_fn___class_construct_*` no assembly) e o slot `__construct` do
  objeto da classe, o último (KNOWN_ISSUES §210).
- `native:fs`: nomes de topo `__ntsc_fs_*`, exportados com os nomes do Node; as
  chamadas de sistema em `__ntsc_fs_os_*` (`fs-os.<plataforma>.ts`).
- `native:path`: nomes de topo `__ntsc_path_*`, exportados com os nomes do Node
  (`path.posix`); lê o diretório atual por `__ntsc_process_cwd` (`native:process`).

## Kernels `native:crypto` (helpers locais, 2026-09-28)

`crypto.*` de `native:crypto` vira chamada a um helper assembly emitido só quando
usado, com rótulo **local** ao arquivo (sem `.globl`): `ntsc_crypto_has_aes`,
`ntsc_crypto_has_sha256`, `ntsc_crypto_aes128_expand_key`,
`ntsc_crypto_aes128_encrypt`, `ntsc_crypto_aes128_ctr`, `ntsc_crypto_ghash`,
`ntsc_crypto_sha256_blocks` (com `_` no Mach-O e no x86_64). Os operandos chegam
crus nos registradores de argumento (ponteiro via `emitForeignPointerToRaw`,
comprimento via unbox), no máximo quatro por kernel para caber no AAPCS32; `has*`
devolve 0/1 cru que o emissor encaixota como boolean, os demais devolvem
`undefined`. Os helpers são folha: escrevem só registradores caller-saved (no
ARM64, x0–x15 e v0–v7/v16–v31; no x86_64, `rbx` do `cpuid` é salvo) e o rascunho
de bloco parcial na pilha é zerado antes do retorno. Tabelas (`K` do SHA-256,
nibbles do `pshufb`) ficam em `__TEXT,__const`/`.rodata`, nunca em seção de
C-string. ARM64 Linux/Android detecta por `getauxval(AT_HWCAP)`; x86_64 por
`cpuid` folha 1 (AES, PCLMULQDQ, SSSE3, SSE4.1); o x86_64 não tem kernel de
SHA-256 e o ARMv7 não tem nenhum — `has*` devolve 0 e o kernel é `ud2`/`udf`.
Contrato completo em `packages/ts-native-compiler/src/features/crypto/README.md`.

## Intrínsecos reservados do compiler (sem símbolo global estável)
- `__ntsc_error_with_message_native` (`new Error(expr)` com mensagem não-literal)
- `__ntsc_mem_word_bytes_native` (`mem.wordBytes()`)
- `__ntsc_crypto_*_native` (`native:crypto`)
- `__ntsc_string_length_native`
- `__ntsc_string_byte_at_native`
- `__ntsc_string_from_code_unit_native`
- `__ntsc_string_*_api`
- `__ntsc_json_stringify_api`
- `__ntsc_json_stringify_extended_api`
- `__ntsc_json_parse_api`
- `__ntsc_json_parse_reviver_api`
- `__ntsc_json_parse_typed_native`
- `__ntsc_json_parse_schema_*`
- `__ntsc_json_clone_schema_*`
- `__ntsc_json_quote_string_api`
- `__ntsc_json_stringify_fail_api`
- `__ntsc_json_get_property_api`
- `__ntsc_json_set_property_api`
- `__ntsc_json_get_index_api`
- `__ntsc_json_set_index_api`
- `__ntsc_json_other_kind_api`, `__ntsc_json_missing_field_api`, `__ntsc_json_refused_field_api` (a recusa de uma leitura tipada, com o caminho) e `__ntsc_json_field_names` (os campos das formas do programa)
- `__ntsc_json_*_cursor_api` (o cursor de um `JSON.parse<T>`; `skip_value` passa por um campo que o `T` de um `JsonReader` não cita)
- `__ntsc_json_reader_*` (um por forma lida; `__ntsc_json_reader_api` recusa a falta dele)
- `__ntsc_array_push_native`
- `__ntsc_array_pop_native`
- `__ntsc_timer_reserve_native`
- `__ntsc_timer_arm_native`
- `__ntsc_timer_cancel_native`
- `__ntsc_timer_refresh_native`
- `__ntsc_timer_pop_ready_native`
- `__ntsc_timer_wait_ready_or_empty_native`
- `__ntsc_timer_active_count_native`
- `__ntsc_timer_shutdown_native`
- `__ntsc_async_alloc_frame`
- `__ntsc_frame_load`
- `__ntsc_frame_store`

Observação:
- o catálogo importável desses intrínsecos vive em `native:ts`, documentado em `documentation/reference/NATIVE_TS_API.md`;
- `ABI_SYMBOLS.md` continua sendo a fonte de verdade para nomes reservados e estabilidade de símbolo.
- O contrato FFI atual suporta stack args para overflow GP/FP e diferencia `string` utf8 de ponteiro de objeto `String` TS. APIs C que esperam objeto `String` TS devem ser declaradas com alias explicito; APIs C que esperam `const char*` continuam usando `string`.
- Retornos FFI declarados como `i32`/`integer` devem ser normalizados para 32 bits assinados antes de boxar como `Value`, para preservar retornos C como `-1` e `INT32_MIN`.
- Probes diagnosticos que precisem de evidencia causal devem manter campos correlacionaveis (`stage`, `field`, `rowId`, `seq`, `frameId`) e validar roundtrip sintetico antes de medir comportamento real. Escala fixa para valores fracionarios (`value * 1000`) continua permitida por legibilidade, mas o valor escalado deve cruzar FFI como `i32` somente depois da conversao segura `Value -> ToInt32`.
- `ntsc_number_normalize_int_runtime` / `__ntsc_number_normalize_int_native` apenas normaliza heap `Number` integral para int-tag quando a representacao exata permite; ele nao substitui conversao geral `ToInt32`.
- `ntsc_number_from_value_runtime` converte o valor anterior de ++/-- para Number: undefined vira NaN, null/false viram zero, true vira um; Numbers já canônicos são preservados. Não aloca nem chama helpers. Não altera o decoder Value→double nem promete coerção geral de strings/objetos.
- `ntsc_value_to_i32_runtime` e `ntsc_value_to_u32_runtime` sao helpers internos do runtime numerico usados pelo emitter para bitwise e marshal FFI inteiro quando o operando TS pode ser heap-double fracionario.

Observação:
- intrínsecos `native:string` são reconhecidos e expandidos pelo emitter; o contrato estável externo continua sendo a feature `native:string`, não símbolos globais do runtime.

Observação:
- intrínsecos/helpers `native:json` são reservados para o caminho canônico de `JSON.stringify`/`JSON.parse`; o contrato estável externo continua sendo a feature `native:json`, não símbolos globais do runtime.
- o overload estendido de `JSON.stringify` usa `__ntsc_json_stringify_extended_api`; `JSON.parse(text, reviver)` usa `__ntsc_json_parse_reviver_api`.
- o caminho tipado atual de `JSON.parse<T>` usa `__ntsc_json_parse_typed_native` como bridge de ABI e pode gerar helpers `__ntsc_json_parse_schema_*` / `__ntsc_json_clone_schema_*` para o schema fechado, além dos helpers/runtime `__ntsc_json_parse_*_api` compartilhados do scanner.

Observação:
- `tsNativeAppRouter` V1 é tratado como feature de alto nível sem novos símbolos reservados; o contrato atual restringe-se a dados de rota compilados no fluxo de código e não estende a tabela de ABI/`ntsc_*` estáveis nesta fase.

Observação:
- `structuredClone` não tem símbolo público. Um programa que o chama tem `ntsc_clone_pack(array) -> mensagem` e `ntsc_clone_unpack(mensagem, array, todos)`, e as entradas `ntsc_threads_heap`, `ntsc_threads_raw` e `ntsc_threads_add_key` que o `message.ts` usa, mesmo sem threads.
- `native:threads` não tem símbolo público. O sufixo `__thread` é reservado: a cópia de uma função para as threads se chama `<função>__thread`, é local ao arquivo e só existe em programa que usa `native:threads`. No programa de `ts-native dev`, a cópia que uma troca traz se chama `<função>__thread<n>`, e a tabela dela, `ntsc_threads_table_<n>`. Os nomes `__ntsc_threads_*` são do runtime da feature e podem mudar.

Observação:
- `native:timers` V1 reserva os símbolos `ntsc_timer_*_runtime` para a ponte entre o runtime TS e o TimerKernel C interno. O kernel usa `pthread`, mutex, condvar e clock monotônico como detalhe de implementação da feature, sem expor esses primitives para app code.
- `ntsc_timer_wait_ready_host` e `ntsc_timer_shutdown_waiters` são helpers de host para artifacts `shared`/UI: o waiter nativo bloqueia até haver timer pronto ou shutdown e o host apenas agenda o próximo frame/tick. Callback TS continua restrito ao runtime thread por `ntui_tick`/drain.
- `ntsc_host_wait_start`, `ntsc_host_wait_next` e `ntsc_host_wait_main` são do runtime de `native:process` num artifact `shared` que vigia descritores: a thread que dorme até um deles ficar pronto e chama `ntsc_timer_signal`. O host não os chama.
- Os intrínsecos `__ntsc_timer_*_native` pertencem ao catálogo `native:ts`, mas a surface pública recomendada é `native:timers`. App code não deve chamar os intrínsecos diretamente para bypassar a tabela TS de callbacks.

Observação:
- intrínsecos `__ntsc_array_*_native` são gerados por `features/array/resolve-pass.ts` e expandidos inline pelo emitter (`emitNativeArrayPush`/`emitNativeArrayPop`); não geram símbolos globais no assembly final.

Observação:
- `native:ffi` não reserva símbolos globais próprios no ABI do core.
- `native:jni` não reserva prefixo próprio de símbolo; no path decorator-first ele sintetiza exports `Java_*` a partir de `@jni.class(fqcn)` + `@jni.method(...)`, preservando o ABI JNI estável no artifact compartilhado.
- wrappers top-level gerados para `foreign.lib(...).fn<T>(...)` usam símbolos internos `__ntsc_ffi_*`; o nome declarado pelo usuário permanece como binding no módulo TS.
- o compilador gera wrappers para `foreign.table("jni", ...).fn<T>(...)` ou usa a API decorator-first (`@jni.class`/`@jni.method`) para exports diretos; o nome declarado pelo usuário permanece como binding no módulo TS.
- o símbolo externo (`malloc`, `FindClass`, etc.) continua pertencendo à biblioteca/tabela estrangeira; o compilador apenas emite `call(symbol)` ou `callReg(slot)` compatível com o target.
- em `--platform=android --artifact=shared`, a direção documental do host do exemplo web agora é TS-first no caminho principal, com `@jni.class`/`@jni.method` como surface da ABI emitida; `Java_*` continua sendo ABI gerada pelo compilador. `CMake` pode permanecer como linker/integrador, mas o host C manual não faz mais parte do caminho principal.
- `scripts/generate/generate-jni-bindings.ts` e `packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts` existem para acelerar essa migração e manter o catálogo de slots JNI no lado TS.
- entradas da JNI table não recebem símbolo global próprio; quando app code usa `foreign.table("jni", { receiver })`, o acesso acontece por slot de `JNIEnv*` via catálogo gerado.
- no contrato JNI V1, `JavaVM*`, `JNIEnv*`, `jobject`, `jclass`, `jstring` e `const char*` vindo de `GetStringUTFChars` são tratados como ponteiros/handles opacos.
- ownership de `NewGlobalRef/DeleteGlobalRef`, `DeleteLocalRef` e do par `GetStringUTFChars/ReleaseStringUTFChars` é manual; wrappers FFI com retorno `utf8` copiam bytes para `String` TS e não fazem `ReleaseStringUTFChars` automaticamente.
- planner de layout FFI, callback registry e callback selftest permanecem fora do ABI ativo; eles só travam invariantes preparatórias enquanto `.var<T>(...)`, layouts foreign, arrays automáticos e callbacks retidos seguem abertos.

Observação:
- no modo de artifact compartilhado (`shared`), funções top-level exportadas podem gerar símbolos globais estáveis para integração host-runtime (`registerExportedSymbolPrefix`);
- símbolos internos do mesmo artefato permanecem locais para manter o link PIC/compartilhado do target.
- o link final de targets não-host continua externo ao CLI e deve ser feito pelo toolchain da plataforma.

Observação:
Observação:
- `native:date` é externo e instalável; símbolos `__ntsc_date_*` pertencem ao pacote da feature e não ao contrato mínimo reservado do core.

## Contrato de Value/Heap
- O contrato canônico de `Value` e header de heap é descrito em `VALUE_ABI.md`.
- Nesta fase, o subset heap efetivo usa:
  - `kind @ +0`
  - `flags @ +8`
  - `shape @ +16`
  - `size @ +24`
  - payload a partir de `+32`
  - numa função, `size` é sempre 0 (`FUNCTION_SLOTS`): ele conta propriedades guardadas dentro do objeto, e as palavras de uma função são o código e o que ela fecha, contadas pelo tamanho da alocação
- Kinds efetivos do runtime core:
  - `1 = Object`
  - `2 = Array`
  - `3 = Function`
  - `4 = Error`
  - `5 = String`
  - `6 = Number`
- `Value` efetivo:
  - `ref` com bits baixos `000`
  - `int` com bits baixos `001`
  - imediatos `undefined/null/false/true` com bits baixos `010`
- Exceções:
  - `_ntsc_exception_value` carrega o `Value` inteiro
  - `_ntsc_exception_type` saiu do contrato efetivo
- Slots de frame:
  - o emitter usa slots namespaced por função (`frame:<slotKey>:<offset>`) para evitar colisão semântica em mapas globais de hints/tipos.
- Mudança de layout efetivo de objeto/array/função deve atualizar este documento e `VALUE_ABI.md`.
- No caminho tipado (`TS Native Strong`):
  - campos são acessados por offset fixo via `loadFieldSlot/storeFieldSlot`;
  - campos opcionais usam bitmap de presença em words de 64 bits no payload, com operações `testPresenceBit/setPresenceBit/clearPresenceBit`.

## Regras Operacionais
- Mudança em naming/alinhamento de símbolos exige atualização deste documento e do `check:compiler`.
- Mudanças de símbolo geradas por `ts-native-asm` devem documentar símbolo novo aqui.
- Camada de `value-tags` do emitter implementa o contrato efetivo de `Value`; mudanças de truthiness/nullish ou de codificação de valor devem atualizar este documento.

### iOS ARM64 shared

`ios` e `ios-simulator` usam a ABI Apple ARM64/Mach-O: símbolos C com prefixo `_`,
GC TS e shims Apple existentes, inicialização explícita via `main` pelo host.
O target é preservado em `.build_version` (`ios` ou `iossimulator`), incluindo
`iosDeploymentTarget` (default `15.1`). Não se deve montar assembly iOS com
triple macOS; use o triple/SDK correspondentes também ao integrar o `.s` em um host.

O wrapper de `abi.c` classifica `i32` como inteiro assinado C: converte a palavra
recebida para Value no corpo e devolve inteiro cru. Na lane de Values, palavras
entram por `boxWordValue` (no ARMv7 uma palavra acima de 2^28 vira Number em vez
de perder os bits altos) e um retorno `usize`/ponteiro volta à palavra crua — antes
saía o Value taggeado em todos os alvos (`abi_c_word_params`). `f32`/`f64` entram e saem pelos
registradores FP, com Value numérico no corpo; ponteiros continuam handles opacos.
O canário `ios_shared_abi.ts` cobre aritmética de i32 negativo e mistura i32/f64.
Para execução no simulator já bootado:
`NTSC_IOS_SIMULATOR_UDID=<udid> bun test packages/ts-native-compiler/src/ios-target.test.ts`.
Esse gate compila um host C real e executa o dylib via `simctl spawn`.

## FFI C variádica de inteiros/ponteiros (2026-09-27)

`lib.fn<Signature>(symbol, { variadicFixedArity: N })` mantém a assinatura TS fixa,
mas declara o prefixo nomeado do símbolo C. A cauda aceita integer/pointer/utf8/bool,
sem floats, em POSIX LP64 e ARMv7 e chamadas diretas. Apple ARM64 usa slots de pilha
alinhados; AMD64 mantém a distribuição SysV e zera AL antes da chamada; o AAPCS32
do ARMv7 passa inteiros variádicos como os fixos (r0–r3, depois a pilha). Fixtures:
`native_ffi_variadic_integer` (`snprintf` com integer/UTF8) e sockets via `fcntl`.
A opção não existe em `foreign.table` nem `foreign.indirect`.

O pacote HTTP chama apenas ABI do SO: sockets IPv4 não bloqueantes, errno local,
clock monotônico, malloc/free e I/O binário com ponteiros de `native:mem`.
Um `ptr` vindo de C, de `mem.readPtr` ou de um parâmetro opaco é o inteiro taggeado do endereço, e o nulo é 0:
`p + offset`, `p === 0` e `String(p)` valem. Só a palavra que não cabe em 61 bits vira ForeignHandle (heap kind 8), que
guarda os 64 bits; conta sobre ele para o programa com mensagem (`KNOWN_ISSUES.md` §412). Darwin usa `___error` na grafia Mach-O.
Nenhum parser HTTP/TLS externo ou host C/C++ foi introduzido.

## Number floor/negation e aleatoriedade POSIX

`ntsc_math_floor_runtime(Value) -> Value` usa rounding para -Infinity; preserva
NaN, infinidades e -0. `ntsc_math_max_runtime(a, b)` e `ntsc_math_min_runtime(a, b)`
seguem ECMAScript: NaN se qualquer entrada é NaN e -0 abaixo de +0. ARM64 usa
FMAX/FMIN; x86_64 decide só valores ordenados e distintos com MAXSD/MINSD, propaga
NaN por ADDSD e funde iguais por AND (max) / OR (min); ARMv7 faz o mesmo com
VCMP e as palavras do double. `Math.max()`/`Math.min()` sem argumento dão
-Infinity/+Infinity; com N argumentos o emitter dobra da esquerda para a direita,
com o acumulador na pilha enquanto o próximo argumento pode chamar código. `ntsc_number_neg_runtime(Value) -> Value` inverte o sinal
IEEE após conversão. from_f64/normalize_int preservam o bit de -0 ao decidir
sobre tagged integers. ARM64 frintm/fneg; x64 roundsd/xorpd; ARMv7 floor/vneg.

O RNG do pacote chama `getentropy(ptr, usize) -> i32` em lotes de até 256 bytes.
Retorno diferente de zero aborta a operação, apaga o buffer e nunca substitui
aleatoriedade por seed/clock. Somente ABI OS, sem OpenSSL/libs TLS externos.
Execução validada Darwin ARM64/x64; fontes Linux compilam sem execução Linux.

## Arrays densos: mutação e custo

Splice conserva a identidade do array e retorna um array real de removidos.
Remoção com dois argumentos aloca um header e um buffer raw para o resultado;
os loops de cópia/shift não chamam helpers nem alocam. Inserção pode crescer
o buffer uma vez. O planner reserva argumentos mais dez palavras de scratch.

Array.length valida antes de escrever: inteiros taggeados usam comparação direta,
doubles usam os helpers canônicos de Number. Crescimento aloca um buffer raw
GC-tracked e copia os Values antigos; o buffer anterior deixa de ser alcançável
pelo array. O intervalo exposto recebe undefined e o truncado é limpo.
São seis palavras de frame, O(abs(newLength-oldLength)) para preencher/limpar,
sem alocação no shrink. ['length'] estático usa o mesmo contrato com prova TS.

`ntsc_number_to_string_runtime(Value) -> String` usa coerção Number para String,
incluindo -0 -> "0". `ntsc_number_to_console_string_runtime(Value) -> String`
preserva a apresentação -0 do console. São dois entrypoints com a mesma ABI;
o modo é salvo antes de conversão e ambos compartilham o formatter. Templates
impressos diretamente pelo console escolhem a coerção String; números diretos
escolhem apresentação console. ARMv7 conserva o alinhamento softfp.

Remainder preserva o sinal do dividendo quando o resultado é zero, inclusive
-0 % 1 e -4 % 2. ARM64/x64 conservam esse bit antes de from_f64; ARMv7 usa fmod.
Isso restaura a paridade Date sem mudar a fórmula de timezoneOffset.

Fallback getProperty/getIndex captura o retorno antes de restaurar registradores
caller-saved vivos (incluindo returnReg vivo em x64). Uma call, sem heap allocation
adicional, snapshot stack limitado; arrays provados e campos fixos continuam inline.

`__ntsc_string_slice_native` receives a string and bounded positions
0 <= start <= end <= byte length. Its emitter stages three arguments, unboxes
tagged integers directly, and converts boxed Number with the canonical unsigned
safe-integer helper on LP64 or u32 on the 32-bit heap-size target. This prevents
interpreting a Number pointer as an index. Raw arguments to ntsc_strslice are
string Value, raw start and raw copy length; one allocation/copy path as before.
The String.slice API performs ToIntegerOrInfinity and relative clamping first;
the named low-level stringSlice helper retains its bounded caller contract.

`__ntsc_string_slice_native`, `__ntsc_string_index_of_native` and `__ntsc_string_last_index_of_native` count UTF-8 bytes and read their bound
from the raw size at `+24`, never from the `length` slot at `+32`.

## Exports do app de interface (2026-12-22)

O código está num só lugar: `packages/ts-native-ui-app/src/program.ts`, que o escreve quando `--artifact=shared`. Todo número atravessa como inteiro: medida em
milésimos de px, tempo em ms e µs desde o início. Quem chama está em `TS_NATIVE_UI_API_FLOW.md` §10.

No macOS o host as recebe pelo módulo `NativeApp`, escrito por `--module=NativeApp` do que o app exporta com `abi.c`; não há `dlsym`.

| macOS (`abi.c`) | Android (JNI) | Papel |
| --- | --- | --- |
| `ntui_host_start(layer, pasta)` | `nativeInit`, `nativeSurface`, `nativeSurfaceLost` | liga a superfície; antes de `nativeInit` a `codeCacheDir` entra byte a byte por `nativeTextByte`, como a pasta no macOS |
| `ntui_host_resize` | `nativeResize` | tamanho em px físicos, escala e, no Android, as margens cobertas |
| `ntui_host_frame(ms, us)` | `nativeRenderFrame` | um quadro; o retorno diz quando voltar |
| `ntui_host_frame_gc`, `ntui_host_idle_gc(parado)` | `nativeFrameGc`, `nativeIdleGc` | uma fatia do coletor e, com a página parada há um tempo, um programa da GPU que falta (`QuadWindow.rest`); `1` = ainda há trabalho |
| `ntui_host_visible(on)` | — | a página passou a ser vista (1) ou deixou de ser (0); `isAppVisible()` responde por aqui. No Android ainda vale sempre 1 |
| `ntui_host_tick()` | `nativeTick` | roda só os timers vencidos, sem desenhar: é o que o host chama com a página escondida |
| `ntui_host_pointer(que, id, x, y, ms, mouse)` | `nativePointer` | toque e ponteiro |
| `ntui_host_wheel` | `nativeWheel` | roda e trackpad |
| `ntui_host_key(código, modificadores)` | `nativeKey` | `1` = o app usou a tecla |
| `ntui_host_text_byte`, `ntui_host_text(que)` | `nativeTextByte`, `nativeText` | texto em UTF-8, byte a byte; `que`: 0 põe, 1 em composição, 2 confirma, 3 colado |
| `ntui_host_command(que)` | `nativeCommand` | 1 seleciona tudo, 2 desfaz, 3 refaz |
| `ntui_host_typing` | `nativeTyping` | `1` = há campo com foco |
| `ntui_host_cover(altura)` | `nativeCover` | altura coberta pelo teclado |
| `ntui_host_copy(cortar)`, `ntui_host_copied(i)` | | copiar: tamanho, depois byte a byte |
| | `nativeBack` | `1` = voltou uma página |
| | `nativeActivityResult(pedido, resultado, dados)` | a resposta de outra Activity. Não é um símbolo do programa: `startForResult`, de `android:app`, o entrega por `RegisterNatives` no primeiro pedido, e sem ele o host ignora a resposta |
| | `nativeTimersWaitReady` | espera um timer noutra thread; não toca em valores |

No Windows não há fronteira: a janela (`ts-native-ui-windows/src/window.ts`) está no mesmo programa. `ntui_tick` existe para o compilador drenar os timers no começo do quadro
(`registerHostTickFunction`); não é para o host.

## Módulo de Swift e de Kotlin (`--module`, 2026-12-23)

Contrato entre `features/exports/bridge.ts` e o texto escrito por `swift.ts` e `kotlin.ts`; quem usa o módulo não vê nenhum destes nomes.

| símbolo | papel |
| --- | --- |
| `ntsc_export_<nome>` | função de C de cada função exportada, para o Swift |
| `Java_<pacote_Objeto>_<nome>0` | o mesmo para o Kotlin |
| `<Módulo>Code_start` | apelido de `main` no link do macOS: roda o topo do programa, uma vez |

Só passam palavras de 8 bytes e `f64`. Texto, bytes e listas entram como endereço e tamanho; `-1` no tamanho é `null`. A resposta que não cabe num registrador
sai em 32 bytes que o Swift reserva: endereço (0), tamanho em `i32` (8; `-1` é nada), erro (16) e o tamanho dele (24). Quem recebeu copia antes da próxima chamada.

## Runtime de arrays tipados para a lane de double (2026-12-12)

Funções TS do runtime `features/typedarray` (não são símbolos de ABI pública; o nome é contrato interno entre lowering, runtime e `number-lane.ts`): `__ntsc_typed_element_address(array, index)` (endereço do elemento ou 0), `__ntsc_typed_get_f64/_f32`, `__ntsc_typed_set_f64/_f32`, `__ntsc_typed_update_f64/_f32`, `__ntsc_typed_incdec_f64/_f32`. O emitter exige `__ntsc_typed_element_address` presente em `ctx.functionNames`; sem ele (ou no ARMv7, sem `hasF64Lane`) a chamada sai como função normal. Nenhum símbolo exportado mudou.

## Convenção FP interna (funções privadas)
Sem símbolo novo e sem mudança de ABI pública: funções cujo `functionSymbol` é privado podem usar d{k}/xmm{k} para parâmetros `number` e d0/xmm0 para o retorno (`f64-abi.ts`). Intrínsecos internos de IR `__ntsc_f64_slot`/`__ntsc_f64_set` nunca chegam ao assembly.

### Explicit JNI environment

When a JNI entry exposes its environment parameter explicitly, the first opaque argument keeps its full width even if its TypeScript alias infers a numeric hint: a tagged integer when it fits in 61 bits, a foreign handle when it does not. Its exact bits must reach JNI table calls. A shift-and-tag round trip can change the high bits of an Android pointer and cause CheckJNI to reject the environment on its own thread. Implicit environments stay in their raw frame slots.

## Pista numérica (arm64, O1 ou mais)

| Símbolo | Papel |
|---|---|
| `__ntsc_num_<nome>` | Corpo sem Values. Inteiros e referências em x0–x14, doubles em d0–d7. Resultado em x0 ou d0. Só a pista chama. |
| `<símbolo da função>` | Entrada: confere os argumentos, chama o corpo e devolve um Value. ABI geral de sempre. |
| `<símbolo da função>__value` | Versão geral, para argumento fora do que a análise supôs e para chamada antes da publicação. |
| `__ntsc_num_publish_<variável>` | Copia a variável de módulo para a forma crua, logo depois da declaração. |
| `_ntsc_num_raw_<variável>` | Cópia crua de 8 bytes. |
| `_ntsc_num_ready` | Número de variáveis já publicadas; a entrada só usa o corpo quando todas estão prontas. |
| `__ntsc_num_absent` | Só em programa com threads: soma a `_ntsc_num_ready` as variáveis (quantas, em x0 ou %rax) que uma thread nunca lê e por isso não refaz. |

Todos são privados do módulo. Contratos em `packages/ts-native-compiler/src/llvm/emitter/README.md`, "Numeric lane".

## Lugares que leem ou escrevem um nome

Cada leitura ou escrita de nome constante tem duas palavras, `.L_ntsc_site_<n>`: a forma (`shape`) vista primeiro e o deslocamento da propriedade nela. Ficam
numa seção de dados que o coletor não varre: `__DATA,__ntsc_sites` (Mach-O), `.data.ntsc_sites` (ELF), `.data` (COFF). `FunctionHeapFlags.ReceiverEnvironment` (2)
no objeto da função diz que o ambiente do método é o próprio receptor.
