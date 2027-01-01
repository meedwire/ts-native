# Problemas Conhecidos

## Criptografia do TLS em TypeScript: o que não está provado

- A S-box AES usa circuito booleano de índices fixos e o GHASH multiplica por máscaras; o assembly foi inspecionado em ARM64 e x86_64, mas não há
  prova de tempo constante do TLS inteiro nem auditoria externa.
- A assinatura RSA (`core/tls/rsa-sign-ct.ts`) tem trabalho fixo por bit e blinding, mas o tamanho de p e q ainda altera a quantidade de trabalho.
- `Bytes("erase")` zera a memória ao crescer e ao fechar. Isso não apaga cópias não marcadas, valores em registradores ou pilha, nem o que o chamador guarda.

## Limites de linguagem anotados durante o trabalho de rede

Uma falha de cleanup que afetava o assinador experimental foi localizada no
emissor genérico: `throw` em `catch` podia pular `finally`. O canário
`try_catch_rethrow_finally` cobre erro original/novo, callee e blocos aninhados
em ARM64/x86_64; o `finally` agora roda antes da propagação externa. Os
canários `try_catch_jump_finally` e `try_finally_return_jump` também verificam
`break`/`continue` atravessando `finally` e saltos que substituem `return`.

O lowering geral aceita `"kind" in value` como guarda de união tipada,
com distinção entre propriedade ausente e presente com valor `undefined`.
O canário `in_operator_basic` cobre objetos e arrays
em ARM64/x86_64; não promete cadeia de protótipos fora do modelo de objetos
do compilador.

Na investigação HTTP, um arrow capturando variável declarada em try top-level
produziu Unresolved identifier. Esse seam de captura de escopo ainda precisa de
canário e correção próprios; não foi suprimido na fonte ou no checker.

Array.splice e Array.length usam arrays densos: não há paridade de holes,
property-presence, species ou accessors. Comprimento inválido lança Error, ainda
não RangeError. A ordem geral preexistente do emitter de Assignment é RHS antes
do receiver; estes canários garantem avaliação única, não corrigem essa ordem.
O máximo uint32 é validado, mas alocações físicas muito grandes podem falhar/OOM.

Console format specifiers remain a limited API: %i/%f currently ignore the
specifier's numeric formatting mode, so they do not match Node/Bun for -0.
Direct Number output and template/concat/JSON coercion have separate canaries;
these do not claim complete Node console formatting parity.

## JNI boolean: inversão retorna true para ambas as entradas (2026-09-25)

No smoke macOS ARM64 com JDK 17, `@jni.method() invert(value: boolean): boolean`
com corpo `return !value` produziu `true` tanto para `false` quanto para `true`.
Reprodução: `bun run scripts/android/check-native-jvm-interop.ts --probe-boolean`.
O processo JVM falha na assertion que exige `true/false`; o smoke padrão cobre
somente inteiros, string ASCII e chamadas de retorno à JVM. A causa exata ainda
não foi isolada; não há correção aplicada nem alegação de paridade boolean.
Contexto e limites: [NATIVE_INTEROP.md](NATIVE_INTEROP.md).

## Contador de alocação inexistente em executável de host — ABERTO

`_ntsc_memory_snapshot_allocations` só é definido nas imagens shared. Um executável de host
que o referencia **não linka** (`Undefined symbols for architecture arm64`). Como o teste de
cena roda como executável de host, `performance.allocations` fica explicitamente não
suportado ali. Reprodução: `git show ac13ce1f:scratchpad/c02/alloc-counter.ts`. Isto importa diretamente para o
item do painel acima, porque GC é um dos candidatos que sobram.

## Windows x86_64 shared — validação em andamento

COFF e DLL real linkam. O primeiro harness externo usava assert e foi invalidado
porque Zig -O2 define NDEBUG. A rodada válida usa CHECK não eliminável: Wine 11.16
portátil em macOS/Rosetta executou a DLL Windows com 600 vetores RFC TOTP e três
entradas inválidas, todos aprovados. O controle Credential Manager nativo também
executou Write/Read/Delete. O cofre TypeScript passou cinco processos separados:
provisionar, gerar, remover com isolamento de finalidade, confirmar ausência e
limpar. Não declarar suporte ao host RN Windows com essa evidência. Windows ARM64 e executáveis permanecem fora deste slice. Entradas C,
endereços de callbacks e chamadas FFI usam Microsoft ABI gerada pelo compilador.
Ver [Windows ABI](WINDOWS_ABI.md).

## Colisão de símbolo de topo entre módulos

O escopo de topo do emissor é **global e plano**. `packages/ts-native-compiler/src/llvm/emitter/scope.ts`
é um `Map` com last-write-wins, e `program.ts` emite todo o top-level antes de todas as funções.
Consequência: dois módulos com `const HDR` de valores diferentes geram labels distintos
(`allocVarSlot` numera), mas **as funções dos dois módulos leem o slot do último**. Miscompile
silencioso — nenhum erro, nenhum aviso do assembler.

```
a.ts: export const HDR = 4;   export function leA() { return HDR; }
b.ts: export const HDR = 64;  export function leB() { return HDR; }
→ leA() devolve 64
```

Para função a colisão ao menos falha, mas só no assembler externo
(`symbol '_parse' is already defined`), sem dizer quais arquivos colidiram.

**Detecção (2026-09-11):** `collectTopLevelSymbolCollisions`
(`packages/ts-native-compiler/src/pipeline/diagnostics.ts`) reporta os dois casos com os dois arquivos,
antes do emissor. Desde 2026-12-23 o que o rename abaixo resolve não gera mensagem; o que ele recusa é aviso, e erro com
`NTSC_STRICT_TOPLEVEL_SYMBOLS=1`.

**Rename por colisão (2026-09-11):** `planTopLevelSymbolRenames` renomeia **só o que colide**,
qualificando por módulo (`HDR__a`), com as referências resolvidas pelo **type checker** — símbolo
que não colide sai byte a byte idêntico (provado por A/B num arquivo real: 128.416 linhas, mesmo
sha). Fixture: `fixtures/checks/module-scope/toplevel_collision_rename.ts`.

**Desestruturação de topo (2026-12-23):** `const { firstName } = routes;` não entrava na conta e, com uma `firstName` em outro módulo,
a compilação parava com "duas declarações de topo com o mesmo nome". Cada nome de `{ a, b: [c], ...d }` agora conta como declaração do
módulo, e `export const { a } = ...` pode ser importado. Fixture: `fixtures/checks/module-scope/toplevel_collision_destructured.ts`.

**Recusa renomear** (e aí a colisão permanece, virando erro sob a flag) quando o vínculo não passa
pelo checker: declaração com decorator de ABI, nome citado em `symbolAddress`/`addressOf`, prefixo
reservado (`Java_`, `ntsc_`, …), e **nome importado entre módulos** — porque o bundler materializa
o import num prelúdio de alias GERADO (`<arquivo>.__ntsc_import_alias.ts`) que não participa do
plano por posição. Nesses casos a saída diz o motivo e pede rename manual.

**Rename × `native:ffi` — FECHADO (2026-09-13).** O rename quebrou o build Android inteiro
(`NTUI_USE_TS_HOST=1`, que o Gradle sempre passa) com `Unresolved identifier: foreign`. Causa:
`telemetry.ts`, `gles.ts` e `frame-packet.ts` (backend Android) declaram `const __libc =
foreign.lib("c")`. O rename passou a chamar as três de `__libc__<modulo>` na IR, mas a passada FFI
(`features/ffi/transform.ts`) removia os handles procurando o nome do FONTE (`removedDeclNames`);
a declaração renomeada sobrevivia e o emissor tentava avaliar `foreign` como valor. Correção: a
coleta (`features/ffi/bindings.ts`) guarda a posição de cada declaração (`declKey`, mesma chave do
plano), o plano chega às features por `FeatureTransformStatementsParams.topLevelRenames`, e as
passadas FFI (feature FFI, timers e GC) casam pelo nome renomeado. Sem colisão, os mapas antigos
seguem intactos. No mesmo ponto: o receptor de `.fn` (`libc.fn`, `env.fn`) era resolvido num mapa
GLOBAL por nome, que guarda só o último homônimo — duas `foreign.table("jni", { receiver })` com
receiver diferente em módulos distintos trocavam o receiver em silêncio. Agora o próprio arquivo é
consultado primeiro. Canários: `fixtures/checks/module-scope/toplevel_collision_ffi_handle.ts`
(matriz) e `packages/ts-native-compiler/src/features/ffi/collision.test.ts` (fora do gate; rodar com
`bun test packages/ts-native-compiler/src/features/ffi/`). Os dois reprovam com a correção desligada.

**Diagnóstico aponta o arquivo errado — FECHADO (2026-09-13).** `Unresolved identifier` saía com
o arquivo de ENTRADA (`ctx.sourceFile`) e a linha/coluna do nó real (`toggle-probe.tsx:19:16` era
`backend/telemetry.ts:19:16`). A loc da IR já carregava o arquivo do nó; o emissor
(`llvm/emitter/expr.ts`) passou a usá-lo. Teste: `tests/compiler.test.ts`, "identificador nao resolvido
aponta o MODULO onde esta, nao a entrada" (reprova sem a correção).

## Parâmetro com valor padrão era descartado — e matou o reuso do M8 — FECHADO (2026-09-13)

**Sintoma.** `function f(a: number, b: number = 10)` chamada como `f(1)` recebia `b === undefined`
(`f(1)` dava `NaN`). O lowering (`parser/lower.ts`) guardava nome, chave e tipo do parâmetro e
descartava o inicializador, sem erro. Correção: `lowerParameterDefaults` gera
`if (p === undefined) p = <padrão>` no começo da função, ANTES do prólogo que copia parâmetros
capturados para o ambiente da closure, nos dois pontos de lowering (funções/arrows/métodos e
declarações).

**Segundo defeito no mesmo caminho.** Chamada de closure ou método (`emitInvokeClosure` e a chamada
de valor em runtime-core, `llvm/emitter/expr.ts`) só carregava os argumentos escritos; a aridade do
alvo não é conhecida ali, e o alvo lia o que sobrou nos registradores (`0`, `NaN`). Agora os
registradores de argumento restantes recebem `undefined`. Limite: parâmetro que cairia na PILHA do
alvo continua sem cobertura.

**Impacto no core.** O checkpoint `be5ba73` trocou, em `__ntui_web_arm_rebuild_reuse`,
`sidecar.inset !== 0` por `sidecar.inset !== inset` com `inset: number = 0`. O bridge Android e o
fixture do M8 chamam sem `inset`: com o padrão descartado, a ativação era recusada com motivo 4
(viewport) em TODO rebuild, e o reuso memoizado do M8 ficou morto — `ts_native_ui_web_rebuild_reuse_toggle`
e `ts_native_ui_web_reuse_keeps_sentinel` vermelhos. Com a correção os dois passam sem mudança.
Canário: `fixtures/checks/language/function_default_parameters.ts` (reprova sem a correção; o
fixture do M8 volta a `FALHOU 8` com o desaçúcar desligado).

## 1) Runtime de exceção ainda não estável em todos os cenários
- Sintoma:
  - `throw`/`try` em combinações específicas ainda pode divergir da semântica JS completa.
  - O caminho canônico de `Error` (`throw new Error(...)`, `e.message`, `instanceof Error`) está estável no subset coberto, mas payloads não-`Error` continuam com serialização defensiva.
- Escopo afetado:
  - Fluxos complexos de controle de exceção, especialmente quando encadeados.
  - Inspeção textual detalhada de payloads como `throw 42`, `throw {}`, `throw []`.
- Workaround:
  - Para checks automáticos, preferir fixtures determinísticos sem dependência de propagação complexa de exceção.
  - Em fixtures, validar estabilidade (continuidade/exit code/branch) sem depender de stringificação rica de payload.
- Status:
  - Aberto. Planejado para fase dedicada de runtime de exceção.

## 1.1) Dispatch de evento UI podia expor `longjmp` inválido em Android
- Sintoma:
  - Foi observado crash nativo em clique do exemplo Android Web com `Fatal signal 11 (SIGSEGV)`, `fault addr 0xa`, thread `NtuiRenderThrea` e frame simbolicado em `__ntui_web_run_pointer_handler`.
  - O frame resolvido apontava para chamada de `longjmp` no assembly gerado, indicando propagação de erro/trap com jump buffer inválido, tagged ou já restaurado.
- Escopo afetado:
  - Dispatch de `onPress`/`onClick` no `ts-native-ui-engine` quando o handler ou o flush transacional dispara falha.
  - Caminhos compilados com `try/finally` que repropagam exceção sem jump buffer externo válido.
- Diagnóstico:
  - Capturar `logcat`/tombstone completo e anotar `BuildId`, `pc`, biblioteca e thread.
  - Confirmar o binário local com `llvm-readelf -n <lib>.so`.
  - Resolver o endereço com `llvm-addr2line -Cfipe <lib>.so <pc>`.
  - Abrir o assembly gerado próximo da linha resolvida e mapear o símbolo para a função TS original.
  - Para `longjmp`, investigar o erro anterior no handler, no `finally` ou em `endReactiveTransaction()`; o `longjmp` costuma ser o ponto de queda, não a causa lógica inicial.
- Cobertura:
  - `fixtures/checks/runtime-core/runtime_core_try_finally_invalid_jmp_guard.ts`
  - `fixtures/checks/ts-native-ui/ts_native_ui_scene_handler_throws.tsx`
- Workaround:
  - Para cenários fora das fixtures acima, continuar tratando dispatch como fronteira protegida: fechar transação, preservar último frame válido e transformar falha em diagnóstico determinístico.
- Status:
  - Coberto por fixtures unitárias. Manter observação em smokes Android porque regressões nessa fronteira tendem a aparecer como crash nativo.

## 1.3) GC de targets `shared`: footprint e coerência (RESOLVIDO — P1.B, 2026-06-13)
- Histórico do sintoma:
  - Em render reativo (rebuild por interação), o footprint físico crescia sem retorno (~22GB em loop de 200 taps no probe macOS; PSS Android +229MB em ~3,5min). O live set não caía mesmo com coletas, e coletas no valve de 2GB davam spikes de ~1,3s.
- Causa raiz:
  - `ntsc_gc_mark_roots` no runtime macOS marcava TODA alocação `HeapKind.FUNCTION` como root permanente. Cada rebuild cria closures (handlers `onClick`/`onPress`, `computed`/`reactive`) que **capturam a cena daquele frame**; pinados como root, retinham toda a árvore antiga (medido: ~200 frames × ~20MB ≈ 3,97GB de RSS). A cópia Android nunca teve esse blanket marking.
- Correção (P1.B, gates por `#define` para rollback):
  - **B1** — free em ciclo único (`NTSC_GC_DEFERRED_FREE 0`): remove o two-phase `reserved`; seguro sob o scan conservador de stack+registradores. Android já era single-phase.
  - **B3** — auto-GC pela agenda de live-bytes no caminho de alloc (macOS) / trigger por churn de 24MB em `finish_frame` (Android, pós-`eglSwapBuffers`); removido o backoff de no-progress (com B1, `collected==0` significa nada morto, não artefato de two-phase).
  - **B4** — freelist de chunks de capacidade padrão (cap 64 = 16MB) com reuso antes de `mmap` e devolução ao OS acima do cap (Android também faz `mallopt(M_PURGE_ALL)`).
  - **B5** — API `ntsc_gc_register_root_range`/`ntsc_gc_unregister_root_range` (+ scan em `ntsc_gc_mark_explicit_roots`) para Values em memória C fora do BSS escaneado. **Auditoria (2026-06-13) não encontrou nenhum caso a registrar**: `g_ntsc_timer_table` guarda só IDs inteiros (o callback do timer vive no BSS do programa TS), e o renderer Android guarda só escalares C e strings copiadas. A API fica como infraestrutura; B6 é seguro sem nenhum registro.
  - **B6** — removido o blanket marking (`NTSC_GC_FUNCTIONS_ARE_ROOTS 0`); closures são coletados quando inalcançáveis das roots reais (BSS/stack/explicit-ranges, todas escaneadas).
- Resultado (probe macOS, loop-tap 200): footprint **22,4GB → 647MB** (pico); RSS 633MB; tap-counter mediana **88ms** / max **123ms** (1,4x); coleta sem spikes (≤70ms, era 1,3s). Correção validada: `text_changed`/scroll OK, sem UAF; `gc` scenario coleta 2,12GB→16MB em 1 ciclo.
- Resíduo conhecido (macOS, baixo): o probe macOS não tem hook entre-frames — só o caminho de alloc dispara auto-GC, logo qualquer coleta cai dentro do `render_frame` medido. Não atinge "0 GC in-frame" literal no probe (coleta ~1 vez a cada poucos taps), mas sem spike (max 1,4x mediana) e com footprint limitado. O alvo de produção (Android) coleta pós-`eglSwapBuffers`, de fato entre frames, então lá o trigger por churn não entra no caminho de render.
- **ATUALIZAÇÃO 2026-07-17 (plano de latência):** a estimativa "≤70ms" acima estava otimista para a agenda darwin 256/192MiB: medido em dylib shared real (bench-ui-shared, interações-rebuild N=3000), a pausa era **~430-540ms** a cada ~430 interações (~267MB varridos de uma vez). Fix: o host macOS (NtuiHost.swift `finish_frame`) passou a chamar `ntsc_gc_collect_auto_frame` (o pacing por frame do Android: teto/churn 24MiB) via `collectGcFramePaced` — medido **466ms → 65ms de pausa máxima** (83 coletas pequenas em vez de 7 gigantes; mediana de interação inalterada; bytes totais ~+10%). O gatilho in-alloc (256MiB) permanece como backstop. Resíduo: p/ chegar a <50ms seria preciso reduzir `AUTO_GC_FRAME_INTERVAL_BYTES` (32→16MiB, kernel.ts) — muda o Android junto; exige re-medição em device antes. Com a cobertura granular default-on (patch quase não aloca), interações patch-hit praticamente não coletam (1 ciclo em 3000 taps medido).
- **ATUALIZAÇÃO 2026-09-01 (ARMv7, pacing cooperativo):** um warm job com ~145 mil headers ainda sofreu 277,998ms de pausa: mark **202,107ms**, sweep **41,141ms**, release **0,173ms** e rebuild **30,449ms**. O kernel self-hosted agora expõe `ntsc_gc_set_cooperative/request/pending/phase/step`: em opt-in, o allocator só deixa pending e sweep/release/rebuild avançam por work budget; legacy segue default e `ntsc_gc_collect` sempre drena. Isso remove collect reentrante no meio da construção de uma alocação e permite adiar phase `1` para idle, mas **não resolve a pausa do mark atômico** nem autoriza prometer ≤8ms no primeiro step. Incremental mark depende do inventário/barreiras SATB e dos gates de device em `GC_COOPERATIVE_COLLECTION.md`; permanece não implementado.

## 2) `packages/test`: removido (2026-12-23)
- A API de testes é `native:test`.

## 3) `parser/index.ts`: removido (2026-12-23)
- O parser da pipeline é `parser/lower.ts`, chamado por `compile`.

## 4) Semântica numérica ainda parcial
- Sintoma:
  - O `Value` efetivo desta fase usa lane inteiro imediato como fast path dominante.
  - Existe um lane fracionário canônico e limitado via `HeapKind.Number`.
  - `ToInt32`/`ToUint32` de heap-double fracionário está suportado para bitwise/shift e marshal FFI inteiro.
  - Aritmética/comparação JS de `number` preserva `HeapKind.Number` para divisão, módulo (`%`), comparação, compound assignment e fluxos de layout cobertos por fixtures.
  - `f64` completo, lib `Math` ampla e bordas ECMAScript não cobertas por fixture continuam fora do contrato.
  - Módulo ECMAScript completo de `ToInt32`/`ToUint32` para finitos enormes fora do intervalo de conversao inteiro do backend ainda não está no subset estável.
- Impacto:
  - Cenários que dependem de float real amplo permanecem fora do subset estável.
  - Probes e FFI `i32` podem escalar frações para inteiro desde que cruzem `Value -> ToInt32` seguro.
- Workaround:
  - Para caminhos críticos e checks automáticos, preferir contratos explícitos de coerção e fixtures de matriz.
- Status:
  - Parcial: coerções `ToInt32`/`ToUint32` e aritmética/comparação/módulo fracionário do subset suportadas; `f64` amplo segue aberto.

## 5) Limitações remanescentes de módulos no P2
- Sintoma:
  - O compilador suporta `named/default/namespace` import e `re-export named from`, porém ainda rejeita:
    - ciclos de import,
    - `export * from`,
    - `export default <expressão>`.
- Impacto:
  - Parte da sintaxe ESM continua fora do subset oficial.
- Workaround:
  - Usar grafos acíclicos e as formas já suportadas de export/import no P2.
- Status:
  - Aberto. Ampliação completa de ESM fica para fase dedicada.

## 6) Comparação de string ainda parcial em caminhos genéricos de runtime
- Sintoma:
  - `===/!==` de string está suportado no caminho tipado do emitter (operandos string conhecidos), porém pode divergir quando o valor percorre slots genéricos sem tipo conclusivo.
- Impacto:
  - Cenários genéricos (ex.: valores `unknown` em runtime de teste) podem não atingir comparação textual completa.
- Workaround:
  - Preferir asserts explícitos no código do usuário (`exprString === "literal"`) em vez de depender de comparação indireta em slots genéricos.
- Status:
  - Aberto. Resolvido por completo na fase de type-tags/runtime typing.

## 7) `native:performance` ainda em subset
- Sintoma:
  - `performance.now()` agora é monotônico e sub-ms real, e `timeOrigin` usa realtime capturado no bootstrap.
  - A API principal está disponível com slicing por capability, porém o subset estável hoje cobre `now`, `timeOrigin`, `mark`, `measure` e `getEntries`.
  - `PerformanceObserver`, `getEntries*` avançado e `clearMeasures` ainda não têm cobertura completa do comportamento Web/Node.
- Impacto:
  - Casos avançados de observação/filtro podem divergir do Node ou permanecer fora do subset suportado do gate.
- Workaround:
  - Para validação automatizada, usar cenários determinísticos do subset atual (`fixtures/checks/native-performance/native_performance_basic.ts`) e o caso mínimo `fixtures/checks/runtime-core/runtime_minimal_performance_now.ts`.
- Status:
  - Aberto.

## 8) Tagged template em subset
- Sintoma:
  - Tagged template compila e executa, com suporte canônico para `length` e `raw.length`, mas sem paridade total de index access/coerções em todos os caminhos.
- Impacto:
  - Funções tag complexas podem observar diferenças em relação ao JS completo.
- Workaround:
  - Preferir uso de tagged template no subset coberto por `fixtures/checks/language/tagged_template_basic.ts` e `fixtures/checks/runtime-core/runtime_core_tagged_template.ts`.
- Status:
  - Aberto.

## 9) Optimizer O2 ainda em subset de loops contados
- Sintoma:
  - A infraestrutura MIR/SSA + LIR/regalloc já está ativa, porém o fast-path de `O2` está focado em loops numéricos contados (`for/while`) com forma canônica.
- Impacto:
  - Loops complexos (corpo com efeitos colaterais amplos/calls indiretas/estruturas dinâmicas) continuam no caminho genérico do emitter.
- Workaround:
  - Para ganho máximo de performance no estado atual, preferir loops contados canônicos (`i` incremental/decremental com bound numérico estável).
- Status:
  - Aberto. Expansão de cobertura de passes (`LICM/GVN/inline`) para casos gerais fica para fase dedicada.

## 10) `native:map` em subset canônico (sem paridade JS total)
- Sintoma:
  - `native:map` cobre API canônica (`new`, `size`, `set/get/has/delete/clear`, `keys/values/entries`, `forEach`, `for...of`) no subset TS Native Strong.
  - Corrigida a chamada dinâmica indevida de `get` e `has` em receptores opcionais tipados. As fixtures `native_map_optional_receiver` e `native_map_optional_receiver_o2` cobrem campos encadeados, identidade da chave objeto e supressão dos efeitos da chave quando falta o receptor.
  - Não há objetivo de paridade completa com o `Map` global de JS (symbol/reflexão/protocolos avançados).
- Impacto:
  - Bibliotecas que dependem de semântica completa do `Map` global podem divergir.
- Workaround:
  - Usar `import { Map } from "native:map"` e o subset validado na matriz de features.
- Status:
  - Aberto (subset estável nesta fase).

## 10.1) `native:set` em subset canônico (sem paridade JS total)
- Sintoma:
  - `native:set` cobre API canônica (`new`, `size`, `add/has/delete/clear`, `keys/values/entries`, `forEach`, `for...of`) no subset TS Native Strong.
  - Não há objetivo de paridade completa com o `Set` global de JS (symbol/reflexão/protocolos avançados).
- Impacto:
  - Bibliotecas que dependem de semântica completa do `Set` global podem divergir.
- Workaround:
  - Usar `import { Set } from "native:set"` e o subset validado na matriz de features.
- Status:
  - Aberto (subset estável nesta fase).

## 10.2) `native:string` em subset canônico ASCII (sem paridade JS total)
- Sintoma:
  - `native:string` cobre apenas o subset canônico (`length`, `charCodeAt`, `charAt`, `slice`, `substring`, `indexOf`, `lastIndexOf`, `startsWith`, `endsWith`, `includes`) com ativação explícita por import.
  - Não há objetivo de paridade completa com `String` global, UTF-16 completo, regex, locale ou métodos amplos como `trim/replace/split`.
- Impacto:
  - Código que dependa de Unicode complexo, APIs completas de `String` ou uso sem `import "native:string"` pode divergir ou falhar em compilação.
- Workaround:
  - Usar `import "native:string"` e restringir o código ao subset validado na matriz de features.
- Status:
  - Aberto (subset estável nesta fase).

## 10.2.3) TOTP app canaries e concat numerico em texto
- Sintoma:
  - os fixtures externos em `../totp/ts-native/fixtures` validam crypto/domain, `AccountCard`, shell de lista e navegacao por Scene Test API sem tocar compilador, runner ou runtime.
  - anteriormente `AccountCard.tsx` formatava o temporizador por uma tabela explicita `0s`..`30s` para contornar falha em concat numerico no caminho JSX/runtime.
- Impacto:
  - o contrato agora fica no framework: `value_core_string_number_concat_runtime` cobre `+` dinamico com string em runtime e `ts_native_ui_web_text_dynamic_concat_contract` cobre texto logico/packed com rerender.
  - canarios TOTP podem voltar a usar `snapshot.remainingSeconds + "s"` como consumo real da API publica, sem tabela especifica do app.
- Workaround:
  - nenhum workaround ativo para esse caso; se regredir, restaurar primeiro as fixtures do framework antes de alterar o app.
  - validar os canarios externos com `bun run ../totp/ts-native/scripts/check-ts-native-totp.ts` a partir deste repo ou com `NATIVE_TS_COMPILER_ROOT` apontando para este checkout.
- Status:
  - Fechado em 2026-05-20 para o subset `number + string`/packed text.

## 10.3) `native:json` em V2 pragmático (sem JSON JS completo)
- Sintoma:
  - `native:json` cobre `JSON.stringify(value, replacer?, space?)`, `JSON.parse(text, reviver?)` e `JSON.parse<T>(text)` com import explícito.
  - `stringify` mantém fast path para o overload simples; `replacer`/`space` ficam no caminho estendido, sem promessa de hot path.
  - `parse` cobre `object/array/string/int/decimal/exponent/bool/null`, escapes canônicos e `\uXXXX` BMP estável; `reviver` é suportado apenas no caminho dinâmico.
- `JSON.parse<T>` fechado materializa objeto/array tipado e reentra no caminho canônico de acesso por slot no código do usuário.
  - O caminho tipado atual usa `__ntsc_json_parse_typed_native(text, schemaBlob)` e já bate o gate de performance do corpus principal.
  - Validação fail-fast de mismatch cobre forma estrutural (`object/array`, campo obrigatório ausente, campo extra) e folhas primitivas do subset canônico; o principal gap restante está em compatibilidade de JSON completo, não no caminho tipado principal do corpus.
- Impacto:
  - Código que dependa de compatibilidade completa de `JSON`, `toJSON`, ciclos, `BigInt`, `Symbol`, `Date`, `Map`, `Set` ou `JSON.parse<T>(text, reviver)` continua fora do contrato.
  - O corpus principal está coberto pelo parse tipado nativo, mas casos fora do subset continuam fail-fast ou fora do contrato.
- Workaround:
  - Usar `import { JSON } from "native:json"` e restringir o código ao corpus validado na matriz de features.
- Status:
  - Aberto (V2 pragmático estável; compatibilidade total com JSON JS continua fora de escopo).

## 10.4) `native:async` em subset de coroutine frame (sem Promise JS completo)
- Sintoma:
  - `async/await` usa lowering para coroutine frame stackless e não implementa semântica completa de `Promise`/microtask.
  - O subset estável atual aceita `await` apenas como statement top-level de função async (`const x = await ...`, `await ...`, `return await ...`).
  - Declaração local de função (`function inner() {}`) ainda não entra no caminho canônico do compilador; por isso `async function` aninhada continua bloqueada.
- Impacto:
  - `await` embutido em expressões maiores ou dentro de blocos de controle aninhados (`if/for/while/switch/try`) falha em compilação no modo `TS Native Strong`.
- Workaround:
  - Reescrever a função async em passos lineares top-level, ou introduzir helper async separado antes do bloco de controle.
- Status:
  - Aberto (subset estável nesta fase).

## 10.5) `native:ts` é surface avançada, não ergonomia padrão de app code
- Sintoma:
  - `native:ts` agora documenta e exporta o catálogo de intrínsecos do compilador, mas parte desses exports continua com estabilidade orientada a feature author/compiler, não a aplicação comum.
- Impacto:
  - código de app que dependa diretamente de `__ntsc_*` pode ficar mais acoplado ao contrato interno do compilador do que às features públicas de alto nível.
- Workaround:
  - preferir `native:string`, `native:json`, `native:map`, `native:set`, `native:time`, `native:performance` e demais features públicas; usar `native:ts` apenas quando o objetivo for integração de baixo nível ou authoring de feature.
- Status:
  - Aberto (surface pública avançada nesta fase).

## 10.5.1) `native:threads`: o que fica de fora
- Sintoma:
  - Erro de compilação em ARMv7 e em Android x86_64 (`build for arm64`).
  - Tarefa não pode ser `async`, usar `await`, nem usar módulo `native:*` que dependa do laço da thread principal; o erro diz qual.
  - `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, instância de classe e função não atravessam. É erro de compilação, como também o valor sem tipo (`unknown`, `any`).
  - Num executável (sem coletor) a memória que as tarefas usam só volta no fim do processo, como a do programa inteiro. Numa biblioteca (app) cada thread coleta a sua.
- Workaround:
  - mandar objeto simples ou lista e montar o `Map` ou a classe dentro da tarefa; um `worker` guarda o que montou entre mensagens.
- Status:
  - Aberto por decisão (`documentation/reference/THREADS.md`).

## 10.5.2) `native:timers` V1 é explícito e não cobre APIs Node/browser completas
- Sintoma:
  - `native:timers` expõe apenas `NativeTimeout`, `setTimeout`, `setInterval`, `clearTimeout` e `clearInterval` via import explícito.
  - Não há globals, `node:timers`, libuv, browser event loop, Promise/microtask queue, `ref/unref/hasRef`, Windows/iOS, nem APIs baseadas em `Symbol`.
  - `[Symbol.toPrimitive]` e `[Symbol.dispose]` ficam fora do V1 porque o subset TS Native Strong ainda rejeita computed class members e não tem contrato de `Symbol.dispose`.
  - A matriz `native_timers_no_globals_compile` é um canário de compile positivo porque o runner de matriz atual não modela fixture de falha esperada; a falha real de `setTimeout` global sem import é coberta por `packages/ts-native-compiler/src/features/timers/timers.test.ts`.
- Impacto:
  - Código portado de Node/browser precisa trocar globals por imports de `native:timers` e não deve assumir semântica de event loop JS completo.
  - Integrações UI/shared dependem do waiter de host para acordar `ntui_tick`; o TimerThread nativo nunca executa callback TS diretamente.
- Workaround:
  - Usar `import { setTimeout, setInterval, clearTimeout, clearInterval } from "native:timers"` e manter callbacks compatíveis com execução no runtime thread.
  - Em UI, validar fluxo por fixture de cena/packed e por smoke de host quando o comportamento depender de Android/macOS.
- Status:
  - Aberto (V1 suportado no subset documentado; APIs Node/browser completas ficam para fases posteriores).

## 10.6) `native:ffi` com `native:jni` decorator API agora estável

- Sintoma:
  - `native:ffi` já suporta wrappers outbound para `foreign.lib(...).fn<T>(...)`.
  - o core agora baixa o subset simples de classes como base compartilhada do compilador; esse substrato cobre `constructor`, campos e métodos e é reutilizado por `native:jni`.
  - `native:jni` agora expõe a surface decorator-first `@jni.class` + `@jni.method` totalmente funcional, além dos aliases/branded refs JVM (`JNIEnv`, `ObjectRef`, `StringRef`, `JInt` e correlatos); o lowering sintetiza exports `Java_*` sem runtime `__decorate`.
  - a API decorator-first de `native:jni` permanece funcional e é validada por fixtures/suíte dedicadas, sem depender de scaffolds específicos de UI.
  - o planner de layout FFI já existe isolado para inventário/testes, e o callback registry + selftest já existem como preparação de contrato, mas nenhuma dessas peças habilita suporte user-facing sozinha.
  - o V1 ainda não cobre arrays automáticos, `.var<T>(...)`, `foreign.struct<T>()`, `foreign.array(...)`, callbacks TS-native para C, `dlopen/dlsym` explícito nem funções C variadic; `f32/f64` escalares são suportados por wrappers FFI.
  - no caminho JNI, `foreign.table("jni", ...)` não é mais explicitamente necessário para exports de métodos diretos, mas o catálogo TS em `packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts` continua sendo a fonte de verdade para FFI gerado.
  - no host Android do exemplo principal, o caminho compartilhado já saiu do host C manual e agora é TS-first; `CMake` pode permanecer como linker/integrador, mas não como contrato do host principal.
  - a documentação não deve presumir migração completa de subsistemas C auxiliares que ainda existam no scaffold ou no toolchain.
  - a documentação também não deve presumir `JNI_OnLoad`, cache de `JavaVM` ou registro centralizado de métodos como se isso já estivesse ativo no host atual.
  - ownership de `jobject/jclass/jstring` e de buffers vindos de `GetStringUTFChars` continua manual; declarar retorno ownership-sensitive como `utf8` perde o handle bruto necessário para liberar depois.
- Impacto:
  - o caminho atual resolve interop básico com libc/JNI e a API decorator-first facilita a exportação de métodos, mas não deve ser confundido com migração completa de outros subsistemas C auxiliares.
  - integração JNI acima do mínimo ainda exige disciplina manual de refs/strings e não cobre callbacks TS -> Java, arrays genéricos ou reflection ampla.
  - a coexistência entre o catálogo JNI TS-first e C auxiliares de scaffold/toolchain pode confundir ownership e fronteiras se tratada como contrato permanente.
- Workaround:
  - restringir o uso a funções externas com inteiros, bool, ponteiros/handles, `utf8` e JNI table.
  - para APIs JNI com ownership, preferir ponteiros/handles brutos e parear manualmente `NewGlobalRef/DeleteGlobalRef`, `DeleteLocalRef` e `GetStringUTFChars/ReleaseStringUTFChars`.
  - para arrays JNI, usar o caminho atual por handles crus (`GetArrayLength`, `GetObjectArrayElement`, `GetStringUTFLength`) até existir marshalling automático.
  - manter a direção documental em TS-first, usando `scripts/generate/generate-jni-bindings.ts` + `packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts` como base da ABI JNI emitida pelo compilador.
- Status:
  - Estável para a API `native:jni` decorator-first no exemplo principal; auxiliares C remanescentes continuam fora do contrato fechado.

## 10.7) Classes no core: subset aprovado suportado, limites explícitos continuam fora

- Sintoma:
  - classes gerais no core já estão suportadas no subset aprovado: top-level/class expression, `new`, campos/métodos de instância e estáticos, `extends` simples, `super(...)`, `super.method()`, `this`, export/import.
- Impacto:
  - `native:jni` reutiliza essa base, mas o contrato continua explícito e não deve vender features fora do subset.
- Workaround:
  - usar o subset aprovado e manter o restante fora do contrato até existir prova específica.
- Fora do contrato:
  - `instanceof`, identidade/mutação observável de `.prototype` e decorators fora de `native:jni`.
- Status:
  - Resolvido para o subset aprovado; o que está fora segue fora por contrato.

## 11) Oscilação intermitente do gate de performance (`check-optimizer-perf`)
- Sintoma:
  - falha ocasional com diferença pequena no ratio `O2/Bun` (ex.: `2.01x` a `2.03x` para limite `2.00x`);
  - checksum e asserts estruturais permanecem corretos.
- Impacto:
  - `check:compiler` pode falhar de forma intermitente mesmo sem regressão funcional.
- Workaround / procedimento:
  - seguir `documentation/reference/OPTIMIZER_PERF_GATE_RUNBOOK.md`;
  - reexecutar `check:optimizer:perf` 3x e classificar como oscilação de host quando ratio mediano ficar até `2.05` com checksum/estrutura corretos.
- Status:
  - Aberto. Sensibilidade de threshold em ambiente local.

## 12) `tsNativeAppRouter` V1 limitações
- Sintoma:
  - a capacidade `tsNativeAppRouter` V1 inclui descoberta de rotas file-based (`app/`), validação de compilação de manifestos, e runtime de navegação in-memory com stack exposto por `ts-native-ui` (`useRouter`, `usePathname`, `useParams`, `push`, `replace`, `back`, `preload`);
  - parâmetros dinâmicos têm surface pública em `useParams()`, mas o contrato ainda é conservador e limitado ao match file-based atual;
  - layouts (`_layout.tsx`) são descobertos mas não há injeção automática de children/slots — o wiring de layout é manual no app;
  - o componente `Link` não renderiza mais `jsx("a", {...})` no caminho nativo; links internos viram um nó clicável compatível com o renderer Android, enquanto links externos continuam sem fallback nativo nesta fase;
  - não há middleware, deep links nativos, tab bars, cache/SSR, prefetch de dados ou animações de transição.
- Impacto:
  - projetos que esperam navegação funcional completa precisam de wiring manual de layout e devem tratar parâmetros dinâmicos como V1 limitado.
  - `Link` para rotas internas pode ser usado no V1; para links externos, usar handlers explícitos enquanto não existir integração nativa de abertura externa.
- Workaround:
  - preferir `useParams()` para parâmetros cobertos pelo matcher atual e manter fallback com `usePathname()` quando necessário;
  - preferir `push(pathname)` e `back()` em handlers explícitos quando o fluxo precisar de fallback externo ou lógica adicional antes da navegação;
  - compor layouts manualmente no app module;
  - limitar a validação à `route table` estática/dinâmica em compile/check.
- Status:
  - Parcial (V1 com runtime básico de navegação; `preload()` existe na API e não faz nada: não há cache de rota a aquecer).

## 13) Backend arm64: endereçamento de offset de frame grande (corrigido) + reciclagem silenciosa de temp (aberto)

- Sintoma original:
  - Em rota com `flex-direction: row` + `flex-wrap: wrap` multi-linha (ex.: "Overflow & Scroll"), a lista aparecia "colapsada": área branca cobrindo as linhas, conteúdo do workbench duplicado e coluna que quebra renderizada em `x≈0` sobre a coluna primária.
  - Reproduzia no host nativo (Android) e em fixture nativa; o mesmo TS interpretado por bun renderizava correto. Logo, defeito de geração de código, não de lógica de layout.
- Causa raiz (corrigida):
  - `packages/ts-native-asm/src/arch/arm64.ts` em `loadFromReg`/`storeToReg`: para offsets de frame não-codificáveis em imediato (`abs(offset) > 4095`, típico de funções com frame enorme como o render flex inlined ~1300 slots, offset observado `10384`), o endereço era materializado com `addr = nextTemp()` / `offReg = nextTemp()`. O alocador de temp bump (`nextTemp`) podia devolver o registrador que ainda continha `src`/`dst`/`baseReg`, e o `mov`/`sub`/`add` o sobrescrevia antes do `ldr`/`str` — escrevendo/lendo lixo (ex.: `lineStarts[1]` corrompido → `start`/`count` errados → cada linha do wrap renderizava todos os filhos).
  - Correção mínima no seam: usar os registradores de scratch dedicados da ABI arm64 `x16`/`x17` (IP0/IP1), que nunca são registradores de valor (não estão em `TEMP_REGS`/arg pools), para `addr`/`offReg`. Sem colisão com `src`/`dst`/`baseReg` por construção. Não altera o caminho de offset codificável (fast path inalterado).
- Cobertura:
  - Reprodução nativa em `artifacts/collapsed-list-forensic/repro_flex_wrap_nested.tsx` e `repro_dup_count.tsx`, no commit 771f624a (a pasta saiu da árvore).
- Limitação relacionada ainda ABERTA (item de arquitetura dedicado):
  - O alocador de temp do emissor (`packages/ts-native-asm/src/index.ts`, `nextTemp`/`nextVarReg`) ainda recicla silenciosamente registradores quando uma única instrução excede `tempLimit=9` temps ou `numVarRegs=8` var-regs simultâneos (comentário "Fallback to recycling"). Hoje a maioria dos casos é segura por sorte (o registrador reciclado já está morto), mas qualquer função que mantenha um valor vivo num registrador através do ponto de reciclagem pode corromper. Não fazer spill correto é dívida de arquitetura: o caminho de fix é spill com rastreamento de lifetime (ou disciplina de pressão por função), validado isoladamente. Até lá, código de hot path com expressões muito densas deve manter pressão de temp baixa (arg regs + disciplina LIFO).

## native:performance no Android — 2 defeitos (1 corrigido, 1 ABERTO)

**Corrigido:** o backend arm64 emitia `clock_gettime_nsec_np`, uma extensão
**exclusiva do Darwin**. Qualquer app Android que importasse `native:performance`
falhava no link com `undefined symbol: clock_gettime_nsec_np` — ou seja,
`performance.now()` nunca funcionou no Android. Agora há um shim
`ntsc_perf_clock_ns(clockid)` que no Android usa `clock_gettime` (POSIX, presente
no bionic) e no Darwin faz tail-call para a função original; os ids de clock
coincidem nas duas plataformas (4 = CLOCK_MONOTONIC_RAW, 0 = CLOCK_REALTIME).
Ver `packages/ts-native-asm/src/arch/arm64.ts`, `emitRuntimePerformanceHelpers` e
`emitRuntimePerformanceNowHelper`.

**ABERTO (mais grave):** com o shim, o link passa — mas o app **SIGSEGVa em
`ntsc_counter_read`** (`packages/ts-native-compiler/src/runtime/gc/kernel.ts:272`) com fault
addr 0x0, que é `mem.readUsize(mem.readUsize(cb, slotOff), 0)` com o endereço do
contador valendo 0. Isto é: **emitir os helpers de performance num build
shared-Android perturba o layout de BSS e quebra a resolução dos contadores
dlsym do GC**. Os helpers emitem 3 símbolos BSS
(`_ntsc_perf_origin_initialized/_mono_ns/_real_ns`) e nunca haviam sido emitidos
no Android (nada usava `performance.now()` lá), então o caminho nunca foi
exercitado. Repro: importar `performance` de `native:performance` em qualquer
código que entre no `.so` do app e abrir o app.

**Contorno em uso:** para medir tempo dentro do `.so` Android, chame
`clock_gettime` por FFI direto. Isso não puxa a emissão dos perf helpers.

## Chave inteira em objeto com shape: escrita e leitura sao no-op (divergencia de JS)

**Fechado como limitacao documentada — 2026-07-26.**

`ntsc_set_property` resolvia a chave escaneando as shape-keys com `strcmp`. Quando
a chave nao e string e o alvo nao e array, a chave chegava **crua e tagueada** no
`strcmp`, que a derreferenciava como ponteiro. Um int tagueado `848` vira o
endereco `(848 << 3) | 1 = 0x1a81` — foi exatamente o `fault addr` que travou a
primeira tentativa de materializar a translacao de scroll. A **leitura** ja tinha
protecao (`shouldUseIndexFallback` desvia para `ntsc_get_index`); a escrita nao
tinha nada, e nao existe `ntsc_set_index`.

Agora `ntsc_set_property` tem um guard de chave-int logo apos `setNotArrayLabel`:
chave `isIntValue` salta para o caminho null (no-op limpo), simetrico a leitura
que devolve `undefined`.

**Divergencia assumida:** em JS, `o[848] = 1` num objeto cria a propriedade
`"848"`. No ntsc a escrita e descartada e a leitura devolve `undefined`. Use
`native:map` quando precisar de estado keyed por numero.

**Nao replicado no `get_property`:** a versao do guard no caminho `notArrayLabel`
da leitura **SIGSEGVa o dylib** (isolado por A/B nesta sessao). O caminho de
leitura ja esta coberto pelo fallback de indice; o guard da escrita e
defense-in-depth. Nao re-tentar sem repro isolado.

Emissao dos helpers: `packages/ts-native-compiler/src/llvm/emitter/runtime-core.ts`
(labels `setArrayLabel`/`setArrayStoreLabel`/`setNotArrayLabel`).

**Disciplina ao mexer nesses helpers:** usar SOMENTE arg-regs (`ctx.asm.arg(n)`) e
frame slots — **nunca** `ctx.asm.temp()`. O pool de temps fica saturado por
vazamentos historicos (`releaseTemp` so devolve o topo LIFO) e entrega
registrador **vivo**; foi a causa-raiz das 4 reversoes do inline cache F3.

## Element-write em array crescido por push (CORRIGIDO)

`arr[i] = v` em array crescido por `push()` era **no-op silencioso** —
`ntsc_set_property` nao tinha caminho de array. **Corrigido em `3300152`**, com
fixtures `fixtures/checks/arrays/array_push_element_write.ts`,
`object_field_array_element_write.ts` (campo de objeto, o padrao de
`commands.xs[i]`) e `array_push_element_write_frac.ts` (fracionarios e string
heap dinamica).

Varios comentarios no codigo ainda descrevem o contorno adotado na epoca
(reconstruir o array inteiro por push em vez de escrever no elemento). Esses
contornos continuam **corretos**, so nao sao mais **obrigatorios** — nao ha
necessidade de os replicar em codigo novo.

## Metodos de `Map` acessados atraves de CAMPO de objeto viram lookup dinamico de nao-funcao (ABERTO)

`new Map<number, number>()`
funciona quando o mapa vive numa VARIAVEL de modulo (o features/map/resolve-pass.ts
canonicaliza para `__ntsc_map_*`), mas quando o mapa e guardado num CAMPO de
interface/objeto e chamado por cadeia (`obj.campo.get(k)`), o resolve nao pega e
a chamada cai em `_ntsc_get_property(map, "get")` → `[runtime] attempted to call
non-function` (medido: ~1 erro por chamada, 11k+ por bench).

Reproducao minima: interface com campo `m: Map<number, number>`, criar com
`new Map()`, chamar `x.m.set(1, 2)` num binario compilado.

Contorno adotado (M8): o memo de medicao vive em variaveis de modulo com uma
tag de dono (`__ntui_web_measure_memo_owner`), nunca em campo de sidecar.

## `(x as Record<uniao-literal, T>)[chave]` com CHAVE VARIAVEL retorna undefined (CORRIGIDO, conferido em 2026-12-25 em O0 e O2)

Tambem descoberto no M8. O padrao `(e as Record<"a" | "b", number>)[key]` com
`key` sendo PARAMETRO (valor em runtime) compila para algo que retorna
undefined para toda chave (medido: 583/583 na sonda do arm), enquanto o mesmo
cast com chave LITERAL (`["a"]`, padrao dos accessors android) funciona.

Contorno adotado: leitura direta pelo campo (com o contrato de shape fisico
unico dos literais de hit entry — ver comentario em `HitTestEntry`).

## Shape fisico divergente entre literais da MESMA interface quebra leitura de campo (CORRIGIDO pela guarda de forma do §178)

Dois literais da mesma interface com CONJUNTOS/ORDENS de campos diferentes
(ex.: um omite os opcionais, outro preenche) produzem shapes fisicos distintos;
um site de leitura que ve os dois pode ler o slot errado (medido no M8:
`entry.node` lia undefined nas entries convertidas pro formato android, que
tinham outra ordem de campos). Regra pratica adotada: TODO literal de
`HitTestEntry`/`AndroidHitTestEntry` usa exatamente o mesmo conjunto e ordem de
campos (opcionais preenchidos com `undefined`) — contrato comentado na
interface. Mesma familia do issue de subtipagem estrutural ja conhecido.

## ARMV7: write de propriedade com RHS aritmetica de leituras grava LIXO (ABERTO — canario na matriz)

Encontrado no M8 (2026-08-25, sondas no P2). No emitter armv7,
`o.total = src.count - o.start` e `o.f = o.f + x` gravam NaN/lixo no campo com
operandos sanos (medido: count=4, start=3, campo relido = fora de faixa; a MESMA
subtracao computada num LOCAL e depois atribuida grava 1 corretamente).
Curiosamente `o.f += x` (compound) sai correto — o lowering difere. arm64/x86_64
corretos. Familia provavel: clobber de valueReg/temp caller-saved entre a 2a
leitura de propriedade e o `_ntsc_set_property` (mesma familia de b0e0295, que
protegeu outro caminho).

Reproducao minima + canario:
`fixtures/checks/codegen/property_write_arith_rhs_armv7.ts`
(id `codegen_property_write_arith_rhs`; passa no host, FALHA no armv7 via
`bun run scripts/android/armv7-device-run.ts fixtures/checks/codegen/property_write_arith_rhs_armv7.ts`).

Impacto real: no M8/M4 os fechos de range (`entry.cmdCount = packed.count -
entry.cmdStart`) e os shifts de splice gravavam lixo no P2 — o reuso armava e
nenhum candidato se qualificava (826-1007ms por toggle continuavam). Contorno
canonico APLICADO nesses sites: computar o valor num LOCAL antes do write
(comentarios "ARMV7:" em ts-native-ui-engine/src/index.ts). Ao consertar o emitter,
os contornos podem ficar (sao inocuos) e o canario passa a proteger o resto do
codigo, que continua usando a forma inline livremente.

## ✅ FECHADO (2026-09-13): `Buffer.alloc` SIGSEGVa quando chamada por valor-funcao lido de array no top-level

- Fechado pela mesma correcao de argumento omitido em chamada de closure
  (`emitPreparedTsCall(..., unknownCalleeArity)` em `llvm/emitter/expr.ts`: os registradores
  de argumento que o chamador nao preenche recebem `undefined`). A/B no tip: com a correcao o
  repro abaixo imprime `len 3` e `buffer_basic`, `net_basic`, `net_loopback_basic` passam; sem
  ela, SIGSEGV (exit 139) nos quatro. O mecanismo exato de uma closure SEM parametros ler o
  registrador sobrando nao foi rastreado — o historico abaixo fica como estava.

- Sintoma:
  - `SIGSEGV`. Tres gates da matriz vermelhos no branch `feat/self-hosted-runtime`:
    `buffer_basic`, `net_basic` e `net_loopback_basic`. Os tres passam no `master`.
  - Os tres usam `native:test`, cujo runner guarda os callbacks numa lista e os
    invoca por `lista[i]()` — que e exatamente a forma que quebra.

- Repro minimo (7 linhas), `git show ac13ce1f:scratchpad/repro_buffer_alloc_indirect_call.ts`:
  ```ts
  import { console } from "native:console";
  import { Buffer } from "native:buffer";
  const fns: Array<() => void> = [];
  fns.push(() => { const b = Buffer.alloc(3); console.log("len " + b.length); });
  const f = fns[0] as () => void;
  f();
  ```

- Precisa das DUAS coisas ao mesmo tempo:
  - `Buffer.alloc` dentro do callee — trocar por `[].push` ou por `console.log`
    nao quebra;
  - a chamada indireta por valor-funcao lido de ARRAY, no TOP-LEVEL do modulo —
    a mesma chamada dentro de uma funcao (`buf_f`) passa, e o mesmo valor-funcao
    guardado num `const` e chamado direto (`buf_d`) passa. Familia conhecida
    "funciona em funcao, quebra no top-level" (fast path local vs global).

- Diagnostico (relatorio de crash do macOS):
  - `EXC_BAD_ACCESS` / `KERN_INVALID_ADDRESS at 0x00000000003ff800`.
  - Pilha: `ntsc_value_to_double` <- `ntsc_value_to_i32_runtime` <-
    `.L_to_int32_slow_7`.
  - Ou seja: o ARGUMENTO de `Buffer.alloc` chega corrompido e o caminho lento de
    conversao para i32 desreferencia lixo. `0x3ff800` tem cara de bits altos de
    double IEEE754 (`0x3FF8...` = expoente de 1.5), o que aponta para payload cru
    de double ocupando o lugar de um `Value`.

- Introduzido em `9a30aaa` (`fix(emitter): if(0) era truthy e if(1) falsy —
  scratch clobber; + fase 2 do porte armv7`), achado por bisseccao automatica
  entre `master` e o tip. Aquele commit mexe justamente na disciplina de temps e
  scratch do emissor — mesma familia de `project_temp_pool_use_after_release`.

- Status:
  - FECHADO em 2026-09-13 (ver o topo desta entrada).

## 61) 🔴 ABERTO: tipo estrutural mais estreito que o valor real le SLOT ERRADO (subtipagem estrutural)

- Sintoma:
  - Uma função com parâmetro de tipo estrutural anônimo (ex.: `{ bounds: Rect;
    clipBounds: Rect }`) recebe um valor de um tipo NOMEADO maior, com vários
    campos ANTES de `bounds`/`clipBounds` (ex.: `index, depth, order,
    parentIndex, node, tagName, idText, classNameText, bounds, clipBounds`).
    Isso é subtipagem estrutural TypeScript válida (o valor maior tem todos os
    campos exigidos pelo tipo menor) — não é erro de uso. A leitura de
    `entry.bounds.x` dentro da função crasha com `EXC_BAD_ACCESS` num endereço
    pequeno/inválido (não nulo — ex.: `0x341`), em vez de ler o campo correto.
  - Reproduzido tanto em host (arm64 darwin) quanto no SUNMI P2 (armeabi-v7a
    real) — não é ARMv7-específico.
- Causa suspeita (não confirmada por leitura de ASM/emitter ainda):
  - O compilador provavelmente computa o offset de `bounds` a partir do tipo
    DECLARADO do parâmetro (2 campos, `bounds` no offset 0) em vez do shape
    REAL do valor passado (10 campos, `bounds` bem mais adiante) — mesma
    família já registrada em memórias de sessão anteriores como
    "shape-slot union misread"/"structural subtype slot miscompile" (causa
    geral em aberto, não fechada por este achado).
- Escopo afetado:
  - Genérico, no compilador (`packages/ts-native-compiler`/emitter), não específico de
    `ts-native-ui`. Encontrado originalmente num teste de
    `ts-native-ui-engine` (comparação de `HitTestEntry` real contra um parâmetro
    tipado com um subconjunto estrutural dos mesmos campos).
- Reprodução mínima (compiler-only, sem ts-native-ui):
  - `fixtures/labs/armv7/structural_type_shape_slot_offset_armv7.ts` —
    roda via `bun run cli.ts compile ... --platform=darwin --format=macho
    --artifact=executable` (host) e `bun run
    scripts/android/armv7-device-run.ts fixtures/labs/armv7/structural_type_shape_slot_offset_armv7.ts`
    (P2 real). Crasha (`EXIT=139`) nas duas plataformas.
- Workaround (observabilidade, NÃO é correção do compilador):
  - Usar o tipo NOMEADO real (importado) como parâmetro em vez de um tipo
    estrutural ad-hoc, nos sites onde isso for possível — evita o sintoma
    nesses call-sites específicos, mas não fecha o defeito do compilador, que
    continua existindo para qualquer código (inclusive de terceiros) que use
    tipagem estrutural legítima do TypeScript.
- Status:
  - ABERTO. Sem canário de correção — só o reprodutor de falha acima. Não
    tentar corrigir na origem (emitter) sem repro/ASM adicional; contexto
    completo em `artifacts/pos-fix-20260905/cause.md` §4 (commit 771f624a).

The x86 nested-binary operand alias is fixed by excluding the live right operand
when allocating the destination and restored left operand. Legacy lifetimes are
preserved; globally changing Binary result ownership regressed ARM layout. The
shared TOTP C ABI executed 600 RFC checks and three invalid inputs on Darwin
x86_64/Rosetta using non-eliminable checks. Windows PE TOTP execution now passes in Wine 11.16; the RN Windows host remains
a separate pending gate. The old assertion-only Windows harness result is not
accepted as evidence.

The property-lookup helper now branches directly on strcmp's return register.
Allocating a zero temporary after the call could reuse RAX and turn every key
comparison into equality, dispatching the first method instead of the requested
one. This was reproduced in the compiled Windows vault before the correction.

## 62) `native:date` reescrito sobre aritmética própria (libc só para relógio e zona)

- Sintoma original (medido por diferencial contra bun/node em 6 timezones):
  - `new Date("2024-03-10T12:34:56.789Z")` devolvia `NaN`. O parser era `strptime`
    com quatro formatos fixos e `.000Z` era literal — qualquer outro milissegundo,
    offset (`+02:00`), forma sem segundos (`12:34Z`), `2024-03`, `2024`, RFC 2822
    ou `March 10, 2024` não entrava.
  - `toISOString()` sempre imprimia `.000`: o formato era `%Y-%m-%dT%H:%M:%S.000Z`.
    `new Date(-1).toISOString()` dava `…59.000Z` em vez de `…59.999Z`.
  - Ano anterior a 1900 em `fromParts` devolvia `-1000`: `timegm` responde `-1` em
    erro e o valor era multiplicado por 1000 e usado como tempo.
  - `getTimezoneOffset()` em instante pré-1900 devolvia lixo (`-36816479`) pela
    mesma falha de `timegm`; a conversão local ficava com o dobro do valor.
  - `new Date(1.7)` dava `NaN` (faltava `ToInteger`) e `new Date(8.64e15 + 1)`
    era aceito (faltava `TimeClip`).
  - `d2 - d1`, `+d`, `` `${d}` `` e `"x" + d` operavam sobre o objeto: subtração
    devolvia um inteiro pequeno e negativo e a concatenação dava `[object Object]`.
    Miscompile silencioso — nada falhava.
- Correção:
  - Toda a aritmética de calendário, o parser e `toISOString`/`toUTCString` passaram
    para TypeScript em `packages/ts-native-compiler/src/features/date/runtime/index.ts`. Restam nativos
    apenas `nowMs()`, `localOffsetSeconds()` (lido de `tm_gmtoff`, em segundos, o que
    também corrige offsets LMT como `+05:21:10` de Asia/Kolkata em 1900) e os
    formatadores locais dependentes de zona.
  - `resolve-pass.ts` insere `valueOf`/`toString` nos operadores, conforme `ToPrimitive`.
  - Chave posicional de tipo Date passou a carregar a categoria do nó: `s1`,
    `s1.toISOString()` e `s1.toISOString().length` começam na mesma coluna e a chave
    só-posição fazia um `length` herdar o tipo Date do receptor.
- Divergência remanescente (deliberada):
  - `toString()`/`toTimeString()` nomeiam a zona com a abreviação do libc (`-03`,
    `CET`); ECMA-262 pede o nome longo do CLDR ("Brasilia Standard Time"), que exige
    ICU. UTC é escrito por extenso pelo runtime, então `TZ=UTC` continua idêntico
    byte a byte. Listado em `KNOWN_DIVERGENCES` em `scripts/compiler/check-date-parity.ts`.
  - `Date.parse` de texto fora do formato ISO segue as regras do V8 (§527).
- Gate: `bun run check:date:parity` (277 casos x até 6 timezones = 1372 comparações,
  contra bun como baseline bloqueante e node como informativo) e os fixtures
  `date_parse_contract`, `date_time_value_contract`, `date_string_output_contract`,
  `date_coercion_contract`, `date_local_contract`.
- Divergência remanescente 2 (deliberada):
  - Sem argumentos (com idioma, §741), `toLocaleString`/`toLocaleDateString`/`toLocaleTimeString` respondem sempre no
    formato en-US (`3/10/2024`, `9:34:56 AM`), em qualquer host e sob qualquer `LANG`.
    O formato exato de outro locale é tabela CLDR (ICU, não linkada); ler o locale do
    processo exigiria nomear as constantes `LC_*`, que diferem entre macOS, glibc e
    bionic — resposta errada em silêncio no device é pior que resposta documentada.
    Build small-icu do node faz a mesma troca.
- armv7: passou a compilar. Antes nenhum programa com `native:date` construía para
  armeabi-v7a — o caminho de date pedia um quinto registrador de argumento e AAPCS32
  tem quatro (`argFallback`). `tm_gmtoff` lá fica no byte 36 e tem 4 bytes, e `time_t`
  de 32 bits satura em 1901-2038 antes de chegar à libc (só afeta hora local nos
  extremos; todo o lado UTC é aritmética e não tem esse teto). Não há como executar
  armv7 no Mac nem no emulador arm64 — validado por assembly, falta rodar no P2.
- Status: resolvido, com as duas divergências documentadas acima.

## 63) Linux executável: `-nostdlib` mais entry `start` produzem ELF com `e_entry = 0`

- Reprodução: `bun run cli.ts compile <programa>.ts -o /tmp/x --platform=linux --format=elf`.
- Sintoma: `lld` avisa `cannot find entry symbol _start; not setting start address`,
  o link "passa", `file` reconhece um ELF do alvo e `readelf -h` mostra
  `Entry point address: 0x0`. É um arquivo que o kernel não executa.
- Causa, em duas partes:
  1. o prólogo de executável do backend arm64
     (`packages/ts-native-asm/src/arch/arm64.ts`) declara a entry como
     `globalSymbol("start")`. Em Mach-O `globalSymbol` prefixa com `_` e o
     símbolo sai `_start`, que é o nome certo; em ELF não há prefixo, então o
     `.s` declara `.globl start` e o `lld` continua procurando `_start`;
  2. `cli.ts` linka executável com `-nostdlib` (só troca para `-nostartfiles`
     quando há fonte C de runtime e a plataforma é `linux`), e sem a CRT ninguém
     define `_start`.
- O programa precisa de libc de qualquer forma: o `.s` chama `malloc`, `memcpy`,
  `snprintf`, `strcmp` e `strlen`.
- Contorno em uso: `ts-native build --platform linux` NÃO copia o `-nostdlib`.
  Ele cross-linka com a CRT normal (`zig cc -target <arch>-linux-gnu`), e aí o
  `_start` da glibc chama o `main` que o próprio `.s` define.
- Validação: o ELF cross-linkado foi conferido apenas por `file` (estática); não
  foi executado num host Linux.
- Status (2026-12-11): CORRIGIDO para host Linux com alvo Linux no `cli.ts`: executável liga com a CRT e a
  libc padrão (`linuxHostLink`), sem `-nostdlib`/`-nostartfiles`. Executado de verdade em arm64 musl (Alpine,
  Mi 12 Lite): 33 dos 44 testes da amostra da régua que o Node passa rodam (http 17/18, net 15/15; tls e
  https esbarram em `native:fs` sem implementação Linux, §234). Canário:
  `packages/ts-native-compiler/src/features/timers/linux-host.test.ts` (só Linux, pulado fora).
  O link CRUZADO (host != alvo) foi corrigido em 2026-12-26: ver §510. `--artifact=shared` no Linux é o §64.

## 64) `--platform=linux --artifact=shared` não linka: `.hidden` só é emitido no Android

- Reprodução: o mesmo programa da entrada 63, com
  `--platform=linux --artifact=shared`:
  `relocation R_AARCH64_ADR_PREL_PG_HI21 cannot be used against symbol '_itoa_buf'; recompile with -fPIC`.
- Causa: `shouldHideSharedSymbol` (`packages/ts-native-asm/src/index.ts`) exige
  `target.platform === "android"`. Em `linux` + `shared` o `.s` sai com ZERO
  `.hidden` e `_itoa_buf` fica global, portanto preemptível; o acesso continua
  sendo `adrp`/`add` (PC-relativo), que só vale para símbolo não-preemptível.
  Medido nesta rodada: o mesmo programa em `--platform=android` emite 82
  `.hidden` e linka.
- A política de visibilidade está presa à PLATAFORMA, quando o que decide é o
  par (formato ELF, artefato shared).
- Status: ABERTO. `--platform=android --artifact=shared` é o caminho suportado
  para `.so` hoje.

## 65) `String(x)` não resolve; `(x).toString()` compila e miscompila

- Reprodução, com `native:console`:
  - `console.log(String(6 * 7))` → `[emit] Unresolved identifier: String`;
  - `console.log((6 * 7).toString())` → compila, e o binário imprime
    `[runtime] attempted to call non-function` seguido de `undefined`;
  - `console.log("" + 6 * 7)` → imprime `42`.
- O segundo caso é o perigoso: compila limpo e só erra em tempo de execução.
- Contorno: concatenar com string vazia.
- Status: ABERTO.

## 67) `native:net` não tem transporte real

- `Server` e `Socket` se falam por um registry EM PROCESSO. Não há `socket`,
  `bind`, `listen` nem `accept` no runtime: um servidor "escuta" no nada e
  nenhum cliente de fora do processo se conecta.
- Não é defeito escondido, é a fronteira declarada da feature
  (`packages/ts-native-compiler/src/features/net/README.md`): "`Server` e `Socket` usam um
  registry em processo para conexões determinísticas" e "backends POSIX/lwIP
  futuros devem trocar a camada de transporte sem mudar a API pública".
- Consequência prática: o molde `lib` do `ts-native init` não promete rede — um
  projeto novo que tentasse servir HTTP passaria no teste e não atenderia
  ninguém.
- Status: ABERTO por desenho; falta o backend de transporte.

## Chamada de método opcional em `finally` — corrigido

O bug de `workspace?.close()` dentro de `finally` foi corrigido no emitter de
`Call` com `OptionalChain`: o receiver é avaliado uma vez, o método mantém
`this`, e receiver nulo pula tanto os argumentos quanto a chamada. O canário
`fixtures/checks/native-abi/optional_method_finally.ts` verifica as duas
ramificações em Darwin ARM64/x86_64 pelo gate
`bun run scripts/compiler/check-native-optional-method-finally.ts`.

## `native:u32` — limites do primeiro contrato


O lane explícito `native:u32` foi validado em ARM64 e x86_64 Darwin. ARMv7 ainda
recebe erro de compilação. A conversão `from` pode usar o helper numérico no
limite de entrada para normalizar Number; o núcleo aritmético é inline. O contrato
aceita renomear o import de `u32`, mas chamadas via variável que recebe esse
objeto não são suportadas e falham na compilação. A feature não afirma tempo
constante nem limpeza de valores temporários em registradores
ou pilha. Aplicações criptográficas precisam provar esses requisitos em gates
próprios antes de expor chaves privadas em um servidor público.

X25519 usa agora uma arena nativa de 2560 bytes para os 20 campos; `Bytes.close`
apaga a capacidade antes de liberar a arena e a cópia da scalar em todos os
caminhos observáveis. O gate verifica o núcleo sem helpers numéricos ou alocação
GC e os vetores/peers TLS1.3 nos dois ABIs Darwin. Essa prova não cobre valores
temporários em registradores ou spill de pilha, nem elimina chamadas de
conversão de ponteiro em caminhos de fallback de `native:mem`. A medição de três
execuções do fixture de vetores foi de 2,949 s para 1,750 s (mediana ARM64) e
1,872 s para 1,929 s (mediana x86_64) após a migração; a diferença x86_64 é
pequena frente à variância do host e não sustenta alegação de ganho ali.

O tipo TS `ptr` é atualmente um alias de `number`, não uma prova da representação
ABI. O mesmo parâmetro `ptr` de `native:u32` pode receber um endereço inteiro tagueado
ou, quando a palavra não cabe em 61 bits, um ForeignHandle (heap kind 8, endereço no slot 0; §412). `fixtures/checks/native-mem/typed_ptr_dual_representation.ts`
roda os dois caminhos de endereço no mesmo `loadWord`/`storeWord` em ARM64 e x86_64. Portanto, o
emitter mantém a discriminação de Value; remover esse caminho apenas pelo tipo
`ptr` quebraria um dos dois casos. O helper `_ntsc_value_to_u32_runtime` que
aparece no assembly desses métodos pertence ao ramo de NumberObject (heap kind
6), não é executado pelo ForeignHandle do `malloc` nem pelo endereço de
`mem.addr`. Esse texto no assembly, isoladamente, não mede custo no caminho
quente. `bun run scripts/compiler/check-native-typed-ptr.ts` preserva o contrato.

## 69) TLS 1.3 sobre o canal comum e defeitos de compilador achados no caminho (2026-09-28)

**Arquitetura.** `src/channel.ts` define `Channel` (TCP) e `src/tls13/channel.ts`
define `Tls13Channel`, que apresenta os records TLS 1.3 como canal de bytes. As
conexões HTTP/1.1 (`ServerConnection`, `Client`) e HTTP/2 (`H2ServerConnection`,
`Client`) rodam iguais sobre os dois. `src/tls13/secure-server.ts` é o servidor
público com certificado; os clientes `PinnedTls13Client` e `PinnedHttp2Tls13Client`
passaram a ser subclasses dos clientes em claro. O canário `Tls13CanaryServer`, o
coordenador privado e as sessões de aplicação TLS paralelas foram removidos.

**Comportamento que mudou.**
- Servidor TLS: aceita cliente sem ALPN como HTTP/1.1 (RFC 7301). Antes recusava
  o `https.request` padrão do Node, que não manda ALPN.
- Cliente TLS 1.3 HTTP/1.1: a conexão é persistente (um handshake para várias
  requisições). Quando o servidor fecha a conexão, a próxima requisição reconecta;
  uma falha fecha o cliente, como no cliente em claro. Erros de HTTP saem da camada
  HTTP (`HTTP_TIMEOUT`, `HTTP_TRUNCATED_MESSAGE`, `HTTP_CLIENT_CLOSED`); erros de
  TLS continuam `TLS13_*`.
- Registro TLS: o nonce usa a sequência de 64 bits (RFC 8446 §5.3); a época vai até
  2^24 records e o nosso lado manda KeyUpdate antes disso; KeyUpdate recebido é
  processado e `update_requested` é respondido (interop OpenSSL).
- Reason phrase: `statusText()` segue `http.STATUS_CODES` do Node nos servidores
  HTTP/1.1 em claro, PSK e TLS 1.3 (antes era "Response" para todo status).

**Defeitos de compilador corrigidos, todos silenciosos, com fixture na matriz:**
`switch` comparava palavra de máquina (string montada em runtime nunca casava
`case "GET"`) — `switch_strict_equality`; o avaliador de constantes do O1/O2
truncava (`1.5 * 2` dava 2, `7 / 2` dava 3, `1 / 0` dava 0) —
`number_zero_literal_narrowing` e o gate O2 de seams; o tipo literal `0` virava
fato exato +0 e perdia -0; `Math.min` não existia e `Math.max` errava NaN/-0 em
x86_64/ARMv7 — `number_math_min_max`; o acumulador de `min`/`max` era clobberado
por chamada no argumento seguinte; `super.m()` só funcionava no primeiro método da
classe (a visão `__super` guardava `this` em temp do pool através de chamadas) —
`class_super_method_calls`; `"x=" + v` com `v` true/null sem tipo estático saía
`[unknown]` (literal materializado antes do label de salto) —
`concat_value_coercion`; exports e classes homônimos entre módulos quebravam o
link ou construíam a classe do módulo errado — `toplevel_collision_exported_homonyms`.
No cliente HTTP/2 compartilhado, o `pump()` só rodava depois de drenar a saída
inteira e o laço dormia esperando o par, travando corpos acima da janela quando
frames de controle chegavam em records separados (caso do TLS).

**Limites que continuam.**
- Desempenho do TLS (números desta seção, superados pela seção 70): assinatura
  RSA-2048 ~0,63 s e RSA-4096 ~4,5 s (ARM64), AES-GCM na ordem de 100 KB/s. O
  servidor é cooperativo numa thread: a assinatura de um handshake atrasa as
  outras conexões.
- Sem trust store do sistema: o cliente exige pin DER ou âncoras DER explícitas.
- Servidor só com certificado RSA (2048–4096 bits, RSA-PSS-SHA256); só
  `TLS_AES_128_GCM_SHA256` e X25519, sem HelloRetryRequest (o cliente precisa
  mandar key share X25519); sem retomada de sessão/0-RTT; sem certificado de cliente.
- `SecureServer` não tem `drain()` gracioso (o h2c tem); o prazo da conexão H2 é
  absoluto, não por inatividade; `poll()` espera só no socket de escuta.
- Execução validada em macOS ARM64/x86_64; ARMv7 só montou os helpers de
  `Math.min/max` (execução no P2 pendente).

Gates: `check-native-https-secure-server.ts`, `check-native-https-secure-server-edges.ts`,
`check-native-tls13-channel.ts`, `check-native-tls13-keyupdate.ts` e o agregado
`check-native-network.ts`.

## 70) Cifra por hardware e dois miscompiles de valor lógico (2026-09-28)

**Corrigido.** AES-128-GCM e SHA-256 do TLS passam a rodar nas instruções da CPU
via `native:crypto` (ARM64: AESE/AESMC, PMULL, SHA256H; x86_64: AES-NI e
PCLMULQDQ), com o TS atual como fallback. Medido em `scripts/bench-native-crypto.ts`
(ARM64): selar um record de 16 KiB caiu de ~114 ms para ~0,12 ms e SHA-256 de 1 KiB
de ~3,85 ms para ~0,019 ms. `NTSC_CRYPTO_SOFTWARE=1` força o fallback;
`check-native-crypto-engines.ts` compara os dois motores com o Node e
`check-native-crypto-kernels.ts` compara os kernels crus com Node e com
referências JS de GHASH/SHA-256 (elas mesmas conferidas contra o Node).

Achados no caminho, ambos silenciosos e anteriores a esta sessão:
- `a && b` / `a || b` eram inferidos como `number` pelo emissor, então
  `const nome = vazio || "padrão"` imprimia `nan` na concatenação (e booleanos
  também). Agora o tipo é o dos operandos (iguais) ou `unknown`.
- Toda variável cujo tipo inferido fosse `fractional-number` era tida como sempre
  verdadeira: `let x = 0.5; x = x - 0.5; if (x)` entrava no ramo. E no teste
  dinâmico o valor do operando esquerdo não sobrevivia à chamada do helper de
  truthiness quando o pool o tinha posto no registrador de retorno (`%rax` no
  x86_64): `f() || 2` com `f()` fracionário dava `0`. Fixture
  `logical_operand_values` (falha em 12 casos sem as correções).
- O FFI devolve `null` (não `0`) para ponteiro NULL; `Bytes` comparava o `malloc`
  com `0` e nunca detectaria falta de memória.

Aritmética de inteiros grandes. A lane crua (`"use raw"`) deixou de empilhar o
operando esquerdo quando o direito é folha ou expressão simples, usa imediato em
deslocamento/multiplicação por potência de 2, compara e desvia direto nas
condições de `for`/`while`/`if`, soma offset simples em `mem.*` sem estacionar a
base e lê constantes inteiras imutáveis de módulo como imediato (contrato em
`llvm/emitter/README.md`). O laço interno do Montgomery caiu de ~100 para ~37
instruções. O X25519 foi para a lane crua (limbs de 16 bits, tudo abaixo de 2^32,
portável ao ARMv7) e a exponenciação RSA usa janela fixa de 4 bits com seleção por
máscara. Medido (ARM64 / x86_64 no Rosetta): X25519 ~155–184 ms → ~6,9 / 2,3 ms;
RSA-2048 ~641 → ~178 / 162 ms; RSA-4096 ~4,5 s → ~1,1 s. Três gates de forma de
assembly foram ajustados ao novo formato sem perder a intenção (desvio só em
contador público; `i32` com condição com sinal; `x * 2` pode ser `lsl #1`) e o
gate do RSA passou a reconhecer tagging pelo par `<< 3` + `+ 1`, não por qualquer
deslocamento por 3.

**Limites que continuam.**
- x86_64 sem kernel de SHA-256 (o Rosetta não expõe as extensões SHA; código não
  testável aqui) e ARMv7 sem nenhum kernel: ali o TS continua sendo o caminho.
- Locais da lane crua ainda moram no frame (load/store a cada uso); o próximo
  degrau de desempenho é mantê-los em registradores. O handshake de servidor fica
  dominado pela assinatura RSA (~0,18 s), que ainda faz duas exponenciações extras
  para inverter o blinding (Fermat) a cada assinatura.

## 71) Android (arm64 e ARMv7): `native-http` na bionic, e o que o ARMv7 escondia (2026-09-28)

**Corrigido.** No Android o `native-http` caía no `platform.ts` genérico e lançava
`HTTP_PLATFORM_UNSUPPORTED`. `platform.android.ts` descreve a bionic LP64 e ILP32:
constantes do kernel Linux, errno por `__errno()` e `struct addrinfo` na ordem BSD
(`ai_canonname` antes de `ai_addr`, ao contrário da glibc), com os offsets de
ponteiro tirados de `mem.wordBytes()` (novo: largura de palavra do alvo, constante
do emissor). `monotonicMs` lê `tv_nsec` em `mem.wordBytes()`; o aleatório do
Android lê `/dev/urandom` (`getentropy` só existe a partir da API 28; os hosts
suportam 24). O motor de software do TLS foi para a lane crua (`tls/crypto-raw.ts`:
SHA-256, AES-128 com o circuito Boyar–Peralta, CTR e GHASH), o que tirou o
`native:u32` — que não compila no ARMv7 — do caminho, e deixou o software 38–160×
mais rápido (SHA-256 1 KiB 0,10 ms ARM64 / 0,029 ms x86_64; AES-GCM 16 KiB ~13 ms).
(O pacote `native-http` saiu no §355, e desde 2026-12-23 o gate roda só em arm64: ARMv7 está fora de foco e `native:tls` cai nele com SIGSEGV.) `scripts/network/check-native-android-network.ts` rodava num aparelho adb real (Xiaomi
arm64, que executa ARMv7 em AArch32), nas DUAS arquiteturas: motores de cripto
contra o Node (no arm64 os kernels de hardware detectados por `getauxval`; no ARMv7
o motor cru), o cliente HTTP/2 sobre TLS 1.3 nativo contra um servidor Node no host
(`adb reverse`) e o servidor TLS 1.3 nativo atendendo clientes Node HTTP/1.1 (com e
sem ALPN) e HTTP/2 (`adb forward`). Handshake do cliente no celular: ~0,4 s (arm64),
~0,6 s (ARMv7). Sem aparelho, o gate só avisa e sai com 0.

Defeitos do compilador que só apareciam no ARMv7, todos silenciosos e com fixture:
- throw vindo de um chamado nunca alcançava o `try` de outra função: a checagem do
  ponteiro do `jmp_buf` antes do `longjmp` era com sinal, e no ARMv7 a pilha (onde
  o `try` de função guarda o `jmp_buf`) fica acima de 2^31 — `throw_through_function_try`;
- `new Derived(...)` chamava o construtor BASE com os argumentos do derivado e o
  corpo do derivado nunca rodava: o bind da cadeia de construtores segurava ~8
  temporários num pool de 4 e recebia registrador vivo de volta. Reescrito com os
  valores fixados na pilha (novo `peekStack` no builder), no máximo 3 vivos —
  `derived_constructor_arguments`;
- `Date.now()` saía truncado (`struct timeval` de 32 bits lido com offsets de 64 e
  segundos·1000 além da palavra); todo `Date` local montava o `struct tm` em pares
  de `int` empacotados em 64 bits (`lsl #32`, que nem monta no ARMv7);
- `splice` com inserção e `arr.length = n` lançavam `Invalid array length`
  (comparação com sinal contra `0xffffffff`, que é `-1` numa palavra de 32 bits), e
  o `splice` usava 4 var regs ao mesmo tempo onde o ARMv7 tem 3 (a remoção não
  removia; a inserção dava SIGSEGV);
- FFI variádica de inteiros (`fcntl`, `open`) era recusada fora de LP64, mas o
  AAPCS32 passa inteiros variádicos como os fixos;
- `obj.campo += texto` (campo de classe, propriedade, chave computada) guardava
  `"[unknown]"`: a concatenação mantinha operandos e resultados em 4–6 var regs
  vivos ao mesmo tempo, o ARMv7 tem 3, e o var reg alocado além do terceiro derrama
  o dono MAIS ANTIGO — correto só para vidas aninhadas. A conversão do lado direito
  recebia o registrador do próprio operando e gravava o literal padrão em cima.
  Agora os operandos esperam na pilha (`emitStringConcatValues`, template literal),
  e os literais da conversão carregam direto no registrador de saída, sem temp do
  pool (no x86_64 o temp do literal chegou a ser o da entrada) —
  `string_concat_operands`.
Em todos os alvos: `new Error(expr)` com mensagem não-literal virava `"Error"` e a
expressão (com efeitos colaterais) era descartada — `error_dynamic_message`.

**Aberto — decisão de produto.** A bionic do Android 11+ marca ponteiros de heap
no byte alto (TBI: `malloc` devolve `0xb4…`). Isso quebra o invariante do
`native:mem` de que um endereço de userspace cabe no inteiro taggeado de 61 bits:
`mem.addr(p)` sai `-8,6e17`, `mem.addr(p) + 7` lê o byte errado (o double nem é
exato ali) e ponteiros lidos com `readUsize` perdem a tag — o `free` da bionic
aborta com tag truncada. Sintoma real: SHA-256("") saía `36 1a b6 32…` (estado
inicial copiado como zeros) nos dois motores, e SIGSEGV em `ntsc_get_property`.
Vale para QUALQUER código ntsc com aritmética de `mem.addr` no Android arm64 (o
ARMv7 do POS não tem tag). O executável de teste chama
`mallopt(M_BIONIC_SET_HEAP_TAGGING_LEVEL, M_HEAP_TAGGING_LEVEL_NONE)` antes de
qualquer alocação, num construtor ligado por `scripts/android/native-android-device.ts`. Para apps, as saídas são: `android:allowNativeHeapPointerTagging="false"`
no manifesto do host, a mesma chamada no init do runtime, ou uma representação de
ponteiro sem perda no compilador.

**Limites que continuam.** O ARMv7 não tem kernel de hardware de cripto (AArch32
tem AESE/VMULL.P64/SHA256H nos núcleos ARMv8; não implementado): lá o motor cru é
o caminho. O pool de 4 temporários do ARMv7 ainda é sobre-assinado em outros pontos
do runtime (console, leitura dinâmica de propriedade, caminho lento da soma): o
detector `NTSC_ASM_TEMP_DEBUG=warn` os lista. Matriz ARMv7 no aparelho
(`scripts/android/armv7-matrix.ts`): 137/335 antes da sessão, 190/346 depois (a maior parte
do resto é app de UI que não compila para executável). Falhas de runtime que já
existiam antes e ficam fora do escopo de rede: `native:performance` sem runtime no
ARMv7 (os `ntsc_perf_*` são `udf`, SIGILL — também derruba os fixtures de perf de
JSON), int32/uint32 com heap double (`bitwise_int32_semantics`,
`number_to_uint32_heap_double_runtime`, `number_bitwise_metamorphic_contract`),
`native:timers` (abort/timeout), `date_coercion_contract`/`date_usage_contract`,
`native_json_parse_numbers`, `codegen_property_write_arith_rhs`. `mem_width_roundtrip`
não é defeito: grava 1234567890123 num `usize`, que no ARMv7 guarda uma palavra de
32 bits (fixture só LP64). A CLI recusa executável Android
(`--artifact=shared` só); o gate usa a API do compilador e linka com o clang do NDK.

## 72) `@abi("c")` removido; a entrada C trocava palavras e booleanos (2026-09-28)

**Decisão (usuário, 2026-09-28): `@abi("c")` saiu.** A única forma de export da
ABI C — o C chamando TS: entry de `pthread_create`, JNI cru, callback de host,
kernel cru chamado por endereço — é o registro `abi.c(fn)` do `native:ffi`, logo
depois da função. Ele passou a valer em qualquer módulo (antes só em `"use raw"`)
e também nos módulos de runtime das features, que têm programa TS próprio e não
carregam as declarações nativas: o coletor reconhece o `abi` pelo import de
`native:ffi`. `@abi("c")` agora é erro com a instrução de migração
(`abi_c_decorator_removed`); `@abi("value")` continua. Migrados: o kernel de
timers (thread e os dois waiters), as entradas JNI do host Android, o
callback do exemplo `rn-fabric-nojs` e os fixtures.

**Corrigido no mesmo wrapper** (`abi_c_word_params`, ARM64 e x86_64):
- retorno `usize`/ponteiro de uma export C devolvia o Value taggeado (`7` saía
  `57`) em todos os alvos; no x86_64 os temps ainda sobrescreviam `%rax` antes
  da leitura. Agora converte como argumento de ponteiro do FFI;
- o trecho genérico do retorno (boolean, number, jlong, opaque, string, void)
  segurava 11 temps vivos contra um pool de 9 (ARM64) ou 4 (x86_64/ARMv7): um
  teste posterior caía no registrador de `zero` e `false` voltava como 1 — vale
  também para retorno `jboolean` de JNI. Reescrito com um var reg, um flag e um
  scratch;
- o marshal `bool` do FFI (TS chamando C) alocava um 5º temp que, no x86_64, era
  o registrador do próprio argumento: todo `boolean` passado a C chegava `true`;
- parâmetro `usize`/`i32` era encaixotado com 29 bits no ARMv7 (um worker de
  pthread recebia `arg & 0x1fffffff` e escrevia em página não mapeada, de forma
  intermitente conforme o ASLR); agora `boxWordValue`, idêntico em 64 bits.

## 73) async/await com a semântica do JS, e 6 defeitos de laço/linguagem achados no caminho (2026-10-01)

**Corrigido.** O `async` era uma corrotina sem semântica de Promise: `await` só
como statement no topo da função; uma tarefa pendente nunca era retomada (só
funcionava porque toda tarefa terminava na hora); a continuação rodava na hora,
então `f(); log(2)` com `log(1); await g(); log(3)` em `f` imprimia 1,3,2 e não
1,2,3; um `throw` no corpo virava exceção nativa em vez de rejeição. O transform
foi reescrito (`optimizer/lower-async-pass.ts`, contrato em
`features/async/README.md`): corpo achatado em estados com saltos explícitos,
tabela de handlers por estado para `try/catch/finally`, registro de conclusão do
`finally`, `await` em qualquer posição com a ordem de avaliação do JS, e uma
fila de microtarefas (`features/async/runtime/index.ts`) drenada no fim do
`main`. A saída de `async_control_flow` é idêntica à do Node nos 4 modos
(ARM64/x86_64 × O0/O2).

Defeitos achados no caminho, todos silenciosos e com fixture:
- `break label`/`continue label` perdiam o rótulo no lowering e agiam no laço
  mais interno (`continue outer` virava `continue`) — `language_labeled_jumps`;
- `continue` dentro de `do-while` voltava ao início do corpo sem testar a
  condição: `do { ...; continue; } while (c)` não terminava;
- O2 dobrava a condição do `do-while` (e o corpo de `for-in`/`for-of`) com os
  fatos de ANTES do laço: `let n = 0; do { n++ } while (n < 3)` virava laço
  infinito — `language_labeled_jumps_o2`;
- `for...of` sobre array era desenrolado a partir dos elementos conhecidos na
  compilação: array montado em runtime não compilava, array alterado iterava o
  inicializador, e `break`/`continue` não tinham alvo. Agora é laço indexado
  sobre o conteúdo corrente; o helper `ntsc_get_index` passa a ser pedido no
  ponto da chamada (o nó gerado na emissão escapava da varredura prévia);
- `x instanceof Error` só era aceito sobre a variável do `catch`, e o resultado
  saía `nan` em concatenação (não era inferido como booleano) —
  `language_instanceof_error_any`;
- bloco solto (`case 1: { ... }`) não compilava ("Unsupported statement: Block").

**Aberto, próximo item.** Funções de usuário saem com o nome cru e global no
assembly: `function main()` colide com o ponto de entrada (link falha) e
`function close()`/`write()` sobrepõe o símbolo da libc que o próprio
`native-http` chama por FFI. Também faltam `TypeError`/`RangeError`, a API do
objeto `Promise`, `for await...of` (desde 2026-12-23 vale sobre `ReadableStream`) e await no topo do módulo (desde 2026-12-26, §463). A mensagem de
rejeição não tratada sai no stdout como `[runtime] uncaught exception` (o Node
escreve o erro no stderr); o código de saída 1 é o mesmo.

**Atualização (mesmo dia).** O símbolo cru foi corrigido: função de usuário sai
como `__ntsc_fn_<nome>` (`language_user_function_symbols`), exceto ABI/FFI/JNI,
prefixos exportados e `ntsc_`/`__ntsc_`. Os gates que inspecionam assembly
procuram o nome pelo helper `nativeFunctionSymbol` (`scripts/network/native-network-build.ts`).

## 74) `this` fora de classe, rest, spread/`apply`, métodos de Array e `a + n + s` (2026-10-01)

**Corrigido.** Levantamento para os testes oficiais do Node: dos 383
`test-http-*.js`, 121 usam `this` em função comum, e todo `common.mustCall`
repassa `this` e argumentos com `fn.apply(this, args)`. Nada disso existia:
- `this` fora de classe era erro de lowering ("Unsupported expression:
  ThisKeyword"); agora segue o JS (receptor, `undefined`, `fn.call(t)`, arrow
  herda) — `language_function_this_binding`;
- parâmetro rest era baixado como parâmetro comum: recebia só o primeiro
  argumento e `for (const x of rest)` dava SIGSEGV; spread em chamada e
  `fn.apply` não compilavam — `language_function_rest_spread`. A convenção de
  chamada ganhou o bloco `{this, contagem}` (ABI_SYMBOLS, "Chamada TS");
- `Array.prototype` só tinha `push/pop/splice/length`; `join/map/filter/...`
  davam "attempted to call non-function" — agora em TS no runtime de array,
  tecido só quando usado — `native_array_prototype_methods`;
- `obj.rotulo + 1 + "x"` saía `"nanx"`: `+` com operando de tipo desconhecido
  era tipado como número e o resultado intermediário (texto) era convertido como
  número. Pré-existente (o checkpoint anterior também errava) —
  `language_string_concat_unknown_operand`;
- O2 desmontava (substituição escalar) um objeto literal cujo método era chamado
  como `obj.m()`: o método lia `this.n` como `NaN`.

A `lib` de tipagem passou de ES2020 para ES2023 (`at`, `findLast`,
`Object.hasOwn`), o que o Node 22 implementa.

**Limitações.** Spread de iterável que não é array (Set, Map, string por code
point) lê por índice; o objeto `arguments` não existe; função exportada para C
(abi.c, JNI, ABI value) não pode usar `this` nem rest. Lacunas ainda abertas para
os testes do Node (sondadas, comparadas com o Node): `String()`/`Number()`/
`parseInt`/`Object.*`/`Math.max` e outros globais, `TypeError`/`RangeError`,
`class X extends Error`, propriedade dinâmica (expando) em objeto, regex,
desestruturação, `??=`/`||=`, closure capturando `let` do `for`, métodos de
string (`toLowerCase`, `split`...), `Promise` e os globais de timer sem import.

## 75) Closures com os ambientes do JavaScript (2026-10-01)

**Corrigido.** A conversão de closures tinha um único ambiente "achatado" por
função, sem elo entre níveis nem ambiente por bloco. Todos os sintomas eram
silenciosos:
- closure criada num laço via a mesma variável: `for (let i...) fns.push(() => i)`
  saía vazio, `for (const w of xs)` dava `undefined`, `const v` no corpo de um
  `while` dava o último valor para todas (`444` em vez de `024`);
- closure dois níveis abaixo lia o slot errado (`x + y` dava 6 em vez de 4) e uma
  terceira closure que alterava `body += ...` de dois níveis acima não alterava;
- método de classe que lê variável da função em volta dava `NaN`;
- `for (let j ...)` no topo do módulo, capturado por closure, não compilava.

O lowering passou a usar ambientes léxicos encadeados (IR_SPEC, "Ambientes
léxicos das closures"). Fixture `language_closure_lexical_environments`
(+`_o2`), idêntico ao Node nos 4 modos. No caminho:
- a inferência de tipo do emissor seguia a forma registrada de
  `r = { 0: r[0], ... }` para sempre (o compilador travava);
- a substituição escalar do O2 desmontava um objeto declarado no `init` do
  `for` olhando só o `init` (condição, update e corpo também o leem).

## 76) Erros embutidos, `extends Error` e `instanceof` de classe (2026-10-01)

**Corrigido.** Só existia `Error` (e `new Error()` sem argumento tinha mensagem
`"Error"`, não `""`); `TypeError`/`RangeError` e cia. não existiam;
`class X extends Error` não compilava; `instanceof` só aceitava `Error`.
Agora: o objeto de erro nativo tem `message`, `name` e o índice do construtor
embutido (`__builtin`, lido pelo `instanceof`, porque `name` pode mudar);
`new TypeError(m)` e `TypeError(m)` funcionam; `class X extends TypeError`
deriva de uma classe base em TS tecida só quando usada
(`parser/builtin-errors.ts`); toda instância de classe guarda `__class` e
`x instanceof C` percorre `__class` → `__extends`; `instanceof Array/Function/
Object` testam o tipo de heap. `__class`/`__super` não aparecem no
`JSON.stringify`. Fixture `language_errors_and_instanceof` (+`_o2`).

**Limitações.** Instância de subclasse de erro é instância de classe (não erro
nativo): `console.log` a imprime como objeto, e o Node imprime a pilha;
`cause`: §679.

## 77) Desestruturação (2026-10-01)

**Corrigido.** `const { a } = o`/`const [x, y] = xs` não compilavam, e um
parâmetro com padrão (`function f({ host, port })`) era DESCARTADO da lista de
parâmetros em silêncio (os seguintes mudavam de posição). Agora o lowering
desmonta padrões de objeto e array em declarações, parâmetros (o parâmetro
chega num local sintético e é desmontado na entrada, depois dos defaults),
cabeçalhos de `for-of`/`for-in`/`for` e atribuições (`[a, b] = [b, a]`,
`({ x } = o)`): a fonte é lida uma vez, cada elemento uma vez, o padrão vale
quando o elemento é `undefined`, rest de array é `slice`, e os nomes
desmontados são capturáveis por closure como qualquer binding. Fixture
`language_destructuring` (+`_o2`).

**Limitações.** Rest de objeto (`{ a, ...rest }`) usava as propriedades do TIPO
estático do rest: corrigido no §451; desestruturação de array lê por
índice (não pelo protocolo de iteração: `Set`/`Map` não desmontam); desmontar
no `catch (...)` não é suportado.

## 78) Conversões globais, `??=`/`||=`/`&&=`, índice `-0` e atribuição aninhada no O2 (2026-10-01)

**Corrigido.**
- `String()`/`Number()`/`Boolean()`/`parseInt`/`parseFloat`/`isNaN`/`isFinite`,
  `Number.isNaN/isFinite/isInteger/isSafeInteger/parseInt/parseFloat`,
  `Math.abs/round/trunc/sign` e as constantes `Math.PI`/`Math.E`/... não
  compilavam ("Unresolved identifier"); agora são o feature `native:globals`
  (runtime em TS tecido só quando usado; `String(x)` é `"" + x`, `Boolean(x)` é `!!x`).
- `??=`, `||=`, `&&=` não compilavam.
- `xs[-0]` e `xs[2.0]` (índice vindo de conta, guardado como double) davam
  `undefined`: a leitura desembrulhava a chave como inteiro com tag. Agora
  `ntsc_value_to_array_index` converte um double inteiro não negativo.
- O2: a propagação de constantes só atualizava o que sabia de uma variável numa
  atribuição no topo do statement. `zero ||= 5` (uma atribuição dentro de `||`)
  deixava `zero` "conhecido" como 0, e a leitura seguinte era dobrada para 0.
  Agora toda variável atribuída em ponto aninhado é esquecida antes de dobrar.

**Limitação.** Decimais com mais de 15 dígitos significativos ou expoente acima
de 22 podiam diferir do Node no último bit: corrigido no §525.

## 79) Módulos `native:process`, `native:assert`, `native:http` e o laço de eventos; `export default <expr>` (2026-10-02)

**Novo.**
- `export default <expressão>` (objeto, arrow, valor) é aceito no P2: o valor
  vive num binding de módulo `__ntsc_default_<arquivo>_<hash>`
  (`runtime/default-export.ts`); `export =` continua recusado. Fixture
  `module_default_expression`.
- `import x from "native:m"` e `import * as x from "native:m"` ligam os exports
  do runtime da feature, como num módulo de usuário (antes só named imports).
- `native:process`: o `process` do Node e o laço de eventos que roda depois do
  código de topo (nextTick, continuações de promise, timers, I/O), `beforeExit`
  e `exit` por último. Fixture `native_process_basics`.
- `native:assert`: o `assert` do Node; os testes portados importam
  `native:assert` como o upstream faz com `require('assert')`. Fixture
  `native_assert_basics`.
- `native:events` é o EventEmitter do Node (era um esboço de 4 slots e 4
  argumentos). Fixture `native_events_node_semantics`.
- `native:http` (HTTP/1.1, servidor e cliente) sobre a camada TCP não
  bloqueante do `native:process`. Fixture `native_http_node_server_client`. Os
  3 testes piloto do Node (`test-http-client-invalid-path`, `test-http-listening`,
  `test-http-flush-headers`) passam.
- Runtimes de feature resolvem arquivos de plataforma (`x.macos.ts`) como o
  programa.

**Limitações.**
- `native:process` só existe em executável (o objeto é alocado no init do
  módulo); `argv` segue o layout do Node com o executável repetido em `argv[1]`;
  no Windows/iOS as operações de sistema não estão implementadas.
- `native:http`: corpo entregue inteiro (`data` uma vez); cliente com
  `Connection: close` (sem pool de `Agent`); sem `Date`, `STATUS_CODES`,
  upgrade/CONNECT; só IPv4 (`localhost`/`::1` = 127.0.0.1).
- `native:assert`: validação por `RegExp` não existe (o ts-native não tem
  expressões regulares); `AssertionError` não estende `Error`.
- O timer do laço é servido por polling de 1 ms enquanto há timers e I/O ao
  mesmo tempo.

## 80) Propriedade acrescentada a objeto existente (2026-10-02)

**Corrigido.** `const env: Record<string, string> = {}; env.HOME = "/x"` era uma
escrita descartada em silêncio, e a leitura dava `undefined` (inclusive no modo
Strong, que aceita a chave literal). Agora, num executável, a chave que o shape
não tem entra num descritor próprio do objeto, no formato de shape, com os
valores extras num buffer à parte (`features/objects/runtime/expando.ts`); os
helpers `ntsc_get_property`/`ntsc_set_property` leem e escrevem ali quando o
índice passa do número de slots do objeto. Tecido só quando alguma fonte
escreve por um receptor com assinatura de índice. Fixture
`language_object_added_properties`.

**Limitações.** (Atualização §316: o build shared também tece o expando, com marcação no coletor.) `delete` de
propriedade acrescentada ainda não existe; chave inteira em objeto continua
como no item "Chave inteira em objeto com shape".

## 81) Cinco defeitos de compilador achados no caminho dos pilotos (2026-10-02)

**Corrigido.**
- **Frame desalinhado (SIGBUS)**: `enterFrame` do arm64/x86_64 não arredondava
  os locais para 16; um frame de 40 bytes (o de `ntsc_set_property`) deixava o
  SP em 8 mod 16, e o primeiro callee que gravava pela pilha caía.
- **`x ?? fallback` dobrado para `fallback`** no O1/O2 sempre que `x` não era
  constante: `(o.n ?? 0) + 1` ignorava o valor escrito em `o.n`. Fixture
  `optimizer_nullish_coalescing_unknown_left`.
- **Função de topo não era um objeto só**: cada referência criava um objeto
  novo, e `f === f` dava `false` (`removeListener(f)` nunca achava `f`). Agora
  o objeto é criado uma vez e guardado num global `__ntsc_fnval_*`. Fixture
  `language_function_identity`.
- **Membros de string de variável capturada em laço/bloco**: os registros de
  bloco (`__env_block_N`) e de laço (`__env_loop_N`) não eram reconhecidos como
  acesso a variável, e `item.length` virava leitura de propriedade
  (`undefined`). Fixture `language_closure_captured_string_members`.
- **Inicializador de campo depois do construtor** era ignorado (o patch do
  construtor rodava com os inicializadores vistos até ali). Fixture
  `language_field_initializer_after_constructor`.

**Novo.** Métodos de string `toLowerCase`/`toUpperCase`/`trim*`/`split`/
`repeat`/`padStart`/`padEnd`/`replace`/`replaceAll` (padrão string)/`at`.
Fixture `language_string_methods_js`. **Limitação:** a troca de caixa e o
`trim` atuam em ASCII (os bytes de caractere não ASCII passam inalterados).

## 82) `native:net` sobre TCP real, sem alias `node:net`; herança de 3 níveis; nomes de runtime (2026-10-02)

**Mudou.** `native:net` deixou de ser um registro de conexões em processo (com
`connect`, `data` e callbacks síncronos, que não é o Node) e passou a ser o
`net` do Node sobre a camada TCP do `native:process`: `Socket`, `Server`,
`createServer`, `connect`/`createConnection`, `isIP*`, `SocketAddress`,
`BlockList`, com a ordem de eventos do Node. O `native:http` usa o `Socket` e o
`Server` dele, como no Node. Fixtures `native_net_addresses`, `native_net_echo`
(as três antigas, `net_basic`/`net_loopback_basic`/`net_node_alias`, testavam a
semântica em processo e saíram). O alias `node:net` foi removido do compilador e
dos tipos: o ts-native não referencia módulos `node:`.

**Corrigido.**
- Métodos herdados de mais de um nível (`C extends B extends A`, ou classe que
  estende uma subclasse de `EventEmitter`) não eram copiados para a instância
  (só os da base imediata): "attempted to call non-function". Fixture
  `language_inheritance_three_levels`.
- Os runtimes de feature compartilham o escopo de topo do programa: um helper
  interno de nome genérico (`const c` do kernel de timers) e um `const c` do
  usuário eram um binding só ("Unresolved identifier: c" no build shared, ou
  alias silencioso). Os nomes de topo não exportados de um runtime que colidem
  com o programa ou com outro runtime são renomeados dentro dele
  (`planRuntimeTopLevelRenames`). Fixture `module_scope_runtime_name_collision`.

**Limitações.**
- `new obj.Classe()` / `new alias()` (construir por valor de classe) não é
  suportado ("Unsupported expression: NewExpression"); `net.Socket`/`net.Server`
  só por import nomeado (`import { Socket } from "native:net"`).
- Dados chegam como string (bytes UTF-8); `setEncoding` é aceito e não muda
  nada; `setTimeout` de socket registra o listener mas ainda não dispara; só IPv4.

## 83) `setImmediate`, fase de timers, exceção não capturada e erros de runtime (2026-10-02)

**Implementado.**
- `setImmediate`/`clearImmediate` em `native:timers` (`runtime/immediate.ts`,
  tecido só com import), na fase check do laço do `native:process`. O laço drena
  os timers por fase: timer criado durante a fase fica para a volta seguinte e
  nextTick/promises rodam depois de cada callback, como no Node (dentro de um
  timer, `setImmediate` roda antes de um `setTimeout(0)` novo). Fixture
  `native_timers_set_immediate_order`. A drenagem do host é outra (§557).
- Exceção não capturada com `native:process`: a que escapa de um callback do
  laço (timer, imediato, nextTick, I/O) vai para os listeners de
  `'uncaughtException'` e o laço continua; sem listener, `Nome: mensagem` (e o
  `code`) no stderr, `'exit'` com 1 e saída 1. O trap do runtime core (throw fora
  de todo try no topo, rejeição sem await) chama o mesmo caminho
  (`ntsc_process_uncaught_runtime`, origem `'unhandledRejection'`, como o Node
  num módulo ES); com listener, o resto do código de topo é pulado e o laço roda.
  Antes a saída era só `[runtime] uncaught exception`, sem o erro.

**Corrigido.**
- Classe de erro de runtime de feature (`class X extends Error` num runtime) não
  tinha a base embutida: o prelúdio de erros (`builtinErrorPrelude`) só olhava o
  programa e entrava depois dos runtimes. Agora olha o programa e os runtimes
  tecidos e é baixado antes de tudo; `AssertionError` estende `Error` e é
  `instanceof Error`. Fixture `native_assert_error_is_error`.
- `a ** b` com expoente não literal emitia **soma** (`256 ** 3` = 259) e
  expoente literal fracionário truncava (`2 ** 0.5` = 1): o `pow` do emitter era
  um esboço para inteiros. Agora é `__ntsc_math_pow` (Number::exponentiate do
  ECMAScript) no runtime de globais, com `Math.pow/sqrt/log/exp/log2/log10`.
  Fixture `language_number_format_and_pow`.
- Número para texto usava `snprintf("%.15g")`: `0.1 + 0.2` saía `0.3`,
  `2 ** 53` saía `9.00719925474099e+15`, `1e-7`/`1e21` com o layout do C, e
  NaN/Infinity em concatenação/`join` saíam `[unknown]`. Executáveis usam agora
  Number::toString do JS (Burger & Dybvig, dígitos mínimos de ida e volta). O
  build shared (UI) mantém a conversão antiga.
- Chave computada de tipo desconhecido (elemento de `string[]`) em objeto: a
  leitura ia pelo caminho de índice (undefined) e a escrita gravava a chave como
  o byte de `kind` do objeto string (`"\x05"`). Agora o despacho é pelo kind do
  Value em tempo de execução. Fixture `native_url_parse_format` (objeto `query`).

**Implementado.** `native:url`: `url.parse`/`format`/`resolve` legados com o
algoritmo do Node, `URL` e `URLSearchParams` WHATWG, `urlToHttpOptions`,
`fileURLToPath`/`pathToFileURL`. Fixture `native_url_parse_format`.

**Limitações.**
- `Math.sin/cos/tan/...` existem desde 2026-12-23 (`runtime/math.ts`) e
  `sinh/cosh/tanh/asinh/acosh/atanh/expm1/log1p/fround` desde 2026-12-27 (`runtime/math-hyperbolic.ts`). Função de `Math` lida como valor
  (`lista.map(Math.floor)`) é recusada na checagem: escreva `(x) => Math.floor(x)`. `sin/cos/tan` perdem dígitos acima de 2^20 quartos de volta.
- `Math.exp`/`Math.log10` e `**` com expoente fracionário podem diferir do V8
  no último dígito (o V8 usa o fdlibm com acesso aos bits do double; aqui é
  aritmética de double; `exp(1)` dá `2.7182818284590455`). Expoente inteiro,
  `sqrt` e `log` batem nos casos medidos (119/140 bit a bit).
- `URL` sem setters de componentes (são campos calculados no parse; mudar
  `searchParams` atualiza `search` e `href`); host não ASCII sem IDNA/punycode.
- `timeout.unref()/ref()/hasRef()`: timer sem ref ainda dispara (o poll acorda
  por ele) mas não mantém o laço do `native:process` vivo. Os métodos são funções
  de topo únicas que leem `this` (nenhuma alocação nova por handle; o caminho do
  host de UI não muda). Fixture `native_timers_unref_liveness`.
- `void expr` era "Unsupported expression": agora avalia o operando e dá
  `undefined`.
- Typed arrays: `ArrayBuffer`, os nove typed arrays numéricos e `DataView`
  (runtime `features/typedarray`, tecido sob demanda); `a[i]`, `a[i] = v`,
  `a[i] op= v`, `a[i]++` e `for...of` sobre valor de tipo typed array viram as
  funções de elemento do runtime. Antes `Uint8Array` era "Unresolved identifier".
  Fixture `language_typed_arrays`. Limitação: acesso por elemento através de um
  tipo estático que não é typed array (`ArrayLike<number>`) não vê os elementos.
- O formatador de número (Number::toString) é tecido só quando o programa pode
  produzir double e converte valores em texto: tecido sempre, quebrava os testes
  que medem o asm mínimo (custa ~0,5 s de compilação e ~110 KB).
- `Buffer` do Node real (antes um brinquedo de 16 bytes): subclasse de
  `Uint8Array`, encodings utf8 (U+FFFD como o decodificador WHATWG), latin1,
  ascii, hex, base64, base64url, utf16le; `slice` é view; leituras/escritas
  com os `RangeError` do Node. `buffer_basic` esperava `writeUInt8(260)` com
  volta; no Node é `ERR_OUT_OF_RANGE` e a fixture passou a exigir isso.
  Fixture `native_buffer_node`.
- `n.toString(radix)`, `toFixed`, `toPrecision`, `toExponential` não existiam
  ("attempted to call non-function"): runtime `number-methods.ts`, com os dígitos
  exatos do double. Fixture `language_number_methods`.
- `"" + obj`, `` `${obj}` `` e `String(obj)` davam `[object Object]`/`[object
  Array]` constantes: agora ToPrimitive (valueOf/toString de instância,
  Array/Error.prototype.toString; runtime `value-text.ts`, tecido quando um
  fonte converte valor de tipo objeto). Fixture `language_object_to_primitive`.
- Método de classe usado como valor (`const m = o.m; m.call(t)`) não era ligado:
  o corpo lia o `this` de um ambiente que não existia (SIGSEGV). Agora a chamada
  sem receptor liga ao `this` explícito (`call`/`apply`) ou a `undefined`.
  Diferença restante: `m()` sem receptor lê `undefined` em vez de lançar
  TypeError. Fixture `language_class_method_call_apply`.
- Método estático e de instância com o mesmo nome geravam o mesmo símbolo
  (link falhava). Fixture `language_class_static_instance_same_name`.
- Leitura por cast estrutural (`(v as { toString?: unknown }).toString`) lê um
  slot fixo do tipo do cast: em runtime, propriedade de objeto desconhecido é
  lida por `__ntsc_json_plain_get_property_api` (família de subtipagem
  estrutural ainda aberta no compilador).
- Accessors de classe (`get x()`/`set x(v)`, instância e estático) eram
  rejeitados pelo modo Strong: viram os métodos `__ntsc_get_x`/`__ntsc_set_x`, e
  `obj.x` cujo símbolo o checker resolve a um accessor declarado fora da lib
  padrão chama o getter (`= v`, `op=`, `++` chamam o setter). Limitações: acesso
  por tipo dinâmico (`unknown`) não vê o accessor; `op=` exige receptor sem
  efeito colateral; accessor em objeto literal continua fora. Fixture
  `language_class_accessors`.
- Subclasse sem construtor chamava `super()` sem argumentos: os campos da base
  ficavam `undefined`. O construtor implícito agora é
  `constructor(...args) { super(...args) }`. Fixture
  `language_class_implicit_constructor_args`.
- `RegExp` e literais de regex (antes "Unsupported expression:
  RegularExpressionLiteral"): runtime `features/regexp` (matcher de
  backtracking em continuação sobre code points; classes, âncoras, grupos
  nomeados, quantificadores gulosos/preguiçosos, backreference, lookahead e
  lookbehind, flags `dgimsuy`); `replace/replaceAll/split/match/matchAll/search`
  com argumento `RegExp` vão ao runtime pelo tipo. `assert.match`,
  `assert.doesNotMatch` e validador RegExp em `throws/rejects`. Fixtures
  `language_regexp`, `native_assert_match`. Limitações: arrays de match sem
  `input`/`groups` (`index` e `indices`: §535); case folding só ASCII/Latin-1.
  `\p{…}`: §524.
- Interface que estende `Array` (`RegExpMatchArray`) não era vista como array
  pelo passo de métodos de array (`m.join` dava "attempted to call
  non-function").
- `native:net` entrega `Buffer` (string só após `setEncoding`, com
  `StringDecoder` incremental) e aceita `write(Uint8Array)`/encoding; o
  `allowHalfOpen` de `createServer` chega aos sockets aceitos. O http atual lê
  os bytes como string interna (`__ntsc_binary_strings`) e o `IncomingMessage`
  emite `Buffer`. Fixture `native_net_buffer_chunks`.
- `.length` de valor de tipo `string | Uint8Array` dava `undefined` para string
  (o helper genérico de propriedade não conhecia o comprimento de string).
  Fixture `language_union_string_length`.
- `__ntsc_string_from_bytes_native` normaliza argumento que chega como número
  em heap (resultado `isize` do FFI) em vez de desfazer a tag às cegas.


## 84) `native:stream` do Node e timer disparado que deixava o laço sair (2026-10-02)

**Implementado.** `native:stream` deixou de ser um `Duplex` de mentira (write
sempre `true`, `'close'` síncrono) e passou a ser o `stream` do Node com as
máquinas de estado do Node: `Readable` (pausado/fluindo, `'readable'`,
`setEncoding`, `pipe`/`unpipe` com contrapressão, `unshift`, `objectMode`),
`Writable` (buffer, `'drain'`, `cork`, `_writev`, `_final`, `'prefinish'`),
`Duplex` (`allowHalfOpen`), `Transform`, `PassThrough`, `destroy`, `finished`,
`pipeline`, erros com o `code` do Node. Fixture `native_stream_node` (saída
igual à do Node nos 4 modos). `stream_basic` esperava `'close'` síncrono e
`write` sem `_write`; no Node `'close'` vem no tick seguinte e a fixture passou
a exigir isso. Os getters do runtime estão declarados como accessors em
`ts-native-types` (tipo e runtime têm de concordar: propriedade declarada como
campo e implementada como getter lia `undefined`). `_writev`/`_final` são
procurados pelo nome em tempo de execução (opção ou método de subclasse), como
no Node, onde `Writable.prototype` não tem nenhum dos dois.

**Implementado.** `net.Socket` é um `Duplex` do `native:stream` (antes um
`EventEmitter` com fila própria): leitura com contrapressão, `setEncoding`,
`pipe`, escrita durante a conexão adiada para o `'connect'`, `_final` com
shutdown na fase de poll, `'close'` com `hadError` na fase de fechamento, que o
laço do `native:process` ganhou (`__ntsc_process_on_close`, depois da fase
check, como o libuv), `readyState`/`pending` derivados do estado, `EPIPE` em
escrita depois do FIN, `setTimeout` ocioso de verdade (antes registrava o
listener e nunca disparava). Erros de `read`/`write` saem sem endereço, como no
Node (`read ECONNRESET`). Fixture `native_net_socket_stream`.

**Limitação (compilador).** Um runtime vê as classes de outro runtime pelos
tipos de `ts-native-types`, onde as classes cruas (`__ntsc_stream_Duplex`) não
existem: o receptor fica sem tipo e um getter herdado (`this.readable`) vira
leitura de campo, `undefined` em silêncio. O `native:net` lê esses getters pelas
funções `__ntsc_stream_is_readable`/`__ntsc_stream_is_writable`.

**Corrigido (compilador).** Cada `new` recriava as closures de todos os
métodos (e com a instância como local de criação: a closure capturava o
ambiente do `new`, não o da classe) e, com classe base, montava uma "visão
super" por nível com cada método da base ligado de novo; o `super` de uma
chamada vinha da visão do **receptor**. Três efeitos: `a.m === b.m` era `false`
entre instâncias; com `C extends B extends A`, o método de `B` chamado numa
instância de `C` que faz `super.m()` chamava `B.m` de novo (`"B>B>A"`; o
`Readable.on` do stream rodava duas vezes num `net.Socket`), `super` em
estático herdado dava "attempted to call non-function"; e memória: 4000
instâncias vivas (RSS máximo, arm64 macOS) davam ~21 KB por `net.Socket`,
~15 KB por `Duplex`, ~1,3 KB por `EventEmitter`. Agora os métodos são criados
uma vez por classe (tabela `__methods` no objeto da classe, copiada pelo
`new`), o objeto-função de método guarda a casa do `super`
(`CLASS_METHOD_HOME_SLOT`) e a ligação lê dali: ~4,8 KB por `net.Socket`,
~3,2 KB por `Duplex`, ~0,4 KB por `EventEmitter`. Fixture
`language_class_super_home`. Resta: cada chamada de método ainda aloca a
função ligada e o registro `{ this, super, outer }` (passar o `this` pelo
call-info evitaria as duas alocações).

**Corrigido.** Timer disparado pela thread de timers e ainda não executado não
contava como ativo: o disparo tira o one-shot de `OFF_ACTIVE_COUNT` e o põe na
fila de prontos (sob o lock), e o laço do `native:process` lê a contagem depois
de esvaziar a fila; se o disparo caía entre as duas coisas, o laço via 0 timers
e o programa saía com o callback pendente (cadeia de `setTimeout(0)` parava no
meio em ~20% das execuções; com unref, um timer disparado sem ref ainda
descontava de outro com ref). `ntsc_timer_active_count_runtime` conta os
armados mais os da fila de prontos. Fixture `native_timers_fired_keeps_loop_alive`.

## 85) `native:http` reescrito na arquitetura do Node (2026-10-02)

**Implementado.** O `native:http` deixou de ser um servidor/cliente de corpo
inteiro com cabeçalhos por `indexOf` e passou a seguir o `_http_*` do Node:
parser com o comportamento do llhttp (códigos `HPE_*`, razões e `bytesParsed`
conferidos contra o `HTTPParser` do Node em 79 casos, 77 iguais),
`IncomingMessage` como `Readable`, `OutgoingMessage`/`ServerResponse`/
`ClientRequest` com o `_storeHeader` do Node (Date, Keep-Alive, chunked,
trailers), servidor com `clientError` e as respostas automáticas 400/431/408,
`Host` obrigatório em HTTP/1.1, pipelining, `Expect: 100-continue`, upgrade e
CONNECT, timeouts de cabeçalho/requisição/keep-alive, e `Agent` com pool
keep-alive. Fixtures `native_http_server_wire` e `native_http_client_wire`
(bytes crus nos dois sentidos, saída igual à do Node nos 4 modos). Régua http:
37 → 57 de 383.

**Corrigido (compilador, x86_64).** `obj[chave] = []` gravava no array: em
`emitPropertyWrite`, o registrador de variável do objeto saía igual ao do valor
(os var regs dão a volta quando esgotam — no x86_64 são cinco — e o `pop` que
restaura o valor apagava o objeto). Agora o registrador do objeto nunca é o do
valor. O esgotamento em si é sistêmico (registradores de variável vazados:
9.804 voltas num programa http no x86_64, 4.873 no arm64; por exemplo
`maybeBindMethodCall` não libera os dois que aloca) e continua aberto.

**Corrigido (compilador).** `class A extends http.Agent` (base vinda da
propriedade de um objeto conhecido, como o objeto padrão de um módulo) não
herdava nada: a base só era resolvida estaticamente por identificador. Agora
`modulo.Classe` segue a propriedade do literal até a classe.

**Limitação.** Num runtime de feature, o retorno de uma função crua de outro
runtime chega sem tipo: `bytes.slice(n)` virou leitura dinâmica numa string
("attempted to call non-function" no upgrade). O http anota esses valores.

## 86) `<`/`>` entre strings comparavam o endereço; `Array.prototype.sort` (2026-10-02)

**Corrigido (compilador e asm).** Os operadores relacionais entre strings
ordenavam pelo ENDEREÇO do objeto, não pelo conteúdo. Com tipo estático string,
o emissor comparava as palavras do Value direto; com tipo desconhecido, o
helper numérico fazia ToNumber dos dois lados (NaN, sempre `false`). Medido:
`"b" < "a"` dava `true` quando o literal `"b"` vinha antes no programa, e
`"" + 9 < "" + 10` dava `true` porque o lado esquerdo foi alocado antes. Era o
motivo de `sort()` sem comparador devolver a ordem original e de o runtime de
url ter um `__ntsc_url_less` próprio (removido). Agora a comparação direta das
palavras ficou só para dois booleanos; o resto chama
`ntsc_number_{lt,le,gt,ge}_runtime`. Os helpers, nas três arquiteturas,
comparam duas strings pelo conteúdo, na ordem das unidades UTF-16, e depois pelo
comprimento. A rotina folha não usa libc. Fixture
`language_string_relational` (+`_o2`): tipado, união, concatenação, condição,
laço e ternário, igual ao Node nos 4 modos.

**Implementado.** `Array.prototype.sort` faz merge sort estável no lugar:
- sem comparador, ordem por string;
- `undefined` vai para o fim;
- NaN do comparador conta como 0;
- devolve o próprio array.

Também entraram `findLast` e `findLastIndex`. Fixture `language_array_sort`
(+`_o2`).

**Aberto.** O ToNumber implícito de string nos helpers numéricos devolve NaN:
`"10" - 1`, `"10" * 2` e `"10" < 9` (string contra número) diferem do Node.
`Number("10")` funciona, pelo runtime de globals. No TS tipado, o caso só
aparece por união `string | number`.

A ordem é a das unidades UTF-16, como no JavaScript, também entre os caracteres
astrais e U+E000 a U+FFFF. No ARMv7 ainda é a dos bytes (§433).

## 87) Binding local não fazia sombra a função de topo na chamada; bloco vazava em O2 (2026-10-02)

**Corrigido (emitter).** Uma chamada `nome(...)` ia direto à função de topo
`nome` mesmo com um binding local, parâmetro ou capturado de mesmo nome em
escopo. A leitura do identificador já respeitava a sombra; a chamada, não.
Medido:
- `const test = (x) => "local " + x; test("a")` dava `global a`;
- `test.call(...)` e o parâmetro `test(...)` também iam para a global.

Foi o que derrubou `test-http-chunked-304`: o teste declara `function test`, e o
`const test = ...` local de `__ntsc_assert_regexp_test`, no runtime de assert,
virava `bl __ntsc_fn_test`. Com isso, `assert.match` falhava em qualquer
programa com uma função de topo chamada `test`, e o caso isolado dava SIGSEGV.
Agora a chamada direta exige que o nome não esteja na `symtab`. O tipo de
retorno usado em `+` e `<` também vinha da declaração global: o `f() + 1` de uma
`f` local numérica dava `nan` quando a global devolvia string, e o inverso dava
`NaN` ou SIGSEGV. Agora o tipo vem do valor na slot (`isStringLike`,
`inferVarType`).

**Corrigido (optimizer, O2).** Um bloco solto vira `if (true)`. Ao dobrar a
condição constante, o O2 emendava o ramo no bloco pai, e as declarações dele
vazavam: depois de `{ const x = "inner" }`, o `x` de fora lia `"inner"`. Agora o
ramo com declaração continua sendo um escopo. Fixture `language_scope_shadowing`
(+`_o2`).

**Também neste passo.** O `_storeHeader` agora segue o do Node no 204/304 com
`Transfer-Encoding: chunked` do usuário: não manda o chunk zero e fecha a
conexão.

## 88) `Object.*` ausente, `for...in` desenrolado pela forma, `typeof` dobrado pela última atribuição (2026-10-02)

**Implementado.** `Object.keys/values/entries/assign/hasOwn` no runtime de
globals. Antes, `Object` não existia ("Unresolved identifier: Object"), e 18
testes http usam essas funções.

**Corrigido (lowering).** O `for...in` de um identificador ou membro com dica de
forma era DESENROLADO com as chaves estáticas da forma. Num parâmetro, a forma
era a de UM ponto de chamada. Medido: `keysOf(new P())`, `keysOf([5, 6])` e
`keysOf(o)` davam todos `b,a`, e a chave acrescentada depois faltava. Sem dica,
a compilação recusava. Agora o `for...in` percorre as chaves próprias em tempo
de execução, na ordem do ECMAScript: índices e chaves inteiras em ordem
crescente, depois a ordem de inserção. Os métodos de classe ficam de fora.

**Aberto, família do §61.** A leitura de campo por tipo estrutural continua
lendo o offset fixo. Medido em 2026-10-02 com `function readX(v: XY)` e a
classe `Q { y; x }`:
- no Node, `readX(new Q())` dá `95`; no ts-native, `59` (leu `y` no lugar de
  `x`);
- literais e `JSON.parse<XY>` acertam, porque seguem o layout do tipo.

**Corrigido (emitter).** O `typeof <variável>` era dobrado pelo tipo da slot,
que é a última atribuição EMITIDA. Medido:
- `let x; if (c) x = fn; typeof x` dava `function` com `c` falso;
- num laço, o `typeof` não via a reatribuição;
- uma função de topo atribuída num callback dava `"undefined"`.

Foi isso que derrubou os testes `server-request-timeout-*`
(`typeof sendDelayedRequestHeaders`). Agora o `typeof` de variável é lido em
tempo de execução. Fixtures `language_object_statics` e
`language_typeof_runtime` (+`_o2`).

**Aberto.** Não há cadeia de protótipo: `Object.create`, `getPrototypeOf` e
`setPrototypeOf` não existem, e `{ __proto__: null }` cria uma chave comum (5
testes http).

## 89) Spread de objeto descartado; chave nova perdida no runtime; presença ignorada por nome (2026-10-02)

**Corrigido (lowering).** O `...x` de um literal de objeto (`{ a, ...x }`) era
DESCARTADO em silêncio: a baixada não tinha ramo para `SpreadAssignment`.
Medido: `{ base: 1, ...extra }` dava `merged.b` igual a `undefined`. As chaves
listadas eram as do layout tipado (`a,b,c,base`). Agora o literal vira
`__ntsc_object_assign`, com a ordem e a sobrescrita do JS. Fixture
`language_object_spread` (+`_o2`).

**Corrigido (features/objects).** A chave acrescentada a um objeto só funcionava
se ALGUMA fonte escrevesse por receptor com assinatura de índice, porque era
isso que tecia o runtime de expando. Escrita por nome feita dentro de um
runtime (`Object.assign`) perdia a chave em silêncio. Agora a chamada de
`__ntsc_json_plain_set_property_api`/`__ntsc_json_set_property_api` também tece
o expando.

**Corrigido (runtime-core).** Gravar por nome um campo opcional de layout
tipado não ligava o bit de presença: `o.b` e `"b" in o` continuavam vendo o
campo ausente. `ntsc_set_property` agora liga o bit. `Object.keys` (runtime de
globals) pula as chaves ausentes.

**Limitação.** Um objeto de layout tipado lista as chaves na ordem do TIPO, não
na de inserção, e isso aparece no spread de um tipo com opcionais. Medido:
`{ base: 1, ...extra }` lista `b,c,base` (no Node, `base,b,c`). Os valores e a
presença estão certos. Tirar o layout tipado do alvo quebraria as leituras de
campo (§61). Desde 2026-12-25 isso só vale quando o tipo está DECLARADO (`const f: Q =
{ z: 1, ...p }`, ou um parâmetro `Q`): com o tipo inferido do literal, o layout
segue a ordem do literal (`spreadLiteralKeys`, `runtime/layout-planner.ts`).
Antes, `{ ...p, x: 7 }` levava `x` para o fim. Fixture `object_spread_key_order`
(+`_o2`).

**Também neste passo (native:http).** `setDefaultHeaders` (false: o request
não acrescenta `Host`, `Connection`, `Content-Length` nem `Transfer-Encoding`).
O `_storeHeader` agora tem o ramo `_removedConnection` do Node: sem o
cabeçalho, a conexão segue keep-alive. Entrou também o
`agentKeepAliveTimeoutBuffer` do Agent. Fixture `native_http_header_defaults`
(+`_o2`).

## 90) `http.globalAgent = x` sem efeito; `{ __proto__: null }` virava chave (2026-10-02)

**Corrigido (native:http).** O `ClientRequest` usava a variável do agente
global, então `http.globalAgent = agent` no objeto do módulo não mudava nada.
Agora o request lê o `globalAgent` atual do objeto do módulo, como o getter do
Node.

**Corrigido (lowering e layout).** `__proto__: null` num literal virava
propriedade própria, e o layout tipado também ganhava uma slot `__proto__`
(planejador de layout). Medido: o `deepStrictEqual` do `getHeaders()` do
`test-http-set-header-chain` via `__proto__: undefined`. Agora não há chave.
Sem cadeia de protótipo, um objeto de protótipo nulo é um objeto comum.
Também entrou `Object.fromEntries` (array de pares).

**Portes (scripts/node-compat).** A régua-7 marcou 98/383. Depois dela:
- o `port.ts` deixou de anotar `this: Server` por regex. Errava o servidor
  net, e o `type-ports` agora anota pelo tipo contextual;
- chaves computadas de objetos com assinatura de índice passam por
  `common.getKey`/`setKey` (12 testes);
- 9 testes que a regeração tinha derrubado (o ts-native viu `this` sem
  anotação como `any`) voltaram a passar.

## 91) Classes ausentes do objeto padrão de `native:net`/`native:url`; `typeof` de classe (2026-10-02)

**Corrigido (runtime).** O objeto padrão de `native:net` não tinha `Socket`,
`Server`, `BlockList` nem `SocketAddress`, embora o d.ts os declarasse. O de
`native:url` não tinha `URL`, `URLSearchParams` nem `Url`. O `new net.Socket()`
funcionava porque o compilador resolve a classe estaticamente. Já
`x instanceof net.Socket` dava `false`, e qualquer uso como valor dava
`undefined`. Isso derrubava o `test-http-keep-alive-drop-requests`. Também
entrou `net.Stream`, alias de `Socket`. Uma checagem de todo `native:*` (chaves
do objeto padrão do runtime contra o d.ts) não achou outros casos.

**Corrigido (emitter).** O `typeof` de uma classe dava `"object"`, porque o
objeto de classe é um objeto do heap. Agora dá `"function"`: a forma começa
pela chave interna `__classKind`. Fixture `language_module_default_classes`
(+`_o2`).

**Limitação.** Um literal do usuário cuja primeira chave seja `__classKind`
também dá `"function"`. Continua aberto o `new` de uma classe recebida como
valor (`function f(C: typeof X) { new C() }`), que dá "attempted to call
non-function".

## 92) `deepStrictEqual` comparava campos internos (2026-10-02)

**Corrigido (native:assert).** A comparação profunda e a mensagem de erro
liam as chaves pelo intrínseco do JSON, que inclui `__class`, os métodos
copiados da classe, campos internos como `__ntsc_address` e opcionais ausentes.
Medido: dois `Buffer.from(...)` iguais davam "differ", porque o endereço dos
dados é diferente em cada um. Isso derrubava o `test-http-header-overflow`.

Agora, como no Node:
- typed arrays, Buffers e ArrayBuffers são comparados pelos bytes (`native:mem`);
- objetos, pelas chaves próprias enumeráveis (`Object.keys`);
- no modo strict, a classe precisa ser a mesma;
- a mensagem mostra `<Buffer 68 69>`.

Fixture `native_assert_deep_bytes` (+`_o2`).

## 93) `+string` dava lixo; `"" + objeto` dentro de runtime sem value-text (2026-10-02)

**Corrigido (lowering).** O `+x` e o `-x` sobre um valor que não é número
passavam a referência pelo helper numérico. Medido: `+"7"` dava `0.0` (no
Node, 7), e o `this._contentLength = +value` do `native:http` ficava errado.
Por isso o `strictContentLength` não lançava erro na escrita a mais e o
`test-http-content-length-mismatch` falhava. Agora a baixada troca por
`__ntsc_to_number(x)` (StringToNumber; o array passa pelo join) quando o tipo
do operando inclui string, boolean, null/undefined ou array, ou é
`any`/`unknown`. Os outros objetos mantêm o operador, que as features baixam:
o `+d` de um Date é o instante (a primeira versão quebrou o
`date_coercion_contract`, visto no full-22). O runtime de globals é tecido
quando o checker vê `+`/`-` sobre um operando não numérico.
Fixture `language_unary_to_number` (+`_o2`).

**Armadilha registrada.** Dentro de um RUNTIME, `"" + objeto` só vira texto
quando o PROGRAMA tece o `value-text.ts` (o que acontece se uma fonte do
usuário converte objeto em texto). Sem isso, o objeto é formatado como número,
em silêncio. Runtime que precisa do texto de um array usa `join` explícito.

**Continua aberto (§86).** `"10" - 1`, `"10" * 2` e `"10" < 9` (string contra
número nos helpers binários) ainda divergem do Node.

## 94) `once('data')` não fluía; conexão ociosa não expirava; superfície tipada do http (2026-10-02)

**Corrigido (native:stream).** O `once` do EventEmitter não passava pelo `on`
do Readable, que é o ponto que liga o modo flowing ao ver `'data'`. No Node, o
`once` delega a `this.on`. Medido: `req.once('data', ...)` nunca disparava, e o
`test-http-pause-no-dump` travava.

**Corrigido (native:http).**
- O relógio do `headersTimeout` só começava no primeiro byte, então uma conexão
  que não mandava nada nunca recebia o 408. Agora começa com a conexão, como no
  `Initialize` do parser do Node (3 testes `server-headers-timeout-*`).
- O IncomingMessage marca `_consuming` também no `read()`. No Node, isso só
  acontece no `_read`, que não roda quando cabeçalho, corpo e fim chegam na
  mesma leitura do socket. Antes, o `finish` da resposta descartava um corpo
  que o usuário tinha lido.
- `_writeRaw(data, callback)` e `_send(data)` aceitam os argumentos como no Node.

**Superfície tipada (d.ts).** Passaram a ser declarados:
- `_send`, `_writeRaw`, `IncomingMessage._dumped`, `ClientRequest.timeoutCb` e
  `Socket.parser`, que já existiam no runtime;
- a sobrecarga `createServer(listener, ignorado)`, porque o Node ignora o
  segundo argumento quando o primeiro é função;
- o callback de `Server.setTimeout`, que recebe o socket;
- o `StreamCallback` no `end`, porque o Node pode chamá-lo com erro;
- o `pipe`/`unpipe` com destino estrutural (`PipeDestination`): resposta http,
  socket ou Writable.

Do lado dos testes:
- `common.mustNotCall` aceita uma função como mensagem;
- o porter alarga `{ port: undefined }` reatribuído para
  `undefined as number | undefined`.

Fixture `native_http_stream_timing` (+`_o2`).

## 95) `createSocket` substituído com callback só de erro (2026-10-02)

**Corrigido (native:http).** O `onSocket` do ClientRequest testava só
`socket !== null`. Quando o `agent.createSocket` substituído chama
`cb(error)` sem o socket, o valor chega como `undefined`, e a função chamava
`destroy` sobre ele ("attempted to call non-function"). O Node usa
`if (socket)`. O d.ts do Agent passou a declarar `createSocket`. Fixture
`native_http_agent_create_socket` (+`_o2`), e o `test-http-agent-close` passa.

## 96) Cabeçalho dobrado no parser leniente; `bytesWritten`; socket livre já encerrado (2026-10-02)

**Corrigido (parser do http).** Com `insecureHTTPParser`, o llhttp aceita
obs-fold (uma linha que começa com espaço ou tab continua o valor anterior,
mantendo o caractere). O nosso parser recusava sempre. Os 4 casos novos do
`cases.json` batem com o llhttp (82/82), e o `test-http-multi-line-headers`
passa. O `bytesParsed` de um método inválido também mudou: era o começo do
método, e agora é a posição do primeiro caractere que não continua nenhum
método, como no llhttp (`O` de "Oopsie" dá 1). São 3 casos novos (85/85 em
arm64 e x86_64), e o `test-http-server-client-error` passa.

**Corrigido (native:net).** O `bytesWritten` era um campo que só crescia quando
o kernel aceitava os bytes. No Node, ele também soma o que está em voo e na
fila do Writable. Agora é um getter (`test-http-byteswritten`).

**Corrigido (native:http).** O Agent pulava só os sockets livres destruídos.
Quando o servidor encerra a conexão logo depois da resposta, o socket já fez
`end` mas ainda não foi destruído, e o request seguinte o reaproveitava
("socket hang up"). Agora também pula e destrói o socket livre que não é mais
gravável. Fixture `native_http_keepalive_server_end` (+`_o2`).

**Aberto.** Depois do EOF do par, o nosso `destroy` (com o `'close'`) chega
mais tarde que no Node. Ele espera o shutdown e a fase de close, enquanto
outros sockets já entregaram dados.

**Implementado (native:net).** `localAddress`/`localPort` no `net.connect`
(e, por isso, no http): o socket faz `bind` antes de conectar. A falha vira um
erro de sistema `bind` com o endereço local, como no `internalConnect` do Node.
Fixture `native_net_local_address` (+`_o2`), e o
`test-http-localaddress-bind-error` passa.

## 97) `highWaterMark` padrão do Node 22; `duplexPair` (2026-10-02)

**Corrigido (native:stream).** O `highWaterMark` padrão era 16384 bytes; no
Node 22 é 65536 (16 em objectMode). Isso muda quando `write()` devolve `false`
e quando `needDrain` liga. Também entraram:
- `getDefaultHighWaterMark` e `setDefaultHighWaterMark`;
- `duplexPair` (Node 22.6+): dois lados Duplex ligados, que 4 testes http usam.

**Superfície tipada.** O d.ts passou a declarar:
- `_readableState`/`_writableState` (campos que os testes leem);
- `ErrnoException` com `reason`/`bytesParsed`/`rawPacket` (erros de parse);
- `code` no erro do `StreamCallback`;
- `Socket._httpMessage` e `Socket._paused`.

Fixture `native_stream_duplex_pair` (+`_o2`).

## 98) Classe aninhada capturada por closure: `new` não rodava o construtor (2026-10-02)

**Corrigido (miscompile silencioso).** Este é o caso: uma classe declarada dentro de função, bloco ou corpo de laço, cujo nome uma closure captura.
- O lowering declarava a classe como local (`decl Point = <classe>`).
- As leituras iam ao slot do registro de ambiente (`_env_local_0["0"]`), que ficava `undefined` para sempre.
- Resultado: `new Point(…)` — direto ou de dentro da closure — chamava uma não-função (`[runtime] attempted to call non-function`) e devolvia `undefined`. Os campos e métodos da instância também saíam `undefined`.

Era o mesmo defeito já corrigido para função local, que tem de ser escrita no registro.

Duas mudanças:
- **Lowering.** A classe fora do topo do arquivo passa por `bindingDeclaration`. Capturada, é escrita no slot do registro.
- **Emitter.** A dica do registro (`_env`, `_env_local_N`, `__env_block_N`) passa a seguir o valor gravado (`rememberEnvironmentPropertyHint`).
  - Uma classe gravada fica conhecida em `new registro.k(…)`, com layout e construtor.
  - `getClassLiteralForNode` resolve também `_env.outer.k`.
  - Outro valor gravado por cima de uma classe conhecida apaga a dica.

Achado no teste `test-http-client-abort-keep-alive-queued-tcp-socket`. Lá, um `class Agent extends http.Agent` declarado no corpo de um `for` nunca era instanciado de verdade.

Fica aberto o `new` de um valor de classe guardado em variável (`let C = First; new C()`): é o `new` dinâmico, ainda não suportado.

Fixture `language_captured_class` (+`_o2`).

## 99) x86_64: o flag de verdade era escrito em cima do valor testado (2026-10-02)

**Corrigido (miscompile silencioso, só x86_64).** `if (!(x >= 0 && x <= 0x10ffff && Math.floor(x) === x))` tomava o ramo errado: um valor válido era rejeitado. Isso fazia `String.fromCodePoint(0x41)` lançar RangeError.

Causa: o pool de temporários do x86_64 tem quatro registradores.
- A emissão de `&&`/`||` segurava `left`, o flag e o resultado durante o lado direito, e os liberava fora da ordem LIFO, vazando slots.
- Com o pool "cheio", o `emitTruthyFlag` seguinte recebia como flag o próprio registrador do valor que ia testar e o zerava antes de comparar.
- O arm64 tem nove temporários e não chegava a esse ponto.

Duas mudanças:
- **`emitTruthyFlag`**: nos caminhos estático, fracionário e geral, o flag nunca é o registrador do valor. Quando o pool entrega esse registrador, o flag vai para um var register (`flagRegisterBesides`).
- **`&&`/`||`**: o flag é liberado logo após o salto, e o resultado reaproveita o temp de `left` (`isTempPoolReg`), na ordem LIFO.

Fixture `language_negated_logical_chain` (+`_o2`). Está vermelha no x86_64 antes da correção (`g6`/`g8`/`g9`).

## 100) Igualdade de strings parava no NUL (2026-10-02)

**Corrigido (miscompile silencioso).** `ntsc_value_strict_eq_runtime` comparava duas strings com `strcmp` nos ponteiros de dados. Por isso `"a\0" === "a"` e `"\0" === ""` davam `true`, mesmo com a string tendo comprimento explícito.

Exemplo real: `http.request({ path: "\0" })` não lançava `ERR_UNESCAPED_CHARACTERS`, porque `path !== ""` dava `false` e a validação era pulada.

Agora a igualdade é:
- mesmo ponteiro de dados **e** mesmo comprimento (atalho das constantes internadas); ou
- comprimento e bytes iguais, pela rotina folha `L_ntsc_value_string_order` (`.L_a7_string_order` no ARMv7), sem libc.

Vale nas três arquiteturas; o `switch`, o `==`, o `includes` e o `indexOf` passam pelo mesmo helper.

Fica aberto: a busca de **nome de propriedade** em runtime-core ainda usa `strcmp`, então uma chave com NUL colide com o seu prefixo.

Fixture `language_string_nul_equality` (+`_o2`).

## 101) API de Promise: `new Promise`, `then`/`catch`/`finally`, `Promise.*` (2026-10-02)

**Implementado (native:async).** Antes, `new Promise(...)` dava `Unresolved identifier: Promise`, e `.then` só existia em código que não usava o objeto Promise. Agora:
- `new Promise`, `then`/`catch`/`finally` e `Promise.resolve/reject/all/allSettled/race` são do runtime de async;
- a promise é a mesma tarefa (AsyncFrame) das funções async, então `await` de uma `new Promise` funciona.

**Ordem.** O laço simples de timers (sem `native:process`) passou a esvaziar as microtasks depois de cada callback, como o Node. Antes ele rodava todos os timers prontos antes da fila, e uma promise adotada resolvia fora de ordem.

Fica aberto:
- `Promise.any`: feito no §679;
- (thenable que não é promise: feito no §443);
- rejeição não tratada só é detectada no fim do programa (o Node acusa depois de cada macrotask).

Fixture `async_promise_api` (+`_o2`).

## 102) http: `uniqueHeaders` do cliente; mensagem "Received" no formato do Node (2026-10-02)

**Corrigido (native:http).**
- **`uniqueHeaders` do cliente.** O `ClientRequest` ignorava a opção, que só o servidor aplicava. Agora `http.request({ uniqueHeaders })` junta os valores de um cabeçalho repetido com `"; "` numa linha, inclusive via `setHeader`/`appendHeader` (`__ntsc_http_unique_headers` foi para `common.ts`).
- **Mensagem "Received".** Os erros `ERR_INVALID_ARG_TYPE` de Agent, ClientRequest e Server descrevem o valor como o `determineSpecificType` do Node, em `__ntsc_http_describe`: `type string ('test')`, string longa cortada em 25 caracteres + `...`, `-0`, `null`, `an instance of Array`.
- **`maxTotalSockets: NaN`.** Passa a ser `ERR_OUT_OF_RANGE`, como o `validateNumber(..., 1)` do Node.

Fixture `native_http_client_unique_headers` (+`_o2`); testes portados `test-http-multiple-headers` e `test-http-agent-maxtotalsockets`.

## 103) Sobrecarga de função; `setTimeout` de req/res recebe o socket (2026-10-02)

**Implementado.**
- **Sobrecarga de função.** A assinatura de sobrecarga (`function f(a: X): Y;` sem corpo) não tem corpo em tempo de execução. O lowering agora a descarta, e só a implementação é compilada (no topo, exportada ou aninhada). Antes, ela virava uma função vazia homônima. O `mustCall`/`mustCallAtLeast` de `tests/node/common` usa sobrecarga: com callback, o retorno é o do callback, e assim o wrapper pode substituir um método (`agent.keepSocketAlive = mustCall(...)`).
- **d.ts.** `IncomingMessage.setTimeout` e `OutgoingMessage.setTimeout` aceitam callback `(socket) => void`, porque o servidor emite `'timeout'` em req/res com o socket.

Fixture `language_function_overloads` (+`_o2`).

## 104) Erro embutido como valor; `assert.throws(fn, Classe)` (2026-10-02)

**Corrigido.** Antes, `TypeError` usado como valor (`assert.throws(fn, TypeError)`, `[Error, RangeError]`, `x === Error`) dava `Unresolved identifier`, e uma classe passada a `assert.throws` era chamada como função de validação.

Agora:
- **Lowering.** O identificador vira a classe-base do prelúdio (`__ntsc_TypeError`). O prelúdio é tecido também por esse uso e ganhou `static __ntsc_builtin_index`. `x instanceof TypeError` segue com o nome do embutido, que o emitter testa pelo índice.
- **assert.** O `assert.throws`/`rejects` com uma classe confere a instância:
  - erro nativo pelo índice `__builtin`, e só na própria classe-base, porque a subclasse herda o estático;
  - instância de classe pela cadeia `__class`;
  - a falha usa a mensagem do Node (`The error is expected to be an instance of "X". Received "Y"`).

Fica aberto `err.constructor === Error` (`.constructor` em tempo de execução).

Fixture `native_assert_throws_class` (+`_o2`).

## 105) Método de string sobre chamada reescrita no lowering (2026-10-02)

**Corrigido (miscompile silencioso, família loc-keyed AST↔IR).** `String(chunk).split("\r\n")[0]` dava `[runtime] attempted to call non-function` e `undefined`. Com variável intermediária, funcionava.

Causa:
- O lowering reescreve `String(x)` como `"" + x` (um `Binary`, não `Call`).
- O `findMemberSource` casa o membro do IR com o do AST pela posição e também pelo tipo do receptor ("call" no AST, "leaf" no IR). Com isso o `.split` não achava a fonte e virava leitura dinâmica.

Correção: quando a busca estrita não acha nada e há **um único** candidato na posição, com mesma profundidade, forma e propriedade, e o receptor do IR é uma expressão que não é identificador, esse candidato é a fonte. Vale para os passes de string e de array.

Fixture `language_rewritten_call_member` (+`_o2`).

## 106) `events.once`; `string.toString()`; tipo errado no porte (2026-10-02)

**Implementado.**
- **`events.once(emitter, nome)`.** Devolve uma Promise com os argumentos do próximo evento. Os listeners saem quando ela se resolve, e um `'error'` que chegue antes a rejeita. Está no runtime de events e usa a API de Promise (§101).
- **`toString()`/`valueOf()` de string.** São a própria string: o lowering descarta a chamada, e o Strong os aceita.

**Lição.** O ntsc gera código pelo tipo estático. Um porte que anota `data: string` num `'data'` de socket (é Buffer) faz `s += data` e `String(data)` pularem a conversão, sem erro. Ao portar, o tipo de listener vem do d.ts, nunca do nome (caso `test-http-server-unconsume`).

Fixtures `native_events_once_promise` e `language_string_to_string` (+`_o2`).

## 107) Opções de stream do `net.Socket`; chaves acrescentadas ao URL (2026-10-02)

**Corrigido.**
- **`net.Socket`.** `new net.Socket(options)` e `net.connect(options)` passam `highWaterMark`, `readableHighWaterMark` e `writableHighWaterMark` ao Duplex. Antes, o socket ficava sempre com o padrão (65536), e o `IncomingMessage`, que herda o tamanho do socket, também. No d.ts, `net.connect` passou a aceitar `NetConnectOpts` (as opções de conexão mais as do socket), como o Node.
- **`urlToHttpOptions(url)`.** Agora leva as propriedades que o programa acrescentou ao URL (`Object.assign(url, { headers })`), como o `{ ...url, ... }` do Node. Os campos próprios do URL têm precedência.

Fixtures `native_net_socket_stream_options` e `native_url_http_options_added_keys` (+`_o2`); testes portados `test-http-incoming-message-options` e `test-http-client-request-options`.

## 108) O2 dobrava variável incrementada no laço; `(x += v)` valia `v`; operador vírgula (2026-10-02)

**Corrigido (dois miscompiles silenciosos).**

1. **O2: escrita por incremento esquecida.**
   - Exemplo: `let a = 0; for (...) a++; console.log(a)` imprimia 0 no O2.
   - Causa: o `invalidateAssigned` do otimizador só tirava da propagação de constantes o alvo de um statement `x = v`. Ficavam de fora `x++`/`--x` (`Postfix`/`PrefixIncDec`), atribuições dentro de expressões e a condição e o update do `for`, então o valor de antes do laço era dobrado depois dele.
   - Agora usa a coleta completa, `collectAssignedNamesFromStmt`.
2. **Valor da atribuição composta.**
   - Exemplo: `(x += v)` sobre identificador devolvia `v`, e não o novo `x`. Com string, saía `[unknown]`.
   - A versão sobre membro (`obj.n += v`) e a atribuição simples já estavam certas.
3. **Operador vírgula.** `a, b` (o `i++, j *= 2` do update de um `for`) dava "Unsupported expression". Agora é `__ntsc_seq(a, b)`.

Também entraram `Array.from` (array, string, array-like, função de mapa), `Array.of` e `Math.random`. O gerador é xorshift128, semeado por endereços de alocação; o runtime de globais não pode depender do relógio.

Fixtures `language_o2_loop_increments`, `language_compound_assignment_value` e `language_array_from_math_random` (+`_o2`).

## 109) `captureRejections` (2026-10-02)

**Implementado.** O caso: um listener que devolve uma promise rejeitada, com `new EventEmitter({ captureRejections: true })` ou com o global `events.captureRejections = true`. A rejeição agora chega ao emissor:
- pelo `__ntsc_capture_rejection(error, evento, ...args)` dele, que é o `Symbol.for('nodejs.rejection')` do Node;
- ou, na falta desse método, pelo seu evento `'error'`.

Como funciona:
- O runtime de events chama o gancho fraco `__ntsc_events_hook_rejection` só quando o listener devolveu uma tarefa.
- A feature async preenche o gancho com `__ntsc_async_capture_rejection` quando está tecida, porque só então existem tarefas. Um programa sem async não ganha o runtime de async por causa do events.
- No http, o `Server` responde 500 a um `'request'` rejeitado: tira os cabeçalhos já postos e responde `Internal Server Error`, ou destrói a resposta, se ela já tiver começado. O `OutgoingMessage` se destrói com o erro.

Fixture `native_events_capture_rejections` (+`_o2`); testes portados `test-http-server-capture-rejections` e `test-http-outgoing-message-capture-rejection`.

## 110) Pendências vistas nos testes de http (2026-10-02, abertas)

- **`native:stream` default.** No Node, o export default de `stream` é a própria classe `Stream`, com `Readable`/`Writable` como propriedades. No ntsc, é um objeto não construível, e o porte de `test-http-zero-length-write` usa `import { Stream }`.
- **`delete`.** Resolvido em executável (§114). No build compartilhado continua `x.k = undefined`.
- **`Record` lido por interface de campos opcionais.** `const h: Headers = store` (com `store: Record<string, string>` e `Headers` só com campos opcionais), e `h.host` lê `undefined`, mesmo com a chave em `store`. A leitura usa o bit de presença do layout tipado de `Headers`, e o objeto dinâmico não tem esse bit. É o §61 de novo, agora pelo bit de presença. Os portes de http não caem nisso: `IncomingHttpHeaders` tem assinatura de índice no d.ts. Também visto no `'drop'` do net: `(data?: { localPort?: number })` lê `undefined` do objeto que o runtime monta. Por `Record<string, unknown>`, que lê por nome, sai certo.
- **`.constructor`**: resolvido (§119); `Object`, `Function`, `Array`, `String` como valor continuam sem classe.
- **`fn.name` / `Classe.name`**: não existe e dá `undefined` em silêncio. Afeta `inspect` (função sai `[Function (anonymous)]`, instância de classe sai sem o nome) e mensagens que citam o nome.
- **`Symbol`**: não existe no runtime. Aparece em ~17 testes upstream de rede, quase sempre como argumento inválido de propósito.
- **Atribuição em protótipo**: parcial (§118). **`new` dinâmico** de valor de classe (`let C = A; new C()`): aberto.
- **Expressão de função nomeada que se chama pelo nome**: resolvido (§116).
- **Mocks de socket/stream** nos testes (`socket._handle = {...}`, `parser.resume = ...`, objeto literal no lugar de `Socket`): no Strong não se tipam sem cast.
- **`globalThis.Headers`/`res.setHeaders`** (API do fetch) e a opção `lookup` (DNS próprio) do `net.connect`.
- **`native:date` nos testes**: exige a dependência no `package.json` dos testes, que não foi mexido.

## 111) `Stream.pipe` antigo para destino que não é Writable (2026-10-02)

**Corrigido (caso do §61, slot fixo de tipo estrutural).** O `pipe` antigo de `Stream` tipava o destino como `Writable` e lia `dest.write`/`end`/`on` pelos slots fixos desse layout. Um `ClientRequest`/`ServerResponse` é um `OutgoingMessage`, que estende `Stream`: a leitura caía em outro slot, dava "attempted to call non-function", e nada era escrito.

Agora o destino é acessado por nome (`__ntsc_stream_call_member`), como o Node, que aceita qualquer objeto com `write`/`end`.

Fixture `native_stream_legacy_pipe_any_dest` (+`_o2`); teste portado `test-http-zero-length-write`.

## 112) Parser do http: métodos RTSP no prefixo, como o llhttp (2026-10-02)

**Corrigido.** A árvore de métodos do llhttp também tem os métodos RTSP (FLUSH, PLAY, SETUP, ...).
- Com isso, `FOO /` falha em `HPE_INVALID_METHOD` na posição 1, porque `F` é prefixo de FLUSH. O ntsc dizia 0, e `bytesParsed` saía diferente do Node.
- Um método só-RTSP numa requisição `HTTP/x.x` falha com `HPE_INVALID_CONSTANT` "Invalid method for HTTP/x.x request" na `/` depois de `HTTP`.
- A lista de métodos HTTP exportada (`__ntsc_http_parser_methods`, a de `http.METHODS`) não mudou.

Conferido pelo oráculo: `scripts/network/check-http-parser.ts` dá 91/91 iguais ao llhttp no arm64 e no x86_64, com 6 casos novos. Teste portado `test-http-server-destroy-socket-on-client-error`.

## 113) `finished()` em mensagem http (stream legado) (2026-10-02)

**Corrigido (outro caso do §61).** `finished(res)` num `ServerResponse`, que é um `Stream`, não um `Readable` nem um `Writable`:
- `__ntsc_stream_states` lia `_writableState` pelo slot fixo de `Writable` e caía em lixo;
- o callback nunca era chamado.

Agora um stream que não é `Readable` nem `Writable` segue o caminho legado do eos do Node, com os membros lidos por nome:
- termina no `'close'`, ou no próximo tick se já fechou;
- um `'error'` antes repassa o erro.

No d.ts, `finished` aceita `Stream`.

Fixture `native_stream_finished_http_message` (+`_o2`); teste portado `test-http-outgoing-finished`.

## 114) `delete` remove a chave (2026-10-02)

**Corrigido em executável.** Antes, `delete o.k` virava `o.k = undefined`. A chave continuava em `Object.keys` e em `"k" in o`: um `delete req.headers.host` deixava `host` na lista de cabeçalhos.

Agora o lowering chama `__ntsc_object_delete(objeto, chave)`, de `features/objects/runtime/expando.ts`, quando esse runtime está tecido. Ele é tecido em executável que usa `delete`. O resultado da expressão é `true`. Em `null`/`undefined`, lança TypeError.

O que acontece depende da chave:
- **Chave acrescentada em tempo de execução** (no descritor próprio do objeto, depois dos slots inline): sai do descritor. Um descritor novo é montado sem ela, e os valores externos seguintes descem uma casa. O descritor antigo não é reusado, então o cache `(shape, chave) -> índice` não fica velho.
- **Campo opcional de layout tipado**: o bit de presença é desligado byte a byte, e o slot vira `undefined`.
- **Chave do shape estático** do objeto: mantém o slot e passa a valer `undefined`. O código compilado contra esse shape lê a chave por posição.
- **Array, ou objeto de outro tipo**: continua a escrita de `undefined` por nome.

No build compartilhado o expando também é tecido (§316), então `delete` remove a chave como no executável.

**Limite.** Um campo opcional de layout tipado apagado e depois recriado volta na ordem da declaração em `Object.keys`. No JS, ele iria para o fim.

O modo Strong não mudou: `delete` só em campo opcional declarado, com chave estática. No d.ts, `net.Socket.parser` passou a opcional (`parser?: unknown`). No Node, é o http que põe essa propriedade, e `test-http-server-delete-parser` a apaga.

Fixture `native_objects_delete_key` (+`_o2`); testes portados `test-http-content-length` e `test-http-server-delete-parser`.

## 115) Propriedades depois de um spread apagavam os valores espalhados (2026-10-02)

**Corrigido (família loc-keyed, §61/§89).** `{ ...base, k: v }` vira `__ntsc_object_assign({}, base, {k: v})`. As duas partes literais levavam o `loc` do literal inteiro, e o passe de layout tipado dava às duas o tipo do resultado completo. Assim `{k: v}` nascia com todos os campos (os de `base` como `undefined`), e a cópia escrevia esses `undefined` por cima dos valores espalhados. Em `test-http-content-length`, `{ ...expected, 'keep-alive': 'timeout=1' }` saía com `connection: undefined`.

Agora só a primeira parte (o objeto novo) recebe o tipo do literal. As seguintes têm só as próprias chaves (desde o §435 cada propriedade é posta direto no objeto). A ordem das chaves continua a do tipo (§89).

Fixture `language_object_spread_then_properties` (+`_o2`).

## 116) Expressão de função nomeada que se chama pelo nome (2026-10-02)

**Corrigido.** Em `server.on('listening', function makeRequest() { … makeRequest.call(this) })`, o nome não era ligado dentro do corpo, e a compilação parava em "Unresolved identifier: makeRequest". Isso aparece em 13 de 1100 testes upstream de http/https/net/tls/dns/http2.

Agora, quando o corpo lê o próprio nome, a função ganha um registro só dela, `{ "0": f, outer }`, entre os escopos de fora e o da função, como no JavaScript:
- o emitter grava a closure no slot `"0"` (`IRClosure.selfSlot`);
- `f` no corpo, inclusive em arrow aninhada, é essa closure, com a mesma identidade de fora (`removeListener('x', f)` dentro de `f` funciona);
- cada avaliação tem o seu registro: num laço, cada closure vê a si mesma;
- um parâmetro com o mesmo nome continua sombreando.

Fixture `language_named_function_expression_self` (+`_o2`); teste portado `test-http-response-statuscode`.

## 117) `writeHead` com código que não é número (2026-10-02)

**Corrigido.** O runtime declarava `writeHead(statusCodeArg: number)`, e o ntsc confia no tipo estático. Com isso, `"Invalid status code: " + original` convertia um `{}` como número e saía "0.0". No Node, `writeHead` aceita qualquer valor (`statusCode |= 0`) e reporta o original no formato `%s` do `util.format`.

Agora o parâmetro é `unknown`:
- `__ntsc_http_to_int32` faz o ToInt32(ToNumber): uma string que converte vale, `'201'` é 201;
- `__ntsc_http_format_s` faz o `%s`: string como está, `-0`, e objeto simples ou array inspecionado no nível 0 (`{}`, `{ a: 1, 'b-c': 'x', nested: [Object] }`, `[ 1, 'two', [Array] ]`).

Fixture `native_http_write_head_invalid_status` (+`_o2`); teste portado `test-http-response-statuscode`.

## 118) `C.prototype.m = f` e `C.prototype.m.call(x)` (2026-10-02)

**Implementado em parte.** `C.prototype` passou a ser a tabela `__methods` da classe: a que todo `new C()` copia para a instância. Antes, `C.prototype` lia uma chave inexistente, e a atribuição se perdia em silêncio. `test-http-client-abort3` (`CustomAgent.prototype.createConnection = ...`) não recebia o erro.

Agora:
- `C.prototype.m = f`, com `m` um método da cadeia de `C`, troca `m` nas instâncias de `C` criadas depois;
- `C.prototype.m.call(x)` chama o `m` da classe sobre `x`.

`C` pode ser o nome de uma classe, declarada pelo usuário ou num d.ts, ou qualquer valor tipado como o construtor da classe (`const C = http.ClientRequest`). Uma instância não conta. Fixture `class_prototype_via_variable` (+`_o2`).

**Limites** (diferem do Node):
- uma instância criada ANTES da atribuição mantém o método antigo, porque a cópia é feita no `new`. Visto em `test-http-agent`: `http.Agent.prototype.createConnection = ...` não chega ao `globalAgent`, criado na inicialização. Dos testes upstream de http/net/https, 6 trocam protótipo e só esse cai no limite;
- a tabela de uma subclasse é montada quando ela é definida: trocar `Base.prototype.m` depois disso não chega à subclasse;
- um nome que não é método da cadeia não é copiado pelo `new`.

Fixture `class_prototype_method_patch` (+`_o2`); testes portados `test-http-client-abort3` e `test-http-status-code`.

## 119) `x.constructor` (2026-10-02)

**Implementado.** `err.constructor === Error` falhava: a leitura por nome de `constructor` não achava nada e dava `undefined` (`test-http-client-close-event`).

Agora `x.constructor`, quando é o membro da linguagem (`Object.prototype.constructor` da lib) e não uma propriedade declarada pelos tipos do programa, chama `__ntsc_constructor_of`. Essa função é gerada no prelúdio de erros (`builtinErrorPrelude`) quando algum fonte, do programa ou de runtime tecido, faz essa leitura. Ela devolve, nesta ordem:
- a chave própria `constructor` (`req.headers.constructor` é um cabeçalho);
- a classe de uma instância de classe (`__class`), inclusive de subclasse de erro;
- a classe-base do embutido de um erro nativo (`new TypeError(m).constructor === TypeError`), do mais específico ao `Error`.

Em `null`/`undefined`, lança TypeError, como o V8. Outros valores (função, array, string, objeto simples) dão `undefined`: `Object`, `Function` e `Array` não existem como valor no ntsc.

Fixture `class_constructor_property` (+`_o2`); teste portado `test-http-client-close-event`.

## 120) `fn.bind(...)` (2026-10-02)

**Implementado.** `bind` não existia, e a falha era em silêncio: o resultado não era função, cada chamada imprimia "[runtime] attempted to call non-function", e o programa seguia com `undefined`. Aparece em 17 testes upstream de http/https/net/tls/http2.

Agora `fn.bind(t, ...a)`, o `bind` da lib (`CallableFunction`), vira `__ntsc_function_bind(fn, t, [...a])`, do runtime de globals. Ele devolve `(...args) => fn.apply(t, [...a, ...args])`:
- serve para método de classe, função comum e arrow;
- num bind de bind, vale o primeiro `this`;
- spread nos argumentos ligados funciona;
- em não-função, lança TypeError.

Não implementado: `new` de uma função ligada, e `name`/`length` dela.

Fixture `language_function_bind` (+`_o2`).

## 121) `native:util` (2026-10-02)

**Implementado (subconjunto).** O módulo não existia: `test-http-early-hints`, `-early-hints-invalid-argument` e `-information-processing` (`debuglog`) e `test-http-set-trailers` (`inspect`, `promisify`) paravam em "módulo native:util não instalado".

A feature `features/util` tece o arquivo de cada nome importado de `native:util` (até §645 era um arquivo só):
- **`inspect(value, { depth, breakLength, compact })`** segue o layout do Node 22, com a lógica de `reduceToSingleString`, `isBelowBreakLength` e `groupArrayElements` portada: quebra a 80 colunas, array com mais de seis entradas em colunas (números à direita), profundidade 2 (`[Object]`, `[Array]`), `... n more items` acima de 100, `<ref *1>`/`[Circular *1]`, aspas de string pelo `strEscape` e chave entre aspas quando não casa `/^[a-zA-Z_][a-zA-Z_0-9]*$/`;
- **`format`** trata `%s %d %i %f %j %o %O %c %%` (`%o` mostra `[length]` de array) e o resto dos argumentos, como o `formatWithOptions` sem cores;
- **`debuglog(section)`** (e `debug`) imprime `SECTION pid: mensagem` no stderr quando `NODE_DEBUG` cita a seção, sem diferença de caixa e com `*`. A decisão é tomada na primeira chamada;
- **`promisify(fn)`** transforma callback no estilo Node em Promise.

Fora do contrato:
- nome de classe e de função (§110): `Foo { a: 1 }` sai `{ a: 1 }`, e função sai `[Function (anonymous)]`;
- `stack` de erro: sai `[Error: msg]`;
- getters, cores, `util.inspect.custom` e `debuglog(...).enabled` (`Map`, `Set`, `Buffer` e os outros objetos da biblioteca entraram em §645).

O runtime do `process` passou a exportar `__ntsc_process_env_value` e `__ntsc_process_pid` para outros runtimes. Um runtime de feature só importa por nome, e o objeto `process` não chega a outro runtime.

Fixture `native_util_inspect_format` (+`_o2`).

## 122) Campo que uma interface acrescenta a uma classe sumia ao ser escrito (2026-10-02)

**Corrigido (miscompile silencioso).** Exemplo:

```ts
declare module "native:events" { interface EventEmitter { requests?: number } }
emitter.requests = 5;
```

Depois disso, `emitter.requests` lia `undefined`, enquanto o Node lê `5`. O mesmo acontecia com `interface Box { note?: string }` fundida com `class Box`.

Causa: o objeto da classe não tem slot para a chave. A escrita por nome não achava a chave e, sem o runtime de expando tecido, caía no caminho que descarta. A detecção do expando só olhava receptor com assinatura de índice.

Agora `sourceWritesIndexSignatureProperty` também liga o expando quando a escrita mira uma propriedade declarada só em interface (`PropertySignature`) e o receptor é do tipo de uma classe. A chave entra no descritor próprio do objeto.

Continua aberto: sem o expando tecido, uma escrita que não acha a chave ainda descarta em silêncio. O que mudou é que os casos tipados que levam a ela agora tecem o expando.

Fixture `native_objects_interface_augmented_class_field` (+`_o2`).

## 123) `writeEarlyHints` como no Node 22 (2026-10-02)

**Corrigido.** O runtime mandava cada chave de `hints` como cabeçalho, uma linha por item de array, e mandava o 103 mesmo com `link: []`. No Node 22 (`validateLinkHeaderValue`):
- `hints` tem de ser objeto (senão ERR_INVALID_ARG_TYPE);
- sem `link`, ou com array vazio, nada é enviado;
- `link` string ou array, unido com `", "`, vira UMA linha `Link:`, validada pelo formato de `linkValueRegExp` (`<uri>` e parâmetros `; nome[=valor]`). Formato inválido lança ERR_INVALID_ARG_VALUE;
- as outras chaves vêm depois.

O validador é escrito à mão (sem regex) em `server.ts`.

Fixture `native_http_write_early_hints` (+`_o2`); testes portados `test-http-early-hints` e `test-http-early-hints-invalid-argument`.

## 124) IPv6 no TCP, como no Node (2026-10-02)

**Implementado.** O TCP era só IPv4: `::1` e `::` viravam 127.0.0.1 e 0.0.0.0, e `listen(port)` sem host dava `address()` `{ address: '0.0.0.0', family: 'IPv4' }`. O Node dá `{ address: '::', family: 'IPv6' }`. `test-http-host-header-ipv6-fail` não conectava em `::1`.

Agora `process/runtime/tcp.ts`:
- `listen` sem host, ou em `::`, abre um socket IPv6 *dual-stack* (`IPV6_V6ONLY=0`). Se o sistema não tem IPv6, cai para 0.0.0.0;
- `listen` num literal IPv6 (`::1`) fica só IPv6;
- `connect` num literal IPv6 vai por `sockaddr_in6`, e o bind local também;
- endereço local e remoto são lidos do `sockaddr` (`in` ou `in6`), em texto RFC 5952 (`::1`, `::ffff:127.0.0.1` para cliente IPv4 de servidor *dual-stack*), e a família vale `IPv4`/`IPv6`.

O net passa a usar isso em `remoteFamily`/`localFamily` e em `Server.address()`, que agora dá o endereço do bind.

`localhost` continua 127.0.0.1. No Node ele pode resolver para `::1` (ordem do `getaddrinfo`), e o ntsc não tem `dns.lookup`.

`sockaddr_in6` e `AF_INET6` ficam em `tcp-os.<plataforma>.ts`: Darwin 30, Linux/Android 10.

Fixture `native_net_ipv6_dual_stack` (+`_o2`); teste portado `test-http-host-header-ipv6-fail`.

## 125) `Host` de pedido com `createConnection` e sem agente (2026-10-02)

**Corrigido.** Sem agente (com `createConnection`), o Node não tem porta padrão de agente, e o `Host` leva a porta mesmo quando é 80 (`foo:80`). O runtime punha o `defaultPort` do agente global e omitia `:80`.

Fixture `native_http_create_connection_host_port` (+`_o2`); teste portado `test-http-host-header-ipv6-fail`.

## 126) `server.keepAliveTimeoutBuffer` (2026-10-02)

**Implementado.** O Node 22 tem `keepAliveTimeoutBuffer` (padrão 1000, também como opção do `createServer`). O timeout próprio do socket ocioso em keep-alive é `keepAliveTimeout + keepAliveTimeoutBuffer`. O `Keep-Alive: timeout=` anunciado não muda. Antes, o runtime fechava em `keepAliveTimeout`, 1 s antes do Node, e o Strong recusava a escrita da propriedade (`test-http-keep-alive-timeout-buffer`).

Para observar o servidor, a fixture usa cliente `net` cru. O agente do cliente fecha por conta própria pelo `Keep-Alive` anunciado.

Fixture `native_http_keep_alive_timeout_buffer` (+`_o2`).

## 127) `shouldUpgradeCallback` do servidor http (2026-10-02)

**Implementado.** A opção do Node 22 não existia, e `test-http-upgrade-server-callback` não compilava. Agora:
- `server.shouldUpgradeCallback(req)` (opção do `createServer`, validada como função; padrão: o servidor tem listener de `'upgrade'`) decide se um pedido com `Upgrade` vira `'upgrade'` ou um `'request'` comum;
- `true` sem listener de `'upgrade'` destrói o socket, como no Node: o cliente vê ECONNRESET;
- uma exceção do callback sobe como `uncaughtException`.

Fixture `native_http_should_upgrade_callback` (+`_o2`); teste portado `test-http-upgrade-server-callback`.

## 128) Caractere acima de U+00FF em valor de cabeçalho (2026-10-02)

**Corrigido.** O Node valida valor de cabeçalho, `statusMessage` e trailer com `/[^\t\x20-\x7e\x80-\xff]/` sobre unidades UTF-16, então `'fooഊSet-Cookie: …'` (U+0D0A, tentativa de *response splitting*) lança ERR_INVALID_CHAR. No ntsc as strings são bytes UTF-8, e o teste olhava byte a byte: os bytes `E0 B4 8A` caíam em `0x80–0xff` e passavam.

Agora `__ntsc_http_has_invalid_header_char` também recusa *lead byte* `0xC4–0xF4`, que é por onde começa todo caractere a partir de U+0100. U+0080..U+00FF (`C2`/`C3` mais continuação) continuam válidos.

Fixture `native_http_header_char_above_ff` (+`_o2`); teste portado `test-http-response-splitting`.

**Aberto, outro caso do §61.** Método de classe de runtime chamado com `this` falso (`outgoingMessage.setHeader.call({ _header: 'test' }, …)` em `test-http-outgoing-proto`) lê `this._header` pelo slot fixo da classe e não lança.

## 129) Flags de http do Node por `NODE_OPTIONS` (2026-10-02)

**Implementado.** O Node aceita `--insecure-http-parser` e `--max-http-header-size=N` também por `NODE_OPTIONS`. Agora o runtime do http lê `NODE_OPTIONS` uma vez, no primeiro parser, e usa esses valores como padrão de `insecureHTTPParser` e `maxHeaderSize` no servidor e no cliente. A opção explícita continua valendo por cima. É por esse caminho que a régua passa as `// Flags:` de um teste ao binário. O `http.maxHeaderSize` exportado continua constante (16384).

Na mesma passada apareceu uma pegadinha. Função crua de outro runtime (`__ntsc_process_env_value`) chega sem tipo, então método de string sobre o valor dela virava chamada dinâmica e dava "[runtime] attempted to call non-function". A correção é declarar a variável como `string` depois da checagem.

## 130) Linha vazia depois de um pedido zerava o keep-alive (2026-10-02)

**Corrigido (Node #58140).** O `onData` do servidor resetava o timeout do socket a cada chegada de dados. Um `\r\n` depois do pedido desarmava o timeout de keep-alive, e a conexão nunca fechava: `test-http-keep-alive-empty-line` travava. Agora o `onData` só reseta com uma mensagem em andamento (`parser.idle()` falso). Um pedido completo já reseta no `parserOnIncoming`. *Atualização (§146): essa regra era aproximação; o `onData` não reseta mais.*

## 131) `net.get/setDefaultAutoSelectFamily` e `...AttemptTimeout` (2026-10-02)

**Implementado.** Ficam guardados e validados como no Node: padrões `true` e 250; o timeout é Int32 ≥ 1 e sobe para 10 abaixo de 10; os erros ERR_INVALID_ARG_TYPE e ERR_OUT_OF_RANGE têm o texto do Node. As conexões do ntsc não disputam famílias (não há `dns.lookup`), então os valores só são lidos de volta. O `common` dos testes de net pode chamar essa API ao ser importado.

Fixture `native_net_auto_select_family_defaults` (+`_o2`).

## 132) `new net.Stream()` (2026-10-02)

**Corrigido.** `net.Stream`, o alias legado de `Socket`, existia só no objeto padrão do módulo. O `new ns.Classe()` resolve pelos exports nomeados do runtime, então dava "[lower] Unsupported expression: NewExpression". Agora o runtime de net também exporta `Stream`. Fixture `native_net_stream_alias_new` (+`_o2`); testes de net `write-arguments`, `connect-buffer` e `connect-buffer2` (thread de portes).

## 133) `socket.resetAndDestroy()` e `end()` sem conexão (2026-10-02)

**Corrigido.** `resetAndDestroy` só chamava `destroy()`. Agora segue o Node:
- sem conexão, `destroy(ERR_SOCKET_CLOSED)` ("Socket is closed");
- conectando, faz o reset depois do `'connect'`;
- conectado, fecha com `SO_LINGER {1, 0}` (`__ntsc_tcp_reset`). O par recebe RST e lê `read ECONNRESET`.

`SO_LINGER` fica no `tcp-os` de cada plataforma: Darwin `0x80`, Linux/Android `13`.

O `_final` do Socket esperava o `'connect'` sempre que `pending` (sem descritor). O Node só espera enquanto `connecting`, então um socket que nunca conectou e recebe `end(cb)` agora termina na hora: `prefinish`, o callback, `finish`.

Fixture `native_net_reset_and_destroy` (+`_o2`); testes de net `connect-reset`, `connect-reset-after-destroy`, `connect-reset-until-connected`, `server-reset` e `end-without-connect`.

## 134) `net.isIP` / `isIPv4` / `isIPv6` como no Node (2026-10-02)

**Corrigido.** Três diferenças:
- o Node testa `` `${input}` ``: um objeto com `toString` ou um número viram texto antes. No ntsc, o valor era lido como string pelo tipo estático, e `test-net-isip` dava SIGSEGV;
- `isIPv6` não aceitava *zone id* (`fe80::7:8%eth0`);
- `isIPv6` aceitava `:` simples no início ou no fim (`1111::5555:`).

Agora as funções públicas recebem `unknown` e convertem com ToString: string como está, objeto pelo próprio `toString` lido por nome, o resto por `"" +`. `isIPv6` usa o parser de `tcp.ts` (`__ntsc_tcp_parse_ipv6`), aceita *zone* `%[0-9a-zA-Z-.:]+` e exige que a cauda IPv4 passe no `isIPv4`, sem zero à esquerda.

Fixture `native_net_isip_forms` (+`_o2`); testes de net `isip` e `isipv6`.

## 135) Regras do `net.Server` e do `net.Socket` como no Node (2026-10-02)

**Corrigido.** Uma leva de testes de net:
- `listen()` com o servidor já escutando lança ERR_SERVER_ALREADY_LISTEN ("Listen method has been called more than once without closing.");
- `close()` logo depois de `listen()`: o `'listening'`, adiado para o próximo *tick*, não sai mais (`emitListeningNT` do Node);
- callback de `close` que não é função é ignorado;
- `maxConnections` começa `undefined`, e `0` derruba toda conexão. O `'drop'` traz `localAddress`, `localPort`, `localFamily`, `remoteAddress`, `remotePort` e `remoteFamily`;
- `pauseOnConnect`: o socket aceito não lê do descritor até o `resume()` (`bytesRead` 0);
- `bytesWritten` conta as escritas adiadas até o `'connect'` (o `_pendingData` do Node).

Fixture `native_net_server_listen_close_rules` (+`_o2`); testes de net `server-call-listen-multiple-times`, `listen-close-server`, `listen-close-server-callback-is-not-function`, `server-drop-connections`, `server-pause-on-connect` e `socket-byteswritten`.

## 136) Flags de autosseleção de família do net por `NODE_OPTIONS` (2026-10-02)

**Implementado.** `--network-family-autoselection-attempt-timeout=N` e `--[no-]network-family-autoselection` lidos de `NODE_OPTIONS` uma vez, no primeiro `get/setDefaultAutoSelectFamily[AttemptTimeout]`, como os padrões do Node (§131). Testes de net `autoselectfamily-attempt-timeout-cli-option` e `-default-value`, com as `// Flags:` passadas pela régua.

## 137) `String.prototype.repeat` quadrático (2026-10-02)

**Corrigido.** `__ntsc_string_repeat_api` concatenava uma cópia por volta: O(n²) bytes, e o executável não tem GC. `"a".repeat(10000000)` subia a 4,7 GB e o processo morria por SIGKILL (`test-net-bytes-written-large`). Agora o resultado é montado dobrando o pedaço (O(log n) concatenações, cerca de 4n bytes; 30 MB de RSS para 10⁷). A contagem é truncada como ToIntegerOrInfinity: `"ab".repeat(2.7)` dá duas cópias, e o laço antigo dava três. `padStart`/`padEnd` usavam o mesmo laço quadrático e agora preenchem via `repeat`.

Fixture `native_string_repeat_linear` (+`_o2`).

## 138) `socket.connect()` de novo depois do `'close'` (2026-10-02)

**Corrigido.** No Node, `connect()` num socket destruído chama `_undestroy()` e reconecta o mesmo `Socket`. No ntsc, o `__ntsc_start_connect` saía cedo porque o socket continuava destruído, e o processo ficava parado (`test-net-bytes-stats`). Agora `__ntsc_stream_undestroy` (runtime de stream) zera o campo `destroyed` e os estados do `Readable` e do `Writable`, como o `destroyImpl.undestroy`. O `Socket.connect` também zera os campos próprios: descritor, EOF de leitura, FIN e reset.

Fixture `native_net_socket_reconnect_after_close` (+`_o2`).

## 139) Ordem de despacho do laço de E/S: `poll(2)` por slot × ordem de prontidão do libuv (2026-10-03)

**Corrigido no macOS. Linux e Android seguem com `poll(2)`.** O
`test-http-should-keep-alive` falhava em cerca de 15% das rodadas com
"socket hang up": o agente tirava do pool livre um socket cujo FIN do servidor
já tinha chegado, mas ainda não fora lido. Como acontecia:

- o FIN do socket A e os dados do socket B (a resposta seguinte) ficavam prontos
  na mesma volta do laço;
- o `poll(2)` entrega os prontos na ordem do vetor de observadores, e os slots
  são reaproveitados, então B era atendido primeiro;
- a resposta de B criava o pedido seguinte, que tomava A do pool;
- só então o EOF de A era lido.

O libuv espera num kqueue (macOS) ou num epoll (Linux). Os dois devolvem os
eventos na ordem em que ficaram prontos, então o FIN, enviado antes, é visto
antes. Medido nas três ordens:

| Ordem de despacho | Rodadas com falha |
|---|---|
| `poll(2)`, ordem do vetor (atual antes da correção) | 3/20 |
| `poll(2)`, vetor invertido | 0/20 |
| kqueue | 0/30 |

Com kqueue, a sequência de eventos fica igual à do Node: o `finish` do servidor
vem antes do `res`, e o `end` do socket livre vem logo depois do `free`.

Correção: a camada de plataforma ganhou duas funções.

- `__ntsc_process_os_watch(fd, events, previous)` registra a descrição no kernel.
  O `__ntsc_loop_watch` e o `__ntsc_loop_unwatch` a chamam, sempre antes do
  `close`.
- `__ntsc_process_os_wait(...)` devolve os prontos na ordem do backend, uma
  entrada por descritor, com leitura e escrita somadas.

Backends:

- **macOS:** kqueue, com `EV_RECEIPT` nas mudanças. O EOF vira POLLHUP, como no
  `poll(2)` do Darwin.
- **Linux e Android:** `poll(2)` com o conjunto inteiro a cada espera, na ordem
  do vetor. **Lacuna aberta:** falta o backend epoll. O `struct epoll_event` é
  empacotado só no x86_64, e não há runner Linux local para provar.

Fixture `native_net_loop_ready_order` (+`_o2`).

## 140) `native:path` (2026-10-03)

**Implementado (posix).** O módulo não existia. Seis testes de http caíam na
compilação com "módulo native:path não instalado/registrado"
(`test-http-chunked`, `-debug`, `-default-port`, `-get-pipeline-problem`,
`-request-agent`, `-url.parse-https.request`), e os helpers comuns
`tmpdir.ts` e `fixtures.ts` também o importam.

A feature `features/path` tece `runtime/index.ts`, que é o `path.posix` do
`lib/path.js` com o mesmo algoritmo: `normalizeString`, `resolve` a partir do
`process.cwd()`, e a varredura de extensão compartilhada por `extname` e
`parse`. Os 214 casos da fixture, tirados de `test-path-*.js`, batem com o Node.

Lacunas: `path.win32` e `matchesGlob` não existem.

Fixture `native_path_posix` (+`_o2`).

## 141) `native:fs` e `process.chdir` (2026-10-03)

**Implementado (subconjunto, macOS).** O módulo não existia. Onze testes de http
caíam na compilação com "módulo native:fs não instalado/registrado", e os
helpers comuns `tmpdir.ts` e `fixtures.ts` também o importam. O `tmpdir.ts`
usa ainda o `process.chdir`, que também não existia.

O que a feature `features/fs` cobre (lista completa no README):

- as chamadas síncronas;
- as formas com callback: a chamada roda na hora e o callback vem numa volta
  seguinte do laço;
- `ReadStream`/`WriteStream`;
- os erros do libuv, com mensagem, `errno`, `code`, `syscall`, `path` e `dest`
  iguais aos do Node.

Chamadas de sistema por plataforma:

- **macOS:** `fs-os.macos.ts`. Usa `stat64`/`lstat64`/`fstat64`, porque o
  símbolo `stat` do x86_64 tem o layout antigo de inode de 32 bits. O
  `struct dirent` do `readdir` difere entre arm64 e x86_64, e a escolha vem do
  `uname`.
- **Linux (arm64):** `fs-os.linux.ts` (2026-12-11, §235). Usa `stat`/`lstat`/`fstat` (o musl não exporta
  `stat64`), `__errno_location`, flags `O_*` e `struct stat`/`struct dirent` MEDIDOS no aparelho. O `struct
  stat` de x86_64 é outro e NÃO foi validado: `__ntsc_fs_os_stat` lança nessa arquitetura.
- **Android e demais:** o fallback `fs-os.ts` lança em toda operação, até os layouts serem provados no alvo.

`process.chdir(dir)` chama o `chdir(2)`. Na falha, a mensagem é a do Node:
`ENOENT: no such file or directory, chdir '<cwd>' -> '<dir>'`, com `path` = cwd
e `dest` = dir.

Lacunas:

- `fs.promises`, `watch` e `chown`/`utimes` (as cópias, os links e o `opendir` entraram no §647);
- as datas do `Stats` (só os números `*Ms`) e `bigint`;
- Linux e Android.

Fixture `native_fs_sync_streams` (+`_o2`).

## 142) `net` sobre AF_UNIX (pipes) e a mensagem de erro do `listen` (2026-10-03)

**Implementado (macOS; Linux/Android com layout declarado, sem prova no alvo).**
Dezesseis testes de http/net usam `common.PIPE` ou `socketPath`. O `listen(path)`
caía no `parse_port` e dava `ERR_SOCKET_BAD_PORT`.

Como funciona agora:

- **Reconhecimento do pipe:** como no `isPipeName` do Node, uma string que não
  é número de porta é um caminho, e `{ path }` também vale. Isso cobre o
  `listen` do `Server` e o `connect` do `Socket`.
- **Camada TCP:** `__ntsc_tcp_listen_unix`/`__ntsc_tcp_connect_unix` abrem um
  socket AF_UNIX. O `sockaddr_un` é por plataforma: `sun_len` + `sun_family` de
  um byte no Darwin, `sun_family` de 16 bits no Linux.
- **Endereços:** `server.address()` devolve o caminho. `remoteAddress`,
  `remotePort` e `localAddress` ficam `undefined` nas duas pontas, detectado
  pelo `getsockname` (`__ntsc_tcp_is_unix`).
- **Fechamento:** o `close` do servidor apaga o arquivo antes de fechar o
  descritor, como o `uv__pipe_close`.
- **Erros:**
  - `connect` sai no formato curto (`connect ENOENT <path>`, sem porta);
  - `listen` sai no formato do `uvExceptionWithHostPort`, também em TCP:
    `listen EADDRINUSE: address already in use <endereço>[:porta]`, com a porta
    só quando é maior que 0. Antes saía `listen EADDRINUSE <endereço>:<porta>`.

Fixture `native_net_unix_socket` (+`_o2`).

## 143) `net.Socket` sem `_writev`: uma resposta HTTP saía em vários segmentos (2026-10-03)

**Corrigido.** O `test-http-server-keep-alive-defaults` falhava às vezes com o
corpo `'c'`. O cliente separa o buffer por `\r\n\r\n` e lia a quarta resposta
cortada logo depois do tamanho do pedaço (leituras de 695 ou 697 bytes, de 716).

Causa:

- o http faz `cork`/`uncork` como o Node;
- sem `_writev` no socket, o `Writable` escrevia cada pedaço com um `send()`
  próprio;
- o loopback do macOS entrega os segmentos de forma assíncrona, e o leitor
  acordava no meio deles.

No Node, o `writevGeneric` manda tudo o que foi acumulado no `cork` num único
`writev`. Medido com o teste instrumentado e 10 cópias em paralelo:

| Socket | Rodadas com falha |
|---|---|
| sem `_writev` | 8/60, todas com 695/697 bytes |
| com `_writev` | 0/60 |

Sem carga, a falha não se reproduz: depende do tempo.

Correção: `net.Socket._writev(chunks, cb)` junta os bytes dos pedaços e faz
uma escrita só. O `Writable` o acha pelo nome, como acha o `_writev` de
qualquer subclasse.

Fixture `native_net_socket_writev` (+`_o2`): 300 escritas com `cork` chegam
num único `'data'`. Sem `_writev`, chegavam em 2, em 10 de 10 rodadas.

## 144) `xs.push(a, b, c)` empurrava só o primeiro argumento (2026-10-03)

- Sintoma: `a.push(1, 2, 3)` devolvia 1 e deixava `[1]` no binário compilado; no Node
  devolve 3 e deixa `[1, 2, 3]`. Os outros argumentos sumiam sem diagnóstico. Achado
  quando o renderer WebGPU da UI contava `boxInstances=0.625`: cada `push` de 8 números
  entrava como 1.
- Causa: a pass `features/array/resolve-pass.ts` reescrevia `xs.push(...)` para o intrínseco
  nativo, que lê um único valor (`emitNativeArrayPush` usa `args[1]`).
- Correção: com mais de um argumento (sem spread), `xs.push(a, b, c)` vira
  `__ntsc_array_push_all(xs, [a, b, c])`, o mesmo caminho que `xs.push(...items)` já usava.
  A ordem de avaliação e o retorno (novo comprimento) são os do JS.
- Fixture `native_array_push_many` (+`_o2`): igual ao Node em arm64/x86_64, O0/O2.
- Fora do escopo desta correção: `xs.push()` sem argumentos (devolveria o comprimento).

## 145) `arr[i] = v` com `i >= arr.length` é no-op; o JS estende o array (2026-10-03, ABERTO)

- Sintoma: `const a: number[] = []; a[0] = 5; a[1] = 6;` deixa `a.length === 0` no binário
  e as leituras dão `undefined`. No Node: `length 2`, `5`, `6`. O mesmo vale para
  `this.arr[i] = v` num campo e para `b.push(1); b[1] = 2` (fica com 1 elemento).
  Escrita DENTRO do comprimento funciona (`const d = [0,0,0,0]; d[2] = 5`).
- Causa: o caminho de escrita por índice, `ntsc_set_property` em `runtime-core.ts`
  ("ARRAY WRITE"), só grava com índice inteiro dentro dos limites; fora deles cai em
  `setNullLabel` e retorna sem fazer nada. É uma escolha do commit que criou o caminho
  de array (não havia crescimento), não um acidente.
- Achado quando a pilha de clip do renderer WebGPU da UI escrevia `clip[at] = v` num
  array vazio: o clip nunca valia e as caixas recortadas sumiam.
- Contorno no código que usa o ntsc: alocar o array inteiro antes (`push` em laço) ou
  usar `push`. O teste `frame-native.test.ts` (ts-native-ui-gpu) compara o construtor de
  quadro compilado com o do Bun e pega essa classe de divergência.
- Correção na raiz (não feita): quando `i == length` virar `push`, e quando `i > length`
  preencher com `undefined` e gravar, nas três arquiteturas (o helper é assembly). Precisa
  de fixture `run` contra o Node.
- Repro mínimo:
```ts
const a: number[] = [];
a[0] = 5; a[1] = 6;
console.log(a.length); // Node: 2   ntsc: 0
```

## 154) `+` com string lida por membro somava o ponteiro (2026-10-03; era §144, número repetido)

**Corrigido. Era miscompile silencioso.** `o.m() + true` imprimia um número
(o endereço da string), e `path.basename(p) + 1` imprimia `NaN`. Achado ao
portar o `fixtures.ts` (`path.join(...) + fs.existsSync(...)`).

Causa: no caso `add` do emissor (`llvm/emitter/expr.ts`), o `isStringLike` não
reconhece chamada de método, leitura de propriedade nem constante de módulo
importado, mesmo quando o `inferVarType` dá `"string"`. Com string + boolean,
nenhum lado era `number`/`unknown`, e a soma caía no caminho de inteiro cru.
Com string + número, caía na soma do runtime sem a checagem de string.

Correção: só `number`, `fractional-number`, `boolean`, `null` e `undefined`
somam sem olhar. Qualquer outro tipo (`string`, `object`, `array`, `function`,
`error`) passa pela checagem de string em tempo de execução, que concatena.
Classe, getter e elemento de array já acertavam e continuam iguais.

Fixture `language_add_member_string_operand` (+`_o2`).

## 155) Binding de import nativo homônimo entre módulos (2026-10-03; era §145, número repetido)

**Corrigido. Era SIGSEGV ou miscompile silencioso.** O
`test-http-get-pipeline-problem` caía na inicialização quando o `fixtures.ts`
era importado antes do `tmpdir.ts`. Os dois fazem `import path from
"native:path"`, que vira `const path = __ntsc_path;` no topo de cada módulo.
Como o escopo de topo é plano, a função `fixturesPath` do `fixtures.ts` lia o
`path` do `tmpdir.ts`, que ainda não estava inicializado quando o topo do
`fixtures.ts` chamou a função.

Correção (`pipeline/lowering.ts`, `pipeline/diagnostics.ts`):

1. **Hoist dos prelúdios nativos.** Todos os bindings de import nativo são
   baixados antes do primeiro corpo de módulo, como o ES liga todo import antes
   de avaliar. O lado direito é sempre um nome do runtime, já inicializado.
   Fixture `module_scope_native_import_binding_two_modules`: SIGSEGV antes.
2. **Detecção de colisão.** O detector conta os bindings de import nativo:
   - o mesmo nome para o mesmo export em vários módulos é inofensivo depois do
     hoist;
   - uma declaração de topo com esse nome noutro módulo colide e é renomeada
     pelo plano de sempre. Fixture
     `module_scope_native_import_binding_vs_declaration`: antes saía
     `undefined` e "attempted to call non-function";
   - o mesmo nome para exports nativos diferentes é recusado (aviso, erro com
     `NTSC_STRICT_TOPLEVEL_SYMBOLS=1`), porque as features leem o nome local
     do import. Desde o §533, só quando a feature lê mesmo esse nome; os outros
     são renomeados por arquivo.

## 146) Keep-alive do servidor: dado não reseta o timeout (2026-10-03)

**Corrigido.** O `test-http-dump-req-when-res-ends` travava. O servidor responde
antes de o corpo do pedido chegar, e o resto do corpo é descartado (`_dump`).
O cliente, com `pipe` de um arquivo grande, para de escrever quando a resposta
termina: o `'drain'` sai do socket no fim da resposta, como no Node.

No Node, a conexão ociosa é fechada pelo `keepAliveTimeout`, armado no
`resOnFinish`. Medido no Node: o socket do servidor fica com `timeout=6000`
mesmo lendo mais 131 KB do corpo descartado, e fecha aos 6018 ms. No ntsc, o
`onData` resetava o timeout a cada dado de mensagem em andamento (regra do
§130), o timeout ia a 0 e a conexão nunca fechava.

No fonte do Node 22.22 (lido do binário), o `resetSocketTimeout` só é chamado
no `parserOnIncoming`, quando a cabeça de um pedido novo termina. Correção: o
`onData` não reseta mais. O `parser.idle()`, criado só para a regra antiga,
saiu. O `test-http-keep-alive-empty-line` (Node #58140) continua passando.

Fixture `native_http_keepalive_timeout_dumped_body` (+`_o2`): com o reset por
dado, a fixture trava.


## 147) `native:child_process` (2026-10-03)

**Implementado (macOS, sem `fork`/IPC).** O módulo não existia. É o maior
bloqueio por módulo nos testes portados: 38 arquivos o importam (http, net,
https, tls, http2), e 7 deles são de http.

A feature `features/child_process` segue o `lib/child_process.js` e o
`internal/child_process.js`, lidos do binário do Node. Cobre:

- `spawn`/`exec`/`execFile`;
- `spawnSync`/`execSync`/`execFileSync`;
- `ChildProcess`, com `'spawn'`/`'error'` no próximo tick, `'exit'` e o
  `'close'` contado por `_closesNeeded`.

Como funciona por baixo:

- **Pipes:** cada pipe do filho é um par AF_UNIX, como no libuv. O lado do pai
  é um `net.Socket` (`__ntsc_net_adopt_pipe`). O filho recebe só os
  descritores do seu stdio (`POSIX_SPAWN_CLOEXEC_DEFAULT`) e os sinais no
  padrão.
- **Fim do processo:** chega ao laço pelo kqueue (`EVFILT_PROC`, `NOTE_EXIT`),
  pelo `__ntsc_loop_watch_child` do `native:process`. Um filho que o kernel não
  vigia é consultado por `waitpid(WNOHANG)` a cada 10 ms.
- **`spawnSync`:** drena stdout/stderr e escreve o `input` num laço de
  `poll(2)` próprio, com buffer por `realloc` e `timeout` por relógio
  monotônico (ETIMEDOUT mais `killSignal`).

Dois defeitos achados ao testar numa cópia isolada (`snapshot-run --dir`):

- o `flushStdio` lia `stream.readableFlowing`, um getter de classe de outro
  runtime que aqui vira campo (`undefined`), e o stdout sem consumidor nunca
  chegava ao EOF. Passou a usar o `__ntsc_stream_is_readable`;
- o callback do filho descartava o booleano de "colhido", e o laço nunca
  terminava.

Lacunas:

- `fork`, `'ipc'`, `send`/`disconnect`, `detached`, `uid`/`gid`, `signal`
  (AbortSignal) e `serialization`;
- Linux e Android: o `cp-os.ts` lança.

Fixture `native_child_process_spawn_exec` (+`_o2`).

## 148) `native:os` (2026-10-03)

**Implementado (subconjunto, macOS).** O `common/dns.ts` usa
`os.endianness()`. O que entrou:

- `EOL`, `devNull` e `endianness()`, que é `"LE"` em todo alvo suportado;
- `platform()`, `type()`, `arch()` e `release()`, do `uname`;
- `hostname()`, do `gethostname`;
- `tmpdir()`, como no Node: `TMPDIR`, `TMP` ou `TEMP`, senão `/tmp`, sem a
  barra final;
- `homedir()`, do `HOME`.

Fixture `native_os_basics` (+`_o2`). A fixture imprime só se `os.arch()`
concorda com o `process.arch`: um binário x86_64 sob Rosetta é `x64`, e o Node
do oráculo é `arm64`.

## 149) `net` `onread` e `process.reallyExit` (2026-10-03)

**Implementado.** `net.connect({ onread: { buffer, callback } })` não existia.
Segue o `onStreamRead` com `kBuffer` do Node:

- cada leitura cabe em `buffer.length`, vai para o buffer do usuário e para o
  `callback(nread, buffer)`, e nunca para `'data'`;
- com `buffer` como gerador, o próximo buffer vem dele depois de cada chamada
  (e o primeiro, na criação);
- `false` para a leitura do descritor;
- como no `net.Socket` do Node, `pause()`, `resume()` e `read()` também param e
  religam a leitura direto, porque o `resume` do stream não faz nada num socket
  que já está fluindo.

Ao implementar, o `data.charCodeAt` sobre o retorno do `__ntsc_tcp_read` (import
cru, sem tipo) virava chamada dinâmica: "attempted to call non-function" (nota
`runtime-raw-import-untyped`). O valor agora é declarado `string`.

`process.reallyExit(code)` é a saída crua do Node: termina na hora, sem `'exit'`.
O `test-http-full-response` a usa.

Fixture `native_net_onread_buffer` (+`_o2`).

## 150) `native:process` não inicializava em executável Android arm64 (2026-10-03, CORRIGIDO em 2026-12-23)

Era a marcação de ponteiros da bionic (§71): os módulos de runtime iniciam antes do primeiro import da entrada, então desligá-la num módulo do programa
chegava tarde. `scripts/android/native-android-device.ts` agora liga um construtor de C que a desliga antes de qualquer módulo; o app faz o mesmo no manifesto.

## 151) `xs.push(a, b)` sozinho não tecia o runtime de array (2026-10-03, corrigido)

O §144 reescreveu `push` com vários argumentos para `__ntsc_array_push_all`, mas
`sourceUsesArrayRuntime` só contava `push(...xs)`: um programa cuja única
operação de array fosse `xs.push(1, 2)` falhava com `Unresolved identifier:
__ntsc_array_push_all`. Programas que também usavam `.join` e afins escondiam o
defeito (a fixture `native_array_push_many` usava `join`). Agora `push` com mais
de um argumento também liga o runtime. Fixture `native_array_push_many_only`
(+`_o2`), que falhava em todos os modos sem a correção.

## 152) Checker WGSL aceita constantes que o Tint rejeita (2026-10-03, ABERTO, menor)

Constantes formadas por construtores de vetor não são dobradas pelo checker:
`a / vec4u(3u, 0u, 5u, 7u)` (divisão por zero) e `x << vec2u(33u, 2u).x`
(deslocamento ≥ 32) compilam aqui e são erros de criação de módulo no Tint
(Chrome). Em valores de tempo de execução o comportamento definido pelo WGSL é
implementado (divisor 1, máscara de 5 bits). O corpus de expressões
(`src/wgsl/expr-corpus.ts`) usa uniformes nesses casos porque o oráculo é o
Chrome.

## 153) Backend Vulkan do `native:webgpu`: o que ainda não existe (2026-10-03)

`packages/native-webgpu/src/vulkan` (Android arm64, ver `WEBGPU_BACKEND.md`) não
tem: profundidade/estêncil, multisampling, texturas depth/storage/multisampled,
samplers de comparação, buffers de storage e compute, cube array, `layout`
dinâmico além de `hasDynamicOffset`, pré-rotação do swapchain (o swapchain pede transformação identidade e o compositor
gira o quadro com o display girado, ver §184) e destruição de
objetos Vulkan por GC (buffers e texturas liberam em `destroy()`; pipelines,
bind groups, samplers e views vivem até o fim do processo). A exigência de
`VK_KHR_swapchain` é só para `createSurface`; a renderização fora da tela
funciona sem ela.

Requisitos do renderer WebGPU no app Android: (1) `libvulkan` no link (o CMake do exemplo liga sempre); (2)
`android:allowNativeHeapPointerTagging="false"` no manifesto (o exemplo fixa), porque o ponteiro do `ANativeWindow` vai para o
Vulkan dentro de uma struct escrita com `native:mem`, e um endereço com tag de heap (§71) perde o byte alto e faz o scudo
abortar na liberação (`Pointer tag ... was truncated`); (3) memória de staging só por `mmap` (nunca `malloc`) e arquivos
por descritor (nunca `FILE*`), pela mesma razão. `queue.submit` não espera a GPU (uma submissão em voo; quem vai tocar em
memória que a GPU pode ler chama `completePending()`): código novo que leia direto `buffer.contents` depois de um submit tem
que chamar `queue.completePending()` antes. O que foi exercitado no emulador (Android 16, gfxstream sobre MoltenVK, GPU
Apple M1): a pilha inteira compilada como biblioteca compartilhada e carregada com `dlopen` (todos os inicializadores de
módulo rodam em `.init_array`), o app Gradle real (`ui-router` e uma tela de login: JNI `ANativeWindow_fromSurface`, toque,
rolagem, clip) e os 18 testes de Vulkan/Android. Não exercitado: aparelho físico e ARMv7.

## 156) `fork` e o canal IPC; o `argv` de um programa nativo chamado como script (2026-10-03; era §150, número repetido)

**Implementado (macOS).** `fork(modulePath, args?, options?)` e o stdio
`'ipc'` seguem o `setupChannel` com a serialização `'json'` do Node:

- **Canal:** um par AF_UNIX cuja ponta do filho é o `NODE_CHANNEL_FD`, com uma
  mensagem JSON por linha.
- **Mensagens:** as `NODE_*` vão para `'internalMessage'`. A `'message'` sai no
  próximo tick e fica na fila até haver listener.
- **API:** `send(msg, cb?)`, `disconnect()` (que zera `connected` na hora e
  emite `'disconnect'` no tick seguinte), `channel.ref`/`unref` e
  `ERR_IPC_CHANNEL_CLOSED`/`ERR_IPC_DISCONNECTED`.
- **Fim:** o `'close'` espera o fechamento do canal.
- **Lado do filho:** recebe `process.send`/`disconnect`/`connected`/`channel`,
  e o `NODE_CHANNEL_FD` sai do ambiente. O canal fica sem ref enquanto não há
  listeners de `'message'`/`'disconnect'`, como no `_forkChild`.

Quatro defeitos achados no caminho:

1. **Fork bomb.** `fork(process.argv[1], ['child'])` vira
   `spawn(execPath, [argv[1], 'child'])`, e o programa nativo, que é o próprio
   script, via o próprio caminho como `argv[2]`: o filho caía no ramo do pai e
   fazia fork de novo. Regra nova no `__ntsc_process_build_argv`: quando o
   primeiro argumento é o próprio caminho do executável, ele é o script, e não
   um argumento. Isso também conserta `spawn(process.execPath,
   [process.argv[1], ...])`.
2. **Ordem de inicialização.** O topo do runtime do `child_process` roda antes
   do objeto `process`. A ligação do filho saiu do topo e foi para o gancho
   fraco `__ntsc_process_hook_ready`, chamado logo depois de criar o `process`.
3. **Estado não inicializado.** Nesse gancho, outros runtimes (stream, events)
   ainda não estão prontos: criar o socket ali dava SIGSEGV
   (`ntsc_value_strict_eq_runtime` com valor cru 0). O socket do canal agora
   abre no primeiro uso: um `send`, um listener ou o `ref`.
4. **Visões em vez de objetos.** O `__ntsc_json_parse_api` devolve visões
   tipadas do `native:json`, não objetos comuns. O IPC usa um leitor próprio
   que cria objetos e arrays comuns sobre o léxico do `native:json` (strings
   com escapes, números exatos). A feature `json` passou a ser tecida também
   por import de outro runtime (`collectRuntimeCapabilitiesFromRuntimeImports`).

Lacunas:

- envio de handles (`NODE_HANDLE`) e a serialização `'advanced'`;
- `execArgv`;
- um programa sem `import "native:child_process"` não recebe `process.send`.

Fixture `native_child_process_fork_ipc` (+`_o2`).

## 157) Pacotes de feature `bundled`: `native:date` importável sem dependência (2026-10-03; era §151, número repetido)

**Implementado.** O `native:date` é um pacote de feature externo
(`packages/native-date`) e só entrava se o `package.json` do projeto o
declarasse. Os testes portados não declaram, e dois testes de http caíam com
"módulo native:date não instalado/registrado".

Decisão do usuário: todo `native:*` deve ser importável. O carregador de
features externas (`pipeline/external-features.ts`) passou a incluir, além das
dependências declaradas, os pacotes do workspace do compilador marcados com
`"nativeCompiler": { "bundled": true }`. É um ponto de extensão, sem nome de
pacote no compilador. O `native-date` ganhou essa marca. O
`test-http-server-consumed-timeout` passa.

**Desde 2026-12-23** o `native:date` é feature do compilador (`packages/ts-native-compiler/src/features/date/`), e a marca `bundled` deixou de existir.

**Aberto: leitura dinâmica de um `Date` do `native:date`.**

- Visto em: `test-http-hostname-typechecking`.
- Reprodução: `invalidArgTypeHelper(new Date(0))` do `common` lê
  `.constructor` por cast estrutural, o que vira `__ntsc_constructor_of`, que
  lê `record["constructor"]`/`record["__class"]` pelo nome.
- Efeito: SIGSEGV, com acesso ao endereço 0x21, um inteiro com tag usado como
  ponteiro.
- Ainda não corrigido: o `Date` é reescrito para intrínsecos pelo passe do
  `native:date`, e falta ver como esse objeto responde a uma leitura por nome.

## 158) `native:tls` (2026-10-03)

**Implementado.** O núcleo TLS 1.3 sem I/O do native-http (registros, X25519,
P-256, RSA-PSS, X.509, cadeia) foi copiado para
`packages/ts-native-compiler/src/features/tls/runtime/core` (decisão do usuário: o núcleo
mora no compilador). Por cima dele há duas máquinas de estado orientadas a
eventos (`tls13/client-handshake.ts`, `tls13/server-engine.ts`) e o runtime do
`native:tls`:

- O `TLSSocket` é um `net.Socket` cujos bytes passam por um `net.Socket` de
  transporte.
- O `Server` estende o `net.Server` e embrulha cada conexão.
- A confiança é julgada como no `_tls_wrap` do Node. A cadeia é conferida
  contra `ca` com os códigos do OpenSSL (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`
  quando a cadeia para na folha, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`,
  `DEPTH_ZERO_SELF_SIGNED_CERT`, `SELF_SIGNED_CERT_IN_CHAIN`,
  `CERT_HAS_EXPIRED`, `CERT_NOT_YET_VALID`), com as datas conferidas depois de
  montar a cadeia. Em seguida vem o `checkServerIdentity`, que é o algoritmo
  do `lib/tls.js` sobre o objeto do certificado: SAN, curinga, `xn--` e CN só
  sem SAN. `rejectUnauthorized` decide.

Três regras do Node que a fixture flagrou:

- O cliente não manda o próprio Finished antes do julgamento. Numa cadeia
  recusada, o servidor nunca vê `secureConnection`.
- No servidor, até o socket ser entregue ao `secureConnection`
  (`_controlReleased`), um erro ou um `close` sem erro (`'socket hang up'`,
  `ECONNRESET`) vira um único `tlsClientError` do servidor. O listener de
  `'error'` do `tlsConnectionListener` fica para sempre, então o erro de um
  socket de servidor nunca fica sem dono, como no Node.
- ALPN é opcional. Servidor sem `ALPNProtocols` não negocia, e cliente que
  ofereceu e não recebeu fica com `alpnProtocol === false`.

O núcleo ganhou essas opções sem mudar o padrão que o native-http usa:
`negotiatedAlpn(..., required = true)`, e lista vazia no `parseClientHello`
significa "não negociar".

Fixtures: `fixtures/checks/native-tls/tls_echo.ts` (`native_tls_echo`) e
`tls_constants.ts` (`native_tls_constants`: `DEFAULT_MIN_VERSION`
`'TLSv1.2'`/`DEFAULT_MAX_VERSION` `'TLSv1.3'` como no Node, os limites de
renegociação e `convertALPNProtocols`), iguais ao Node nos 4 modos.

**Limites** (fora do contrato por ora):

- só TLS 1.3, com `TLS_AES_128_GCM_SHA256` e X25519;
- chave do servidor só RSA (PEM PKCS#1 ou PKCS#8);
- sem retomada de sessão: `NewSessionTicket` é descartado e
  `isSessionReused()` é sempre `false`;
- sem certificado de cliente (`requestCert`);
- sem `secureContext`/`SNICallback`/`pfx`/`passphrase`;
- o `getPeerCertificate()` traz `subject`, `issuer`, `subjectaltname`,
  `valid_from`, `valid_to`, `ca` e `raw`, sem `fingerprint`, `serialNumber`
  nem `pubkey`;
- a escolha de ALPN do servidor segue a ordem do cliente (o OpenSSL do Node
  segue a do servidor);
- o servidor não manda o alerta `no_application_protocol` quando não há
  protocolo em comum: só fecha;
- só provado no macOS (arm64 e x86_64).

## 159) Singletons nativos e `native:date` dentro de um módulo de runtime (2026-10-03)

**Corrigido.** Visto ao tecer o núcleo TLS, que usa
`import { crypto as cpu } from "native:crypto"` e `new Date(ms)`:

- O passe `resolveNativeSingletonPass` (`native:crypto`, `native:u32`,
  `native:assert`) e o passe do `native:date` resolviam os usos pelo checker
  do programa do usuário. A AST de um módulo de runtime pertence a outro
  programa, então os usos nunca eram achados. Agora os dois usam
  `checkerByFile`, o checker dono de cada AST de runtime.
- O prelúdio de alias dos runtimes gerava `const cpu = crypto;`, e `crypto`
  não existe em runtime (é reescrito em intrínsecos): "Unresolved identifier:
  crypto". O `FeatureModule` ganhou `importsLoweredBySymbol`, os nomes que a
  feature reescreve pelo símbolo do import. O prelúdio não cria alias para
  eles.
- Uma feature sem chave no manifesto (o `native:date`, externo) não tinha como
  saber que um runtime a importava, e o `__ntsc_date_ctor_1` ficava sem
  runtime. O hook `collectRuntimeCapabilitiesFromRuntimeImports` passou a
  receber os `bindings` da própria feature, e o `native:date` liga
  `hasNativeDate` quando um runtime importa `Date`.

Lição medida no mesmo trabalho: no ntsc, `String.fromCharCode(0x86)` e
`"\x86"` são 2 bytes em UTF-8. O byte cru, para montar DER à mão, é
`stringFromByte` do `native:string` (`.byteLength === 1`).

## 160) `native:https` (2026-10-03)

**Implementado.** Segue o `lib/https.js` do Node 22 sobre o `native:http` e o
`native:tls` (KNOWN_ISSUES §158):

- O `Agent` é um `http.Agent` com porta 443 e `'https:'`. O `createConnection`
  segue a assinatura `(port, host, options)` do Node e abre com
  `tls.connect`; o `getName` é o do http mais todas as opções TLS, como no
  Node.
- O `Server` é um `http.Server`. Cada conexão TCP é embrulhada em TLS pelo
  mesmo `__ntsc_tls_ServerContext` do `tls.Server`, e o HTTP é servido no
  `secureConnection`. O ALPN padrão é `['http/1.1']`, a não ser que o chamador
  passe `ALPNProtocols`. Um `tlsClientError` vira `clientError` (ou destrói a
  conexão).
- `request`/`get` são o `ClientRequest` do http com o `globalAgent` do https
  como agente padrão (`_defaultAgent`).

Duas divergências do próprio `native:http` saíram junto:

- O `http.Agent` fixava `defaultPort = 80` e `protocol = 'http:'`. O Node 22
  usa `options.defaultPort || 80` e `options.protocol || 'http:'`.
- Com `agent: false`, o `ClientRequest` criava sempre um `http.Agent`. O Node
  cria `new defaultAgent.constructor()`, um `https.Agent` no `https.request`.
  Isso virou o método virtual `__ntsc_new_agent()`.

O `http.Server` ganhou o gancho `__ntsc_on_connection(socket)`, que o
`https.Server` sobrescreve.

Fixture: `fixtures/checks/native-https/https_basic.ts` (`native_https_basic`),
igual ao Node nos 4 modos.

**Limites:** os do §158, mais:

- sem cache de sessão: o `_sessionCache` existe mas não é usado;
- sem proxy (`proxyEnv`, túnel `CONNECT`);
- o `https.Server` é um `http.Server`, não um `tls.Server`, então
  `server instanceof tls.Server` é `false` e não há `addContext`/
  `setSecureContext`.

## 161) `fork`: `'exit'` passava na frente do `'disconnect'` sob carga (2026-10-03)

**Corrigido.** Visto no `check:compiler:quick`: o `child_process_fork_ipc`
saía errado de vez em quando. Com 8 execuções em paralelo, 11 de 40 davam
`... | exit | disconnect | close`, e o callback do `send` tardio se perdia. O
Node, sob a mesma carga, deu 40 de 40 certas.

Causa: o filho nativo fecha o canal e sai em microssegundos (um filho do Node
leva milissegundos desmontando o V8). O pai, descalendarizado, recebia na
mesma espera do kqueue a última mensagem, o EOF do canal e o `EVFILT_PROC`.
Ele lia a mensagem (leitura parcial), tratava a saída e só via o EOF na volta
seguinte. O libuv faz o mesmo no macOS: o `EV_EOF` vira `UV__POLLRDHUP`, não
`POLLHUP`, então não há atalho de EOF no mesmo callback. Esse atalho foi
testado e revertido, porque adiantava o `'end'` do socket do servidor http na
frente das respostas (`http_server_wire`, 3 em 12 errados).

Correção (`process/runtime/index.ts`, `__ntsc_loop_exits_pending`): a saída
de um filho informada pelo kernel roda depois do I/O da espera seguinte, que
tem timeout 0. O que o filho escreveu e fechou antes de sair já está nos
buffers do kernel. Junto com isso, o EOF do canal IPC conta o fechamento para
o `'close'` na hora, como o `onread` do Node (`maybeClose` antes do
`'disconnect'` do próximo tick).

Medido depois: 48 de 48 iguais ao Node sob a mesma carga, e o
`http_server_wire` 12 de 12.

## 162) Alias de import com o nome da declaração de topo de outro módulo (2026-10-03)

**Corrigido.** Relatado pela sessão ui-webgpu (U1). A bridge macOS gerada
aliasa `fillPackedDrawCommandsAndMacosHitTestIndexForViewport` e outras para
os nomes web, e o ui-router estourava a pilha no primeiro
quadro.

Reprodução mínima: `import { g as f } from "./a.ts"`, com `a.ts` tendo a
própria `f` (chamada por `g`). O Node dá 4. O ntsc dava SIGSEGV: o prelúdio de
alias vira `const f = g;` no escopo de topo plano, o `f` de `a.ts` passava a
ler o alias, e `g` chamava `g`. Antes do §155, o alias era ignorado e saía 2,
também errado.

Correção (`pipeline/diagnostics.ts`): o detector de colisões passou a contar
os bindings de import de módulo do usuário que viram `const` no prelúdio
(alias com outro nome, import default, namespace). O import nomeado sem alias
não liga nada. A declaração homônima noutro módulo é renomeada por módulo pelo
checker, como no §155. Alias contra alias, com o mesmo nome para alvos
diferentes, era recusado com aviso (erro só com `NTSC_STRICT_TOPLEVEL_SYMBOLS=1`)
e continuava miscompile; desde o §198 os dois são renomeados por módulo. O aviso agora diz em
que arquivo o nome é declarado e em qual é binding de import.

Fixture: `fixtures/checks/module-scope/import_alias_same_name.ts`
(`module_scope_import_alias_same_name`), com o caso relatado, a troca
`g as f, f as g` e um alias sobre `const`; igual ao Node nos 4 modos.

## 163) TLS: `EPIPE` no cliente quando o servidor fecha uma conexão ociosa (2026-10-03)

**Corrigido.** Visto no `test-https-client-get-url`: três `https.get`
aninhados e um `server.close()`, que fecha as conexões keep-alive ociosas. No
Node não sai erro; no ntsc os três requests davam "This socket has been ended
by the other party" (`EPIPE`).

Causa: o transporte TCP do `TLSSocket` era um `net.Socket` com
`allowHalfOpen` desligado. No FIN do servidor ele chamava o próprio `end()` e
ligava o `writeAfterFIN`. Em seguida o `_final` do TLS mandava o close_notify
por esse transporte e caía no `EPIPE`. No Node, o close_notify sai do TLSWrap
(C++, `SSL_shutdown`), nunca por um `write` do JS.

Correção: o transporte fica meio-aberto (`allowHalfOpen = true`) e o fim é
decidido pelo `TLSSocket`, com o `allowHalfOpen` dele. Fixture:
`fixtures/checks/native-https/https_server_close_idle.ts`.

Junto com isso, `tls.connect` passou a seguir o `getAllowUnauthorized` do
Node: `NODE_TLS_REJECT_UNAUTHORIZED=0` torna `false` o padrão de
`rejectUnauthorized`, e as opções dadas continuam valendo. O aviso que o Node
emite uma vez ainda não sai, porque não há `process.emitWarning`.

## 164) TLS: escritor rápido e o resíduo do handshake (2026-10-03)

**Corrigido.** Visto no `test-tls-fast-writing`, com cliente e servidor no
mesmo processo: "got drain" e depois `write EPIPE`, sem o servidor ter
recebido nenhum chunk. Foram duas causas.

1. O `ServerHandshake.feed`/`ClientHandshake.feed` recusava a leitura inteira
   quando o buffer passava de cerca de 33 KB (`TLS13_SERVER_RECORD_LIMIT`). O
   Finished do cliente chegava na mesma leitura TCP que dezenas de KB de dados
   de aplicação, e o handshake falhava sem aviso: o erro ia para o
   `tlsClientError`, porque o controle ainda não tinha sido liberado. Agora o
   limite vale só para o que fica pendente depois de consumir os registros. O
   que vem depois do Finished é resíduo, de qualquer tamanho.
2. O callback de escrita do TLS voltava no mesmo giro quando o transporte
   escrevia tudo na hora. Um escritor em laço de `'drain'` dava a volta sem
   passar pelo poll e deixava o leitor do mesmo processo sem vez. O
   `TLSWrap::EncOut` do Node simula fim assíncrono (`SetImmediate` →
   `OnStreamAfterWrite`), e o nosso agora faz o mesmo: o callback sai na fase
   check, depois do poll.

Fixture: `fixtures/checks/native-tls/tls_burst_after_handshake.ts`, com 300 KB
escritos desde o `secureConnect`.

## 165) `TLSSocket` com a forma do Node: construtor, `connect`, `'secure'`, SNI e tickets (2026-10-03)

**Implementado**, a partir do `internal/tls/wrap` do Node 22. Achados da
régua-20, em que o tls deu 8 de 219:

- **Construtor.** Era `(transport, isServer, options)`; agora é
  `new tls.TLSSocket(socket?, options?)`. O `net.Socket` embrulhado tem o
  `allowHalfOpen` e o `'connect'` repassados ao TLS (`_init`). Sem socket, o
  `connect()` do próprio `TLSSocket` abre o TCP. `isServer: true` feito à mão
  usa o `secureContext` (ou a própria `key`/`cert`). Um Duplex que não é
  `net.Socket` ainda não é embrulhado (o `JSStreamSocket` do Node).
- **`tls.connect`** segue o `normalizeConnectArgs` (porta, host, caminho,
  opções no 2º ou no 3º argumento). O `kConnectOptions` passa a ser o único
  caminho que julga o par e emite `'secureConnect'`; um `TLSSocket` cru emite
  só `'secure'`, como no Node.
- **Julgamento** na ordem do OpenSSL e do `onConnectSecure`. A cadeia é
  julgada dentro do handshake: com `rejectUnauthorized`, a recusa aborta antes
  do Finished do cliente. O nome do host é checado depois do `'secure'`. Um
  `checkServerIdentity` dado vale por qualquer retorno *truthy*. Os `ca` vêm
  do `secureContext` quando há um.
- **SNI** só de `servername` (`setServername`), como no Node. Antes ele saía
  do `host`.
- **`servername`/`alpnProtocol`** começam `null` e ficam `false` quando não
  há valor. Entram `_secureEstablished`, `secureConnecting`,
  `getEphemeralKeyInfo` (X25519: `ECDH`, 253), `getSession`, `getTLSTicket`
  e `disableRenegotiation`.
- **Tickets.** O servidor manda dois `NewSessionTicket` depois do Finished do
  cliente, como o OpenSSL. O cliente emite `'session'` com os bytes do
  ticket, depois do `'secureConnect'` (`kPendingSession`). Retomada não é
  oferecida: um `session` passado é ignorado e `isSessionReused()` continua
  `false`.
- **d.ts:** as opções do `@types/node` (`SecureContextOptions`,
  `CommonConnectionOptions`, `ConnectionOptions`, `TLSSocketOptions`) são
  aceitas. As que mudam o protocolo (`minVersion`/`maxVersion`, `ciphers`,
  `pfx`...) ainda não têm efeito (§158).

## 167) Android API 36: `JNIEnv*` perde o byte de tag do heap (2026-10-03)

Com o tagging de ponteiros de heap ligado (padrão para targetSdk ≥ 30) o app aborta em `nativeOnSurfaceCreated`: o CheckJNI
diz "thread X using JNIEnv* from thread X in call to GetObjectField" dentro de `ANativeWindow_fromSurface`, porque o
`JNIEnv*` (`0xb4…`) chega ao FFI sem o byte alto (§71). O manifesto do exemplo agora fixa
`android:allowNativeHeapPointerTagging="false"`. Qualquer app que use o host gerado precisa do mesmo atributo.

## 168) Vulkan por software (SwiftShader) difere da GPU real em derivadas e amostragem (2026-10-03)

O emulador Android sobe, por padrão, com o Vulkan por software do SwiftShader. Lá `dpdx/dpdy/fwidth` simples eram derivadas
GROSSAS (um valor por quad 2x2), o que mudava a largura do anti-aliasing de toda borda de caixa; o writer SPIR-V agora emite
as variantes FINE para os nomes simples (é o que o Metal calcula e o que o modelo de shaders assume). A amostragem linear do
SwiftShader ainda difere até ~4 níveis do modelo nos testes de texto real. Os testes de Vulkan (`webgpu-vulkan`, `expr-corpus`,
`ui-render-vulkan`, `ui-render-text`, `android-backend`, `android-library`) passam, 18/18, na GPU real do Mac:
`ANDROID_EMU_VK_ICD=moltenvk emulator -avd Pixel_9 -gpu host` (o adaptador aparece como `Apple M1`).

## 169) Import com alias de nome igual ao de uma função de outro módulo (2026-10-03, CORRIGIDO pelo compilador, §162)

Relatado por este trabalho (U1): `import { g as f } from "./a.ts"` com `a.ts` tendo a própria `f` virava recursão infinita na
árvore de trabalho, e a bridge macOS gerada (`isDarwinBridge`) fazia isso no primeiro quadro. A thread do compilador corrigiu
(§162: o detector de colisões conta os bindings de import que viram `const` no prelúdio). Conferido aqui: a sonda
`.cache/coord/probes/alias-mesmo-nome/` dá `alias=4` e o `ui-router` roda no host macOS sem nenhum ajuste.

## 173) TLS: armazém de CAs do Node (2026-10-03)

**Implementado.** Decisão do usuário: os certificados raiz podem ser
embutidos. `runtime/root-certificates.ts` traz as 144 raízes que o Node
22.22.2 embute (`tls.rootCertificates`, a lista da Mozilla, dados sob
MPL-2.0 como o Node os distribui). O arquivo é gerado por
`scripts/generate/gen-tls-root-certificates.mjs` e não deve ser editado à mão.

- `getCACertificates(type)` aceita `default`, `bundled`, `extra`
  (`NODE_EXTRA_CA_CERTS`, lido uma vez) e `system`; as mensagens de
  `ERR_INVALID_ARG_TYPE`/`ERR_INVALID_ARG_VALUE` são as do Node.
- `setDefaultCACertificates(certs)` troca o armazém padrão
  (`resetRootCertStore`), sem duplicatas.
- Uma conexão sem `ca` confia no armazém padrão; um `ca` o substitui, como no
  Node.
- O DER e o subject de cada raiz são lidos uma vez. A verificação só parseia
  as raízes cujo subject é o emissor do topo da cadeia.

Fixture: `fixtures/checks/native-tls/tls_ca_store.ts`.

**Armazém do sistema (2026-12-26, §498).** `getCACertificates('system')` e
`NODE_USE_SYSTEM_CA=1` leem as autoridades do sistema:

- no macOS, as do Keychain do usuário e do administrador, escolhidas pelas
  regras de confiança como o Node faz (`ReadMacOSKeychainCertificates`). As
  raízes da Apple ficam de fora, como no Node. Neste Mac as duas listas são
  iguais, com 13 certificados;
- no Linux, os arquivos PEM: `SSL_CERT_FILE` e `SSL_CERT_DIR` primeiro, depois
  o arquivo de cada distribuição (`runtime/system-bundle.ts`). Um binário
  arm64 leu 128 autoridades de `/etc/ssl/certs/ca-certificates.crt` em Linux.
  Se uma das variáveis está posta e o arquivo não se lê, ninguém é confiável:
  as embutidas não entram no lugar. A leitura não passa por `stat`
  (`runtime/read-file.ts`), que o `native:fs` ainda recusa em Linux x86_64;
- no Windows e no Android a lista continua vazia.

Fixture: `fixtures/checks/native-tls/tls_system_authorities.ts`. A
`tls_ca_store` confere a soma do armazém padrão em qualquer ambiente.

Muitos testes de CA do Node comparam com `crypto.X509Certificate`, que
depende de o `native:crypto` ter a API `crypto` do Node; hoje ele só tem os
kernels intrínsecos.

## 174) `native:errors`: o "Received ..." numa cópia só; `Function#name` ausente (2026-10-03)

**Implementado.** Decisão do usuário: "não vamos manter duas copias de nada".
O `determineSpecificType` do Node tinha cinco cópias divergentes (buffer,
path, fs, net, http): o net não truncava string, o fs não descrevia string, e
nenhuma igualava o Node em `function ` ou `an instance of Buffer`. Agora há
uma só, `__ntsc_errors_received`, na feature interna `native:errors` (sem
d.ts; tecida quando o runtime de outra feature a importa), junto com
`__ntsc_errors_inspect_string` (o `inspect` de string do
`ERR_INVALID_ARG_VALUE`). Fixture:
`fixtures/checks/native-errors/errors_received.ts`.

**Aberto (linguagem):** `fn.name` dá `undefined` no ntsc (o Node dá o nome da
declaração, ou o da variável a que uma arrow é atribuída). Por isso, para uma
função com nome, o "Received function foo" do Node sai "Received function ".
Corrigir pede o compilador associar o nome a cada valor-função.

## 175) native-http sem cópia do núcleo TLS (2026-10-03)

**Feito.** Mesma decisão do §174. As 32 cópias de `packages/native-http/src`
(bytes, random, `tls/*`, `tls13/*`) foram apagadas. O native-http, as
fixtures e os scripts importam agora do núcleo em
`packages/ts-native-compiler/src/features/tls/runtime/core`, por caminho relativo. São
105 arquivos reapontados por um script de reapontamento, inclusive os
caminhos literais de scripts. O export público
`native-http/bytes` aponta para o `bytes.ts` do núcleo.
O native-http continua só com o que é dele: HTTP/1.1, HTTP/2, os canais e os
fluxos de cliente e servidor por polling.

## 176) `net.connect` com `options.lookup` (2026-10-03)

**Implementado**, a partir do `lookupAndConnect` do Node. Antes o `lookup` era
ignorado e o socket conectava direto: `test-tls-connect-timeout-option` e
`connect-allow-half-open-option` davam ECONNREFUSED.

- Um host que não é IP chama o `lookup` dado de forma síncrona, dentro do
  `connect()`, como no Node, com `{ family, hints, all }`: `hints` vira
  `ADDRCONFIG` (1024) sem família, e `all` liga junto com o
  autoSelectFamily.
- `'lookup'` sai para cada endereço.
- O primeiro endereço válido é conectado no tick seguinte. A corrida entre
  famílias do `lookupAndConnectMultiple` não é feita aqui.
- O erro do `lookup` destrói o socket; endereço ou família inválidos dão
  `ERR_INVALID_IP_ADDRESS`/`ERR_INVALID_ADDRESS_FAMILY`.

Fixture: `fixtures/checks/native-net/net_connect_lookup.ts`.

## 177) TLS: posse de erro como no Node e cabeçalho de registro inválido (2026-10-03)

**Corrigido.**

- **Cabeçalho inválido** (`test-tls-delayed-attach-error`, que travava até
  SIGKILL). Um cabeçalho de registro com tipo fora de 20–23 (ou versão
  diferente de 3) ficava esperando o comprimento lido do lixo. Agora o
  cabeçalho é rejeitado assim que chega, como o OpenSSL faz.
- **Posse de erro.** Todo `TLSSocket` nasce com o listener interno de
  `'error'` do Node (`_tlsError`), que reemite como `'_tlsError'` até o
  `_releaseControl`. O `tls.connect` libera na hora; o socket de servidor
  libera no `'secure'`, e o `tlsClientError` sai do `'_tlsError'`. Um erro
  antes do fim do handshake vira `destroy(err)` (o `onerror` do Node).
- **Duplex genérico** como transporte (o `JSStreamSocket` do Node: um
  `duplexPair`, um socket emitido em `'connection'`), o que destravou
  `test-tls-destroy-stream`, `destroy-stream-12` e `destroy-whilst-write`.

Fixture: `fixtures/checks/native-tls/tls_server_garbage.ts`.

## 178) Acesso tipado por tipo estrutural: guarda de shape (2026-10-03)

**Corrigido na raiz.** É a família de miscompile silencioso de 2026-08-21
(subtipagem estrutural). O `resolve-typed-layout-pass` transformava `obj.campo`
num `LoadField`/`StoreField` com offset fixo, tirado do tipo **declarado**
(interface ou literal de tipo), sem checar o layout em runtime. Como o
TypeScript é estrutural, um objeto de outro layout entra nesse tipo sem erro:
um `Error` com `code` posto pelo runtime, uma instância de classe com um campo
a mais antes, um literal mais largo. A leitura devolvia o slot vizinho e a
escrita caía no slot errado.

Visto no `common.expectWarning` dos testes do Node: o listener tipado como
`ProcessWarning {name, message, code?}` leu a mensagem como `0`.

Agora o passe põe no acesso o shape do layout (nomes dos campos, presença dos
opcionais). O emitter compara a palavra de shape do objeto com o descritor
desse layout (`cmpHeapShape`) e só usa o offset fixo quando ela bate; senão lê
por nome (`emitFallbackPropertyRead`) ou escreve por nome
(`emitPropertyWrite`). Classes, arrays e os acessos do JSON nativo não passam
pelo guarda: o layout deles é nominal ou conhecido.

Custo medido: o núcleo TLS inteiro ganhou 6 guardas, e um programa com
`process.emitWarning` e um `Map` de listeners ganhou 100. O passe resolve
poucos acessos.

Fixture: `fixtures/checks/language/structural_interface_shape_guard.ts`. Na
árvore sem o guarda, a escrita pela interface se perdia, e noutro arranjo a
mensagem saía `0`. Teste portado provado: `test-tls-ip-servername-deprecation`.

**Onde o guarda não entra (full-52).** Guardar todo acesso estrutural levou o
`_ntsc_get_property` (o fallback) para programas cujo contrato é não ter
lookup dinâmico (`ts_native_strong_typed_field_layout`,
`ts_native_strong_union_key_dispatch`, `native_set_canonical_compile` e o teste
"optional chain tipado não injeta helper dinâmico"). O guarda só fica onde um
objeto de outro layout pode chegar:

- **origem exata** (`hasExactLayoutOrigin`): o objeto é um literal criado com o
  layout, um `const` iniciado por um, uma chamada de função declarada cujos
  `return` são todos um, ou um condicional de dois. Parâmetro, `let`,
  propriedade e cast continuam guardados;
- **tipo reservado do runtime** (`internalRuntimeTypeName`): um tipo
  `__Ntsc*` declarado só em `features/*/runtime/` é nominal, porque só o
  runtime cria esses objetos. O cast `(v as __NtscT).f` continua guardado, e
  `assertInternalLayoutFlows` transforma em erro de compilação um valor de
  outro layout (ou instância de classe) entrando num desses tipos por
  argumento, `return` ou variável anotada;
- **identidade de shape** sem leitura por nome: o intrínseco
  `__ntsc_layout_is_native<T>(v)` diz se `v` é um objeto do heap alocado com o
  layout de `T`. Os predicados `is_set`/`is_map`/`is_iter` usam ele, em vez de
  ler `__ntsc_*_kind` de um valor qualquer por um cast.

O guarda também não lê memória de um valor que não é referência do heap
(inteiro com tag, imediato): `isRefValue` vem antes do `cmpHeapShape`, e o
acesso vai por nome.

Fixture: `fixtures/checks/language/typed_layout_exact_origin.ts` (literal
reordenado, `const`, retorno de função e condicional sem guarda; objeto mais
largo por `const`, parâmetro e retorno, com guarda).

## 179) `process.emitWarning` (2026-10-03)

**Implementado**, a partir do `lib/internal/process/warning.js` do Node 22:

- `emitWarning(warning, type? | options?, code?, ctor?)` cria um `Error` com
  `name` (o tipo; `'Warning'` por padrão), `code` e `detail`, ou aceita um
  `Error`. O `'warning'` sai no próximo tick.
- `noDeprecation`/`throwDeprecation` seguem o Node.
- As mensagens de `ERR_INVALID_ARG_TYPE` vêm do `native:errors`.
- O listener padrão, registrado na criação do `process` como no bootstrap do
  Node, escreve `(node:PID) [CODE] Name: message` no stderr e, na primeira
  vez, a dica `(Use \`<programa> --trace-warnings ...\` ...)`; o programa é o
  `argv0`. `NODE_NO_WARNINGS=1` o desliga.
- O `native:tls` passa a avisar como o Node: `NODE_TLS_REJECT_UNAUTHORIZED=0`
  uma vez, e DEP0123 (`servername` IP).
- O cru `__ntsc_process_emit_warning` serve aos outros runtimes.

Fixture: `fixtures/checks/native-process/process_emit_warning.ts`.

## 180) `native:querystring`, os globais de URI e o UTF-8 numa cópia só (2026-10-03)

**Implementado**, a partir do `lib/querystring.js` do Node 22:

- `parse`/`decode`: separadores de vários caracteres, `maxKeys` (1000 por
  padrão; `<= 0` ou `NaN` sem limite), `decodeURIComponent` próprio (e o
  fallback `unescape(s, true)` quando ele lança), chave repetida vira array.
- `stringify`/`encode`: arrays (vazio é pulado), números finitos (`>= 1e21` com
  o `+` escapado), booleanos, o resto vira `''`; `encodeURIComponent` próprio.
- `escape`, `unescape` (`decodeURIComponent`; se lança, a decodificação
  tolerante do `unescapeBuffer` lida como UTF-8, com U+FFFD), `unescapeBuffer`.
- O objeto do módulo é mutável: atribuir `qs.escape`/`qs.unescape` muda
  `stringify`/`parse`, como no Node.

Uma cópia de cada coisa:

- `runtime/core.ts` é o único parse/stringify. O `url.parse(text, true)` e o
  `url.format` com `query` do `native:url` importam os nomes crus dele, como o
  url do Node usa o querystring. Isso tirou do url um parse e um stringify
  próprios, que divergiam do Node. O core não importa `native:buffer`: um
  programa só com url não tece o Buffer.
- `encodeURIComponent`/`encodeURI`/`decodeURIComponent`/`decodeURI` passam a
  ser globais da linguagem (`native:globals`, rebaixados pelo checker como
  `parseInt`). A decodificação exige uma sequência UTF-8 válida por grupo de
  escapes, ou `URIError: URI malformed`. O url usava cópias próprias, sem
  validar UTF-8.
- A validação de UTF-8 (`__ntsc_string_utf8_sequence`,
  `__ntsc_string_well_formed_utf8`) mora no `native:string`. O
  `Buffer#toString('utf8')` passou a usá-la, no lugar da cópia sobre memória
  do runtime do Buffer.

Diferença: no fallback do `unescape`, um byte não-ASCII fica como está. O `Buffer`
do Node guardaria o byte baixo da unidade UTF-16.

Um global de URI usado como valor (`const f = decodeURIComponent`) não é
rebaixado. Só a chamada é.

Fixtures: `fixtures/checks/native-querystring/querystring_parse_stringify.ts` e
`fixtures/checks/language/uri_component_globals.ts`.

## 181) Listas de chaves ambíguas dividiam o descritor de shape e o layout tipado (2026-10-03)

**Corrigido na raiz.** Era um miscompile silencioso. A chave do descritor de
shape (`createRuntimeShapeDescriptor`) era `properties.join("|")`, e a do
layout tipado (`buildLayoutKey`) era o nome mais `?` de opcional, juntado por
`|`. Listas diferentes davam a mesma chave, e o segundo objeto recebia o
descritor (ou os offsets) do primeiro:

- `{}` e `{ "": v }`: o objeto de chave vazia saía com 0 chaves.
  `querystring.stringify({ "": "x" })` dava `''`.
- `{ "a|b": v }` e `{ a, b }`: `pair.a` e `pair.b` liam `undefined`.
- Um campo chamado `"a?"` e um `a` opcional.

Agora cada nome entra com o seu tamanho (e, no layout, com a marca de
opcional): `contagem#tamanho:nome|...`.

Fixture: `fixtures/checks/language/object_shape_key_list_collision.ts`.
Vermelha antes da correção: `blank 0`, `pair 1 [a|b]=undefined`.

## 184) Android: o swapchain saía com largura e altura trocadas com o display girado (2026-10-03, CORRIGIDO)

Achado ao girar o emulador (API 36) com o app aberto: em paisagem o quadro saía esticado na horizontal e preenchia só o
topo (o swapchain era 1080x2424 para uma janela de 2424x1080). O código trocava largura e altura quando o
`currentTransform` era 90/270 porque supunha que o `currentExtent` viesse na orientação do display; o Android reporta o
tamanho da janela como o app a vê, qualquer que seja o `currentTransform` (medido: ROTATE_270 com `currentExtent` 2424x1080 numa
janela de 2424x1080). Como o backend pede transformação identidade de propósito (o compositor gira), a imagem do swapchain tem
o tamanho da janela e nada se troca; quando a chamada vem de `configure` (o host acabou de dar o tamanho da janela) e a
superfície devolve o par trocado, vale o tamanho dado. Dois efeitos ligados: o `SUBOPTIMAL` que todo present devolve com o display
girado e a transformação identidade deixou de recriar o swapchain a cada quadro (só recria se a transformação escolhida
for a corrente), e cada (re)configuração registra uma linha `webgpu surface configured: viewport ... caps ... swapchain ...`.
Provado no emulador: retrato, paisagem, paisagem invertida, retrato, com o app aberto, toque em paisagem
("Visual taps: 2") e sem crash. Custo: com o display girado o compositor rotaciona cada quadro; não há pré-rotação (que
exigiria girar o conteúdo no shader). Não testado em aparelho físico.

## 182) `queueMicrotask` (2026-10-03)

**Implementado.** O global do Node (`lib/internal/process/task_queues.js`) é
declarado no `ts-native-types` e rebaixado para `__ntsc_queue_microtask`
(`features/async/runtime/microtask.ts`). O callback entra na fila de
microtarefas do runtime async, a mesma das reações de promise. Ele roda
depois do código síncrono, em ordem, antes dos timers, e o que ele enfileira
roda na mesma volta. `queueMicrotask(5)` lança
`TypeError [ERR_INVALID_ARG_TYPE]: The "callback" argument must be of type
function. Received type number (5)`.

Como nos globais de URI, só a chamada é rebaixada: `const f = queueMicrotask`
não é.

Fixture: `fixtures/checks/language/queue_microtask_global.ts`.

## 183) http/net/timers: o que a régua-22 mostrou e já é do runtime (2026-10-03)

**Corrigido** (testes portados que passaram a compilar ou a passar):

- `RequestOptions` do d.ts ganhou `lookup` e `hints`, e `createConnection`
  passou a ser `(options, oncreate: (error, socket?: Duplex) => void) =>
  Duplex | null | undefined`, como no `@types/node`. Antes um `Socket`
  obrigatório barrava fluxos genéricos (`Duplex`). Passam a compilar
  agent-timeout-option, client-timeout-option-with-agent,
  insecure-parser-per-stream, max-header-size-per-stream (http e https) e
  parser-multiple-execute.
- `net.connect(options)` aplica `options.timeout` antes de conectar, como o
  Node (`socket.timeout` de um `Agent({ timeout })`).
- `IncomingMessage`: `socket` e `client` guardam o que o construtor recebeu
  (`undefined` sem socket), e `connection` é acessor de `socket` no runtime e
  no d.ts.
- `OutgoingMessage#addTrailers(null | undefined)` lança o `TypeError` do
  `ObjectKeys`.
- Parser HTTP reentrante: um callback que faz o socket entregar mais dados na
  hora (um `Duplex` que dá `push` dentro de `'information'`) chamava `execute`
  no meio da mudança de estado e dava `HPE_STRICT`. A chamada aninhada agora
  enfileira os bytes, e a externa os processa depois do próprio pedaço.
- Timers: um atraso acima de 2^31-1 ms vira 1 ms com o
  `TimeoutOverflowWarning` do Node, por `process.emitWarning`. O runtime de
  timers declara o hook fraco `__ntsc_timers_hook_warning`, que o
  `native:process` preenche quando é tecido. Antes o atraso estourava e o
  timer disparava num prazo indefinido.

- Pool de parsers (a FreeList de `_http_common.js`): o parser liberado
  (`freeParser` no cliente, close/upgrade no servidor) volta a um pool LIFO
  de até 1000 (`setMaxIdleHTTPParsers` muda o limite). A próxima requisição
  ou conexão reaproveita o objeto (test-http-parser-free). Liberado no meio de
  um `execute`, ele só volta ao pool quando o `execute` retorna.

**Aberto:**

- `Classe.prototype.m = f` não chega às instâncias que já existiam, porque
  cada instância copia os métodos na construção. No JS a busca passa pelo
  protótipo. Sonda: instância criada antes do patch chama o método original,
  e o Node chama o novo. Pega `test-http-agent`, que troca
  `http.Agent.prototype.createConnection` depois de o `globalAgent` existir.
  É o modelo de objeto: os métodos teriam de ser lidos pelo protótipo da
  classe.
- `Error.stack` é `undefined` no ts-native, então
  `test-http-timeout-client-warning` (que procura `process.argv[1]` no stack
  do aviso) segue falhando. É recurso de linguagem: stack de verdade pede
  simbolização dos endereços de retorno.
- Fora de alcance: `test-http-max-header-size` e `test-http-debug` rodam
  `node -p` ou outro `.ts` pelo `execPath` e pedem um avaliador de JS.

Fixture: `fixtures/checks/native-process/timers_timeout_overflow_warning.ts`.

## 192) `native:dns`: `lookup` pelo resolvedor do sistema (2026-10-03; era §184, número repetido)

**Implementado**, a partir do `lib/dns.js` do Node 22:

- `lookup(hostname, [options,] callback)` com a validação do Node: `family`
  0/4/6/`'IPv4'`/`'IPv6'`, `hints` só com as flags do sistema, `all`,
  `verbatim` e `order`.
- IP literal e hostname vazio respondem no próximo tick, o vazio com o aviso
  DEP0118 uma vez.
- O resto vai ao `getaddrinfo` (`__ntsc_tcp_resolve` do `native:process`,
  SOCK_STREAM, como o libuv), na ordem `verbatim` por padrão (`ipv4first` e
  `ipv6first` reordenam).
- A falha é o `DNSException` do Node: `getaddrinfo ENOTFOUND host`, com
  `errno` do libuv (-3008), `code`, `syscall` e `hostname`. NONAME e NODATA
  viram `ENOTFOUND`.
- Também `promises.lookup`, `get`/`setDefaultResultOrder`, `ADDRCONFIG`,
  `V4MAPPED`, `ALL` (os valores do sistema: 1024/2048/256 no macOS e
  32/8/16 no glibc) e as constantes de código de erro.

Os validadores de IP (`isIPv4`/`isIPv6`/`isIP`) saíram do runtime do net para o
`tcp.ts` do `native:process` (`__ntsc_tcp_is_ipv4_text`,
`__ntsc_tcp_is_ipv6_text`, `__ntsc_tcp_is_ip`), uma cópia que o net e o dns
usam. A struct `addrinfo` tem a ordem BSD no Darwin e no bionic e a ordem do
glibc no Linux (`__ntsc_tcp_os_addrinfo_*_offset`).

**Limites:**

- O `getaddrinfo` bloqueia o loop enquanto roda (o Node usa o thread pool).
  O callback vem numa volta seguinte, como no Node.
- No Android arm64, os ponteiros da lista de `addrinfo` têm o byte de tag do
  heap, e `mem.readUsize` os perde (§150 e a nota do pointer tagging).
- Ainda não há `Resolver`, `resolve*`, `reverse`, `lookupService` nem
  `setServers`, que consultam servidores DNS.

Fixture: `fixtures/checks/native-dns/dns_lookup.ts`.

## 193) `AggregateError` (2026-10-03; era §185, número repetido)

**Implementado** como erro nativo (índice 7 de `NATIVE_BUILTIN_ERRORS`). O
lowering de `new AggregateError(errors, message)` avalia `errors` primeiro (a
ordem dos argumentos) e monta o erro nativo com o 2º argumento como mensagem.
Depois chama `__ntsc_aggregate_error_init` (`native:globals`), que grava
`errors` com os valores do iterável (array, ou os caracteres de uma string).

- Outro valor lança o `TypeError` do V8: `number 5 is not iterable (cannot read
  property Symbol(Symbol.iterator))`, com `undefined`, `object null` e
  `function` nos outros casos.
- `instanceof AggregateError`/`Error` seguem o índice.
- `class X extends AggregateError` tem a base `(errors, message)` no prelude.
- Diferença: `errors` é propriedade enumerável aqui (no V8 não é).

Fixture: `fixtures/checks/language/aggregate_error.ts`.

## 194) `net.connect` resolve o host pelo `dns.lookup` e tenta os endereços (2026-10-03; era §186, número repetido)

**Implementado**, como o `lookupAndConnect` do Node 22. Um host que não é IP
passa por `options.lookup`, ou pelo `dns.lookup` do `native:dns` (§192).
Antes, `localhost` virava `127.0.0.1` e um nome qualquer não resolvia.

Com `autoSelectFamily` (padrão `true`, ou a opção/`--network-family-autoselection`)
e sem `family` nem `localAddress`, o lookup pede `all: true`. Os endereços
válidos entram uma vez cada, a família do primeiro na frente e as famílias
alternadas (`lookupAndConnectMultiple`). Com mais de um endereço:

- cada tentativa emite `'connectionAttempt'`, e um erro emite
  `'connectionAttemptFailed'` e passa ao próximo;
- antes do próximo, um timer (`autoSelectFamilyAttemptTimeout`, 250 ms por
  padrão, mínimo 10) emite `'connectionAttemptTimeout'` e conta `ETIMEDOUT`;
- `autoSelectFamilyAttemptedAddresses` lista os `endereço:porta` tentados;
- se todos falham, o erro é um `AggregateError` (§193) dos erros, com o `code`
  do primeiro; sem erro nenhum, `ERR_SOCKET_CONNECTION_TIMEOUT`.

Com um endereço só (ou IP direto), `'connectionAttempt'`/`'connectionAttemptFailed'`
saem do connect simples, como no `internalConnect`/`afterConnect` do Node. O
`ADDRCONFIG` padrão das dicas é o do sistema (`__ntsc_tcp_ai_addrconfig`),
não mais o 1024 do macOS fixo no código.

As tentativas são sequenciais, uma de cada vez, como no Node: a próxima só
começa depois do erro ou do timer da anterior.

Fixture: `fixtures/checks/native-net/net_connect_autoselect_family.ts`. O
servidor só em `127.0.0.1` e o cliente em `localhost`: `::1` é recusado, e
`127.0.0.1` conecta.

## 187) Despacho tipado com chave que não é string conhecida; globais como valor (2026-10-03)

**Corrigido:**

- O despacho tipado de `obj[k]` (união fechada de literais) compara os bytes
  da chave. Quando o emitter não sabe que a chave é string, ele caía em
  `[emit] Typed dispatch requires string key` e a compilação parava. Era o
  caso de uma leitura de campo tipada como a união (`types[q.type!]` no
  `common/dns.ts` dos testes) ou de literal numérico. Agora o acesso vai por
  nome (`typedDispatchKeyIsString`), que converte a chave como o JS. O erro,
  que só sobra para um caso impossível, passou a trazer o local.
- `Number`, `String`, `Boolean`, `parseInt`, `parseFloat`, `isNaN`,
  `isFinite` e os globais de URI lidos como valor (`xs.map(Number)`,
  `.filter(Boolean)`, `const f = parseFloat`) eram `Unresolved identifier`.
  Viram a função de runtime da chamada (`GLOBAL_FUNCTION_VALUES`), e
  `String`/`Boolean` ganharam `__ntsc_string_of`/`__ntsc_boolean_of`.
  `Number.x`, `new Number`, `instanceof Number` e as posições de tipo ficam
  como estavam.
- `Number.MAX_SAFE_INTEGER`, `MIN_SAFE_INTEGER`, `EPSILON`, `MAX_VALUE` e
  `MIN_VALUE` são literais. `POSITIVE_INFINITY`, `NEGATIVE_INFINITY` e `NaN`
  são os globais.

**Corrigido em 2026-12-25 (custo):** uma chave declarada como união de literais (`let key: "x" | "y"`) não era reconhecida como string, e `obj[key]` lia por
nome mesmo com o layout conhecido. O tipo agora vai no despacho (`IRTypedFieldDispatch.textKey`), e a leitura compara a chave e lê pelo offset. A leitura por
nome só fica atrás da guarda de forma do §178, para um objeto de outra forma: `property-updates.test.ts` confere essa ordem em vez de proibir a chamada.

Fixture: `fixtures/checks/language/global_functions_as_values.ts`.

## 188) Planejador de frame contava o corpo do `for...of` por elemento conhecido (2026-10-03)

**Corrigido.** O emitter emite o `for...of` como um laço indexado sobre o
conteúdo atual do iterável, com o corpo uma vez só (`statements-loops.ts`;
deixou de desenrolar pelos elementos de compilação). O `frame-planner.ts`
ficou com a lógica antiga e estimava o corpo uma vez por elemento conhecido.

- Um array que nasce `[]` e cresce por `push` dava estimativa 0 para o corpo
  inteiro. Num corpo grande, a função não compilava (`local slot budget
  exceeded`), como o `writeDNSPacket` do `common/dns.ts` dos testes.
- Um literal grande superestimava, multiplicando o corpo.

Agora a estimativa é o iterável, mais 3 locais (itens, índice, elemento),
mais o corpo uma vez. A mensagem do estouro diz a função.

Fixture: `fixtures/checks/codegen/forof_empty_array_frame_slots.ts`. Sem a
correção, a compilação falha.

## 189) `process.version`, `process.versions` e `process.config` (2026-10-03)

**Decisão (vetável, registrada no STATE).** Os testes do Node carregam
`common/crypto.ts`, que lê `process.versions.openssl` e
`process.config.variables` logo na carga. Sem esses campos, 29 portes de
tls/https/http2 não compilavam.

- `process.version` é `"v22.22.2"` e `versions.node` é `"22.22.2"`: o nível de
  API do Node que o ts-native segue.
- `versions.openssl` é `"3.5.5"`, o nível das mensagens e códigos OpenSSL que o
  TLS nativo reproduz (os do Node de referência, por exemplo
  `error:0A00010A:SSL routines::wrong ssl version`). **Nenhuma OpenSSL é
  ligada**: o TLS é o núcleo TS do compilador.
- `process.config` tem `target_defaults` e as variáveis que os testes leem:
  `host_arch`/`target_arch` (o `process.arch`), `node_shared` false,
  `node_shared_openssl` false, `node_use_openssl` true e `openssl_is_fips` false.

Fixture: `fixtures/checks/native-process/process_versions_config.ts`.

## 190) TLS: `exportKeyingMaterial`, `renegotiate`, `getCertificate`, ticket keys (2026-10-03)

**Implementado:**

- `TLSSocket#exportKeyingMaterial(length, label, context?)` é o TLS-Exporter
  do RFC 8446 §7.5 (`exportKeyingMaterial` do `key-schedule.ts`). O núcleo
  passou a derivar o `exporter_master_secret` (`"exp master"`) junto com os
  segredos de tráfego, no cliente (`ClientHandshake.exporterSecret`) e no
  servidor (`ServerFlight` → `ServerHandshake.exporterSecret`), e o apaga ao
  fechar. Conferido contra a OpenSSL nos dois sentidos: cliente do Node com
  servidor do ts-native e o inverso, mesmos bytes com e sem contexto. As
  validações e o `ERR_TLS_INVALID_STATE` antes do handshake são os do Node.
- `TLSSocket#renegotiate(options, callback)`: o TLS 1.3 não renegocia. O
  retorno é `false`, e o callback recebe o erro da OpenSSL
  (`ERR_SSL_WRONG_SSL_VERSION`, `library`/`reason`).
- `TLSSocket#getCertificate()`: o certificado deste lado (o do servidor) e
  `{}` no cliente sem certificado.
- `Server#getTicketKeys()`/`setTicketKeys(keys)`: 48 bytes aleatórios,
  trocáveis, com o `ERR_INVALID_ARG_TYPE` e o `ERR_INTERNAL_ASSERTION` do
  Node. Os tickets não são retomados (sem resumption, §158).

Fixture: `fixtures/checks/native-tls/tls_socket_apis.ts`.

## 191) TLS: `addContext` (SNI), X.509 v1, cadeia do certificado, fim do socket do servidor (2026-10-03)

**Implementado/corrigido:**

- `Server#addContext(servername, context)`: um cliente cujo SNI casa com o
  padrão recebe o certificado daquele contexto. O casamento é o do RegExp do
  Node (`*` é `[^.]*`, a servername inteira, maiúsculas importam), e o último
  adicionado ganha (o `SNICallback` padrão). Sem casamento, vale o certificado
  do servidor. Sem servername, `ERR_TLS_REQUIRED_SERVER_NAME`. O núcleo ganhou
  `ServerHandshake.selectCertificate`, consultado depois do ClientHello.
- A cadeia do arquivo `cert` (os certificados depois da folha) vai na mensagem
  Certificate (`serverCertificate(der, chain)`). Antes só a folha ia, e o
  cliente não fechava a cadeia até a CA.
- X.509 v1 e v2: o `[0] version` é opcional (o padrão é v1, RFC 5280), os
  unique IDs do v2 são pulados, e extensões só existem em v3. Antes, os
  certificados v1 dos testes do Node (agent2, agent3) davam `X509_DER_TAG`.
- O fim de leitura do `TLSSocket` faz `push(null)` e depois `read(0)`, como o
  `onStreamRead` do Node no EOF. Assim o `'end'` chega mesmo sem ninguém
  lendo, e o socket do servidor com `allowHalfOpen` false encerra quando o
  cliente encerra. Antes o servidor ficava pendurado se o handler não chamasse
  `end()`.

Fixtures: `fixtures/checks/native-tls/tls_sni_contexts.ts`,
`fixtures/checks/native-tls/tls_server_half_close.ts`. Testes portados:
`test-tls-sni-server-client`, `test-tls-multiple-cas-as-string`.

## 195) TLS: `createSecureContext` e `createServer` checam as opções como o Node (2026-10-03)

**Implementado.** O `createSecureContext` era um stub que guardava as opções.
Agora `__ntsc_tls_secure_context` (`tls/runtime/index.ts`) refaz o
`SecureContext` + `configSecureContext` do Node (lidos do fonte do Node
embutido), na mesma ordem e com os mesmos erros:

- `secureProtocol` com `minVersion`/`maxVersion`: `ERR_TLS_PROTOCOL_VERSION_CONFLICT`;
  versão desconhecida: `ERR_TLS_INVALID_PROTOCOL_VERSION`; método desconhecido,
  SSLv2 ou SSLv3: `ERR_TLS_INVALID_PROTOCOL_METHOD`; `secureOptions` inteiro;
- tipos de `ciphers`, `ca`, `cert`, `key` (inclusive `[{ pem, passphrase }]`),
  `passphrase`, `sigalgs`, `ecdhCurve`, `dhparam`, `crl`, `sessionIdContext`,
  `clientCertEngine`, `ticketKeys` (48 bytes) e `sessionTimeout` (int32 ≥ 0);
- `ciphers` sem nenhuma entrada: `ERR_INVALID_ARG_VALUE`; uma lista de suites
  TLS 1.3 sem nenhum nome que o OpenSSL 3.5 conheça: "no cipher match";
- `ecdhCurve`: "auto" ou a gramática de grupos do OpenSSL 3.5 (`:`, `/`, `*`,
  `?`, `DEFAULT`, nomes sem caixa); fora disso, "Failed to set ECDH curve";
- `cert` sem bloco PEM: "PEM routines::no start line";
- a chave contra o certificado do mesmo tipo (`SSL_CTX_use_PrivateKey`): módulo
  RSA diferente é "x509 certificate routines::key values mismatch"
  (`RsaPrivateKeyCt.matchesModulus`, `ParsedX509Certificate.rsaModulusBytes`);
- `privateKeyIdentifier`/`privateKeyEngine` e `clientCertEngine` como o Node;
  não há engines do OpenSSL para carregar, então o erro é o do Node quando o
  engine não existe ("DSO support routines::could not load the shared library").

O `tls.Server` faz as checagens próprias do Node antes do `net.Server`
(`handshakeTimeout`, `SNICallback`, `pskCallback`, `pskIdentityHint`) e passa ao
contexto as opções que o `setSecureContext` do Node passa (as falsas ficam de
fora; `honorCipherOrder` é true sem opção). O material carregado (certificados
e chave) vai para o `ServerContext`, sem carregar a chave duas vezes. Os
construtores de erro dos validadores do Node (`ERR_INVALID_ARG_TYPE`,
`ERR_INVALID_ARG_VALUE`, `ERR_OUT_OF_RANGE` com o separador de milhar acima
de 2^32) ficam no `native:errors`, uma cópia só.

**Limites conhecidos (abertos):**

- (fechado no §199) a gramática da lista de cifras TLS 1.2 do OpenSSL;
- numa lista de chaves, uma que este núcleo não usa para assinar (EC) fica de
  fora; sozinha, continua dando o erro de antes;
- `pfx`, `crl` e `dhparam` são só checados por tipo (não são lidos);
- o método de `secureProtocol` não limita a versão negociada (só TLS 1.3, §158).

Fixture: `fixtures/checks/native-tls/tls_secure_context_checks.ts` (50 casos,
igual ao Node nos 4 modos). Testes portados que passaram: `test-tls-key-mismatch`,
`test-tls-no-sslv23`, `test-tls-session-timeout-errors`.

## 196) TLS: camada de registro e alertas com os erros do OpenSSL (2026-10-03)

**Implementado.** Um par que não fala TLS dava `TLS handshake failed:
TLS13_CLIENT_RECORD`. O `core/tls13/record-header.ts` (uma cópia, usada pelo
cliente e pelo servidor) faz as checagens do registro do OpenSSL na ordem dele,
com os limiares medidos no Node 22 (OpenSSL 3.5.5):

1. tamanho acima de 16711 (o buffer de leitura do OpenSSL menos o cabeçalho):
   "packet length too long";
2. antes de negociar a versão: versão maior diferente de 3 é "wrong version
   number", ou "http request" / "https proxy request" quando o primeiro
   registro começa como um pedido HTTP ou um `CONNECT`; texto claro acima de
   2^14 é "data length too long";
3. depois de negociar o TLS 1.3: versão de registro diferente da do TLS 1.2 e
   texto cifrado acima de 2^14 + 256;
4. tipo de conteúdo desconhecido, e ApplicationData antes do ServerHello:
   "unexpected message" (`ssl3_read_bytes`); outro registro no lugar do
   ServerHello: "unexpected message" (`ossl_statem_client_read_transition`).

Um alerta fatal recebido (em claro antes do ServerHello, cifrado no handshake
ou depois) vira o erro do OpenSSL para ele: razão 1000 + número (por exemplo
`0A000418`, "tlsv1 alert unknown ca"), código `ERR_SSL_<RAZÃO>` e "SSL alert
number N" no fim da mensagem. A tabela das 33 razões foi medida no Node.
`close_notify` e descrições que nenhuma versão do TLS define não levantam erro
(o fechamento do TCP dá o `ECONNRESET`, como no Node); alerta com tamanho
diferente de 2 é "invalid alert". No servidor, um alerta antes do ClientHello é
"unexpected message", como no OpenSSL.

A mensagem é `error:<código>:SSL routines:<função>:<razão>`; a do Node também
leva o id da thread do OpenSSL e a linha do fonte, que aqui não existem. Os
testes casam a razão (`/SSL routines:[^:]*:wrong version number/`).

Fixture: `fixtures/checks/native-tls/tls_record_layer_errors.ts` (cliente com
15 respostas, servidor com HTTP e com alerta; igual ao Node nos 4 modos).
Teste portado que passou: `test-tls-junk-server`.

## 197) `net.Server`/`tls.Server`: `allowHalfOpen` e `pauseOnConnect`; destino no `ECONNRESET` do `tls.connect` (2026-10-03)

**Implementado.** `server.allowHalfOpen` e `server.pauseOnConnect` são campos
públicos, como no Node (eram internos). O `tls.Server` passa as opções ao
`net.Server` (o `net.Server.call(this, options)` do Node); antes chamava
`super()` sem opções. Com `pauseOnConnect`, o socket TLS do servidor começa
pausado mas o transporte TCP continua fluindo, então o handshake termina e os
dados só chegam depois do `resume()`.

O `ECONNRESET` "Client network socket disconnected before secure TLS connection
was established" de um `tls.connect` leva `path`, `host`, `port` e
`localAddress` das opções de conexão (o `onConnectEnd` do Node). O
`ErrnoException` do d.ts do `native:net` ganhou esses campos, e o `tls.connect`
ganhou a sobrecarga `(port, callback)`.

Um `TLSSocket` de cliente feito à mão (`new tls.TLSSocket(socket)`) não manda
mais o ClientHello sozinho: no Node o handshake começa no `_start()`, que só o
`tls.connect` chama (`tlssock.connect(options, tlssock._start)` ou
`tlssock._start()` com `options.socket`). Aqui é `__ntsc_start()`. Antes, um
`Duplex` sem `_write` recebia o ClientHello e dava "The _write() method is not
implemented".

Fixture: `fixtures/checks/native-tls/tls_server_parent_options.ts`. Testes
portados que passaram: `test-tls-server-parent-constructor-options`,
`test-tls-socket-allow-half-open-option`.

## 198) Binding de import de módulo do usuário homônimo entre módulos (2026-10-03, CORRIGIDO)

**Corrigido. Era SIGSEGV ou miscompile silencioso.** O `test-tls-junk-server` e
o `test-tls-key-mismatch` caíam na inicialização. Os dois e o
`common/crypto.ts` fazem `import * as common from "./index.ts"`, que vira
`const common = { ... }` no prelúdio de cada módulo. O escopo de topo é plano,
então a função `hasOpenSSL` do `crypto.ts`, chamada pelo próprio topo do
`crypto.ts` (`export const hasOpenSSL3 = hasOpenSSL(3)`), lia o `common` do
módulo de entrada, ainda não inicializado. Com alvos diferentes (o outro
módulo importando outra coisa como `common`) o resultado era o valor errado,
sem erro.

Causa: o detector de colisões (§162) tratava o mesmo alvo como inofensivo,
regra que só vale para import nativo (que é içado antes de todo corpo de
módulo, §155). O prelúdio de um módulo do usuário roda no começo do corpo do
próprio módulo. E colisão entre bindings de import era recusada com aviso, não
corrigida.

Correção (`pipeline/diagnostics.ts`, `runtime/module-p1.ts`): os bindings de
import de módulo do usuário que colidem (namespace, default, alias), com o
mesmo alvo ou não, são renomeados por módulo como uma declaração
(`common__<módulo>`). As referências do arquivo que resolvem para o próprio
binding (o símbolo do alias, antes de seguir para o alvo) recebem o nome novo,
e o prelúdio é regerado com ele. Binding de import nativo continua com o nome
(as features leem o nome local); dois nativos com exports diferentes continuam
recusados.

Fixture: `fixtures/checks/module-scope/namespace_import_same_name.ts`
(`module_scope_namespace_import_same_name`): SIGSEGV sem a correção, igual ao
Node nos 4 modos com ela.

## 199) TLS: a lista de cifras TLS 1.2 segue as regras do OpenSSL (2026-10-03)

**Implementado.** A parte TLS 1.2 de `ciphers` (o que não começa com `TLS_`,
como o `processCiphers` do Node separa) passa pelas regras do
`ssl_cipher_process_rulestr` do OpenSSL sobre uma tabela medida no Node:

- `runtime/openssl-ciphers.ts`, gerado por `scripts/generate/gen-tls-cipher-table.mjs`
  com o `createSecureContext` do próprio Node: as 155 cifras TLS 1.2 do OpenSSL
  3.5.5 e, para 61 aliases, quais cifras cada um seleciona. A pertinência é
  medida (`C:!ALIAS` vazio quer dizer C ∈ ALIAS); nada é copiado das tabelas do
  OpenSSL. O gerador confere que `ALL:COMPLEMENTOFALL:!<todas>` fica vazio;
- regras: a palavra adiciona sua seleção; `-` tira (pode voltar), `!` mata de
  vez, `+` só reordena; `A+B` é o que os dois selecionam; `@STRENGTH` e
  `@SECLEVEL=0..5` são comandos; `:` ` ` `;` `,` separam; palavra desconhecida é
  ignorada; caractere que nenhuma regra aceita é "invalid command"
  (`0A000118`); `DEFAULT` só vale no começo (vira
  `ALL:!COMPLEMENTOFDEFAULT:!eNULL`); `SUITEB128`/`SUITEB128ONLY`/`SUITEB128C2`/
  `SUITEB192` no começo trocam a lista inteira;
- nada ativo no fim é "no cipher match"; a lista vazia (só suites TLS 1.3) não
  é erro, como no `SetCiphers` do Node.

A lista só é checada, também depois do TLS 1.2 (§498): ela não restringe o que
é negociado.

Fixture: `fixtures/checks/native-tls/tls_cipher_list_rules.ts` (67 listas,
igual ao Node). Teste portado que passou: `test-tls-set-ciphers-error`.

## 200) TLS: `SNICallback` e servidor sem certificado (2026-10-03)

**Implementado.** O `SNICallback` estava fora do contrato, e um socket TLS de
servidor sem certificado falhava na hora ("no certificate or key configured").
Agora seguem o `loadSNI` do Node e a ordem do OpenSSL:

- o `ServerHandshake` com `certificateCallback` pausa depois de um ClientHello
  com servername (`awaitingCertificate`); os bytes do cliente esperam sem ser
  lidos. O runtime chama o `SNICallback(servername, cb)` (o do `tls.Server` ou o
  do socket feito à mão) e `resumeCertificate()` continua o handshake;
- `cb(null, context)` usa o certificado do contexto (`context.context ||
  context`), `cb(null)` mantém o padrão, `cb(err)` destrói o socket (o
  `tlsClientError` do servidor; o cliente vê o fechamento, `ECONNRESET`), uma
  segunda resposta é `ERR_MULTIPLE_CALLBACK`; sem servername o callback não é
  chamado. Um `SNICallback` do usuário substitui o padrão do Node (os contextos
  do `addContext`);
- sem certificado o ClientHello ainda é lido (então bytes que não são TLS dão
  "wrong version number", §196). Um ClientHello válido falha com "no suitable
  signature algorithm" (`tls_choose_sigalg`, `0A000076`), e o servidor manda
  antes o alerta fatal handshake_failure (40), como o OpenSSL. O cliente vê "ssl/tls
  alert handshake failure".

**Aberto:** o `test-tls-socket-snicallback-without-server` manda um ClientHello
TLS 1.2 de um Chrome antigo (sem `supported_versions`). Desde o §498 há TLS 1.2
no servidor; este teste e os outros de tls/https que dependem dele não foram
rodados de novo.

Fixture: `fixtures/checks/native-tls/tls_sni_callback.ts` (6 cenários, igual ao
Node). Teste portado que passou: `test-tls-socket-failed-handshake-emits-error`.

## 201) `EventTarget`, `Event`, `AbortController`, `AbortSignal` e a opção `signal` (2026-10-03)

**Implementado.** Os globais do Node `EventTarget`, `Event`, `CustomEvent`,
`DOMException`, `AbortSignal` e `AbortController` não existiam (`Cannot find
name 'AbortController'`). Agora vêm de `features/events/runtime/event-target.ts`,
que segue o `lib/internal/event_target.js` e o `lib/internal/abort_controller.js`
e é tecido só quando o programa nomeia um deles. O ts-native-types declara os
globais, e o lowering troca o identificador livre pela classe do runtime
(`EVENT_TARGET_GLOBALS`, como os typed arrays):

- listeners na ordem em que foram adicionados, um só por (listener, capture),
  `once`, `passive`, `signal` (remove o listener), objeto com `handleEvent`
  (chamado com ele mesmo como `this`); um listener removido durante o despacho
  é pulado e um adicionado é alcançado, como na lista ligada do Node;
- a peculiaridade do Node: `kIsBeingDispatched` volta a false depois de cada
  listener, então do segundo em diante `eventPhase` é 0 e `currentTarget` é
  null;
- `stopImmediatePropagation`, `preventDefault` só num evento cancelável, e o
  retorno de `dispatchEvent`; um listener que lança vira exceção não capturada
  no próximo tick (`emitUncaughtException`), e uma promise rejeitada de um
  listener também;
- `AbortSignal`: construtor ilegal (`ERR_ILLEGAL_CONSTRUCTOR`), `aborted`,
  `reason`, `onabort` (o handler fica no lugar onde foi definido primeiro),
  `throwIfAborted`, `AbortSignal.abort/timeout/any`; `abort()` aborta uma vez,
  com o motivo padrão `DOMException("This operation was aborted", "AbortError")`
  (code 20);
- `events.getEventListeners` aceita um `EventTarget`, por um gancho fraco que a
  feature events preenche quando o runtime do EventTarget é tecido.

**A opção `signal`**, como no Node:

- `native:stream`: `Readable`/`Writable`/`Duplex` com `signal` fazem
  `destroy(AbortError)` com a razão como `cause` (o `addAbortSignal` do Node);
  o listener sai no `'close'`. O `AbortError` mora no `native:errors`;
- `net.connect` e `new net.Socket`: o mesmo, mais `_aborted` no tick seguinte
  (`addClientAbortSignalOption`). Um sinal já abortado agenda o erro, mas o
  socket não fica `destroyed`, porque o `initSocketHandle` do Node faz
  `_undestroy()` depois do Duplex;
- `server.listen({ signal })` fecha o servidor no abort (num tick, se já
  abortado) e recusa o que não é `AbortSignal` (`ERR_INVALID_ARG_TYPE`);
- `http.request({ signal })` destrói o pedido com `AbortError`, e o socket não
  recebe o sinal (o `optsWithoutSignal` do Node); `tls.connect({ signal })`
  passa pelo `net.Socket`.

O stream fala com o runtime do EventTarget só por ganchos fracos
(`__ntsc_stream_hook_signal_state/_reason/_on_abort`), já que um `AbortSignal`
só existe quando esse runtime está no programa. Cada classe liga o sinal no fim
do próprio construtor (o `Duplex` adia o do `Readable`; o `net.Socket` e o
`TLSSocket` não o repassam ao `super`), para que o `destroy` de um sinal já
abortado nunca veja campos ainda não inicializados.

Getters das classes do runtime: o d.ts declara esses membros como accessors
(`get type(): string`), e não como `readonly type`. Uma propriedade simples no
d.ts vira leitura de campo e não alcança o getter do runtime (dava
`undefined`).

Fixtures: `fixtures/checks/native-events/event_target_abort_controller.ts` (26
linhas, igual ao Node), `fixtures/checks/native-events/abort_signal_options.ts`
(stream, net, listen, http e tls; igual ao Node).

## 202) http: extensões de chunk como o llhttp do Node, com o limite de 16 KiB (2026-10-04)

**Corrigido.** O parser aceitava qualquer coisa depois do tamanho do chunk
(espaço inclusive) e não contava o tamanho das extensões. O
`test-http-chunk-extensions-limit` recebia 200 em vez de `413 Payload Too
Large`. Agora o `parser.ts` segue a gramática estrita do llhttp, medida no Node
22:

- depois dos dígitos do tamanho só `;` abre as extensões; espaço ou tab é
  `HPE_INVALID_CHUNK_SIZE` ("Invalid character in chunk size");
- nome: token, ou nenhum antes de `=`; valor: token ou string entre aspas, com
  `\` de escape (quoted-pair: HTAB, SP, VCHAR, obs-text) e qdtext de HTAB e
  tudo de SP para cima (DEL e obs-text inclusive). O mais é `HPE_STRICT`, com o
  texto do llhttp ("Invalid character in chunk extensions[ name| value|
  quoted value| quote value]", "Invalid quoted-pair in chunk extensions quoted
  value"); um LF sem CR é `HPE_CR_EXPECTED` ("Missing expected CR after chunk
  extension name/value");
- nomes e valores das extensões de um chunk (aspas e barras incluídas, `;` e
  `=` não) somam no máximo 16384 bytes (o `kMaxChunkExtensionsSize` do
  `on_chunk_extension` do Node), também chegando em pedaços. Acima disso é
  `HPE_CHUNK_EXTENSIONS_OVERFLOW` ("Chunk extensions overflow"), e o servidor
  responde `413 Payload Too Large` (o `requestChunkExtensionsTooLargeResponse`).

Fixture: `fixtures/checks/native-http/http_chunk_extensions.ts` (42 extensões e
o 413 em pedaços, igual ao Node). Teste portado que passou:
`test-http-chunk-extensions-limit`.

## 203) `x.toString()` / `x.valueOf()` com `x` de tipo união com primitivo (2026-10-04, CORRIGIDO)

**Corrigido. Era valor errado com aviso em runtime.** Com `x: string | number`,
`string | number | boolean` ou `string | Buffer`, `x.toString()` virava uma
chamada dinâmica de método, que não acha função num primitivo: "[runtime]
attempted to call non-function" e `undefined`. Com o tipo exato `number` ou
`string` funcionava (lowering próprio). Visto no `test-net-dns-lookup`
(`type.toString()` com `family: string | number`) e comum nos portes
(`chunk: string | Buffer`).

Correção (`parser/lower.ts`, `lowerGlobalCall`):

- união só de primitivos (string, number, boolean, bigint, literais): `x.toString()`
  é `"" + x` (o ToString do JS) e `x.valueOf()` é `x`;
- união de primitivo e objeto: `typeof x === "object" || typeof x === "function"
  ? x.toString() : "" + x` (idem `valueOf`), só com receptor repetível
  (identificador, `this`, cadeia de membros), lido mais de uma vez como nos
  accessors compostos.

**Limite (aberto):** com receptor que não pode ser relido (`f().toString()` com
`f(): string | Buffer`), a chamada continua dinâmica e falha com um string. O
lowering não tem temporário em expressão; faltaria um temporário ou um
intrínseco de despacho.

Fixture: `fixtures/checks/language/primitive_union_tostring.ts`
(`language_primitive_union_tostring`): `undefined` com aviso em todas as linhas
sem a correção, igual ao Node com ela.

## 204) `.name` de função, classe e construtor nativo (2026-10-04, ABERTO só para o valor solto)

**Atualização (2026-12-26).** `f.name` e `f.length` valem quando a função é conhecida pelo nome: `function f`, `const f = () => …` ou uma delas importada. São constantes de
compilação (`parser/function-properties.ts`), sem custo ao rodar nem no binário; fixture `language_function_name`. De um valor solto (`callback.name`, `let`, método, `const g = f`)
continua sem compilar, com o que escrever. Pediria uma tabela de nomes por endereço de código que cubra toda forma de função (fecho, versão numérica, cópia das threads, função
do runtime, recarga ao vivo), e responder `""` onde ela falhasse seria mentir. `Classe.name` já funcionava (§214).


`Foo.name`, `f.name`, `(() => {}).name` e `TypeError.name` dão `undefined` (o
Node dá o nome). Afeta `assert.throws(fn, { name: type.name })` com o
construtor passado como valor (`test-net-localerror`) e uns 5 testes de
http/https/tls/net/dns que leem `constructor.name` ou o nome de um erro. Para
resolver, os valores de função precisam levar o nome: constante em tempo de
compilação para declaração conhecida, e um campo ou tabela para o valor
dinâmico. Isso muda o layout do fecho, então é decisão de ABI.

## 205) net: as checagens do `connect`, do `Socket` e do `Server` como no Node (2026-10-04)

**Corrigido.** Pela régua-25 do net:

- `connect()` sem porta nem path (`net.connect()`, `connect({})`) é
  `ERR_MISSING_ARGS` ('The "options" or "port" or "path" argument must be
  specified'), antes da checagem de porta;
- `lookupAndConnect`, na ordem do Node: `options.host` precisa ser string
  (`host || 'localhost'`); `localAddress` que não é IP é
  `ERR_INVALID_IP_ADDRESS` ("Invalid IP address: x"); `localPort` precisa ser
  número; `port` precisa ser número ou string;
- `new Socket({ objectMode | readableObjectMode | writableObjectMode })` é
  `ERR_INVALID_ARG_VALUE` ("… is not supported"), também pelo `net.connect`,
  que agora repassa essas opções ao `Socket`;
- `net.createServer(x)` com `x` que não é função nem objeto é
  `ERR_INVALID_ARG_TYPE`;
- `socket.write(x)` passa pelas checagens do Writable (o Node não sobrescreve o
  `write`): `null` é `ERR_STREAM_NULL_VALUES`; e o `ERR_INVALID_ARG_TYPE` do
  chunk, no Writable e no `push` do Readable, mostra o valor como o Node
  ("Received type number (1)", "an instance of Array"), em vez de só o `typeof`.

Também do Node:

- `listen({ ipv6Only: true })` abre o socket IPv6 com `IPV6_V6ONLY`, e
  `listen({ reusePort: true })` liga `SO_REUSEPORT` (0x200 no macOS, 15 no
  Linux/Android), por flags do `__ntsc_tcp_listen` (`process/runtime/tcp.ts`);
- `connect({ path: {} })`: `path` verdadeiro já é pipe, então
  `ERR_INVALID_ARG_TYPE` ("options.path"), antes da porta;
- `resetAndDestroy()` num socket ainda conectando espera o `'connect'` (no Node
  o handle existe desde o `connect()`), em vez de dar `ERR_SOCKET_CLOSED`;
- reconectar um socket fechado zera `bytesRead`/`bytesWritten` (handle novo);
- o `net.Server` tem o `[captureRejectionSymbol]` do Node
  (`__ntsc_capture_rejection`): com `captureRejections`, a rejeição de um
  listener `'connection'` destrói aquele socket.

Testes portados que passaram: `test-net-connect-no-arg`,
`test-net-write-arguments`, `test-net-connect-options-invalid`,
`test-net-server-options`, `test-net-better-error-messages-path`,
`test-net-connect-reset-before-connected`, `test-net-listen-ipv6only`,
`test-net-reuseport`, `test-net-bytes-stats`, `test-net-server-capture-rejection`,
`test-net-dns-lookup` (§203), `test-net-server-max-connections-close-makes-more-available`
(§206, §207). O `test-net-localerror` depende do §204; o `test-net-large-string`
esperava o `.length` em UTF-16 (§260, corrigido).

## 206) `console.log` com um template: os spans passam pelo ToString (2026-10-04, CORRIGIDO)

**Corrigido. Era valor errado.** `console.log(\`received ${data}\`)`, com um
template como único argumento, ia por um atalho do emitter
(`llvm/emitter/runtime-console.ts`) que escrevia cada expressão com a saída de
valores do próprio console: `"[object Object]"` para um Buffer, `[object
Array]` para um array, `[Error]` para um erro. Com qualquer outro argumento ao
lado, o template virava string normal e saía certo. Template é linguagem: cada
span passa pelo ToString (o `toString`/`valueOf` do objeto, o `join` do array,
"Name: message" do erro). Agora o atalho avalia o template como string e
escreve o resultado. Visto no
`test-net-server-max-connections-close-makes-more-available`.

Fixture: `fixtures/checks/language/console_template_object.ts`
(`language_console_template_object`). Sem a correção dá `[object Object]`,
`[object Array]` e `[Error]`; com ela, igual ao Node.

## 207) `a[i] = v` além do tamanho do array era no-op silencioso (2026-10-04, CORRIGIDO)

**Corrigido. Era miscompile silencioso.** Com `const items: T[] = []` e
`items[0] = x`, o array continuava vazio: o `ntsc_set_property`
(`llvm/emitter/runtime-core.ts`) só escrevia com `0 <= i < tamanho` e
descartava o resto. A escrita dentro dos limites já tinha sido corrigida (num
array crescido por `push`). Ler `items[0]` dava `undefined`, e chamar método nele
dava "attempted to call non-function". No JavaScript o array cresce até
`i + 1`, e os buracos leem `undefined`.

Correção: o caminho de array do auxiliar cresce como o `emitNativeArrayPush`.
Se a capacidade não basta, aloca um buffer novo com `max(i + 1, 2 *
capacidade)` slots, copia os elementos, preenche os buracos com `undefined`,
grava o elemento e o tamanho. Usa só registradores de argumento e slots do frame,
como o resto do auxiliar. Índice a partir de 2^28 (2 GiB de slots) segue no-op:
o array daqui é denso, e o do JavaScript seria esparso.

Fixture: `fixtures/checks/arrays/index_write_past_end.ts`
(`arrays_index_write_past_end`): primeira escrita, buraco, escrita longe
(várias duplicações), depois de `push`, objetos e métodos, por parâmetro, numa
closure e 1000 escritas seguidas. Arrays vazios sem a correção; igual ao Node
com ela, em arm64 e em x86_64 (Rosetta).

## 208) `native:http2`: sessões, streams, servidores e `connect` como no Node (2026-10-04)

**Implementado.** `native:http2` não existia (264 testes `test-http2-*`, 0%).
Agora é o `http2` do Node 22 sobre TCP (h2c) e TLS (ALPN `h2`), em três
camadas no compilador (`packages/ts-native-compiler/src/features/http2/`):

- **núcleo** (`runtime/core/`): quadros, HPACK e Huffman — os que o
  `packages/native-http` tinha, **movidos** para cá (cópia única; o
  `native-http` e os fixtures `native-http2/*` importam daqui). O decodificador
  HPACK ganhou limites configuráveis e o modo `flagLimits` (passado o limite,
  continua decodificando para manter a tabela dinâmica em dia e marca
  `exceeded`, como o `AddHeader` do Node que responde ENHANCE_YOUR_CALM), e
  guarda os nomes recebidos como never-indexed; `read32`/`write32` viraram
  `frameRead32`/`frameWrite32` (o núcleo TLS já tinha `read32` de outra
  assinatura, e nomes de runtime são um escopo plano);
- **motor** (`core/engine.ts`): o que o nghttp2 faz para o binding do Node,
  regra por regra:
  - a saída é uma **fila de quadros** com a ordem do nghttp2 (SETTINGS, PING e
    os ACKs primeiro; depois os demais; os HEADERS que abrem stream — pedidos,
    respostas de push — depois deles; DATA por último, por janela). Os efeitos
    acontecem no envio (`nghttp2_session_send`): o stream fecha quando o
    RST_STREAM ou o END_STREAM sai, nada sai depois do GOAWAY que encerra; um
    quadro de stream fechado nesse meio-tempo é descartado sem aviso (o
    `OnFrameNotSent` do Node ignora STREAM_CLOSED). Por isso o PRIORITY de um
    pedido chega antes do HEADERS dele e o `'priority'` sai na sessão;
  - controle de fluxo com `NO_AUTO_WINDOW_UPDATE`, como o Node configura: a
    conexão consome na chegada, o stream quando o JS lê
    (`nghttp2_session_consume_stream`); um WINDOW_UPDATE vai com metade da
    janela consumida, e enquanto um está na fila sem ter saído o consumo
    acumula sem reabrir a janela — um par que manda além disso leva
    FLOW_CONTROL_ERROR (RST no stream, GOAWAY na conexão, sem callback);
  - cabeçalhos recebidos como o `nghttp2_http_on_header`: pseudo-cabeçalho
    inválido (`:path` fora do conjunto, `:scheme`, `:authority`, `:method`),
    nome com maiúscula ou cabeçalho de conexão HTTP/1 resetam o stream com
    PROTOCOL_ERROR (código de biblioteca `HTTP_HEADER`, que o Node não trata
    como erro de sessão); campo comum inválido é **descartado**; `:path` de
    http(s) começa com `/` (ou `*` em OPTIONS). Content-length: 204 só com
    `0`, 1xx sem, HEAD/204/304 sem corpo, 2xx de CONNECT ignora; END_STREAM
    com content-length errado reseta antes do quadro chegar ao JS (o pedido
    nunca vira `'stream'`);
  - limites: acima do `maxConcurrentStreams` ainda não confirmado, o stream é
    recusado (REFUSED_STREAM); bloco de cabeçalho acima do
    `maxSendHeaderBlockLength` (64 KiB) não sai — `'frameError'` com o código
    RFC (FRAME_SIZE_ERROR), e o pedido que ele abriria fecha com
    REFUSED_STREAM; CONTINUATION além de 8 é inundação;
  - erros de conexão vão ao host com o código da biblioteca, e o Node destrói
    a sessão com `NghttpError` para PROTO, STREAM_CLOSED e os fatais; o
    primeiro quadro que não é SETTINGS é `SETTINGS_EXPECTED`, lido antes do
    tamanho (o cliente h2 contra um servidor HTTP/1: "Protocol error");
- **API do Node** (`session.ts`, `compat.ts`, `index.ts`, `util.ts`): porte do
  `core.js`, `compat.js` e `util.js`, função por função. Do `node_http2.cc`
  vêm a escrita agendada num immediate (`MaybeScheduleWrite`) e a regra do
  `MakeCallback`: um callback do motor que vem do laço (leitura do socket ou a
  escrita agendada) termina com a fila de `nextTick` esvaziada — por isso o
  `'response'` sai antes do primeiro `'data'` quando HEADERS e DATA chegam no
  mesmo pacote, como no Node.

`constants.ts` é gerado do próprio Node por `scripts/generate/gen-http2-tables.mjs`
(as 240 constantes, os nomes dos códigos de erro e as mensagens do
`nghttp2_strerror`). Declarações em `ts-native-types` a partir do `@types/node`
22, com os getters do runtime declarados como acessores (§84: propriedade
seria lida como campo).

`respondWithFile`/`respondWithFD` (com `statCheck`, `offset`/`length`,
`onError`, os erros `ERR_HTTP2_SEND_FILE*`/`ERR_HTTP2_PAYLOAD_FORBIDDEN`) lêem o
arquivo em blocos para os dados do stream, no lugar do `StreamPipe` do Node. Nas
declarações, as interfaces derivadas (`ClientHttp2Stream`, `ServerHttp2Stream`,
`ClientHttp2Session`, `ServerHttp2Session`) repetem os eventos tipados da base:
no `@types/node` elas redeclaram `on` e escondem `'trailers'`, `'goaway'`... na
sobrecarga `any[]`. Fixture `native_http2_node_api` (saída idêntica à do Node);
régua do http2: 61/264.

**Fora, por ora:** `FileHandle` em `respondWithFD`; o `Proxy` de
`session.socket`/`req.socket` (devolve o socket); `http2.sensitiveHeaders`
como `Symbol` (é a chave `"__ntsc_sensitive"`); tabela dinâmica e Huffman no
codificador HPACK (o decodificador tem os dois); a árvore de prioridade (só o
peso); `util.inspect` de sessão/stream.

## 209) Arquivo de runtime importado por duas features era tecido duas vezes (2026-10-04, CORRIGIDO)

**Corrigido (compilador).** Cada feature monta seu programa de runtime
(`createRuntimeModulesProgram`); um arquivo que dois runtimes importam por
caminho (o `tls/runtime/core/bytes.ts`, pelo TLS e pelo motor do http2) entrava
nos dois e era baixado duas vezes: `symbol '__ntsc_ffi_allocateBytes' is
already defined` no link. Agora `prepareFeatureRuntimeModules` deixa cada
arquivo só no primeiro módulo (na ordem do registro) que o tem
(`dedupeSharedRuntimeSources`); como nomes de runtime são globais, as
referências do outro programa chegam à mesma definição.

## 210) `new C(...)` com a classe guardada como valor construía objeto vazio (2026-10-04, CORRIGIDO)

**Corrigido (miscompile silencioso).** `const K = options["Klass"]!; new K(3)`,
`new (pick())(10)`, `new classes[i]()`: o emitter só constrói quando enxerga o
literal da classe (`getClassLiteralForNode`, pelas dicas do symtab); sem ele, o
`new` virava uma chamada comum do objeto-classe e o "objeto" saía sem campo
nem método (`a.value` undefined, `a.hello()` "attempted to call
non-function"). Era o caso do `Http2ServerRequest`/`Http2ServerResponse` do
compat do http2 (a classe vem das opções do servidor). Além disso, `new` com
alvo que não fosse identificador nem membro de módulo nativo (`new ns.Foo()`
de um import de namespace, `new options["X"]!()`) era "Unsupported
expression: NewExpression" no lowering.

Agora: cada classe declarada no topo do módulo ganha `__construct(args)`
(`lowerClassConstruct`), que constrói a instância estaticamente (`new
Nome(...args)`, com a lista posta em tempo de execução por `ntsc_apply_call`),
e o objeto-classe guarda essa função no último slot (os índices fixos de
`__methods` e dos estáticos não mudam). Um `new` cuja classe o emitter não
enxerga (`emitDynamicConstruct`) olha `__classKind` do alvo: classe → chama o
`__construct` dela; função → a chamada de antes. O lowering passou a aceitar
qualquer alvo de `new`. Custo zero para quem não usa: o lowering marca o
`new` cujo alvo não é nome de classe (`dynamicTarget`), e sem nenhum desses no
programa (fontes e runtimes tecidos) `stripUnusedClassConstructs` tira as
funções e os slots antes do emitter; com um, cada classe de topo carrega o seu
(~1% do binário de um teste de http). Fora: classe declarada dentro de função (sem
`__construct`; o `new` dinâmico dela continua sem construtor). Fixture
`language_new_class_value` (classe em opção, em retorno de função, por
condição, por import de namespace, subclasse com e sem construtor, em laço).

## 211) Nome que um runtime exporta entre arquivos internos colidia com o programa (2026-10-04, CORRIGIDO)

**Corrigido (miscompile silencioso).** Os runtimes de feature compartilham o
escopo de topo do programa, e `planRuntimeTopLevelRenames` (a colisão do
kernel de timers, fixture `module_scope_runtime_name_collision`) só renomeava os nomes de topo **não exportados** de um
runtime. Um nome que um arquivo interno exporta para outro — `Frame` e
`FrameReader` do núcleo HTTP/2 (`core/frames.ts`, importados pelo motor),
`Bytes` do núcleo TLS — e uma classe homônima do programa eram um binding só:
o `new Frame(...)` do leitor de quadros construía a classe do programa. Era o
caso de todo teste do Node que usa o `common/http2.ts` (que exporta `Frame`,
`SettingsFrame`, `PingFrame`): o servidor recebia os bytes certos, o leitor
lançava o `RangeError` do código do teste e a sessão saía com
FRAME_SIZE_ERROR (`test-http2-ping-unsolicited-ack` e
`settings-unsolicited-ack` esperavam o `'error'` por 10 s; um programa com
`class Frame` e `native:http2` dava SIGSEGV).

Agora só ficam com o nome os que um `import ... from "native:x"` alcança (os
valores de `exportNames` dos módulos de runtime), os de prefixo de ABI
(`__ntsc_`, `ntsc_`, `Java_`), as exportações de ABI e os alcançados por
string. O rename é por declaração (arquivo + nome), então o arquivo que dois
runtimes compartilham (tecido uma vez, §209) e todos os que o importam
concordam; as referências seguem o import de mesmo nome até a declaração
(`import { X as Y }` continua um binding próprio, `const Y = X__rt_...`), e
nome de membro (`ns.X`, `{ X: v }`, `export { X as Y }`) não é tocado. Os
prelúdios de alias dos runtimes são refeitos com os nomes novos
(`buildImportAliasPreludes` sobre `allSources`, as fontes de antes da
deduplicação). Sem colisão nada muda. Fixture
`module_scope_runtime_exported_name_collision`.

## 212) `native:http2` escrevia bytes diferentes dos do nghttp2 do Node (2026-10-04, CORRIGIDO)

**Corrigido (runtime).** Testes do Node que contam os buffers que chegam ao
outro lado de um `duplexPair` (`test-http2-padding-aligned`) ou que dependem do
tamanho dos quadros viam outra coisa:

- o codificador HPACK mandava todo campo como literal sem indexação nem
  Huffman. Agora o `HpackEncoder` segue o deflater do `nghttp2_hd.c`: o índice
  de uma entrada exata (da tabela dinâmica, a mais nova primeiro, ou da
  estática); senão um literal indexado na tabela dinâmica. Ficam fora da tabela
  `:path`, `age`, `content-length`, `etag`, `if-modified-since`,
  `if-none-match`, `location`, `set-cookie` e campo maior que 3/4 da tabela.
  `authorization`, `cookie` com menos de 20 bytes e cabeçalho sensível vão como
  nunca indexados. Strings vão em Huffman quando encurta. O aviso de tamanho de
  tabela sai no bloco seguinte a um SETTINGS_HEADER_TABLE_SIZE do peer ou com
  `maxDeflateDynamicTableSize` menor que 4096;
- `paddingStrategy` era ignorado. Agora vale o `OnSelectPadding`: `ALIGNED`
  (quadro múltiplo de 8 bytes, `CALLBACK` é o mesmo) e `MAX` (até 255 bytes de
  padding), em HEADERS, PUSH_PROMISE e DATA, contando nas janelas;
- HEADERS e DATA seguiam o SETTINGS_MAX_FRAME_SIZE do peer; o nghttp2 monta no
  máximo 16384 bytes de payload. Cada escrita do stream virava um DATA; o
  `Provider::Stream::OnRead` junta a fila até as janelas. Escrita vazia é
  concluída sem quadro, e nem o END_STREAM vazio sai com janela 0;
- a saída ia num buffer só. O `node_http2.cc` entrega ao socket um buffer por
  quadro, e o DATA em pedaços: cabeçalho, Pad Length, cada escrita e o padding.
  Um stream que não é socket de libuv (`JSStreamSocket`) recebe uma escrita por
  buffer (`pieces` do motor). Enquanto essa escrita está em voo nada mais é
  escrito, e no fim dela o fechamento gracioso é avisado antes de concluir as
  escritas. Por isso o GOAWAY do `Close()` fica na fila, como no Node, onde só
  há um GOAWAY no fechamento por `duplexPair` (por TCP o Node manda os dois).

Fixture `native_http2_wire_bytes` (bytes de cada direção iguais aos do Node).

**Limitação.** Com mais de um pedido no mesmo `duplexPair`, a ordem entre as
escritas dos dois lados segue o agendamento de leitura do nosso stream, não o
do `JSStreamSocket` do Node. Em cada direção a sequência é a mesma.

## 213) Timer disparado podia se perder no anel de prontos do kernel (2026-10-04, CORRIGIDO)

**Corrigido (runtime, perda silenciosa).** A thread de timers
(`features/timers/runtime/kernel.ts`) põe cada timer disparado num anel de
prontos (64 posições no começo), que o laço esvazia com
`ntsc_timer_pop_ready_runtime`. O `readyPush` lia o comprimento, chamava
`readyReserve` e gravava nesse comprimento lido antes. Quando o anel estava
cheio com cabeça > 0, o `readyReserve` compactava (comprimento = vivos,
cabeça = 0). O id ia então para a posição antiga, igual à capacidade, fora do
buffer, e o comprimento ficava um acima. No push seguinte o anel crescia
copiando só as 64 posições, e o timer sumia: o callback nunca rodava e nada
avisava. Aparecia com muitos timers disparando enquanto um callback segura o
laço: `test-http2-multiplex` (100 cadeias de `setTimeout(10)`) travava em 2 a
4 de cada 6 rodadas, e 100 cadeias de timers perdiam uma em ~1 de 15. Agora o
slot é o comprimento depois da reserva. Fixture
`native_timers_ready_ring_compaction` (64 timers enchem o anel, mais dois
disparam durante o primeiro callback; antes o segundo grupo contava 1).

## 214) `Classe.name` era undefined (2026-10-04, CORRIGIDO)

**Corrigido (linguagem).** `TypeError.name`, `Minha.name`, `{ name: type.name }`
com `type` recebendo uma classe (as checagens de erro do `net.connect` em
`test-net-localerror`): o objeto-classe não tinha `name`. Agora o lowering põe
no literal da classe o nome do ES (o próprio; numa expressão de classe, o da
variável ou propriedade que a recebe; senão ""). Para os erros nativos do
prelúdio, é o nome sem o `__ntsc_`. O emitter guarda isso num slot depois dos
fixos. Classe que declara `static name` fica com o dela.

Dois defeitos apareceram junto, porque até aqui nenhuma chave do literal de
classe além do prefixo fixo era lida pelo nome:
- a dica de shape de um identificador ligado a um literal de classe
  (`createObjectShapeHint`) seguia a ordem do literal. No objeto alocado, depois
  das 7 chaves fixas vêm os estáticos, `__super` e `__methods`, então `C.name`
  lia um estático. A dica agora cobre só o prefixo fixo;
- no O2, `scalarReplaceObjects` desmontava o `const C = class {}` lido por chave
  em escalares (ninguém pode desmontar uma classe), e os dois arrays de membros
  com a mesma posição davam "TypedMIR region duplicated". Agora literal de
  classe nunca é substituído por escalares.

Fixture `language_class_name_property`. Fora: `.name` de função comum e de
arrow (continua undefined).

## 215) Destructuring não chamava getter (2026-10-04, CORRIGIDO)

**Corrigido (miscompile silencioso).** `const { signal } = controller` dava
`undefined` onde `controller.signal` funcionava. O lowering do padrão lia cada
chave como membro por nome, mas um getter declarado fora da lib padrão (classe
do programa, de runtime ou dos tipos nativos) é o método `__ntsc_get_<nome>`,
e só o `obj.x` checava isso (`propertyAccessor`). Agora cada elemento olha a
propriedade no tipo do padrão e, se for getter, chama o acessor. Vale para
declaração, parâmetro e padrão de atribuição (`({ x } = o)`, com o tipo do lado
direito), com rename e default. Num padrão aninhado dentro de atribuição, a
leitura continua por nome. Fixture `language_destructuring_getter`; teste
portado `test-http-client-abort-destroy`.

## 216) `'keylog'` do TLS não existia (2026-10-04, IMPLEMENTADO)

**Implementado.** `tlsSocket.on('keylog')`, `server.on('keylog', (line, socket))`
e `agent.on('keylog', (line, socket))` (o `https.globalAgent`) nunca disparavam
(`test-tls-keylog-tlsv13`, `test-https-agent-keylog`). Agora o núcleo TLS 1.3
entrega cada segredo ao socket (`Tls13Keylog`). O socket só monta a linha NSS
(`RÓTULO <client_random> <segredo>\n`, um Buffer) enquanto há listener de
`'keylog'`. A ordem é a do OpenSSL:
- no servidor: SERVER_HANDSHAKE, CLIENT_HANDSHAKE, EXPORTER, SERVER_TRAFFIC_0
  e, quando chega o Finished do cliente, CLIENT_TRAFFIC_0;
- no cliente: SERVER_HANDSHAKE, EXPORTER, SERVER_TRAFFIC_0, CLIENT_HANDSHAKE,
  CLIENT_TRAFFIC_0.

O `tls.Server` repassa a linha quando já tem listener ao criar o socket (o
`tlsConnectionListener` do Node). O `http.Agent` liga os sockets existentes e os
novos ao ganhar o primeiro listener (`maybeEnableKeylog`). O d.ts do `tls.Server`
ganhou os eventos `keylog`, `secureConnection`, `tlsClientError`, `newSession` e
`resumeSession`, com os do `net.Server` repetidos. Fixture `native_tls_keylog`.
Fora: `--tls-keylog` (flag de CLI).

## 217) `Map` do native:map recebido por parâmetro não funcionava (2026-10-04, CORRIGIDO)

**Corrigido (miscompile silencioso).** O passe `features/map/resolve-pass.ts` só
reconhecia um Map quando via o `new Map()` no escopo. `into.set(k, v)` com
`into: Map<...>` parâmetro, campo de classe ou retorno de função virava chamada
dinâmica de um membro que o objeto nativo não tem: "attempted to call
non-function", e a entrada se perdia. Agora o passe também liga o nó do IR ao do
fonte pela posição (identificador pelo nome, membro pelo nome da propriedade,
chamada pelo callee) e aceita o receptor cujo tipo é o `Map` declarado em
`native:map`, inclusive união com null/undefined. Fixture
`language_map_typed_receivers`. Fora: `for (const [k, v] of map)`, porque o d.ts
do native:map itera `{ key, value }`.

## 218) Nome de topo do programa igual a nome público de runtime (2026-10-04, CORRIGIDO)

**Corrigido.** O §211 deixa com o nome os nomes que um `import` de `native:x`
alcança, e o plano de colisão do programa só olhava os módulos do usuário. Uma
`function parse()` do programa num binário com o runtime de `native:time` (o
`Date.parse`) dava "duplicate symbol `__ntsc_fn_parse`" no link. Um `const once`
com o native:events seria um alias silencioso. Agora esses nomes são reservados
(`collectRuntimeReservedNames`): os valores de `exportNames` e os bindings que
os imports nativos de um runtime põem no prelúdio. A declaração do programa com
um deles é renomeada por módulo, pelo mesmo plano de colisão
(`collectRuntimeNameCollisions` → `planTopLevelSymbolRenames`), e os prelúdios
de alias do programa são refeitos. A captura de variáveis do programa
(`collectCapturedVars`) passou para depois desse plano, para ver os nomes novos.
Fixture `module_scope_runtime_public_name_collision`.

## 219) `util._extend` não existia (2026-10-04, IMPLEMENTADO)

**Implementado.** O `common/fixtures-tls-connect.ts` dos testes (`test-tls-ca-concat`,
`test-tls-invalid-pfx`, `test-tls-enable-keylog-cli`) chama `util._extend`, e a
compilação parava no d.ts. Agora ele faz o que o Node faz: copia as chaves
próprias da origem para o alvo, a última primeiro (o laço `while (i--)`),
devolve o alvo intacto quando a origem não é objeto e emite o DEP0060 uma vez.
Fixture `native_util_extend`.

## 220) Método chamado sobre o valor de um getter (2026-10-04, CORRIGIDO)

**Corrigido.** `box.upper.slice(0, 2)` dava "attempted to call non-function" e
`box.when.getTime()` também, enquanto `const u = box.upper; u.slice(0, 2)`
funcionava. O lowering transforma a leitura de getter `obj.x` numa chamada
`obj.__ntsc_get_x()`. Os passes que casam membro do IR com o do fonte pela
posição (`optimizer/member-source.ts` para os métodos de string,
`packages/ts-native-compiler/src/features/date/resolve-pass.ts` para o Date nativo) contavam essa
chamada como receptor "call", e não como o acesso que ela representa. Aí a
profundidade não batia e o método caía no caminho dinâmico. Agora
`ir/accessor-read.ts` reconhece a leitura de getter, e os dois passes a tratam
como o `obj.x` do fonte. Fixture `language_getter_receiver_methods`.

## 221) Chave literal descartada conforme o endereço do literal (2026-10-04, CORRIGIDO)

**Corrigido (miscompile silencioso).** `ntsc_set_property`/`ntsc_get_property`
recebem a chave ora como C string, ora como Value tagueado (índice de array), e
distinguem os dois pelos 3 bits baixos. Os literais `.asciz` não tinham
alinhamento: um que caísse num endereço terminado em `001` passava por inteiro
tagueado. A escrita `out["modulus"] = v` num `Record` ia para o rótulo nulo
(chave perdida, sem erro), e a leitura de array/string tratava o texto como
índice. O defeito dependia dos nomes das chaves e do resto do programa (onde o
literal caía). Achado no objeto legado do X509, que perdia `serialNumber` e
`asn1Curve`. Agora `addData` (ts-native-asm) alinha todo literal a 8 bytes, e
os bits baixos de uma C string de chave são sempre `000`. O contrato está em
`VALUE_ABI.md`. Fixture `language_property_key_literal_alignment`: 48 chaves de
tamanhos diferentes; sem a correção dá 23/24 chaves.

## 222) API `crypto` do Node em `native:crypto` (2026-10-04, IMPLEMENTADO)

**Implementado.**
- `createHash`/`createHmac`: md5, sha1, sha256, sha384 e sha512, com as grafias
  `SHA256`/`RSA-SHA256`/`sha-256`.
- `update`/`digest`/`copy`, com as codificações do Node e os erros com código:
  `ERR_CRYPTO_HASH_FINALIZED`, `ERR_CRYPTO_INVALID_DIGEST`,
  `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH` e `ERR_OUT_OF_RANGE`.
- `randomBytes` (síncrono e com callback), `randomUUID`, `randomInt`,
  `timingSafeEqual`, `getHashes`, `getFips`, `constants` e o export default.

O runtime (`features/crypto/runtime`) é tecido só quando um fonte importa algo
além do singleton `crypto` dos kernels. SHA-256 e a fonte aleatória são os do
núcleo TLS, sem cópia. Fixture `native_crypto_node_api`. Fora: cifras,
sign/verify, KeyObject exportável e webcrypto.

## 223) `crypto.X509Certificate` e `getPeerX509Certificate` (2026-10-04, IMPLEMENTADO)

**Implementado.** O certificado, de PEM ou DER, expõe:
- `subject`/`issuer` no formato multilinha do Node, com escape RFC 2253 e RDN
  de vários valores;
- `subjectAltName`/`infoAccess` com as aspas do `PrintAltName` (DNS, URI,
  email, IP, DirName, Registered ID, othername);
- `serialNumber`, `fingerprint*`, `validFrom/To(Date)`, `ca`, `keyUsage` (EKU),
  `raw`, `publicKey` (tipo, `modulusLength`/`namedCurve`);
- `checkHost`, `checkIP`, `checkIssued`, `toString`/`toJSON` e
  `toLegacyObject`.

Os helpers de certificado (PEM, nomes, datas, objeto legado) saíram do runtime
TLS para `crypto/runtime/x509.ts`, uma cópia só para os dois runtimes. O
`getPeerCertificate()` ganhou os campos do Node (modulus, bits, exponent,
pubkey, curvas, fingerprints, serialNumber, infoAccess, ext_key_usage). O SAN
do objeto legado agora segue a ordem do certificado e o formato do Node (IPv6
em maiúsculas, sem compressão). O parser do núcleo ganhou o modo `lenient`
(só inspeção): o TLS continua estrito. O TLSSocket ganhou `getX509Certificate`
e `getPeerX509Certificate` (issuerCertificate = o próximo da cadeia
apresentada). Fixture `native_crypto_x509_certificate` (certificados do Node,
inclusive os de `x509-escaping`). Fora: `verify`, `checkEmail`,
`checkPrivateKey` e `publicExponent` (o Node devolve bigint, que o ntsc não tem).

## 224) `native:set` e `native:map` perdiam dados e ordem (2026-10-04, CORRIGIDO)

**Corrigido (perda silenciosa).** O `native:set` era um protótipo de oito
posições fixas: o nono `add` era descartado sem erro. Isso dava resultado errado
em `new Set(listaDeCAs)` dos helpers de teste, com mais de 100 certificados.
Além disso, os valores eram comparados com `===` (NaN nunca era encontrado),
`size` não era mantido e não havia construção a partir de array. O `native:map`,
remendado antes com baldes encadeados, reaproveitava a posição livre: depois de
um `delete`, a chave seguinte ia para o lugar da apagada (ordem `c,b` em vez de
`b,c`). E também comparava com `===` (duas chaves NaN).

Agora os dois guardam a ordem de inserção em arrays. A entrada apagada deixa
um buraco, e o iterador, que anda por posição, pula o apagado e alcança o que
entra depois, como a lista de entradas da especificação. As chaves usam
SameValueZero.
- O Set aceita Set, iterador, array e string, e ganhou os métodos ES2025
  (`union`, `intersection`, `difference`, `symmetricDifference`, `isSubsetOf`,
  `isSupersetOf`, `isDisjointFrom`).
- O Map aceita Map, iterador de entradas e array de pares `[chave, valor]`.

Para os runtimes lerem e gravarem array sem os helpers dinâmicos
(`ntsc_get_index`/`ntsc_set_property`), que quebrariam o contrato
`*_canonical_compile`, há dois intrínsecos novos em `native:ts`:
`__ntsc_array_at_native(arr, i)` e `__ntsc_array_set_native(arr, i, v)`. Eles
fazem leitura e escrita inline, com limite, e confiam que o receptor é array.

O passe do Set passou a reconhecer o receptor pelo tipo (parâmetro, campo,
retorno), no mesmo código do Map (`optimizer/native-typed-receiver.ts`, uma
cópia só), e `iterador.next()` virou `__ntsc_set_iter_next`. Fixtures
`native_set_unbounded_semantics` e `native_map_insertion_order_semantics`, que
falham com os runtimes antigos.

**Limitação.** A busca é linear, como antes. O espaço de uma entrada apagada só
volta com `clear()` seguido de objeto novo.

## 225) Método de string em receptor sem tipo falhava (2026-10-04, CORRIGIDO)

**Corrigido (semântica do JS).** O helper comum dos testes faz
`assert(Array.isArray(certs))`, e isso estreita `certs: readonly string[]` para
`readonly string[] & any[]`: `cert` vira `any`, e `cert.trim()` caía na chamada
dinâmica. Em tempo de execução, uma string não tem `trim` como propriedade, a
leitura dava `undefined` e a chamada falhava ("attempted to call non-function").

Agora o passe de string (`features/string/resolve-pass.ts`) reescreve uma chamada
de método de string sobre receptor `any`/`unknown` para
`__ntsc_string_method_dynamic(receptor, nome, [args])`, quando o runtime de
`native:string` está tecido. Em tempo de execução, se o valor é string, roda a
operação de string; senão, chama o método do próprio objeto com `this`, como o
JS faz, e lança `TypeError` se não houver método. `split`/`replace`/`replaceAll`
com RegExp não passam por aí. Fixture `language_string_method_untyped_receiver`.

Também (§223): o `X509Certificate` aceita GeneralizedTime antes de 2050, como o
OpenSSL faz na inspeção. A raiz "Certum Trusted Network CA 2" do armazém
embutido codifica 2046 assim. O TLS segue estrito (RFC 5280). Com isso as 144
raízes embutidas saem iguais às do Node (serial, fingerprint, validade, subject).
Cifras: `createCipheriv`/`createDecipheriv` aes-128-gcm (IV de 12 bytes) e
`publicEncrypt` (OAEP-SHA1 por padrão, PKCS#1 v1.5, sem padding), sobre o GCM e
a operação pública RSA do núcleo TLS. Fixture
`native_crypto_cipher_gcm_public_encrypt`.

## 226) `Symbol` não existia como valor (2026-10-04, IMPLEMENTADO)

**Implementado.** `Symbol()` dava "Unresolved identifier: Symbol" na emissão. Os
testes do Node o usam sobretudo como valor inválido (`[1, '100', {}, Symbol('x')]`),
e as mensagens de erro do Node o descrevem (`Received type symbol (Symbol(test))`).
Agora o lowering reescreve `Symbol(desc)`, `Symbol.for` e `Symbol.keyFor` para o
runtime de globais. O símbolo é um objeto cuja PRIMEIRA chave é `__ntsc_symbol`,
e o `typeof` do emissor o reconhece pelo ponteiro da chave, como reconhece classe
por `__classKind`. Cada `Symbol()` é uma identidade nova, e
`description`/`toString()`/`String(s)` funcionam como no JS. Para isso a conversão
para texto trata o tipo `symbol` como objeto (`typeMayBeObject`).
`__ntsc_errors_received` descreve símbolo como o Node.

**Limitações.** Símbolo como chave de propriedade (`obj[sym]`, `{ [sym]: v }`) não
funciona; o modo Strong já recusa chave computada. `"" + símbolo` dá o texto em
vez de lançar `TypeError`. `Object.getOwnPropertySymbols` não existe. Fixture
`language_symbol_values`.

## 227) Validações de Node em `socket.setTimeout` e `options.agent` (2026-10-04, CORRIGIDO)

**Corrigido.** `socket.setTimeout` aceitava qualquer valor. Agora segue o
`setStreamTimeout` do Node: socket destruído retorna sem validar; `timeout`
guarda o valor como veio; `msecs` tem de ser número (`ERR_INVALID_ARG_TYPE`),
não negativo e finito (`ERR_OUT_OF_RANGE`); o callback tem de ser função; e acima
de 2^31-1 o timer é truncado com `TimeoutOverflowWarning`. A mensagem de
`options.agent` inválido do cliente http usa o "Received type boolean (true)" do
Node. Fixture `native_net_socket_set_timeout_validation`; testes
`test-net-socket-timeout`, `test-http-client-reject-unexpected-agent` e
`test-http-client-check-http-token` (este pelo §226) passam.

## 228) `process.stdout` não servia de destino de `pipe` (2026-10-04, CORRIGIDO)

**Corrigido.** `process.stdout`/`stderr` só tinham `write(string)`, e
`socket.pipe(process.stdout)` não compilava contra o `PipeDestination`. Na
execução, faltavam os métodos de listener que o `pipe` chama. Agora os dois têm
a superfície de write stream que o `pipe` e os testes usam:
- `write` de string ou bytes;
- `end`, que escreve e não fecha (o Node não fecha stdout/stderr);
- `on`/`once`/`prependListener`/`removeListener`/`off`/`emit`/`listenerCount`;
- `writable`.

Isso foi feito sem tecer `native:stream` em todo programa que usa `process`. O
`pipe` do `native:stream` não chama `end()` neles (no Node,
`dest !== process.stdout && dest !== process.stderr`), e os reconhece pela marca
`__ntsc_process_stdio`. Fixture `native_process_stdout_pipe`; testes
`test-http-many-ended-pipelines` e `test-http-max-http-headers` passam.

## 229) Método de string sobre `undefined` derrubava o processo (2026-10-04, CORRIGIDO)

**Corrigido (crash).** `s!.includes("x")` com `s` undefined em tempo de execução
dava SIGSEGV: as funções da API de string liam os dados do receptor como os de
uma string. Achado em `test-http-timeout-client-warning`, que faz
`warning.stack!.includes(...)` com `stack` ausente. Agora cada
`__ntsc_string_*_api` testa receptor nulo e lança o `TypeError` do Node,
"Cannot read properties of undefined (reading 'includes')". `.length`,
`charCodeAt` e os demais acessos expandidos dão o mesmo erro. Fixture
`language_string_nullish_receiver_console_order`.

## 230) `console.log` escrevia antes de avaliar os argumentos seguintes (2026-10-04, CORRIGIDO)

**Corrigido.** `console.log("rótulo", f())` com `f()` lançando imprimia "rótulo " e
deixava a linha pela metade. No JS, todos os argumentos são avaliados antes da
saída. O emissor (`runtime-console.ts`) agora avalia num slot do frame cada
argumento que não seja literal, variável ou estrutura literal, e só depois
escreve. A mesma fixture do §229 cobre o caso.

## 231) `tls.createSecurePair` e `EventEmitter.EventEmitter` (2026-10-04, IMPLEMENTADO)

**Implementado.** `tls.createSecurePair(context, isServer, requestCert,
rejectUnauthorized, options)` segue o `lib/internal/tls/secure-pair.js` do
Node 22:
- um `DuplexPair` (cada lado lê o que o outro escreve);
- o `SecurePair` (EventEmitter) com `encrypted` (o lado dos bytes TLS),
  `cleartext` (um `TLSSocket` sobre o outro lado) e `destroy()`;
- contexto nulo vira o padrão;
- o `DeprecationWarning` DEP0064 sai uma vez.

`events.EventEmitter.EventEmitter` é a própria classe, como o
`require("events")` do Node. Fixture `native_tls_create_secure_pair`; testes
`test-tls-legacy-deprecated` e `test-tls-handshake-nohang` passam.

**Limitação.** `test-tls-securepair-fiftharg` espera o `SNICallback` de um
ClientHello TLS 1.2, que o servidor (só TLS 1.3) recusa antes do SNI.

## 232) O servidor http ignorava as opções `IncomingMessage`/`ServerResponse` (2026-10-04, CORRIGIDO)

**Corrigido.** `http.createServer({ IncomingMessage, ServerResponse }, listener)`
(e `new http.Server(...)`, `https.createServer`) guardava as duas classes no
servidor e nunca as usava: `req`/`res` eram sempre as classes base, e um
método da subclasse (`req.getUserAgent()`) dava "attempted to call
non-function". O `parserOnIncoming` do runtime agora instancia a classe das
opções, como o Node. No d.ts, `createServer`, `http.Server` e `https.Server`
são genéricos nas duas classes (como em `@types/node`): o listener anotado com a
subclasse é aceito. O `http2.createServer`/`createSecureServer` ganhou o mesmo
genérico para `Http2ServerRequest`/`Http2ServerResponse` (o runtime já as usava).
Fixture `native_http_server_custom_request_classes`. Testes
`test-http(s)-server-options-incoming-message`, `-server-response` e
`test-http2-options-server-request/response` passam com o listener anotado pela
subclasse.

## 233) `TextEncoder`/`TextDecoder` globais (2026-10-04, IMPLEMENTADO)

**Implementado.** Os globais do Node (`lib/internal/encoding.js`), sem import,
em `features/util/runtime/encoding.ts`. Esse runtime é tecido só quando um fonte
nomeia um deles; o lowering troca o identificador livre pela classe do runtime,
como nos globais de EventTarget (§201).
- `encode` devolve um `Uint8Array`, não um `Buffer`.
- `encodeInto` escreve só caracteres inteiros; `read` conta unidades UTF-16.
- `decode` troca cada subparte inválida máxima por U+FFFD, ou lança
  `ERR_ENCODING_INVALID_ENCODED_DATA` com `fatal`.
- O BOM sai, a menos que haja `ignoreBOM`.
- `{ stream: true }` guarda o caractere incompleto. Um `decode` sem ele
  recomeça, inclusive o BOM.
- Codificações: utf-8, utf-16le e windows-1252 (rótulos latin1, ascii, ...).

**Limitação.** As outras codificações, que o Node decodifica com ICU, dão
`ERR_ENCODING_NOT_SUPPORTED`. `util.TextEncoder`/`util.TextDecoder` ainda não
são exportados por `native:util`. Fixture `native_util_text_encoder_decoder_globals`.
`tls.setDefaultCACertificates` passou a aceitar qualquer ArrayBufferView
(`DataView`), como o Node: `test-tls-set-default-ca-certificates-mixed-types`
passa.

## 234) `pthread_join` recebia o endereço do slot, não o handle da thread (2026-12-11, CORRIGIDO)

- Onde: `packages/ts-native-compiler/src/features/timers/runtime/kernel.ts`, encerramento do kernel de timers.
- Sintoma: em Linux (arm64, musl) todo programa que usa o kernel de timers morria com
  `SIGSEGV` (`si_addr=NULL`) logo depois do `futex(FUTEX_WAKE_PRIVATE)` do broadcast de
  shutdown. `test-net-settimeout` caía na hora. Mascarado no macOS.
- Causa: `pthread_create` grava o handle em `cb + OFF_THREAD`, mas `pthread_join(cb + OFF_THREAD, 0)`
  passava o ENDEREÇO do slot em vez do valor guardado. O macOS valida o handle e devolve
  `ESRCH` (o join nunca acontecia, em silêncio); o musl o desreferencia.
- Correção: `pthread_join(mem.readUsize(cb, OFF_THREAD), 0)`.
- Evidência: `strace` do binário (último evento antes do `SIGSEGV`), teste que passou de
  `exit=139` para `exit=0` no Mi 12 Lite (Alpine, musl, arm64) e as 16 fixtures
  `native_timers_*` verdes no macOS depois do ajuste.
- Canário: `packages/ts-native-compiler/src/features/timers/linux-host.test.ts` compila e executa um programa com
  timer num host Linux (pulado fora). Sem a correção falha com `SIGSEGV`; com ela passa (mutação conferida
  no Mi 12 Lite). Roda com `bun test packages/ts-native-compiler/src/features/timers/linux-host.test.ts` num Linux.
- Achado ligado: `native:fs` e `native:os` só tinham implementação de sistema para macOS; ver §235
  (agora também Linux arm64). `native:child_process` segue só com `cp-os.macos.ts`: em Linux cai no stub
  que lança "operação de sistema não implementada nesta plataforma".

**Inexatidão de tipo registrada (2026-12-11).** `native:crypto` declara `constants` como
`{ readonly [name: string]: number }`, mas o runtime (`crypto/runtime/constants.ts`) tem
`defaultCoreCipherList` e `defaultCipherList` como TEXTO. Corrigir o d.ts exige separar as
constantes numéricas das de texto sem quebrar os usos numéricos de `constants.X`; por enquanto
`test-tls-cipher-list` contorna com `String(...)` no porte.

## 235) `native:fs` e `native:os` para Linux arm64 (2026-12-11, IMPLEMENTADO)

- Antes: só havia `fs-os.macos.ts` e `os-os.macos.ts`; em Linux toda operação caía no stub e lançava
  "operação de sistema não implementada nesta plataforma" (bloqueava 10 dos 11 testes de tls e https da amostra).
- Agora: `packages/ts-native-compiler/src/features/fs/runtime/fs-os.linux.ts` e `os/runtime/os-os.linux.ts`.
  Diferenças que o macOS escondia, todas medidas com uma sonda em C no Mi 12 Lite (Alpine, musl, arm64):
  `errno` por `__errno_location`; `O_CREAT=64`, `O_EXCL=128`, `O_TRUNC=512`, `O_APPEND=1024`,
  `O_SYNC=1052672`, `O_CLOEXEC=524288`; `struct stat` de 128 bytes (mode 16, nlink 20, uid 24, gid 28, rdev 32,
  size 48, blksize 56, blocks 64, atime 72, mtime 88, ctime 104); `d_name` em 19; errnos `ELOOP=40`,
  `ENAMETOOLONG=36`, `ENOTEMPTY=39`; `struct utsname` com campos de 65 bytes (no Darwin são 256).
- Birth time: o Linux não guarda no `stat`; `birthtimeMs` repete o `ctimeMs`, como o Node sem `statx`.
- Evidência: `fs_read_sync_views`, `fs_sync_streams` e `os_basics` têm saída idêntica à do Node no aparelho.
- Limitações: x86_64 Linux NÃO validado (`stat` lança lá); glibc não executado; `native:child_process` segue
  sem implementação Linux. Essas fixtures ainda não rodam em Linux dentro de `check:compiler` (a matriz é macOS).

## 236) Testes que se auto-spawnam com `process.execPath` viram bomba de fork (2026-12-11)

- `test-tls-cipher-list` e `test-http-max-header-size` chamam `spawn`/`spawnSync(process.execPath, ['--switch', '-p', ...])`.
  No Node o `execPath` é o interpretador; num programa nativo é o próprio programa, que reexecuta o arquivo e
  spawna de novo, sem fim. Foi o que esgotou o `fork` do Mac durante a amostra de 52 (os dois só passaram a
  compilar depois dos ajustes de tipo do dia 2026-12-11).
- Não é bug do ts-native: a semântica de `execPath` é a documentada. Os dois testes ganharam `common.skip` com a
  nota "Adaptation: skipped". Reabilitar exige um modelo de "interpretador" que o nativo não tem.
- Regra de execução: rodar testes que importam `native:child_process` um a um, sob `ulimit -u`.

## 237) `gc` global do Node não é oferecido (decisão 2026-12-11)

- `globalThis.gc()`, `global.gc()` e `gc` (`--expose-gc`) não existem no ts-native: quando a memória volta é decisão do coletor, não do
  programa. (Na data da decisão os executáveis nem tinham coletor; hoje têm, §373.)
- 15 testes portados usam `gc`: 3 dependem só dele (`test-net-write-fully-async-hex-string`, `test-net-write-fully-async-buffer`,
  `test-http2-write-finishes-after-stream-destroy`), 7 de `native:async_hooks` (os que usam `onGC`) e 5 de tipos
  (`test-http-parser-bad-ref`, `test-tls-transport-destroy-after-own-gc`, `test-tls-securepair-leak`,
  `test-http2-createwritereq`, `test-http2-session-gc-while-write-scheduled`). Ficam fora da meta.

## 238) `native:child_process` para Linux arm64 (2026-12-11, IMPLEMENTADO)

- Antes: só `cp-os.macos.ts`; em Linux `spawn`/`spawnSync`/`fork` caíam no stub e lançavam (bloqueava
  `test-tls-env-extra-ca-no-crypto`).
- Agora: `packages/ts-native-compiler/src/features/child_process/runtime/cp-os.linux.ts`, mesmos exports do macOS. Valores medidos
  com uma sonda em C no Mi 12 Lite (Alpine, musl, arm64): `errno` por `__errno_location`; `sizeof(posix_spawn_file_actions_t)=80`,
  `sizeof(posix_spawnattr_t)=336`, `sizeof(sigset_t)=128` (o macOS usa 32 bits: aqui `sigfillset`/`sigemptyset`);
  `O_NONBLOCK=2048` (Darwin 4); `EAGAIN=11` (Darwin 35); `SOCK_CLOEXEC=524288`; sinais `SIGBUS=7`, `SIGUSR1=10`, `SIGUSR2=12`,
  `SIGCHLD=17`, `SIGCONT=18`, `SIGSTOP=19`, `SIGTSTP=20`; `struct pollfd` igual (8 bytes, `revents` em 6); status de `waitpid` igual
  (código em 8..15, sinal em 0..6); `fcntl` variádica sem `variadicFixedArity`; sem `clock_gettime_nsec_np` (usa
  `clock_gettime(CLOCK_MONOTONIC)`); `posix_spawn_file_actions_addinherit_np` e `POSIX_SPAWN_CLOEXEC_DEFAULT` não existem.
- Evidência no aparelho: as fixtures `child_process_spawn_exec` e `child_process_fork_ipc` e uma sonda (stdout/stderr em pipe,
  código de saída, `kill('SIGKILL')` e `kill()` -> `code null, signal`, ENOENT com caminho e pelo PATH, `spawnSync` com `input`,
  morte por sinal, `timeout` -> `ETIMEDOUT`, `execSync` com `cwd`, saída de 300 KB, `env`, stdio `ignore`/`inherit`) saem idênticas
  às do Node; `test-tls-env-extra-ca-no-crypto` passa (node ok, ntsc ok).
- Limitações: (1) sem `CLOEXEC_DEFAULT`, o filho herda os descritores do pai que não têm `FD_CLOEXEC` (os pares de stdio nascem com
  `SOCK_CLOEXEC`; descritores abertos por outros módulos sem `O_CLOEXEC`/`SOCK_CLOEXEC` vazam); (2) x86_64 e glibc NÃO validados;
  (3) `child_process_fork_ipc` oscila (~20% de 80 execuções) no aparelho: quando o `waitpid` por polling (`__ntsc_loop_check_children`)
  reapa o filho antes do EOF do canal, o `'close'` (contado no EOF) sai antes do `'disconnect'` (próximo tick) e o evento falta na linha;
  é ordem do laço/`ipc` (fora de `cp-os`), e a ordem das linhas `child:`/`parent:` também depende do escalonamento (stdout compartilhado).

## 239) `native:child_process`: `'disconnect'` antes de `'exit'`/`'close'` de forma determinística (2026-12-11, CORRIGIDO)

- Sintoma (§238, limitação 3): `child_process_fork_ipc` oscilava no Linux arm64 (~20% de 80 execuções): `'disconnect'` sumia da linha
  (`'close'` na frente) ou vinha depois de `'exit'`.
- Causa raiz: `__ntsc_cp_ChildProcess.__ntsc_reap` (`child_process/runtime/index.ts`) reapava o filho assim que o `waitpid` por polling
  (`__ntsc_loop_check_children(-1)`, `process/runtime/index.ts`) o via morto, mesmo com o EOF do canal ainda não lido (o EOF chegou ao
  kernel depois do `epoll` daquela volta). `'exit'` saía antes do EOF e, como o fechamento do canal conta para o `'close'` na hora
  (`maybeClose` do Node) mas o `'disconnect'` só no tick seguinte, `'close'` precedia `'disconnect'`.
- Node (lib/internal/child_process.js): o filho fecha o canal antes de sair, então o `onread` com EOF (`target.disconnect()` ->
  `'disconnect'` no `nextTick`, depois `maybeClose`) precede o `onexit`; `'close'` só quando `exit` e canal/stdio fecharam.
- Correção: `__ntsc_reap` guarda o status (`__ntsc_status`) e devolve `false` por um turno quando o canal IPC ainda está conectado; o
  I/O do turno seguinte lê o EOF antes do `'exit'`. Só um turno: um canal que outro processo (neto) mantém aberto não é aguardado.
- Evidência: Linux arm64 (Alpine/musl, `taoyao`): 200/200 execuções com a ordem `disconnect | late send | exit | close` do Node (antes:
  3 de 80 fora de ordem); macOS: 100/100. `child_process_spawn_exec` igual ao Node nas duas plataformas.
- Não é bug: a ordem das linhas `child:`/`parent:` depende de stdout compartilhado e do escalonamento. O Node a mantém só porque o
  filho leva milissegundos para subir (100/100 com `parent:` primeiro); o filho nativo sobe em microssegundos e imprime antes (~20%).
  A fixture ficaria determinística imprimindo a linha `parent: connected ...` antes do `fork()` (ou sem `child:` no stdout).

## 240) `ts-native-types`: triagem das lacunas de declaracao de http/tls/https/http2/net (2026-12-11)

- Contexto: tres portes do Node (http, tls/https, http2/net/dns) listaram o que impedia testes de compilar. Triagem completa em `.cache/coord/gaps-triagem.md`; regra: o d.ts nao declara o que o runtime nao implementa.
- Classe A, corrigido em `packages/ts-native-types/index.d.ts` (so onde o runtime ja faz): `OutgoingHttpHeader` aceita `(string | number)[]`; `Agent.createConnection` devolve `Duplex` e `Agent.addRequest(req, host, port?, localAddress?)` (forma legada); `net` `TcpSocketConnectOpts.port: number | string`; `ErrnoException.errors` (AggregateError do autoSelectFamily) e `.library`; `SNICallback` responde `SecureContext | SecureContextOptions | null`; `Server.setTicketKeys`/`ticketKeys` com `Uint8Array | DataView`; `null` nas opcoes escalares de `SecureContextOptions` (exceto `ciphers`, por regredir `tls-client-default-ciphers`); `SecurePair` herda `EventEmitter` de verdade (o `import("native:events")` em heranca de interface nao resolvia); `crypto.constants` com as duas listas de cifras string. Aviso no d.ts: `pskCallback`/`pskIdentityHint` so sao validados pelo runtime (sem efeito).
- Resultado: 0 regressoes; destravaram http-agent-abort-controller, http2-cookies, net-connect-options-port, tls-starttls-server, tls-ticket-invalid-arg.
- Classe B (runtime nao implementa, ~38 testes): `dns.Resolver/resolve*/lookupService` (5), API do servidor TLS (`setSecureContext`, `setOptions`, `_sharedCreds`; 5), `SecureContext.context` (4), PSK + `onread` no tls (4), `TLSSocket.getFinished/...` (4), `HTTPParser` do Node (3), `fs.Stats.mtime` (3), `fs.promises/chmodSync/getuid` (3), `listen({fd})`/`blockList`/`asyncDispose` (5), `process.report/memoryUsage/hrtime` (3), `Headers/WebSocket/fetch/setHeaders` (4), runner `native:test` (2), `DataView` como key/cert/ca (2).
- Classe C (interno/dinamico/strict/porte, ~44 testes): membros `_*`, `Object.setPrototypeOf`, chave computada/simbolo, `__proto__`, escrita em propriedade arbitraria, cabecalhos invalidos de proposito.
- Classe D (modulo inexistente, 13 testes): `async_hooks` 6, `cluster` 2, `dgram` 2, `perf_hooks` 2, `domain` 1.

## 242) Régua do Node: lista "fora da meta" (2026-12-11)

- Decisão de produto: o ts-native prioriza segurança, tipagem forte e performance; teste que só existe por dinamismo do
  Node ou por API que o ts-native decidiu não oferecer sai do denominador. Mecanismo: `tests/node/out-of-scope.json`
  (`{ teste: { reason, detail } }`), lido por `scripts/node-compat/node-compat-ported.ts` e `scripts/dev/type-backlog.ts`
  (`scripts/node-compat/out-of-scope.ts` valida: nome sem porte, categoria inválida ou `detail` vazio é erro).
  As réguas reportam total, fora da meta, na meta, passam, `% in-scope` e `% raw`; a de execução NÃO executa os da lista
  (`--include-out-of-scope` os executa). Detalhes em `documentation/reference/NODE_COMPAT.md`.
- Regra de entrada: decisão registrada (§236, §237) ou teste cuja ÚNICA causa restante é interna do Node
  (`node-internal`) ou dinâmica proibida no Strong (`strong-dynamic`), conferida nos erros completos. Porte pendente
  (tipo implícito, `unknown`, d.ts ou runtime que faltam) e módulo inexistente (`async_hooks`, `dgram`, `cluster`,
  `perf_hooks`, `domain`) continuam na meta.
- Contagem (45 testes no JSON; 30 na primeira rodada + 15 da rodada 2 dos ambíguos): `gc-global` 15 (§237), `execpath-interpreter` 2
  (§236), `node-internal` 15, `strong-dynamic` 13. Mais 20 entram sozinhos pela guarda automática do §263 (22 `execpath-interpreter`
  no total: http 5, http2 2, net 1, tls 14), então a lista efetiva tem 75 testes (55 no JSON hoje + 20; o texto acima é a contagem da rodada de 2026-12-11).
  Por módulo (fora da meta / total): http 13/384, net 5/150, tls 11/219, https 3/62, http2 13/264, dns 0/26.
  Por módulo e categoria: http gc 5, execpath 1, internal 5, dynamic 2; net gc 3, internal 2; tls gc 3, execpath 1,
  internal 6, dynamic 1; https gc 1, internal 1, dynamic 1; http2 gc 3, internal 1, dynamic 9.
- Tipos (`type-backlog`, % compilam; raw -> in-scope): http 87,2% -> 89,3%; net 76% -> 78,1%; tls 77,2% -> 79,3%;
  https 82,3% -> 85%; http2 72% -> 74,2% (medidos antes da rodada 2; não remedidos).
- Ambíguos (rodada 2, 2026-12-11, sonda de tipos no celular; lacunas em `.cache/coord/gaps-rodada2.md`): dos 30 testes
  triados (os 21 listados antes + 9 vizinhos), 5 passaram a compilar (tls-sni-option, tls-sni-servername, tls-net-connect-prefer-path,
  https-agent-additional-options; tls-set-ciphers já estava em 0), 15 entraram na lista (node-internal:
  http-outgoing-message-inheritance, http-url.parse-https.request, tls-generic-stream, tls-disable-renegotiation,
  tls-socket-destroy, tls-over-http-tunnel, net-listen-invalid-port; strong-dynamic: http-client-readable,
  tls-options-boolean-check, https-options-boolean-check, http2-multiheaders, http2-session-settings,
  http2-getpackedsettings, http2-client-settings-before-connect, http2-compat-serverresponse-headers) e 10 ficam na meta
  por lacuna de declaração (não de porte): http-outgoing-message-write-callback, http-server-response-standalone,
  http-addrequest-localaddress, tls-connect-secure-context, http2-response-splitting, http2-multiheaders-raw,
  http2-compat-serverresponse, http2-create-client-connect, http2-https-fallback, http2-https-fallback-http-server-options.
  Regra aplicada: causa interna/dinâmica que nenhuma declaração resolve (`_campo`, `__proto__`, chave computada, escrita
  em propriedade arbitrária) tira o teste da meta mesmo se houver também lacuna de d.ts (a lacuna fica registrada).

## 243) `ntsc_perf_clock_ns` no arm64 Linux usava símbolo só-Darwin (2026-12-11)

- Sintoma: todo programa que alcança o relógio de `performance` (ex.: `native:http2`) não linkava em Linux arm64
  (Alpine musl): `undefined reference to 'clock_gettime_nsec_np'`.
- Causa: `packages/ts-native-asm/src/arch/arm64.ts` (`emitRuntimePerformanceHelpers` e `emitRuntimePerformanceNowHelper`)
  só tratava `platform === "android"` com `clock_gettime`; qualquer outro alvo (incluindo `linux`) caía no ramo Darwin.
- Correção: o ramo POSIX (`clock_gettime` + `tv_sec * 1e9 + tv_nsec`) vale para `android` e `linux`; Darwin inalterado.
  Os ids 4 (CLOCK_MONOTONIC_RAW) e 0 (CLOCK_REALTIME) são válidos no Linux. x86_64 ELF já era correto.
- Varredura: demais `*_np` (`pthread_getattr_np`, `pthread_get_stack*_np`) só em ramos android/darwin do GC compartilhado,
  que não inclui `linux`; `cp-os.macos.ts` é arquivo de plataforma. Canário: `elf.test.ts`.

## 241) `native:fs`/`native:process`: datas do `Stats`, `chmod`, `getuid`/`getgid`, `hrtime`, `memoryUsage().rss` (2026-12-11)

Triagem classe B (`.cache/coord/gaps-triagem.md`): APIs que programas reais usam e o runtime não tinha. Supera as
linhas "datas do `Stats`" e "`chmod`" das listas de lacunas de §141 e do README do fs.

- Entrou em `native:fs`: `Stats.atime/mtime/ctime/birthtime` (`Date` de `native:date`, `Math.round` do `*Ms` como o `dateFromMs`
  do Node; criado na primeira leitura e guardado, `st.mtime === st.mtime`; no d.ts são acessores `get`, porque o layout do
  tipo declarado tem de ser o do runtime); `chmodSync`/`chmod` (número ou string octal; tipo errado: `ERR_INVALID_ARG_TYPE`;
  erro `ENOENT: ..., chmod '<path>'` com `errno`/`code`/`syscall`); `fs.constants.S_IRWXU/IRUSR/IWUSR/IXUSR/IRWXG/IRGRP/IWGRP/IXGRP/IRWXO/IROTH/IWOTH/IXOTH`
  (448/256/128/64, 56/32/16/8, 7/4/2/1: medidos com sonda em C no macOS arm64 e no Alpine musl arm64, iguais). No Linux o
  `birthtime` continua sendo o `ctime` (o `stat` não tem data de criação).
- Entrou em `native:process`: `getuid()`/`getgid()` (libc, `uid_t` = 4 bytes nos dois); `hrtime(time?)` (tupla `[s, ns]` de
  `clock_gettime` com os nanossegundos crus do `timespec`, diferença com empréstimo; relógio `CLOCK_MONOTONIC` no Linux e no
  Android, `CLOCK_MONOTONIC_RAW` (4) no macOS, porque o `CLOCK_MONOTONIC` (6) de lá anda em microssegundos); `memoryUsage()`
  só com `rss`, em bytes: macOS `proc_pidinfo(pid, PROC_PIDTASKINFO = 4)` (`struct proc_taskinfo` 96 bytes, `pti_resident_size`
  em 8, igual no arm64 e no x86_64), Linux o 2º campo de `/proc/self/statm` vezes `sysconf(_SC_PAGESIZE = 30)` (4096 no
  aparelho). Conferido contra `ps -o rss=` (macOS) e `VmRSS` (Linux): o mesmo valor.
- Android: `memoryUsage`, `getuid`, `getgid` e `ppid` valem desde 2026-12-28 (o mesmo leitor de `/proc/self/statm` do Linux, com a página
  perguntada por `getpagesize`, que lá é de 4 ou de 16 KB); `hrtime` já valia. `cpuUsage` e `resourceUsage` ainda lançam. Plataformas sem arquivo (`platform.ts`, `fs-os.ts`):
  tudo lança.
- NÃO entrou: `process.hrtime.bigint()` (o ts-native não tem `bigint`: `BigIntLiteral` não é lowerado; e `hrtime` é método da classe,
  sem propriedade-função); `memoryUsage().heapUsed/heapTotal/external/arrayBuffers` e `memoryUsage.rss()`: o alocador só guarda
  `snapshot live bytes` da última coleta (`ntsc_gc_live_bytes`), não há contador vivo por alocação e ele não é alcançável do
  runtime de `process` sem tocar o kernel do GC; campo que não se mede de verdade não entra no tipo. `ru_maxrss` (pico, unidade
  diferente por SO) foi descartado como `rss`. `hrtime` não valida a entrada (o tipo é a tupla; Node lança `ERR_OUT_OF_RANGE`/
  `ERR_INVALID_ARG_TYPE` em chamada dinâmica). `fs.promises`/`FileHandle` ficam para depois; existiria: `readFile`, `writeFile`,
  `appendFile`, `stat`/`lstat`, `mkdir`, `readdir`, `unlink`, `rmdir`, `rm`, `rename`, `chmod`, `open` (-> `FileHandle` com `read`,
  `write`, `stat`, `close`, `readFile`, `writeFile`), `access`, `copyFile`, `mkdtemp`, `realpath`.
- Custo resolvido: o runtime de `Date` só entra quando uma fonte lê `atime/mtime/ctime/birthtime` de um `Stats` (detecção pelo checker,
  `a.mtime`, `a["mtime"]` ou desestruturação, em `features/fs/index.ts`). O getter chama o gancho fraco `__ntsc_fs_hook_date`
  (como `__ntsc_process_hook_stdin`), que só ganha corpo (`runtime/stats-dates.ts`, `new Date`) nesse caso; sem ele o gancho lança.
  Medido no Linux arm64 (celular): programa só com `existsSync` 2 785 840 -> 2 717 064 bytes (-68,8 KB, -2,5%); programa que lê
  `st.mtime` 2 784 848 -> 2 785 712 (+0,9 KB, o módulo extra). Não validado no macOS (o 4,32 MB contra 4,08 MB era a medição de lá).
  Limite: um `Stats` lido por tipo não detectável (ex. data lida de `any`) cairia no gancho que lança.
- Prova: fixtures `fs_stats_dates_chmod` e `process_ids_hrtime_memory` (ids `native_fs_stats_dates_chmod`,
  `native_process_ids_hrtime_memory`, +`_o2`), iguais ao Node em macOS (arm64/x86_64, O0/O2, armv7 compila) e no Linux arm64
  (celular). Imprimem só relações (uid do arquivo == `getuid()`, `diff >= 5 ms`, `0 <= ns < 1e9`, `rss > 0`), nunca valores absolutos.

## 244) net `onread` sem `this`; tls enviava dados antes da verificação de identidade; https: `close` antes de `error` (2026-12-11)

- `net` `onread.callback` (`net/runtime/index.ts`, leitura com buffer do usuário): era chamado sem receptor; no Node é
  `stream[kBufferCb](nread, buf)`, com o socket como `this`. Agora `onreadCallback.call(this, ...)` (campo tipado com `this: Socket`).
  `this.pause()`/`this.resume()` dentro do callback funcionam. Teste: `test-net-onread-static-buffer` (node ok, ntsc ok no celular).
- `tls` (SEGURANÇA, `tls/runtime/index.ts`, `__ntsc_handshake_done`): as escritas feitas antes do handshake (`__ntsc_pending`, p.ex. a
  requisição HTTP) saíam ANTES de `__ntsc_judge_peer` validar cadeia, `checkServerIdentity` e `rejectUnauthorized`: um servidor com
  certificado rejeitado recebia os dados da aplicação. Invariante agora: o cliente não escreve nenhum byte de aplicação antes de o par
  ser aceito; par rejeitado = pendentes descartados e socket destruído com o erro (Node: `onConnectSecure`). O servidor, sem o que
  julgar, descarrega os pendentes como antes. O `Finished` do handshake continua indo antes do veredito (também no Node).
  Prova: fixture `native-tls/tls_identity_before_data.ts` (ids `native_tls_identity_before_data`, `_o2`): servidor que conta bytes de
  aplicação + cliente cujo `checkServerIdentity` rejeita (escreve antes do handshake e no `secure`) => 0 bytes; cliente que aceita
  => 22. Sem a correção o servidor recebia 23 bytes do cliente rejeitado. Igual ao Node no Linux arm64 (celular). Teste:
  `test-https-client-checkServerIdentity`.
- `tls` -> `https` (`tls/runtime/index.ts`, `_destroy`): quando o transporte falha primeiro (lookup que falha), o `close` do transporte
  já estava na fila à frente do tick do `error` do TLSSocket, e o `close` do TLS saía antes do `error`; além disso `_hadError` do
  TLSSocket não era marcado. O cliente HTTP (`http/runtime/client.ts`, handler de `close`) via `_hadError === false` e emitia
  "socket hang up" (ECONNRESET) antes do ENOTFOUND. Agora `_hadError = true` quando há erro e o `close` do TLS leva um tick a mais
  depois do `close` do transporte: ordem do Node (`error`, depois `close` com `hadError` true). O mecanismo foi deduzido do código e
  confirmado pelo teste (`test-http-dns-error` passa), sem instrumentação separada do enfileiramento.
- Não validado no macOS (tudo medido no Linux arm64 musl, celular). `pfx`/PKCS#12 continua não implementado.

## 246) tls: `createServer`/`TLSSocket` validam argumentos; `checkServerIdentity` com IP inválido; ALPN pela ordem do servidor; `ca` do servidor completa a cadeia (2026-12-11)

- `tls.createServer('str')`/`new tls.Server(5)` (`tls/runtime/index.ts`, ctor de `__ntsc_tls_Server`): não validavam `options`. Agora
  `ERR_INVALID_ARG_TYPE` ("options" ... of type object), como o Node (`undefined`/`null`/objeto/função passam).
- `new tls.TLSSocket(x)` (ctor): qualquer objeto virava um `net.Socket` novo. O Node embrulha o `x` em `JSStreamSocket`, cujo
  `stream.pause()` lança `TypeError: stream.pause is not a function` para o que não é stream; agora lança o mesmo.
- `tls.checkServerIdentity` (`__ntsc_tls_checkServerIdentity`): `IP Address:8.8.8.0/24` entrava na lista com o texto cru; o
  `canonicalizeIP` do Node dá `undefined` (entrada vazia na mensagem, nunca casa). Agora entra vazio.
- ALPN do servidor (`tls/runtime/core/tls13/server-handshake.ts`, `parseClientHello`): escolhia o primeiro protocolo do CLIENTE que o
  servidor suporta; OpenSSL (`SSL_select_next_proto(server, client)`) usa a ordem do SERVIDOR. Servidor [a,b,c] x cliente [c,b,e]: `b`.
  Só existe o caminho TLS 1.3 (não há TLS 1.2 no servidor).
- `options.ca` do servidor (`__ntsc_tls_secure_context`): era só validado. Quando `cert` traz só a folha, os certificados de `ca` que a
  emitem (até a raiz) são anexados à cadeia enviada (auto-chain do OpenSSL). Sem `ca`, o cliente que confia só na raiz falha
  com UNABLE_TO_VERIFY_LEAF_SIGNATURE.
- Prova: fixtures `native-tls/tls_alpn_server_order.ts` e `tls_server_ca_completes_chain.ts` (ids `native_tls_alpn_server_order`,
  `native_tls_server_ca_completes_chain`, +`_o2`), iguais ao Node no Linux arm64 (celular); matriz registrada à mão. Não validado no macOS.
- Continuam fora: chave EC de servidor, retomada TLS 1.2 (`newSession`/`resumeSession`), PKCS#12.

## 247) http2: `setLocalWindowSize` com `recv_reduction` do nghttp2; mensagem `ERR_INVALID_ARG_TYPE` "of type object" (2026-12-11)

- `session.setLocalWindowSize(n)` com `n` menor que a janela atual (`http2/runtime/core/engine.ts`): a janela local era trocada e
  `state.localWindowSize` (`recvWindow - effectiveRecv`) caía para `n` (20); o Node devolve 65535. O nghttp2
  (`nghttp2_adjust_local_window_size`) não encolhe o que o par ainda enxerga: `local_window_size` cai, `recv_window_size` recebe o mesmo
  delta negativo e `recv_reduction` o acumula. Agora o engine tem `recvReduction` e faz o mesmo; ao crescer, gasta primeiro os bytes
  recebidos sem WINDOW_UPDATE, depois a redução, e só o resto vai num WINDOW_UPDATE. `effectiveLocalWindowSize` continua `recvWindow`.
  O ramo de crescimento com bytes já recebidos é reconstituído de memória do nghttp2 (não do fonte); o caso sem dados recebidos
  (o dos testes) fica igual ao anterior.
- `__ntsc_http2_expected` (`http2/runtime/util.ts`): usava só `string|number|boolean|function|object` minúsculos como "of type" e tratava
  `Object` como classe ("an instance of Object"). O `ERR_INVALID_ARG_TYPE` do Node (`kTypes` em `internal/errors.js`) aceita `Function`/`Object`
  como "of type function/object", e quando há classes na lista o `object` vira a última classe (`string,Object,URL` -> "of type string or an
  instance of URL or Object"). Não havia helper comum em `native:errors` para listas de tipos; a implementação ficou só no http2.
- Prova: fixture `native-http2/set_local_window_size.ts` (ids `native_http2_set_local_window_size`, `_o2`), igual ao Node no Linux arm64
  (celular), diferente antes; testes `test-http2-createserver-options`, `test-http2-createsecureserver-options`,
  `test-http2-client-setLocalWindowSize`. Matriz registrada à mão. Não validado no macOS.
- `test-http2-client-jsstream-destroy` (cliente h2 sobre `Duplex` JS) continua travando; diagnóstico em `.cache/coord/triagem-http2-jsstream.md`.

## 245) Dois miscompiles silenciosos: captura com nome de função de topo; alias `const` do import default de `native:assert` (2026-12-11)

- **Captura homônima** (`llvm/emitter/context.ts`, `inferVarType`, caso `MemberAccess`; `expr.ts`, `getClassLiteralForNode`): o hint de forma de
  `_env` guarda, para um parâmetro capturado, o IR `Identifier <param>` escrito no escopo que CRIOU o registro (`lexical-scopes.ts`,
  `enterScope`); a closure o lia reavaliando o `Identifier` no PRÓPRIO escopo. Com função de topo homônima (qualquer módulo: o `name` de
  `tls/runtime/core/tls/x509.ts` entra em todo programa com tls/https) `"a1 " + name` imprimia `a1 [function]`; com `const` numérico de
  topo homônimo, um callback capturado ou string virava número (`nan`). Agora `inferVarType` só segue valor de hint de `_env` que significa
  o mesmo em qualquer escopo (literais, `isScopeIndependentHintValue`); `Identifier`/expressão = `unknown`, e a coerção em tempo de execução
  decide. O retorno de `_env.k(...)` e a classe de `_env.k` (`new`) também deixaram de resolver o nome do hint no escopo do leitor.
  Prova: fixture `language_capture_homonym_toplevel` (+`_o2`; concatenação, template, `typeof`, `==`, método, callback, const numérico,
  `new`, dois níveis, variável de laço e de `catch`): vermelha antes (`a1 [function]`, `a2 [function]!`, `nan!`, `lim nan/3`), igual ao Node
  depois em O0 e O2 (Linux arm64, celular). Residual: hints de parâmetro vindos do chamador (`functionParamShapeHints`) têm a mesma forma
  (valor escrito no escopo do chamador) e não foram tocados; sem repro.
- **Alias de módulo nativo** (`optimizer/resolve-singleton-pass.ts`): o default de `native:assert` é a função `ok`; `assert.equal(...)`
  só funciona porque o pass troca o RECEPTOR (compile-time) pela função de runtime, casando o uso pelo símbolo do import. Um alias
  (`const a: typeof assertModule = assertModule`, na forma de `tests/node/common/fixtures-tls-connect.ts`) era outro símbolo: `a.ok(false)`
  chamava uma propriedade da função (`attempted to call non-function`, sem lançar) e as asserts de 17 testes tls ficavam desativadas.
  Agora o pass segue `const x = <singleton>` (cadeia, no mesmo arquivo ou exportado e importado, inclusive renomeado) e reescreve os usos do
  alias; arquivos que não importam o módulo só são varridos pelos nomes dos aliases. O que não dá para rastrear vira ERRO de compilação:
  o singleton passado como argumento cujo tipo contextual tem os membros (`function f(a: typeof assertModule)`), campo de objeto
  (`{ m: assert }`, `{ assert }`), elemento de array, `return`, `export default`, atribuição ou `let`. Callback (`list.forEach(check)`) e
  chamada pelo alias (`a(false)`) continuam valendo. Vale também para `native:u32` e `native:crypto` (mesmo pass). Namespace
  (`import * as`) e módulo do próprio programa já funcionavam (objeto literal), só o default de `native:assert` perdia os membros.
  Prova: fixture `native_module_alias/index.ts` (+`_o2`) igual ao Node; matriz avulsa no celular (alias, argumento e campo de default,
  namespace e módulo próprio): só o default falhava e agora alias funciona e argumento/campo são rejeitados.
  Efeito nos testes tls (celular): `test-tls-peer-certificate` deixou de dizer `non-function` e falha por `AssertionError` real (chave EC no
  servidor, `error:1E08010C:DECODER`); `test-tls-client-verify` e `test-tls-server-verify` seguem iguais ao Node com as asserts valendo.
- Revisão com asserts valendo (2026-12-11): `test-tls-min-max-version` e `test-tls-set-ciphers` NÃO são alias: o `assert`/`tls` do
  `fixtures-tls-connect.ts` resolvem (`typeof assert.ifError`, `tls.connect` = function, repro no celular). O `non-function` do
  min-max vem de `inspect(new Error()).split('\n')[2].replace(...)` (linha 23 do porte): `inspect` de um Error no ntsc devolve 1 linha
  (7 caracteres, sem stack), então `[2]` é `undefined` e chamar método nele não lança (diz `attempted to call non-function` e segue),
  depois `reading 'length'`; é limite de `native:util` `inspect` + chamada de método em `undefined` sem TypeError, fora do pass. O
  `set-ciphers` não compila por `Unresolved identifier: String` (`ciphers instanceof String`, linha 33 do porte, emitter `expr.ts` ~5643);
  as mensagens `binding de import de topo common em 3 modulos` são AVISOS de colisão de escopo (nota `module-scope-collision`; viram erro só com
  `NTSC_STRICT_TOPLEVEL_SYMBOLS=1`), aparecem também em programas que compilam e não vêm do pass.
- Chamada direta entre módulos (2026-12-11, `assert is not a function`): NÃO era o pass. `import { assert } from "./lib.ts"` de uma declaração
  que o plano de colisão renomeou (`assert__<módulo>`) ganhava o prelúdio `const assert = assert__<módulo>;` no módulo importador, um segundo slot
  de topo `assert` declarado só quando esse módulo roda; no escopo plano o `assert` NATIVO de outro módulo (`common/crypto.ts`, chamado no
  carregamento) resolvia para esse slot ainda vazio. Reproduz sem alias nenhum (função própria `assert` no lugar). Correção
  (`runtime/module-p1.ts`, `buildImportBindingPrelude`): import nomeado sem `as` de declaração renomeada não gera o `const` (as referências já
  nomeiam a declaração renomeada). Fixture `native_module_alias` ganhou `early.ts` e a chamada direta (`assert(x)`, `assert(x, msg)`,
  `assert.ok`, `assert.strictEqual`, callback) entre módulos; IGUAL ao Node em O0 e O2. O alias renomeado no import e a chamada direta no mesmo
  arquivo já funcionavam. `test-tls-min-max-version` agora falha só em `inspect(new Error())` sem stack (`reading 'length'`).
- Limites: contexto sem tipo (`any`/`unknown`) ou fluxo por `let`+função não são detectados além dos casos listados; só o macOS e o x86_64
  não foram validados (tudo no Linux arm64 musl, celular).

## 249) http2: sessão de servidor sobre socket TLS nunca ligava o `onData` (`'stream'` não disparava) (2026-12-11)

- Sintoma: `test-http2-client-jsstream-destroy` travava; o `TLSSocket` do servidor recebia os bytes (24, 9, 25, ALPN `h2`), `'session'` disparava, mas
  `'stream'`/`'request'` nunca. Repro instrumentado: `.cache/coord/h2fix2/p1.ts`.
- Causa (hipótese confirmada): `Http2Session` (`http2/runtime/session.ts`, construtor) adia `setup()` até `secureConnect` quando
  `socket.connecting || secureConnecting`. O socket TLS de SERVIDOR chega a `'secureConnection'` com `secureConnecting === true`
  (`tls/runtime/index.ts:651` liga; `:1064` só desliga para cliente) e nunca emite `secureConnect`: o engine não era criado (`__ntsc_engine === null`
  200 ms depois; no Node `secureConnecting` é `false` ali).
- Correção em http2: só sessão de cliente espera conectar; sessão de servidor sempre nasce de um transporte já estabelecido e faz `setup()` já.
- Pendência (fora do escopo http2): o `TLSSocket` de servidor deveria zerar `secureConnecting` ao fim do handshake, como o Node.

## 248) Chamada de não-função lança `TypeError` (antes imprimia e seguia) (2026-12-11)

- **Antes.** O Call dinâmico de closure (`emitter/expr.ts`, ramo `Call` genérico) testava "é referência e é função"; no ramo de falha
  chamava `ntsc_trap_not_function`, que escrevia `[runtime] attempted to call non-function` e DEVOLVIA `undefined`: o programa seguia
  com lixo, `try/catch` não via nada e asserts ficavam sem efeito (visto em `test-tls-min-max-version`, `inspect(new Error()).split('\n')[2].replace`).
  Não havia decisão registrada de manter: o trap nasceu como placeholder (docs 65, 120, 245 só relatam o sintoma).
- **Agora.** O teste de função é o mesmo (sem custo no caminho feliz); só o ramo de falha mudou. Invariante: chamada de não-função nunca
  retorna. O call site carrega em `arg0` uma string estática `"<callee> is not a function"` (forma de Node para cadeias simples:
  `b.go`, `a.b.c`, `f(...).g`, `(intermediate value)`), construída só no ramo frio. O helper (`runtime-core.ts`) aloca um `TypeError`
  (`name`, `message`, `instanceof TypeError` por `__builtin`), grava em `_ntsc_exception_value` e faz longjmp no handler vivo; sem handler
  vivo cai em `ntsc_trap_uncaught_exception` (exit 1, com `native:process` o caminho `uncaughtException`). Programa sem nenhum
  `try/throw` (nem em runtime tecido) não tem handler a procurar: escreve `TypeError: value is not a function` em stderr e `exit(1)`.
- **Mapa.** Único emissor da mensagem antiga: `runtime-core.ts` (`trapNotFunction`); único chamador: `expr.ts` (Call dinâmico). Os
  `emitInvokeClosure*` (thunks de `bind`/construtor/apply) chamam closures que o próprio emitter criou e não testam função.
- **Limites.** (a) Receptor `undefined`/`null` (`parts[2]!.replace(...)`): a leitura da propriedade devolve `undefined` e cai neste trap,
  então a mensagem é `parts[2].replace is not a function`/`... [...]`, não "Cannot read properties of undefined (reading 'replace')";
  o tipo e o lançamento batem com o Node, a mensagem não. Distinguir pediria guardar o receptor em slot em todo método dinâmico
  (custo no caminho feliz), não feito. (b) Os argumentos são avaliados antes do lançamento (no Node, com receptor undefined, o erro vem antes
  dos argumentos). (c) Leitura de propriedade de `undefined`/`null` (`u.x`) segue devolvendo `undefined` em silêncio: mecanismo
  diferente (muitos pontos de leitura inline e `ntsc_get_property`, que devolvem undefined por contrato); mudar é decisão de ABI, só diagnosticado.
  (d) Não validado: macOS, x86_64, armv7 (só Linux arm64 musl, celular).
- **Prova.** Fixture `call_non_function_throws.ts` (matriz `language_call_non_function_throws` e `_o2`), igual ao Node em O0 e O2.

## 250) tls: `secureConnecting` do socket de servidor; `ALPNCallback` do servidor (2026-12-11)

- `secureConnecting` (`tls/runtime/index.ts`, `__ntsc_handshake_done`): o ctor liga a flag (`:653`) e só o cliente a desligava (em `onConnectSecure`),
  então o socket de servidor chegava a `'secureConnection'` com `true` (Node: `false`). Agora o servidor a desliga ao fim do handshake, antes de
  `'secure'`/`'secureConnection'`. Fecha a pendência do §249. Os demais estados (`connecting`, `encrypted`, `authorized`) já eram iguais ao Node.
- `ALPNCallback({ servername, protocols })` do servidor: antes ignorado (ALPN ficava `false`). `parseClientHello` guarda a oferta do cliente
  (`offered`); `ServerHandshake.selectProtocol` roda uma vez, depois da escolha de certificado/SNI e só se o cliente ofereceu ALPN (como o
  `alpn_select_cb` do OpenSSL). `undefined` envia o alerta fatal `no_application_protocol` (120) e falha com `ERR_SSL_NO_APPLICATION_PROTOCOL`
  (o cliente vê `ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL`); valor fora da oferta é `ERR_TLS_ALPN_CALLBACK_INVALID_RESULT` (TypeError, via
  `tlsClientError`; o cliente vê ECONNRESET); exceção do callback vira o erro do handshake sem embrulho. `createServer({ ALPNCallback, ALPNProtocols })`
  lança `ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS`. O callback é síncrono, como no Node. Só TLS 1.3 (não há TLS 1.2 no servidor).
- Limite: o `ALPNCallback` só vale no `tls.Server` e em socket de servidor feito à mão com a opção; contextos de `addContext` não têm o seu.
- Prova: fixtures `native-tls/tls_server_secure_connecting.ts` e `tls_alpn_server_callback.ts` (ids `native_tls_server_secure_connecting`,
  `native_tls_alpn_server_callback` e `_o2`), iguais ao Node; régua `test-tls-alpn-server-client` passa.

## 251) http2 `respondWithFile`/`respondWithFD`: valor recebido da opção inválida; `util.inspect` de Error com propriedades; FIFO travando a régua (2026-12-11)

- **`test-http2-respond-file-errors` / `-fd-errors`.** Primeira divergência do Node: `ERR_INVALID_ARG_VALUE` de `options.offset|length|statCheck`
  saía sem `code`, porque a mensagem era montada com `__ntsc_errors_received(x).replace("type ", "")` (`http2/runtime/session.ts`,
  `__ntsc_http2_check_file_options`) e a chamada `.replace` sobre esse retorno lançava `TypeError: __ntsc_errors_received(...).replace is not a function` (causa de a
  chamada falhar no runtime tecido não investigada; o caminho foi removido). Além disso o formato estava errado: o Node escreve `util.inspect(valor)` (`Received true`), não
  `boolean (true)`. Agora usa `__ntsc_util_inspect` (`native:util`, tecido pelo import). Fixture `native-http2/respond_file_errors.ts`
  (ids `native_http2_respond_file_errors` e `_o2`), igual ao Node. Limite: `Symbol` guardado em `unknown` chega ao `inspect` como objeto
  (`[object Object]`, Node: `Symbol(test)`): a identidade do símbolo se perde ao passar por `__ntsc_http2_copy_headers`/slot `unknown`;
  não corrigido aqui (representação de símbolo, é do compilador).
- **`util.inspect(new Error("x"))`.** O ts-native NÃO tem stack trace (o objeto de erro é `[message, name, __builtin]`, sem `stack`), então não há
  frames para imprimir e nenhum frame foi inventado. Antes `inspect` devolvia só `[Error: x]` e descartava as propriedades próprias. Agora segue a
  rota do Node para `stack` sem frames: `[Name: message]` (colchetes, como o Node faz quando `stack` não tem `\n    at`) seguido das chaves
  próprias, sem `name`/`message`/`stack`, no layout normal de objeto (`[HttpError: boom] { code: 'E_BOOM' }`), em `util/runtime/index.ts`
  (`__ntsc_util_format_value`, `base` em `__ntsc_util_reduce`). Fixture `native-util/inspect_error.ts` (`native_util_inspect_error`, `_o2`): o Node
  a recebe com `stack = String(error)`, para cair no mesmo ramo. Limite: propriedade posta dinamicamente num `Error` embutido (`e.code = ...`
  num `new Error` cru, como o runtime faz em `__ntsc_errors_with_code`) não aparece em `Object.keys`; só campos declarados de subclasse aparecem.
  **Custo de stack real:** `stack` precisa de nome de função e linha por frame (tabela de símbolos/DWARF no binário + captura no `new Error`
  via desenrolar da pilha, `_Unwind_Backtrace`/`backtrace`) e um campo novo no layout do erro (mexe em `runtime-core.ts` e ABI); é decisão
  de compilador/ABI, só diagnosticado.
- **FIFO (`test-http2-respond-file-error-pipe-offset`, `-with-pipe`): só diagnosticado.** Medido: o processo fica em `openat` com `wchan=wait_for_partner` (FIFO sem par). O travamento não é do http2: `fs.open`/`fs.writeFile`
  do runtime de `fs` são síncronos (`__ntsc_fs_open` chama `__ntsc_fs_openSync` e só então entrega o callback), e `open(fifo, "w")` bloqueia até
  existir leitor. O teste abre o lado de escrita no mesmo processo, no fim do módulo, antes de o laço de eventos rodar; o leitor (o `respondWithFile`
  do handler) só nasceria depois. Corrigir exige `open` assíncrono de verdade (thread/`O_NONBLOCK` + poll) no `features/fs`, fora do escopo.

## 252) net: validação de porta, opções de `listen`, `socket.server` após o close, `host`/`port` do erro de família (2026-12-11)

Régua de net no celular (2026-12-11, log em `.cache/coord/2026-12-11-nos/net-full.log`; parou em `test-net-write-connect-write` por falta de memória): 144 testes rodaram, 135 passam no Node, 108 no nativo. Quatro causas de runtime corrigidas em `packages/ts-native-compiler/src/features/net/runtime/index.ts`, cada uma com fixture comparada ao Node (`native-net/net_port_validation`, `net_listen_options_validation`, `net_socket_server_after_close`, `net_invalid_address_family_error`):

- `test-net-connect-options-port`: `NaN` e porta fracionária passavam (`NaN < 0` é falso) e `connect`/`listen` rejeitavam string `0x..` (hexadecimal, como o `+port` do Node).
- `test-net-server-listen-options`: `listen(null|undefined)` rejeitava (Node sorteia a porta); opções sem porta/path/fd e `listen(false)` não lançavam `ERR_INVALID_ARG_VALUE`; `port` com `path` ignorava a porta. A mensagem mostra `{ ... }` para objetos (sem `util.inspect` de objeto na runtime).
- `test-net-pingpong`: `socket.server` era zerado ao fechar (Node mantém), então `socket.server.close()` no `'close'` quebrava. A contagem de conexões ficou em `__ntsc_owner`.
- `test-net-options-lookup`: `ERR_INVALID_ADDRESS_FAMILY` sem `host`/`port`.

Diagnosticadas, NÃO corrigidas (fora de `features/net`):

- `test-net-large-string`: `"あ".repeat(n).length` valia 3n no nativo (§260, corrigido).
- `test-net-server-listen-path`: `listen({ path, readableAll, writableAll })` precisa de `chmod` do socket unix; falta primitiva em `features/process/runtime/tcp.ts`.
- Módulos ausentes (7): `cluster` (5), `tty` (1), `perf_hooks` (1).
- `test-tls-client-default-ciphers` / `test-tls-set-ciphers` (tls, NÃO são regressão de net): medido com a checagem de porta do `connect` desfeita, o erro `ERR_MISSING_ARGS` é o mesmo (o bloco é do HEAD). `tls.connect()` sem argumentos (`features/tls/runtime/index.ts:1753`) cai no `net.connect` sem criar o contexto antes e não passa pelo `tls.createSecureContext` substituível, que o teste espera ver lançar `Done`; o `set-ciphers` nem compila (`Unresolved identifier: String`, `test-tls-set-ciphers.ts:33`).
- Lacunas de declaração (`packages/ts-native-types`, outro agente; ver `.cache/coord/gaps-rodada2.md`): `Socket._handle`, `setKeepAlive`/`setNoDelay` não declarados, `listen({fd})`, `Server.address()` string|AddressInfo, lookup custom, `error.errors`, blockList.

## 253) `ts-native-types`: segunda rodada de lacunas de declaração de http/http2/tls (2026-12-11)

- Contexto: lista `.cache/coord/gaps-rodada2.md`. Regra mantida (§240): o d.ts só declara o que o runtime já faz; objeto falso no lugar de classe (duck typing) não é lacuna.
- Declarado em `packages/ts-native-types/index.d.ts`:
  - `http2.connect`: `AuthorityLike` aceita `null` em `protocol/hostname/host/port` (o resultado de `url.parse` serve). Runtime: `http2/runtime/index.ts:236-251` lê o authority por nome e trata `null` como ausente.
  - `Http2ServerResponse.req: Http2ServerRequest | null`. Runtime: `http2/runtime/compat.ts:299` (`req: unknown`, só atribuído em `:314`).
  - `http2.createSecureServer` com `allowHTTP1`: três sobrecargas. `allowHTTP1?: false | undefined` mantém o par `Http2ServerRequest/Response`; `allowHTTP1?: boolean` entrega `InstanceType<Request> | IncomingMessage` e `InstanceType<Response> | ServerResponse`, porque o `http/1.1` negociado vai para o servidor HTTP/1 (`http2/runtime/index.ts:88-91`). O listener distingue por `instanceof`.
  - `tls.createSecureContext` (export nomeado) ganhou a sobrecarga `SecureContextInputOptions` (`ciphers?: string | null`; `null` = lista padrão, `tls/runtime/index.ts:2286-2290`). É tipo de ENTRADA: `SecureContextOptions.ciphers` (o que se LÊ) continua `string | undefined`, e o membro `tls.createSecureContext` do objeto default fica só com o tipo de leitura, senão `tls.createSecureContext = function(options?: SecureContextOptions)` (test-tls-client-default-ciphers) deixa de ser atribuível (parâmetros contravariantes; testado, método com sobrecarga também falha).
- REMOVIDO por mentir: `Http1IncomingMessage` e `Http1ServerResponse` em `ServerSessionOptions`. O runtime do http2 não os lê (o servidor HTTP/1 só lê `IncomingMessage`/`ServerResponse`, `http/runtime/server.ts:359-360`), então a opção não fazia nada. Sem grep em outro teste.
- Não declarado (runtime não aceita ou não existe):
  - `ServerResponse` construtor com `{ method, httpVersionMajor, httpVersionMinor }` e `assignSocket(Writable)`: o runtime tipa `req: IncomingMessage` e lê `socket._httpMessage !== null` (`http/runtime/server.ts:124-150`); um `Writable` tem `undefined` ali e cai em `ERR_HTTP_SOCKET_ASSIGNED` no primeiro uso. Duck typing (classe C): http-outgoing-message-write-callback, http-server-response-standalone ficam sem resolver.
  - `Agent.addRequest(req)` com `{ getHeader }`: o runtime usa `onSocket`, `reusedSocket`, `timeout` e escreve `__ntsc_request_options` (`http/runtime/agent.ts:17-23`). Duck typing: http-addrequest-localaddress.
  - `OutgoingHttpHeaders` com `null`: o runtime transforma `null` em `"null"` (`http2/runtime/util.ts:105-106`), como o Node, mas o `null` do teste só vinha da anotação do `__proto__: null`. Não foi declarado; os dois testes (http2-response-splitting, http2-multiheaders-raw) usam `Record<string, string | number>` / `Record<string, string>` com `{}` (linha `// Adaptation:`).
  - `TLSSocket.getSharedSigalgs`: `grep getSharedSigalgs packages/ts-native-compiler/src/features/tls/runtime/index.ts` não acha nada; o runtime só valida a opção `sigalgs`. Falta de runtime: tls-set-sigalgs.
  - `Http1IncomingMessage`/`Http1ServerResponse`: falta de runtime (acima); http2-https-fallback-http-server-options continua com erro de tipo.
- Testes que zeraram: http2-response-splitting, http2-multiheaders-raw, http2-create-client-connect, http2-compat-serverresponse, tls-connect-secure-context (usa o `createSecureContext` nomeado), http2-https-fallback (porte: unions no listener, `onSession` com contexto explícito no lugar de `bind/call`, `JSON.parse<Reply>`).
- Regressão de tipos (sonda no celular, 40 testes de http, https/tls, net e http2 com zero erro antes): 40/40 com zero erro depois, inclusive tls-client-default-ciphers, tls-set-ciphers, http-set-header-chain e http2-compat-serverresponse-headers-after-destroy.

## 254) Leitura `o[0]` de objeto cai em `getIndex` e dá `undefined`; import renomeado pelo plano e não pela convenção de nome (2026-12-11)

- **Bug (`llvm/emitter/runtime-core.ts`, `emitFallbackPropertyRead`, ramo de índice literal).** Com índice literal inteiro e receptor de tipo
  desconhecido, o emitter chamava `ntsc_get_index`, que só lê `Array`: qualquer outro valor de heap devolvia `undefined`. O objeto de
  tagged template com `${x}` (`{"0":..,"1":..,length,raw}`) e `{ "0": x }` só liam certo quando o hint de forma do parâmetro (`functionParamShapeHints`)
  já tinha sido registrado pelo chamador na ordem de emissão; com o chamador numa closure (`describe/it`), `console.log(strings[0])` imprimia
  `undefined` (fixture `tagged_template_basic`). Agora, com índice literal inteiro canônico (`0`, `7`; não `0.5`/`"01"`) e receptor não-`array`, o código testa
  em tempo de execução: heap `Object` lê a propriedade de nome `String(índice)` (rótulo estático, sem conversão em runtime) por
  `ntsc_get_property`; array, string, função e não-referência seguem `getIndex` como antes. Custo: 5 instruções no caminho de receptor desconhecido; receptor inferido `array` não muda.
  Prova: `tagged_template_basic` igual ao Node em O0 e O2 (Linux arm64, celular); antes `undefined` em lugar de `hello-`.
- **Limites (não corrigidos).** `strings.length` de um template tagged devolve a CONTAGEM de propriedades do objeto (`4`; Node `2`) e
  `strings.raw.length` `3` (Node `2`): o literal ainda é um objeto com a chave `length`, não um array com `raw`. Índice DINÂMICO
  (`strings[i]`) é rejeitado no strict (`acesso dinâmico por chave só é permitido com chave literal`) e, fora dele, segue por `getIndex`
  (só `Array`). Tagged template com paridade total pede um objeto-array com propriedade nomeada (decisão de ABI), ver §8.
- **`typed_invalid_optional_return`** não é bug: é fixture de erro esperado (`compileFails`, TS2322) e nunca gera binário.
- **Heurística de nome trocada por consulta ao plano** (`runtime/module-p1.ts`, `buildImportBindingPrelude`): o `import { f }` sem `as`
  cujo alvo foi renomeado pela colisão cross-módulo pulava `const f = f__m` reconhecendo o rename pelo prefixo `f__`. Agora
  `isDeclarationRenamedByPlan` resolve o símbolo (alias incluído) e exige que o nó de nome da declaração seja `f` e que o próprio
  `renamedDeclarations` lhe dê exatamente o nome de runtime do export; `export { g as f }` (declaração `g`) e uma função que se chame
  legitimamente `f__x` não são mais confundidas. `native_module_alias` (+`_o2`) igual ao Node nos dois níveis.
- **Matriz.** `native_module_alias` e `_o2` agora esperam também `early true`, `direct threw threw no throw`, `members threw threw no throw`,
  `shared threw` (a extensão `early.ts` da fixture), com a saída real do Node.

## 255) Quatro fixtures "divergentes do Node" não são bug; `.replace` sobre retorno de `native:*` em runtime tecido (2026-12-11)

- **`function_default_parameters`, `toplevel_collision_exported_homonyms`, `_ffi_handle`, `_imported_private`.** Nativo (Linux arm64, celular) imprime
  exatamente o esperado pela matriz em O0 e O2. A "divergência" é só do Node: os imports são sem extensão (`./x_a`) e o Node falha com
  `ERR_MODULE_NOT_FOUND` antes de executar (saída vazia, exit 1), mesmo com o loader `register-native.mjs`. A `_ffi_handle` ainda usa
  `native:ffi`, que o Node não roda. A matriz compara por `stdoutIncludes`, não por Node; nenhuma é regressão de `buildImportBindingPrelude`
  nem de `optimizer/resolve-singleton-pass.ts`. Sem mudança de código.
- **`.replace` sobre retorno de `native:*` em runtime tecido (CORRIGIDO).** `__ntsc_errors_received(x).replace("type ", "")` em
  `http2/runtime/session.ts` lançava `replace is not a function`. `__ntsc_errors_received` devolve `string` em todos os ramos
  (`errors/runtime/index.ts:30-58`) e o padrão em código de usuário funciona. Causa: em fonte de runtime o import `native:*` é `any`
  (curinga), então o receptor é `any`; o despacho dinâmico (`__ntsc_string_method_dynamic`) só ligava com
  `dynamicMethods = hasNativeString && usesDynamicStringMethods(program)`, que varre só os fontes do USUÁRIO e exige `import "native:string"`
  dele; a chamada ficava como leitura de propriedade numa string. Correção: `collectRuntimeCapabilitiesFromRuntimeSources`
  (`features/string/index.ts`) varre os runtimes EFETIVAMENTE tecidos (`usesDynamicStringMethodsInRuntime`, `features/string/resolve-pass.ts`)
  e marca `manifest.nativeString.dynamicMethods` (novo campo, `runtime/capability-types.ts`); `runtimeModules` tece `runtime/dynamic.ts`
  e `transformStatements` liga o despacho quando ele está tecido. Prova (celular, O0): com uma edição TEMPORÁRIA (desfeita, `cmp` igual ao
  Mac) trocando `__ntsc_util_inspect(options["offset"])` por `__ntsc_errors_received(...).replace("type ", "")` em `session.ts`,
  `native-http2/respond_file_errors.ts` dava `TypeError | undefined | ...replace is not a function` antes e
  `ERR_INVALID_ARG_VALUE | The property 'options.offset' is invalid. Received boolean (true)` depois. Custo: o `.s` de hello world
  (`console.log("oi")`) e o de `"oi".toUpperCase()` com `import "native:string"` ficam idênticos antes/depois (o binário só difere no caminho de saída).
  Varredura: 23 usos de `).método(` nos runtimes; os receptores são `"" + x`, string tipada ou helper do próprio módulo, nenhum retorno `any` de `native:*`.

## 256) tls: `createSecureContext` com um só tipo de entrada; autenticação de cliente, `getSharedSigalgs`, chave EC e PKCS#12 seguem sem runtime (2026-12-11)

- Corrigido (só tipo, `packages/ts-native-types/index.d.ts`): `createSecureContext` tinha dois tipos. O export nomeado aceitava `ciphers: null` (`SecureContextInputOptions`), o membro do objeto default `tls.createSecureContext` não (§253). Agora os dois usam `SecureContextInputOptions` (entrada); `SecureContextOptions` (leitura) não mudou. O membro do objeto default é declarado como MÉTODO (`createSecureContext(options?): SecureContext`), não como propriedade de tipo função: parâmetros de método são bivariantes, então `tls.createSecureContext = function(options?: SecureContextOptions)` (test-tls-client-default-ciphers) continua atribuível. `test-tls-connect-secure-context` voltou à forma do Node (`tls.createSecureContext`, sem import nomeado). Tipos: zero erro em tls-client-default-ciphers, tls-set-ciphers, tls-connect-secure-context, tls-alpn-server-client, tls-client-verify, tls-server-verify, https-simple, https-strict (celular).
- `test-tls-client-auth` (não corrigido; custo muito acima de 100 linhas). Primeira divergência: o cenário "Request cert from TLS1.2 client that doesn't have one" espera `pair.server.err.code === 'ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE'` e recebe `undefined`. Causa: `requestCert` do servidor é ignorado (só `createSecurePair` o copia, `tls/runtime/index.ts:2513`; nenhum CertificateRequest/Certificate de cliente em `core/tls13/**`, o `kind === 13` de `server-handshake.ts:97` é a extensão signature_algorithms, não a mensagem), `maxVersion: 'TLSv1.2'` é aceito e a conexão segue em TLS 1.3 (não há TLS 1.2), e o teste usa `ec10` como identidade de cliente (chave EC: não há assinatura ECDSA, `core/tls/p256.ts` só tem `verifyEcdsaP256Sha256`, `:304`). Faltam: CertificateRequest no `server-flight.ts`, Certificate+CertificateVerify do cliente em `client-handshake.ts`, verificação da cadeia do cliente com `ca` do servidor (`trust-chain.ts` já verifica cadeia de servidor), ECDSA P-256 de assinatura, alertas `certificate_required`/`ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE` e TLS 1.2 para os cenários de `maxVersion`. Custo estimado: 600+ linhas e um marco próprio; sem isso `requestCert: true` é declarado e aceito mas não faz nada (lacuna de honestidade conhecida).
- `TLSSocket.getSharedSigalgs()` (não implementado, não declarado). Custo estimado 300+ linhas. `parseClientHello` só verifica se há `0x0804` (`server-handshake.ts:100-103`) e descarta o resto da lista; a opção `sigalgs` é validada (`index.ts:2387-2390`) mas não entra na oferta do cliente (`hello.ts:75-76` fixa `0x0403`, `0x0804`) nem no filtro do servidor; o servidor só assina `rsa_pss_rsae_sha256` (`server-handshake.ts:235`). A lista "em comum" do Node depende da lista configurada do servidor (padrão do OpenSSL) e da ordem de preferência, nada disso existe aqui, e `test-tls-set-sigalgs` ainda precisa de `requestCert` (agent2 como cliente) e de RSA-PSS SHA384/SHA512 e ECDSA. Um método que devolvesse só a interseção com `0x0804` mentiria sobre o resultado do Node.
- Chave EC de servidor (`error:1E08010C:DECODER routines::unsupported` em test-tls-peer-certificate, test-tls-no-rsa-key): `__ntsc_tls_private_key` (`index.ts:124-139`) só lê `PRIVATE KEY` RSA e `RSA PRIVATE KEY`; chave `EC PRIVATE KEY`/PKCS#8 EC cai no `throw` da linha 139. Para aceitar é preciso ler SEC1/PKCS#8 EC, validar que combina com o certificado (`server-identity.ts` só aceita `cert.keyType === "rsa"`), assinar `ecdsa_secp256r1_sha256` no `server-flight.ts` (sem assinador P-256 em `core/tls/p256.ts`, só verificação) e anunciar `0x0403` no CertificateVerify do servidor (`server-handshake.ts:235` fixa `0x0804`). Assinador em tempo constante é a parte cara: ~300 linhas mais teste contra o Node; não é "só decodificar".
- PKCS#12 (test-tls-invalid-pfx, test-tls-legacy-pfx): `pfx`/`passphrase` só são copiados (`index.ts:1599`), nunca lidos. Exige parser PFX (DER: AuthenticatedSafe, SafeBags, MAC), derivação PBKDF/PBES2 (PKCS#12 KDF, PBKDF2) e cifras (3DES/RC2 no legacy.pfx, AES no moderno) e HMAC, sem nada disso em `core/tls/crypto.ts`; o `legacy.pfx` ainda precisa de RC2-40, que não existe. Custo estimado 500+ linhas e fixtures próprias; `test-tls-invalid-pfx` espera a mensagem do OpenSSL para `cert-without-key.pfx`.
- Não validado: macOS. Sem mudança de runtime neste item: sem fixture nova nem linha de matriz.

## 257) `Object.keys` de `Error` embutido ignorava as propriedades acrescentadas (`e.code = ...`) (2026-12-11, CORRIGIDO)

- **Sintoma.** Num `new Error`/`TypeError`/`RangeError` cru, `e.code = "E_X"` (e `Object.assign(new Error(..), { code })`) lia de volta e
  respondia a `"code" in e`, mas `Object.keys(e)` dava `[]` e `util.inspect(e)` imprimia `[Error: x]` sem as chaves (o limite anotado no §251).
  A escrita já ia certo: `ntsc_set_property` acrescenta a chave ao descritor do erro (`ntsc_object_add_key_runtime`).
- **Causa.** `__ntsc_json_object_keys_api` (`emitJsonObjectKeysHelper`, `llvm/emitter/runtime-core.ts`) só lia o descritor de `HeapKind.Object`;
  um `HeapKind.Error` caía em "sem chaves". Corrigido: para `HeapKind.Error` lê o mesmo descritor pulando as três chaves ocultas do layout
  (`ERROR_OBJECT_KEYS` = message, name, `__builtin`; no Node `message`/`name` são não enumeráveis), via contagem menor e deslocamento no slot -32 do frame.
  Sem custo para programa que não usa (o helper só é emitido com `JSON.stringify` ou `Object.keys`); `console.log("oi")` com mesmo tamanho (74680 bytes, O0 e O2).
- **Fixture** `language/error_own_properties.ts` (`language_error_own_properties`, `_o2`): `Object.keys`, `in`, leitura, `Object.assign`, `TypeError`, `RangeError`,
  sobrescrita e `inspect`, IGUAL ao Node em O0 e O2.
- **Limites.** (1) Instância de `class X extends Error` ainda lista `message` e `name` em `Object.keys` (a base `__ntsc_Error` do prelúdio os grava como campos
  comuns; no Node `message` é não enumerável e `name` só é próprio se o programa o atribui); separar exige marca de "não enumerável" no descritor. (2) `JSON.stringify(error)`
  é rejeitado pelo modo Strong (fora do subset canônico), então não foi comparado. (3) Testes novos: `features/string/dynamic-string-methods-runtime.test.ts` (unitário puro)
  cobre o §255 (`usesDynamicStringMethodsInRuntime`), e `toplevel_collision_imported_private` (+`_o2`) entrou na matriz.

## 259) `ts-native-types`: lacunas de declaração de `native:net` (2026-12-11)

- Regra mantida (§240, §253): o d.ts só declara o que o runtime faz. Das ~14 falhas de compilação de net que não eram de outro módulo (`native:cluster/tty/perf_hooks`), só UMA era lacuna de declaração real.
- Declarado: `ListenOptions.reusePort?: boolean`. Runtime: `net/runtime/index.ts` (`listen` lê `reusePort` e liga `__ntsc_tcp_listen_reuse_port()`), `process/runtime/tcp.ts:349,386` (`SO_REUSEPORT`).
- Corrigido no teste (porte, linha `// Adaptation:`): test-net-autoselectfamily (`error.errors!`, `errors` é opcional em `ErrnoException`), test-net-pipe-connect-errors (variável do `catch` é `unknown`; `code` lido depois de estreitar). Os dois zeraram em tipo e passam na régua.
- Fora da meta (`tests/node/out-of-scope.json`): `node-internal` test-net-after-close, -connect-keepalive, -connect-nodelay, -server-keepalive, -server-nodelay, -socket-setnodelay (opção `handle`), -socket-write-after-close, -timeout-no-handle (todos giram em `Socket._handle`/`Server._handle`); `strong-dynamic` test-net-binary (`eval` indireto; `net.Server()` sem `new`) e test-net-connect-custom-lookup-non-string-address (o `lookup` devolve `string[]`, violação deliberada do contrato de `LookupFunction`).
- NÃO declarado (falta de runtime, custo):
  - `listen({ fd })` (test-net-listen-fd0): `Server.listen` aceita `fd >= 0` mas IGNORA o fd e escuta na porta 0 (`net/runtime/index.ts:~1360`); o Node responde EINVAL/ENOTSOCK assíncrono. Custo: adotar um descritor existente (`listen(2)` num fd dado + validar socket), ~40 linhas e uma ponte em `process/runtime/tcp.ts` (fora do escopo desta tarefa).
  - `blockList` em `connect`/`createServer` (test-net-blocklist, test-net-server-blocklist): nenhum código lê a opção. Além disso `BlockList` do runtime só compara string exata: `addRange`/`addSubnet`/`type` e `check` por faixa/CIDR/família estão DECLARADOS mas NÃO implementados (declaração que mente; dívida). Custo: ~80 linhas (máscara IPv4/IPv6, faixas, `ERR_IP_BLOCKED` no connect, `drop` no accept).
  - `Server[Symbol.asyncDispose]` (test-net-server-async-dispose): o compilador não tem `Symbol.asyncDispose` nem nome de membro computado em classe.
  - `Socket.setNoDelay`/`setKeepAlive`: declarados, mas o runtime aceita e IGNORA (`index.ts:1150-1156`, retorno `this`); `setsockopt` existe só em `process/runtime/tcp.ts:327` (helper `__ntsc_tcp_set_option`), fora do escopo; os testes de keepalive/nodelay são `node-internal` de qualquer jeito.
  - `Server.address()` `string | AddressInfo | null` está certo (pipe devolve string); test-net-server-blocklist deve usar `(server.address() as AddressInfo)` quando o `blockList` existir.
- Regressão de tipos (sonda no celular, 28 testes com zero erro antes: 15 net, 5 http, 3 https, 5 tls): 28/28 com zero erro depois.

## 260) `string.length` e indexação contavam BYTES UTF-8, não unidades UTF-16 · 2026-12-25 (CORRIGIDO)

`"ação".length` dava 6 (Node: 4), e `charAt`, `slice`, `indexOf`, `split("")`, `padStart` e outras, 27 de 35 operações com texto fora do ASCII, contavam ou
partiam caracteres em bytes. Agora `length` e toda posição da API de string são em unidades UTF-16, como no JavaScript.

- **Como.** O texto continua guardado em UTF-8. A string guarda as duas contas: bytes em `+24` e unidades em `+32` ([VALUE_ABI.md](VALUE_ABI.md)). Iguais só no
  texto ASCII, e nesse caso posição e byte são o mesmo número, sem conta nenhuma. Fora do ASCII, o runtime guarda a última posição que achou
  (`__ntsc_string_seek`), e varrer um texto do começo ao fim continua linear.
- **Metade solta de um par.** `"🙂".charAt(0) + "🙂".charAt(1)` é `"🙂"`, e cada metade tem o valor do Node em `charCodeAt`, na ordem, em `JSON.stringify`
  (`\ud83d`) e em `JSON.parse`. A string leva uma marca (flag 2), e só com ela nos dois lados a concatenação procura metades para juntar. Ao sair do
  programa (console, arquivo, rede, processo, C, Java) a metade vira U+FFFD; `encodeURIComponent` lança URIError.
- **Medido** contra o compilador de antes, em O2 no arm64: 20 operações com ASCII, de −72% (`split("")`) a +0,2% de instruções. Fora do ASCII o acesso por
  posição passou a custar mais, porque antes lia um byte e agora acha a letra: `charCodeAt` 2,5 vezes, `charAt` 1,4 e `slice` 3,9.
- **Provas:** `native_string_utf16` (35 operações, 7 textos), `native_string_surrogates`, `native_string_surrogates_out` (arquivo e soquete), `native_string_positions` e `native_string_units_api` (expressão regular, JSON, URL, URI, argumento de
  processo), iguais ao Node em arm64 e x86_64, O0 e O2. Limites: §433.

## 263) Guarda contra bomba de fork na régua do Node (2026-12-11, IMPLEMENTADO)

- **Incidente (duas vezes no dia).** Teste que relança o interpretador (`spawn/execFile/fork(process.execPath | process.argv[0] | process.argv0, ['--flag'])`)
  vira bomba de fork no nativo: `execPath` é o próprio teste, que ignora a flag e se relança sem fim. `test-tls-cli-min-max-conflict`
  (`process.argv[0]`) derrubou o celular de testes (1.600 processos, carga 1.400); `ulimit -u` não segura (roda como root). A lista manual do §236 tinha 2 testes.
- **Guarda estática** (`scripts/node-compat/out-of-scope.ts`): o PRÓPRIO arquivo do teste (sem comentários; `tests/node/common` não conta) que cita
  `execPath`, `argv0`, `execArgv`, `process.argv[0]`/`.at`/`.shift` ou `const [x] = process.argv` é `execpath-interpreter` automático, sem estar no JSON
  (entrada manual tem precedência). Falso positivo aceito, falso negativo não. Achados em `test-{http,https,http2,net,tls,dns}*`: 24 (http 5,
  http2 4, net 1, tls 14); 2 ficam de fora por `EXECPATH_SAFE` (lidos: usam `execPath` só como arquivo a servir/ler, sem spawn: `test-http2-respond-with-file-connection-abort`,
  `test-http2-tls-disconnect`), 22 pulados (2 já eram do §236). `--include-out-of-scope` NÃO os reativa; só `--allow-self-spawn` (PERIGOSO, nunca em host compartilhado).
- **Guarda dinâmica** (`scripts/node-compat/guarded-run.ts`, usada pela régua para tudo que executa): grupo de processos próprio (`detached`), morto inteiro no
  timeout e no fim; o binário compilado é amostrado a cada 500 ms (Linux `/proc/*/cmdline`, macOS `pgrep -f`) e, com mais de 40 cópias, todas morrem por pid, o binário
  é apagado e o teste falha como `fork-bomb`. Não cobre bomba mais veloz que a amostra no intervalo, nem o runner morto por SIGKILL.
- Teste leve: `bun test scripts/node-compat/out-of-scope.test.ts` (detecção + contagem de processos; não importa o compilador).

## 262) `for (const ch of s)` sobre string iterava `undefined` (2026-12-11, CORRIGIDO)
- **Causa.** `lowerIterationStatement` (`parser/lower.ts`) emitia `forOf` genérico e o emitter (`statements-loops.ts`, caminho de array) o reescreve como `items.length` / `items[index]`;
  numa string isso lê índice de string (sem elemento), então cada passo dava `undefined` (ou `uncaught exception` conforme o uso). Só Map/Set/typed array tinham protocolo próprio.
- **Correção.** Quando o tipo estático do iterável é `string` (estreitado, nunca `any`), o lowering gera um `for` sobre os intrínsecos nativos inlinados `byteLength`/`byteAt`/`slice`: o
  byte líder dá 1 a 4 bytes por passo (code point, independente de como `length` conta, §260); o cursor avança antes do corpo (`continue` sem update) e o fim é limitado a `byteLength`.
  Custo zero: nenhum runtime novo; `console.log("oi")` O0 = 86336 bytes antes e depois. Sem mudança de IR nem de símbolo.
- **Medido** (celular, O0 e O2, contra o Node): `fixtures/checks/language/for_of_string.ts` IGUAL (literal, variável, retorno de função, `string | undefined`, closure, `break`/`continue`/label, aninhado, vazia, 2/3/4 bytes).
- **Vizinhos NÃO alterados** (relato): `Array.from("abc")` ASCII ok, não ASCII itera por byte (`�`); `[...s]` lança `uncaught exception` (via `__ntsc_array_append`, runtime em `features/`); `const [a, b] = "xy"` dá `undefined`;
  `split("")` iterava por byte (§260, corrigido); `new Set("aab")` exige `native:set` e `Set<T>` no Strong. Alinhá-los pede um iterador de code point no runtime de string (`features/string`).

## 258) tls: `requestCert` do servidor parava de mentir (recusa em vez de aceitar sem autenticar); `maxVersion` < TLSv1.3 segue aceito (2026-12-11)

- **Problema (segurança).** `requestCert: true` era aceito e ignorado: `core/tls13/**` não tem CertificateRequest nem recebe Certificate/CertificateVerify do cliente. Um servidor `requestCert: true` (rejectUnauthorized padrão `true`) emitia `secureConnection` para QUALQUER cliente; quem tratava "conectou" como "autenticado" aceitava todos. Medido contra o Node (celular, `fixtures/checks/native-tls/tls_client_cert_request.ts`): cenário A (sem certificado do cliente) o Node falha no servidor (`tlsClientError ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE`) e o cliente recebe `ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED`; o nativo conectava.
- **ATUALIZAÇÃO (§265): a recusa abaixo foi SUBSTITUÍDA pela autenticação de cliente de verdade (Fase 2 feita); `ERR_TLS_CLIENT_CERT_UNSUPPORTED` e `refuseClientCertificate` deixaram de existir.** O texto a seguir é o histórico da Fase 1.
- **Corrigido (Fase 1).** `ServerHandshake.refuseClientCertificate` (`core/tls13/server-engine.ts`): com `requestCert` verdadeiro e `rejectUnauthorized !== false` (opções do servidor ou do socket feito à mão, `__ntsc_tls_requires_client_certificate`), a resposta ao ClientHello é o alerta `certificate_required` (116) e a falha `ERR_TLS_CLIENT_CERT_UNSUPPORTED` ("ts-native does not support client certificate authentication yet") em `tlsClientError`; nunca há `secureConnection`. Cobre `tls.Server`, `https.createServer` e `http2.createSecureServer` (todos passam as opções do usuário ao `ServerContext`) e `createSecurePair`. Com `requestCert` e `rejectUnauthorized: false` o socket conecta, `authorized` é sempre `false` e `authorizationError = 'UNABLE_TO_GET_ISSUER_CERT'` (igual ao Node para cliente sem certificado). Invariante: `authorized` do lado servidor nunca é `true` (nenhum certificado de cliente é verificado).
- **Divergências do Node que ficam (de propósito, fail-closed).** (1) Cliente COM certificado (cenário C do Node: `authorized=true`, `peerCN=agent1`) também é recusado; com `rejectUnauthorized:false` ele conecta, mas `getPeerCertificate()` no servidor é sempre `{}` e `authorizationError` é `UNABLE_TO_GET_ISSUER_CERT` (Node: `DEPTH_ZERO_SELF_SIGNED_CERT`/subject real). (2) `key`/`cert` no `tls.connect` são aceitos e ignorados (nenhum Certificate de cliente é enviado); um servidor que os exija recusa pelo item acima. (3) A fixture não compara com o Node nestes cenários: `stdoutIncludes` fixa a recusa do nativo (matriz `native_tls_client_cert_request`/`_o2`); as linhas E/F/H da fixture imprimem o que ainda diverge e NÃO são fixadas.
- **ATUALIZAÇÃO (§498): os cenários E e F agora são iguais ao Node; TLS 1.2 é negociado.** O parágrafo a seguir é histórico.
- **Aberto (até o §498): `maxVersion`/`minVersion`/`secureProtocol` abaixo de TLSv1.3.** Aceitos e a conexão segue em TLS 1.3 (cenário E: Node negocia `TLSv1.2`, nativo `TLSv1.3`; cenário F: Node falha com `ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION`, nativo conecta). Não é buraco de autenticação (a versão negociada é a mais forte), mas `getProtocol()` mente. NÃO foi trocado por erro porque derrubaria testes que passam hoje e usam `maxVersion: 'TLSv1.2'` de forma legítima: test-tls-client-reject-12, test-tls-client-renegotiation-limit, test-tls-destroy-stream, test-tls-net-socket-keepalive-12 (e `secureProtocol: 'TLSv1_2_server_method'` em test-tls-alert e `tls_secure_context_checks`). Decisão do dono: aceitar o desvio, ou lançar erro e remover esses testes da lista de passando.
- **Fase 2 (autenticação de cliente RSA em TLS 1.3): FEITA no §265.** Desenho original: (a) `server-flight.ts` envia CertificateRequest (tipo 13, contexto vazio, extensão signature_algorithms `0x0804`) entre EncryptedExtensions e Certificate, ~40 linhas; (b) `server-engine.ts` passa a esperar Certificate (11), CertificateVerify (15) e Finished do cliente, com transcript hash estendido, ~120 linhas; (c) verificação da cadeia do cliente contra `ca` do servidor com `trust-chain.ts` e da assinatura RSA-PSS sobre o contexto "TLS 1.3, client CertificateVerify" (`core/tls/` já tem a verificação RSA), ~80 linhas; (d) `client-handshake.ts` responde Certificate/CertificateVerify com a chave RSA do `tls.connect` e Certificate vazio sem ela, ~100 linhas, mais `getPeerCertificate`/`authorized` no servidor (~40). Total ~380 linhas, mais a chave EC do cliente (sem assinatura ECDSA em `p256.ts`) que precisa de erro claro. `test-tls-client-auth` ainda exige TLS 1.2 e ec10, então não passaria só com isso.
- **Achados da medição.** (1) `test-tls-server-verify` "passa" por `common.skip('node compiled without OpenSSL CLI.')` (exit 0): não há `openssl` no celular, nenhum assert roda; `test-tls-client-verify` passa de verdade mas só testa o cliente verificando o servidor (o servidor dele não liga `requestCert`). Nenhum teste da régua cobria `requestCert` no servidor. (2) `test-tls-cli-min-max-conflict` é bomba de fork no nativo (`execFile(process.argv[0], ...)` relança o próprio binário): nunca entrar em filtro de régua.
- Não validado: macOS; `ts-native-types` deve revisar o d.ts de `requestCert`/`maxVersion` (documentar "ts-native recusa" ou remover), fora do escopo aqui.

## 261) `native:net`: `BlockList` de verdade, `setNoDelay`/`setKeepAlive` com `setsockopt`, `listen({ fd })` (2026-12-11, IMPLEMENTADO no Linux; macOS sem prova)

Três itens do §259 que "aceitavam e ignoravam". Fixtures comparadas com o Node no celular (igual em O0 e O2) e na matriz com `_o2`: `native-net/net_blocklist`, `net_socket_options`, `net_listen_fd` (`native_net_blocklist`, `native_net_socket_options`, `native_net_listen_fd`).

- **`BlockList` (`net/runtime/index.ts`, classe `__ntsc_net_BlockList`)**: `addAddress`/`addRange`/`addSubnet` (IPv4 e IPv6, `family` em qualquer caixa), `check`, `rules`, e os erros do Node (`ERR_INVALID_ADDRESS`, `ERR_OUT_OF_RANGE` do prefixo, `ERR_INVALID_ARG_VALUE` "must come before end", `ERR_INVALID_ARG_TYPE`). Modelo: tudo vira 16 bytes (IPv4 = `::ffff:a.b.c.d`), então um endereço IPv4 e a forma mapeada casam entre si; **exceção medida no Node**: faixa cujo limite não é mapeado nunca casa com endereço da outra família (`addRange("::", "ffff::", "ipv6")` não bloqueia `check("1.1.1.1")`, mas bloqueia `check("::ffff:1.1.1.1", "ipv6")`), enquanto sub-rede `::/0` bloqueia IPv4. `check` de texto que não é endereço da família é `false`, sem lançar. `rules`: endereços (sem repetição) primeiro, depois faixas e sub-redes do mais novo ao mais velho, sem remover repetidas (o Node também não), como o Node; **divergência**: o Node ordena os endereços por hash (irreproduzível), aqui é a ordem de inserção (a fixture imprime no máximo um endereço). `rules` é campo (reconstruído a cada `add*`), não getter: a classe declarada lê `rules` como slot (um getter devolvia lixo e dava SIGSEGV). Só `string` nos argumentos (o `SocketAddress` como argumento, o `addAddresses`/`addCIDR`/`remove*`/`clear` do Node 22.22 não existem).
- **Opção `blockList`**: `connect` (validada no construtor do `Socket`: "must be an net.BlockList") falha com `ERR_IP_BLOCKED` ("IP(x) is blocked by net.BlockList"); um endereço: depois de `'connectionAttempt'`, sem `'connectionAttemptFailed'`; vários (`autoSelectFamily`): `'connectionAttemptFailed'` de cada um, sem `'connectionAttempt'`, `AggregateError` com o código do primeiro. `createServer({ blockList })`: **o Node NÃO emite `'drop'` por blockList** (net.js `onconnection`, lido no binário), só fecha o par; o enunciado dizia `drop`, seguimos o Node (a fixture prova que `'drop'` não dispara). O teste vem depois do `maxConnections`, pula AF_UNIX e fecha quando o par não tem IP (fail-closed). `__ntsc_net_connect` repassa `blockList`/`noDelay`/`keepAlive`/`keepAliveInitialDelay` ao construtor (o objeto filtrado antes os perdia em silêncio).
- **`setNoDelay`/`setKeepAlive`**: `process/runtime/tcp.ts` `__ntsc_tcp_set_no_delay`/`__ntsc_tcp_set_keep_alive` (`TCP_NODELAY`; `SO_KEEPALIVE` e, com atraso > 0, `TCP_KEEPIDLE` + `TCP_KEEPINTVL=1` + `TCP_KEEPCNT=10`). Os valores são lembrados no `Socket` (`setNoDelay()` sem argumento é `true`; atraso em ms truncado a segundos como `~~(ms/1000)`) e aplicados em `__ntsc_apply_options` depois do connect e do accept; o servidor repassa suas opções a cada socket aceito. **Prova do efeito: `strace -f -e trace=setsockopt` do binário nativo e do `node` na mesma fixture dá a mesma sequência** (NODELAY, KEEPALIVE, KEEPIDLE, KEEPINTVL, KEEPCNT, e `[0]` ao desligar); o Node não expõe getter, então a fixture só prova encadeamento e ausência de erro. O Node 22.22 também aceita `interval`/`count` em `setKeepAlive` (objeto ou 3º/4º argumento): não implementado, não declarado.
- **`listen({ fd })`**: o `fd` ganha de `port`/`path` (como `net.js` 2599) e `__ntsc_tcp_listen_fd` classifica o descritor com `__ntsc_tcp_guess_handle`: arquivo, TTY, número fechado ou fracionário é `EINVAL` assíncrono em `'error'` (`listen EINVAL: invalid argument`, sem endereço), pipe falha no `listen(2)` com `ENOTSOCK` (Linux 88, macOS 38; `__ntsc_tcp_enotsock()`), e um socket TCP é **adotado** de verdade (sonda avulsa no celular: `socket(2)` via ffi, `listen({ fd })`, `address()` com porta > 0, um cliente conecta e recebe os dados; não está na matriz porque o Node não dá fd de socket para comparar). Limites: socket AF_UNIX dado por fd é `EINVAL` (o servidor não teria o caminho para `address()`); o Node responde `EEXIST` se o fd já pertence a outro servidor do processo, aqui o fd seria dividido (não detectado).
- **Declarações** (`packages/ts-native-types/index.d.ts`, só net): `blockList?: BlockList` em `ServerOptions` e `TcpSocketConnectOpts`, `fd?: number` em `ListenOptions`. `test-net-server-blocklist` ganhou `server.address() as AddressInfo` (`// Adaptation:`, §259). Régua: `test-net-blocklist` e `test-net-server-blocklist` passam; os outros 5 testes de `keepalive`/`nodelay`/`listen-fd0` seguem `node-internal` (giram em `_handle`).
- **Regressão (celular, `--jobs=2`)**: net (`connect-options-port`, `server-listen-options`, `pingpong`, `options-lookup`, `keepalive`, `settimeout`, `eaddrinuse`, `allow-half-open`, mais `server-listen-options-signal` pelo filtro) 9/9 `ntsc ok`; `http` `client-encoding` e `chunked-304` ok; `tls` `client-verify` ok. Tipos (`terr.ts`): `net-pingpong`, `net-keepalive`, `net-server-listen-options`, `net-connect-options-port`, `http-client-encoding`, `tls-client-verify`, `net-blocklist`, `net-server-blocklist`: 0 erro.
- **NÃO validado (macOS)**: `tcp-os.macos.ts` `__NTSC_TCP_IPPROTO_TCP=6`, `TCP_NODELAY=1`, `SO_KEEPALIVE=0x0008`, `KEEPIDLE=0x10` (`TCP_KEEPALIVE`) e `ENOTSOCK=38` lidos do cabeçalho do SDK, sem executar; `KEEPINTVL`/`KEEPCNT` ficaram `0` no macOS (o libuv do macOS não foi observado: a rotina só liga o idle). Android usa as constantes do Linux (medidas no celular Linux arm64: `1 9 4 6 5 6`), sem rodar no Android. `process/README.md` (fora do escopo) não lista os novos símbolos; `ABI_SYMBOLS.md` lista.

## 264) Todo consumidor de iterável sobre `string` itera por code point (2026-12-11, CORRIGIDO)
- **Causa.** O §262 só tratou `for...of`. `[...s]` / `f(...s)` (`lowerSpreadList`) liam a string por índice via `__ntsc_array_append`; `const [a, b] = s` lia `s[0]`, `s[1]` (sem elemento: `undefined`); `new Set<string>(s)` e `Array.from(s)` caíam no ramo de string do runtime, que andava por `charAt`.
- **Correção (uma só decodificação).** `__ntsc_string_code_points(text): string[]` (`features/array/runtime/index.ts`, lead byte dá 1 a 4 bytes; independe de `length`, §260). O lowering (`parser/lower.ts`: `lowerIterationSource`) a aplica quando o tipo estático é `string` (`parser/string-iterable.ts`, o mesmo predicado usado pela varredura de capacidade): spread em array e em chamada, `new Set(s)` e padrão de array (`lowerPatternBinding`, com resto). `Array.from(s, fn)` usa o mesmo helper dentro do runtime (vale também para `any`). O `for...of` voltou a ser inline (§266 item 4).
- **Custo.** `console.log("oi")` não tece nada novo (sem `__ntsc_string_code_points` no .s). Programa que usa a string como VALOR (padrão/`new Set`/spread) tece o runtime de array; `for...of` de string não tece nada (inline, §266 item 4); até o §573, alocava um texto por letra.
- **Medido** (celular, O0 e O2, contra o Node): `fixtures/checks/language/string_spread_destructure.ts` IGUAL (antes: `[...s]` e `[a,b]=s` vazios/`undefined`, `new Set("あいあ").size` 4, `f(...s)` `++`), `for_of_string.ts` IGUAL; 34 fixtures de `language/` (spread/destruct/array/for/iter/string/rest + `call_non_function_throws`, `tagged_template_basic`, `error_own_properties`) IGUAL em O0.
- **Não alterado / relato.** Tipo `any`/união aberta: segue o comportamento dinâmico (só `Array.from` e o ramo de string de `Set` no runtime). Atribuição por padrão `[a, b] = s` (não declaração) continua por índice. `new Set(s)` agora é reconhecido por símbolo (§266 item 5). Os dois achados sem relação com string (`Math.max(...xs)` e `entries()`) foram corrigidos no §266.


## 267) `native:https`/`native:http`: `destroySoon` em stream sem ele, `ALPNProtocols`/`ALPNCallback` do Server (2026-12-11, CORRIGIDO em parte)
- **Causa 1 (parser por stream).** `https.request({ createConnection })` e `https.createServer` sobre um stream que não é `net.Socket` (ex.: `duplexPair`) terminavam com `TypeError: socket.destroySoon is not a function`, derrubando o processo antes de qualquer `mustCall`; `insecureHTTPParser` e `maxHeaderSize` JÁ chegavam ao parser (client.ts `initialize`, server.ts `initialize`). Node: `if (typeof socket.destroySoon === 'function') socket.destroySoon(); else socket.end()` (client.ts `__ntsc_http_response_on_end`, server.ts `__ntsc_http_res_on_finish`). Corrigido; vale também para `native:http`.
- **Causa 2 (`ALPNCallback`).** O `Server` do https não guardava `ALPNProtocols` (Buffer da lista ALPN; `http/1.1` por padrão; `undefined` com callback) nem `ALPNCallback`, e aceitava as duas opções juntas. Agora: campos como no Node e `ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS` (https/runtime/index.ts); tipos `ALPNProtocols?`/`ALPNCallback?` em `native:https` `Server` (opcionais: `this: Server` em `listen` continua atribuível). Node 22 NÃO valida callback que não é função no https (medido): igual.
- **`highWaterMark` (test-https-hwm) NÃO corrigido: causa no tls.** `https.request({ highWaterMark })` chega a `tls.connect`, que cria o `TLSSocket` sem a opção (`__ntsc_tls_connect` monta `{ isServer, allowHalfOpen, ALPNProtocols, secureContext, signal }` e o construtor do `TLSSocket` faz `super({ allowHalfOpen })`); o `IncomingMessage` lê `socket._readableState.highWaterMark` (incoming.ts:66), então vale 64 KiB. Correção em `features/tls/runtime/index.ts` (outro agente): passar `highWaterMark: options["highWaterMark"]` no `new TLSSocket` de `__ntsc_tls_connect` e no `super({ allowHalfOpen, highWaterMark })` do construtor. Fixture pronta, ainda diferente do Node: `fixtures/checks/native-https/https_highwatermark.ts` (`hwm 128000 -> 65536`, esperado `128000`; `0` idem).
- **`test-https-argument-of-creating`.** Tipagem resolvida (0 erros); o teste usa `mustNotMutateObjectDeep` (`WeakMap`/`Proxy`), e o compilador responde `Unresolved identifier: WeakMap`. Lacuna de linguagem, fora do https; o runtime está provado pela fixture `https_server_alpn.ts`.
- **`test-https-client-resume` (diagnóstico, não implementado).** O runtime de tls só EMITE tickets: o servidor manda dois NewSessionTicket aleatórios opacos (`__ntsc_send_session_tickets`, tls/runtime/index.ts ~1166), o cliente só os repassa como `session` (`__ntsc_post_handshake`) e `isSessionReused()` é sempre `false` (~1443); não existe a opção `session` no connect, extensão `pre_shared_key`/`psk_key_exchange_modes`, nem chave de ticket em uso (`ticketKeys` é só guardado). Retomada TLS 1.3 exige: (1) servidor cifrar estado do ticket (resumption secret, suíte, ALPN/SNI, idade) com `ticketKeys` e decifrar/validar no ClientHello; (2) `resumption_master_secret` na key schedule (client-handshake.ts:354 e server-flight.ts:269 usam early secret de zeros); (3) cliente: oferecer PSK com binder (HMAC sobre o transcript parcial), ler `selected_identity`, early secret = PSK; (4) `isSessionReused`, cache do Agent (`_sessionCache`, hoje vazio). Custo estimado: ~300–400 linhas em `core/tls13` + ~100 no runtime, mais fixture contra o Node; mudança sensível de segurança (binder, expiração, anti-replay), merece plano próprio.
- **`test-https-agent-constructor` (diagnóstico).** O teste chama `https.Agent()` sem `new` (o `Agent` do Node é função-construtora antiga). Aqui `Agent` é `class` TS, que não é chamável sem `new` (TypeError em runtime). Proposta: manter (seguro/tipado: a chamada sem `new` é um legado que o `.d.ts` não deveria permitir) e registrar o teste como adaptação para `new https.Agent()` ou como fora de escopo; suportar chamada exige "classe chamável" no compilador (fora do escopo desta tarefa).
- **Medido** (celular, contra o Node, O0 e O2): `https_parser_options.ts` e `https_server_alpn.ts` IGUAL (antes: processo morria em `destroySoon`); régua: `test-https-insecure-parse-per-stream` e `test-https-max-header-size-per-stream` passam a ok.

## 266) Variável capturada como receptor, spread em chamada de builtin, `entries()` de array, getter × campo declarado, `for...of` de string inline, `new Set` por símbolo (2026-12-11, CORRIGIDO)
- **0. `_env.0.<nome> is not a function`** (`test-https-agent-additional-options`, `-unref-socket`). Causa: a leitura de variável capturada é `MemberAccess(_env, slot)`; os passes que ligam o uso ao fonte por posição (`optimizer/native-typed-receiver.ts` `sourceExpressionOf`, `optimizer/resolve-singleton-pass.ts` `singletonPath`) esperavam `Identifier`, perdiam o tipo do receptor e o `assert.strictEqual` / `iter.next()` virava chamada de propriedade do registro. Correção: `IRMemberAccess.capturedBinding` (nome da variável, preenchido em `parser/lexical-scopes.ts`), lido pelos dois passes. Segundo defeito: `.next()` de iterador de `Map` nunca foi ligado (`NATIVE_TS_MAP_INTRINSICS.iterNext`, `features/map/resolve-pass.ts`). Fixture `captured_native_receiver.ts` IGUAL em O0/O2; régua https `additional-options`, `unref-socket`, `simple`, `strict` ok. `test-https-agent-constructor` (`https.Agent()` sem `new`, o Node aceita) segue aberto em `features/https`, não tocado.
- **1. Spread em chamada de builtin.** Antes: `Math.max(...[3,9,4])` `NaN` (a intrínseca lia `args=[lista]` como um argumento), `new C(...a)` erro de lowering, `String.fromCharCode(...c)` `Unresolved identifier: String`, `console.log(...a)` `[object Array]`; `push(...)`, função de aridade fixa e com rest já eram iguais. Correção: `lowerSpreadGlobalCall` (`Math.max/min` -> `__ntsc_math_max_list/min_list` do runtime de array, `String.fromCharCode` com `spreadArgs`), `lowerNewArguments` (`new` com `spreadArgs`, o emitter já tratava), `emitSpreadOutput` em `llvm/emitter/runtime-console.ts` (lista escrita elemento a elemento; `console.log("%s", ...xs)` não aplica formato a lista dinâmica). Fixture `spread_call_builtins.ts` IGUAL em O0/O2.
- **2. `arr.entries()/keys()/values()`** lançavam `uncaught exception` (faltavam em `ARRAY_METHOD_TO_RUNTIME`). Agora `__ntsc_array_entries/keys/values` (instantâneo, não visão viva; aloca). Vizinho: método direto sobre `[...xs]` (`[...a].join(",")`) falhava porque `member-source.ts` classificava o receptor (um `Call` no IR) como folha; corrigido. `Object.entries` já era igual. Fixture `array_entries_for_of.ts` IGUAL em O0/O2.
- **3. Getter lido como slot.** Mecanismo: `propertyAccessor` (`parser/lower.ts`) decide slot × acessor pela declaração que o checker vê no ponto de leitura; um tipo que declara `rules` como propriedade lê um slot que uma classe com `get rules()` não tem (lixo/SIGSEGV). Repro de usuário: interface com `readonly rules` e classe estrutural com `get rules()` (`implements` é recusado no Strong). Correção: ERRO de compilação em `parser/accessor-field-divergence.ts` (chamado em `src/index.ts`) onde o valor entra no tipo (declaração, argumento, retorno). Só o programa do usuário; os runtimes tecidos NÃO são verificados (o caso do §261 contra o `.d.ts` não é pego aqui). Fixture `getter_vs_declared_field.ts` deve falhar a compilação (fora da matriz: o modo `compile` não tem asserção de falha); cobertura em `parser/accessor-field-divergence.test.ts`.
- **4. `for...of` de string inline de novo** (`lowerStringCodePointLoop`, `parser/lower.ts`): zero alocação, zero runtime tecido; a largura vem de `codePointWidth`, gêmea de `__ntsc_string_code_points` (comentário nos dois). Prova: `.s` de `for (const ch of "aあ😀")` sem `string_code_points` nem `__ntsc_array`, em O0 e O2. `for_of_string` e `string_spread_destructure` IGUAL em O0/O2.
- **5. `new Set(s)` por símbolo** (`isBuiltinSetConstructor`, `parser/string-iterable.ts`). Classe de usuário `Set` o Strong já proíbe; prova pelo alias `import { Set as Unique }`: antes `size 8`/`has false false false`, depois `3`/`true true false` (`set_alias_string.ts`).
- **Regressão (celular, O0)**: 50 fixtures de `language/` (spread/destruct/array/for/iter/string/rest/class/getter/accessor/math + `call_non_function_throws`, `tagged_template_basic`, `error_own_properties`) 50/50 IGUAL. Régua: `http` `client-encoding`, `chunked-304`; `net` `blocklist`, `pingpong`; `tls` `client-verify`: ok.
- **NÃO validado**: macOS; `console.log("oi")` antes/depois em bytes (sem como reconstruir o "antes"; hoje 74680 B e sem símbolo novo no `.s`); runtimes tecidos contra campo declarado.

## 265) tls: autenticação de cliente por certificado RSA em TLS 1.3 (Fase 2 do §258, 2026-12-11, FEITO; EC no §269, TLS 1.2 no §498)

- **O que existe agora.** Servidor com `requestCert` envia CertificateRequest (`signature_algorithms` = só `rsa_pss_rsae_sha256`, `core/tls13/server-flight.ts`, entre EncryptedExtensions e Certificate; o voo passou a ter até 7 registros) e espera Certificate, CertificateVerify e Finished do cliente (`server-flight.ts` `consumeClientFinished`, máquina de estados em `core/tls13/server-client-auth.ts`, aceita as mensagens em um ou vários registros). Transcript: o CertificateVerify do cliente cobre até o Certificate do cliente; o Finished do cliente cobre também Certificate e CertificateVerify; as chaves de aplicação saem do transcript até o Finished do SERVIDOR (inalterado). Cliente (`client-handshake.ts`): ao receber CertificateRequest responde Certificate (o `cert`/`key` do `tls.connect` ou do contexto, carregados só nesse momento via `__ntsc_tls_client_identity`; vazio sem certificado) e CertificateVerify RSA-PSS, todos selados pelo MESMO `Tls13Traffic` do Finished (um objeto novo por mensagem reusaria o nonce 0); a retenção dos registros até o veredito de confiança do servidor permanece (um servidor não confiável nunca recebe o certificado). Chave EC no cliente: com o item 6 (abaixo) `tls.connect` já lança `ERR_OSSL_UNSUPPORTED` ao criar o contexto; `ERR_TLS_CLIENT_CERT_KEY_UNSUPPORTED` cobre o resto (chave que não carrega ou não casa com o certificado, ao chegar o CertificateRequest). Sem ECDSA não há assinatura; nunca se envia lixo.
- **Semântica do Node (medida no celular, `tls_client_cert_request.ts`).** O Node NÃO aborta o handshake por cadeia inválida: `SSL_VERIFY_PEER` com callback que sempre continua; só a falta de certificado com `rejectUnauthorized` falha DENTRO do handshake (alerta `certificate_required`, servidor `ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE`, cliente `ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED`). Cadeia inválida com `rejectUnauthorized`: o handshake termina, o servidor `destroy()` sem erro (`onServerSocketSecure`) e `tlsClientError` é `ECONNRESET` ("socket hang up"); o cliente vê `secureConnect` e nada mais. `rejectUnauthorized:false`: `authorized=false`, `authorizationError` = código do OpenSSL (`UNABLE_TO_GET_ISSUER_CERT` sem certificado, `DEPTH_ZERO_SELF_SIGNED_CERT` autoassinado, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` CA errada), `getPeerCertificate()` com subject real. O nativo faz o mesmo (`__ntsc_handshake_done`, ramo do servidor); o veredito da cadeia reusa `__ntsc_tls_verify_chain` (o do cliente) contra `ca`/loja padrão, sem nome de host, mais EKU: certificado com EKU sem `clientAuth` dá `INVALID_PURPOSE` (`ekuClientAuth` novo em `x509.ts`).
- **Invariante de segurança.** `authorized` só é `true` com `ServerHandshake.clientAuthenticated`, que o `ClientAuth` só liga com certificado apresentado, cadeia aceita pelo juiz E assinatura do CertificateVerify verificada com a chave do certificado. Assinatura inválida, esquema diferente de `0x0804`, folha não RSA, ordem errada (Finished antes do CertificateVerify, CertificateVerify sem Certificate) e erro de parsing encerram o handshake (sempre, também com `rejectUnauthorized:false`); nada cai para "aceito". `refuseClientCertificate` e `ERR_TLS_CLIENT_CERT_UNSUPPORTED` (§258 Fase 1) deixaram de existir.
- **Item 6 (`tls.connect` e `createSecureContext`).** `tls.connect` passa a chamar `tls.createSecureContext(options)` (membro do objeto `tls`, lido pelo nome como `DEFAULT_MIN_VERSION`) quando não há `options.secureContext`, como `exports.connect` do Node. Efeito: `test-tls-client-default-ciphers` deixou de morrer em `The "options" or "port" or "path"` e agora falha mais adiante (`undefined !== 'TLS_AES_128_GCM_SHA256'`, `getCipher().standardName`/`getCiphers`), fora deste item. Efeito colateral aceito: opções inválidas (ex.: chave EC em `key`) agora lançam em `tls.connect` como no Node, em vez de serem ignoradas.
- **Medido** (celular, O0 uma vez e O2 duas, sem o E/F): `fixtures/checks/native-tls/tls_client_cert_request.ts` IGUAL ao Node nos cenários A, B, C, Cx, D, Dx, I, Ix, G e H (cliente sem certificado, certificado confiável com `getPeerCertificate().subject.CN` e dados nos dois sentidos, autoassinado, CA errada, cada um com `rejectUnauthorized` ligado e desligado); E/F (TLS 1.2) seguem diferindo e não são fixados na matriz (`native_tls_client_cert_request`, `_o2`). Interoperabilidade (`.cache/coord/tca2/`, portas 47821/47822): Node-servidor <-> nativo-cliente e nativo-servidor <-> Node-cliente com saída do servidor IGUAL à do par Node-Node nas quatro combinações, transcript e assinatura aceitos pelo OpenSSL nos dois sentidos. Régua antes/depois idêntica (tls 8 ok + `client-auth` e `client-default-ciphers` falhando como antes; https 4 ok; http2 2 ok). `test-tls-client-auth`: primeira divergência agora `error:1E08010C:DECODER routines::unsupported` (chave EC `ec10`), antes o `ERR_SSL_PEER_DID_NOT_RETURN_A_CERTIFICATE` que não vinha.
- **Fica de fora / limites.** Chave e certificado de cliente EC (sem ECDSA), TLS 1.2 (continua negociando 1.3, §258), PKCS#12 no cliente, renegociação e autenticação pós-handshake, `certificate_authorities` no pedido, `getSharedSigalgs`, CRL e `SNICallback` por cliente. O servidor só oferece `rsa_pss_rsae_sha256`: um cliente cuja folha não é RSA (ou que assina com outro esquema) tem o handshake encerrado. Corrida de rede, não de TLS: um cliente que escreve logo após o `secureConnect` num servidor que acabou de derrubá-lo (cadeia inválida) pode ver `ECONNRESET` (RST) em vez de nada, e perder o alerta `certificate_required` que vinha logo antes (observado em 1 de 2 execuções Node-servidor/nativo-cliente com escrita imediata; com escrita 250 ms depois o alerta chega e a saída é IGUAL).
- **ts-native-types (fora do escopo; o d.ts deve dizer).** `TlsOptions.requestCert`/`rejectUnauthorized`: RSA em TLS 1.3, cadeia contra `ca`; `ConnectionOptions.key`/`cert`: só RSA, enviados quando o servidor pede (`ERR_OSSL_UNSUPPORTED` com chave EC, já em `tls.connect`); `TLSSocket.authorized`/`authorizationError`/`getPeerCertificate()` valem no servidor; `maxVersion`/`minVersion` < TLSv1.3 continuam aceitos e ignorados (§258).
- Não validado: macOS; chave de cliente com `passphrase`; `ca` com intermediárias no servidor além do que a fixture cobre.

## 270) Classe chamada sem `new` por membro, `String`/`Number`/`Boolean` como valor, `Proxy`/`Reflect`/`WeakMap` (2026-12-11)

- **1. `https.Agent()` compilava.** O checker barrava (TS2348), mas `// @ts-expect-error` do teste o suprimia, e a barreira estrita (`strict/native-strong.ts`, "deve ser instanciada com `new`") só olhava callee `Identifier`: `https.Agent` é propriedade de `{ Agent: typeof Agent }` no `d.ts`, não uma classe, e dava `TypeError: https.Agent is not a function` em runtime. Agora `isKnownClassValue` aceita callee `a.b` e reconhece o tipo `typeof Class` (símbolo do tipo com flag `Class`); `new () => T` solto não conta. O `d.ts` não declara assinatura de chamada (nada a adaptar nele). Testes: `strict/native-strong-class-call.test.ts`.
  **Passam a NÃO compilar** (não editados): `test-https-agent-constructor` (`https.Agent()`), `test-tls-basic-validations` (`new String('a')`, ver 2). `test-net-binary` chama `net.Server(...)` sem `new`, mas o `Server` de `net` não é classe no `d.ts` (a barreira não dispara) e o teste segue morrendo antes, em `Unresolved identifier: eval` (:38, anterior a esta mudança); confirmado no celular.
- **2. `String`/`Number`/`Boolean`.** Medido no celular antes: `String(x)`, `Number(x)`, `Boolean(x)`, `map(String)`, `map(Number)`, `filter(Boolean)`, `typeof String` JÁ eram iguais ao Node (`GLOBAL_FUNCTION_VALUES`, fixture `global_functions_as_values`); `x instanceof String` e `new String("x")` morriam no emit com `Unresolved identifier: String`. Decisão: não existem objetos-wrapper. `new String/Number/Boolean` é erro de compilação (estrito); `x instanceof String|Number|Boolean` (lib global) lowera para `(x, false)` (operando avaliado, `parser/lower.ts`), que é o que o Node dá para qualquer valor que exista aqui. Fixture `global_constructors_as_functions.ts` IGUAL ao Node em O0 e O2; matriz `language_global_constructors_as_functions` e `_o2`.
- **3. Getter × campo nos runtimes tecidos.** `parser/runtime-accessor-divergence.test.ts` varre `features/*/runtime` contra `ts-native-types/index.d.ts` (por nome e herança; com controle negativo sintético). Resultado no celular: 0 divergências (o `d.ts` do celular tem o mesmo md5 do Mac; runtimes do celular podem diferir do Mac). Nada a corrigir; o caso original do §266 não se repete hoje.
- **4. `WeakMap`/`Proxy`/`WeakRef`/`Reflect`.** Antes: `Unresolved identifier: WeakMap` no emit. Agora erro de compilação estrito: "`X` não é suportado no ts-native" para `Proxy`, `Reflect`, `WeakMap`, `WeakSet`, `WeakRef`, `FinalizationRegistry` em posição de valor (só a declaração da lib; símbolo do usuário com o mesmo nome não é pego). Diagnóstico: `tests/node/common/must-not-mutate.ts` (Proxy+Reflect+WeakMap) é usado por 2 testes (`test-https-argument-of-creating`, `test-https-agent-create-connection`); `common/gc.ts` (WeakMap) por 6 testes de http/https/net/tls. Proposta para o helper: snapshot profundo (`util.inspect`) comparado na saída do processo, em TS Strong puro (detecta no fim, não no ponto).
  **Decisão de desenho:** `WeakMap` NÃO entra via coletor (processamento de efêmeros no `runtime/gc/kernel.ts`). Quando entrar, será um campo oculto no layout da classe-chave; por ora é erro de compilação.
- **5. Memória do compilador (~1,7 GB em http2): NÃO medido.** Scripts prontos para quem retomar, no celular em `/tmp/cg2-w/` e na cópia local `/private/tmp/claude-501/s/232502636143/scratchpad/`: `cg2-prof.ts` (preload que conta `ts.createProgram` e RSS), `cg2-sample.sh` (amostra RSS/VmHWM/filho/tamanho do `.s`), `cg2-h2.sh` (http2 `-O0` vs `test-net-blocklist`). Não existe flag de timing no `cli.ts`.
- **Validação (celular, O0):** 44 fixtures de `language/` (spread/array/for/string/class/instanceof/typeof/global/map/filter/captured + `call_non_function_throws`, `tagged_template_basic`, `error_own_properties`) 44/44 IGUAL; `bun test strict/` 4/4. Não validado: macOS, O2 das 44 (só a nova em O0/O2).

## 268) `native:dgram`: UDP IPv4/IPv6 sobre o laço do `native:process` (2026-12-11, IMPLEMENTADO no Linux; macOS/Android sem prova)
- **Motivo.** A régua do dns dava 0 de 16: 8 testes nem compilavam por `módulo native:dgram não instalado/registrado` (sobem um servidor DNS falso em UDP) e o resolvedor de verdade também precisa de UDP.
- **Existe** (`features/dgram/`, `runtime/index.ts` + `udp.ts` + `udp-os{,.linux,.macos,.android}.ts`): `createSocket(type | { type, reuseAddr?, recvBufferSize?, sendBufferSize? }, listener?)` (`udp4`/`udp6`); `bind(port?, address?, cb?)`, `bind(cb)`, `bind({ port, address }, cb?)`; `send` nas formas do Node (`(msg, port, address?, cb?)`, `(msg, offset, length, port, address?, cb?)`, e em socket conectado `(msg, cb?)`/`(msg, offset, length, cb?)`), `msg` string ou `Uint8Array`/`Buffer`, datagrama de zero byte, bind implícito; `connect`/`disconnect`/`remoteAddress`/`address`; `close`, `ref`/`unref`; `set/getRecvBufferSize`/`SendBufferSize`; eventos `listening`, `message` (`Buffer`, `{ address, family, port, size }`), `error`, `close`, `connect`. Erros com os códigos e textos do Node (`ERR_SOCKET_BAD_TYPE`, `_ALREADY_BOUND`, `_DGRAM_NOT_RUNNING`, `_DGRAM_IS_CONNECTED`/`NOT_CONNECTED`, `_BAD_PORT`, `_BAD_BUFFER_SIZE`, `_BUFFER_SIZE`, `ERR_BUFFER_OUT_OF_BOUNDS`, `ERR_OUT_OF_RANGE`, `bind EADDRINUSE host:porta`, `EADDRNOTAVAIL`, `send EMSGSIZE`). Mesmo laço do TCP (`__ntsc_loop_watch`), sem segundo laço; um buffer de recepção de 64 KiB reutilizado (cópia do tamanho exato para o `Buffer` entregue); envio de `Uint8Array` sem cópia (`__ntsc_buffer_view_address`, novo, ao lado de `__ntsc_buffer_from_native`, em `native:buffer`).
- **Não existe e está FORA do `d.ts`** (erro de compilação, nunca aceita-e-ignora): multicast e `add/dropMembership`, `setBroadcast`, `setTTL`, `setMulticast*`, `bindSync`/`connectSync`, `exclusive`, `fd`, `signal`, `lookup`, `ipv6Only`, `reusePort`, block lists, `send` de lista de buffers, `DataView`/views não-byte, `getSendQueueSize/Count`, `Symbol.asyncDispose`, cluster; endereço IPv6 com zona (`%eth0`).
- **Medido** (celular, Alpine musl arm64): `dgram_echo` (3 mensagens: texto, 0 byte, 1400 bytes para `localhost`), `dgram_errors`, `dgram_udp6` (`::1` existe em loopback) e `dgram_connect` IGUAIS ao Node em O0 e O2; `strace` mostra `socket/bind/sendto/recvfrom` esperados (incl. `sendto` de 0 byte) e todo descritor fechado ao fim; `console.log("oi")` com o mesmo tamanho (74688 B) e o `.s` idêntico antes/depois (O0 e O2: quem não importa `native:dgram` não paga nada); regressão `net` (`test-net-pingpong`, `test-net-blocklist`) e `http` (`test-http-client-encoding`) ainda passam. `check:ai` na linha de 9 violações; `check:architecture` OK.
- **Não validado:** macOS e Android (constantes e layout de `sockaddr` lidos dos cabeçalhos, em `udp-os.macos.ts`/`udp-os.android.ts`); disconnect no Darwin (EAFNOSUPPORT ignorado como no libuv); `getRecvBufferSize` devolve o valor cru do kernel (no Linux, o dobro, como o Node).
- **O que o resolvedor do `native:dns` vai precisar.** Dos 5 testes dns da régua restantes, nenhum falha mais por `native:dgram`; as causas agora são do `native:dns`: `Resolver` ausente (e `Resolver` em `dns.promises`), `resolve4`/`resolveAny`/`setServers`/`cancel`/`getServers` (o `Resolver` e o `dns.resolve*` de `tests/node/common/dns.ts`), e tipos (`err` unknown, spread de argumentos, `ResourceRecord`). Do `native:dgram` o resolvedor usa só `createSocket('udp4'|'udp6')`, `send(buf, port, address, cb)`, `on('message')`, `close`, `unref` (a consulta não deve segurar o processo), `connect` se quiser filtrar o remetente. Não rodei `terr.ts` por teste (a fila do celular estava ocupada): a primeira falha individual de `test-dns-channel-cancel`, `test-dns-resolveany` e `test-dns-multi-channel` não foi lida; o esperado é `Resolver` ausente em `native:dns`.

## 269) tls: ECDSA P-256 de verdade em TLS 1.3 (chave e certificado EC de servidor e de cliente), e `highWaterMark` do `tls.connect` (2026-12-11, FEITO; macOS sem prova)

- **Antes.** O cliente já verificava CertificateVerify/certificado ECDSA P-256 de servidor e cadeias de CA EC (`core/tls/p256.ts`, `trust-chain.ts`); NADA assinava com EC: chave `EC PRIVATE KEY`/PKCS#8 EC dava `error:1E08010C:DECODER routines::unsupported`. O servidor não aceitava cliente EC (`server-client-auth.ts` só `rsa`).
- **Entrou (nada ficou desligado).** (1) `core/tls/p256.ts` ganhou `EcP256PrivateKey` (assina SHA-256, DER mínimo; `matchesSpki` = "key values mismatch"), `parseEcPrivateKeyDer` (SEC1 e PKCS#8 id-ecPublicKey, curva pelo OID, qualquer outra curva dá `P256_CURVE_UNSUPPORTED` → `ERR_TLS_EC_CURVE_UNSUPPORTED`), `isEcPkcs8`, `rfc6979NonceP256`; a MESMA aritmética de campo/pontos da verificação (nenhuma segunda curva). (2) `core/tls/signer.ts`: `CertificateSigner` (RSA-PSS ou ECDSA) escolhido pelo tipo da chave; o esquema precisa estar no `signature_algorithms` do par: servidor sem esquema em comum → alerta `handshake_failure` (`TLS13_SERVER_NO_CERTIFICATE`, `ParsedClientHello.signatures`), cliente sem esquema em comum manda Certificate vazio (como o OpenSSL); `prepareServerFlight` também recusa (`TLS13_SERVER_SIGNATURE_SCHEME`) e continua aceitando `RsaPrivateKeyCt` puro (native-http). (3) `server-client-auth.ts`: CertificateRequest anuncia `0x0403` e `0x0804`; o CertificateVerify do cliente é verificado com o verificador do TIPO da folha (ecdsa ↔ ec-p256, rsa-pss ↔ rsa), nunca pelo esquema recebido sozinho. (4) `index.ts`: `__ntsc_tls_private_key` devolve `CertificateSigner`; chave × certificado checados (`ERR_OSSL_X509_KEY_VALUES_MISMATCH`) também para EC. (5) `tls.connect` repassa `highWaterMark` ao `TLSSocket` (e ao `super` do construtor): `https.request({ highWaterMark })` chega ao `res.readableHighWaterMark` (fixture `native-https/https_highwatermark.ts`, matriz `native_https_highwatermark` + `_o2`). O lado servidor (`tls.Server` → socket aceito) NÃO repassa a opção (o Node tampouco a passa no `wrap`; não medido).
- **Segurança.** Nonce `k` DETERMINÍSTICO da RFC 6979 (HMAC-DRBG SHA-256), sem `Math.random`; `r`/`s` fora de [1, n-1] rejeitados na verificação (já existia); ponto público validado na curva (já existia); `d` em [1, n-1] na carga. **Tempo constante: PARCIAL.** A escada de Montgomery roda sobre escalar de comprimento fixo (257 bits, `k+n`/`k+2n`) com troca por máscara: a sequência de operações de ponto não depende dos bits de `k`/`d`. A aritmética de CAMPO herdada NÃO é de tempo constante (o produto é, desde 2026-12-26; as somas e diferenças subtraem o módulo só quando preciso, `compare`/`isZero` com saída antecipada, ramos de caso excepcional em `addPoints`/`doublePoint`); `number[]` de `d`/`k` são zerados, mas o motor pode ter deixado cópias. Sem garantia contra canal lateral fino de temporização.
- **Provas.** Vetores RFC 6979 A.2.5 (P-256/SHA-256, "sample" e "test"): `k`, DER (`r`,`s`), verificação e determinismo BATEM (`fixtures/checks/native-tls/tls_ecdsa_rfc6979_vectors.ts`, O0 e O2, `native_tls_ecdsa_rfc6979_vectors` + `_o2`; inclui 48 mensagens ida e volta com `r` com e sem prefixo `00`, `d=0`/`d=n` recusados, P-384 recusada). `tls_ec_server_and_client.ts` (servidor EC SEC1 e PKCS#8 × cliente RSA; servidor RSA `requestCert` × cliente EC; EC nos dois; cliente EC autoassinado com `rejectUnauthorized` true/false; chave EC que não casa) IGUAL ao Node em O0 e O2 (`https_highwatermark` também IGUAL em O0 e O2; `tls_client_cert_request` em O0 só difere nos cenários E/F de TLS 1.2, o limite conhecido do §258; vetores da RFC 6979 também batem em O2); regressão (celular, `--jobs=2`): `tls` 8/10 como ANTES (só `test-tls-client-auth` e `test-tls-client-default-ciphers` seguem falhando, mesmas mensagens), `https` `test-https-hwm`/`simple`/`strict`/`agent-sni`/`client-reject` 5/5 ok (`hwm` era falha), `http2` `createsecureserver-options` ok; matriz `native_tls_ec_server_and_client` + `_o2`. Interoperabilidade contra o Node/OpenSSL (celular, portas 47831-47834, `.cache/coord/tec/tec-run.sh`), CADA combinação 5 vezes, 5/5: nativo-servidor-EC ↔ Node-cliente; Node-servidor-EC ↔ nativo-cliente; nativo-cliente-com-cert-EC ↔ Node-servidor `requestCert` (`authorized=true`, `CN=ec2.example.test`); Node-cliente-com-cert-EC ↔ nativo-servidor `requestCert`.
- **Fica de fora.** P-384/P-521 e Ed25519 (aritmética fixa em 16 limbs; erro claro `ERR_TLS_EC_CURVE_UNSUPPORTED`; chave P-384 do Node é aceita lá e recusada aqui), `ecdsa_secp384r1_sha384`, `getSharedSigalgs`, chave EC com `passphrase`/PKCS#12, TLS 1.2. Negociação de suíte: o Node escolhe `TLS_AES_256_GCM_SHA384`, aqui só há AES-128 (a fixture normaliza o nome). `getCipher()` do cliente (`test-tls-client-default-ciphers`: `undefined !== 'TLS_AES_128_GCM_SHA256'`) NÃO foi investigado nesta rodada (pausa pedida): relato, não correção. `test-tls-client-auth` seguia falhando antes (`Mismatched function calls`) e a nova primeira divergência não foi lida.
- **ts-native-types (fora do escopo; o d.ts deve dizer).** `key`/`cert` de `tls.createServer`/`connect`/`createSecureContext`: RSA ou EC P-256 (SEC1/PKCS#8), outra curva `ERR_TLS_EC_CURVE_UNSUPPORTED`; `requestCert`/`rejectUnauthorized`: cliente RSA ou EC P-256; `highWaterMark` em `ConnectionOptions`.
- Não validado: macOS; Android; `ca` EC com intermediárias; chave de cliente EC com `passphrase`.

## 280) Compilador: registrador temporário reaproveitado durante a avaliação da chave ou do operando (2026-12-12, CORRIGIDO)

`t[h + 1 + i * 2]` lia `t[0]`: o temporário do flag era pego ANTES de avaliar a chave, e a chave aninhada dava a volta nos 9 temporários do pool e recebia o mesmo
registrador. Chave não literal usa agora o registrador de argumento 1, que o pool nunca entrega. O mesmo valia para intrínseco cujo segundo operando chama função.
Auditoria das variantes no §283. Fixtures `array_index_computed_operand_pool`, `operands_across_calls_variants`.

## 283) Emitter: auditoria das variantes do miscompile de temporarios (§280): operandos de intrinseco, `asm.temp()` antes da chave, e achados vizinhos (2026-12-12, CORRIGIDO as variantes provadas; 4 achados registrados)

- **Raiz.** O pool de temporarios (9 no arm64, 4 no x86_64) nao sobrevive a uma chamada de funcao TS e devolve registrador VIVO quando uma subexpressao funda o esgota (`temp-pool-live-register`, `temp-pool-caller-saved`). Dois desenhos erram: (a) pegar `asm.temp()` ANTES de avaliar a chave/operando; (b) avaliar 2+ operandos em sequencia, cada um num temporario, com um operando seguinte que pode chamar funcao TS.
- **Auditoria (`grep args.map`, avaliacao sequencial de operandos e `asm.temp()` antes de `emitExpr`).** Cada ponto foi provado com `id(x)` (chamada TS) e com expressao aninhada funda, em arm64 (celular, O0 e O2) e na Mac (arm64/x86_64 O0/O2):
  - MISCOMPILAVAM, corrigidos: `__ntsc_time_get_part_native` (`emitDateGetPartNative`: `getPart(id(ms), id(part), id(1))` dava NaN ou 1970), `__ntsc_time_set_part_native` (`emitDateSetPartNative`; mesmo desenho, ver "setPart" abaixo), intrinsecos `timer_*` (`reserve(60, id(0))` disparava na hora, delay perdido) e `performance.measure/mark/getEntries*` (`measure(nm("m"), nm("a"), nm("b"))` nao gravava a medida). Os tres `n.args.map(emitExpr)` de `expr.ts` (timer, performance) e as duas leituras de data agora usam `emitOperandsAcrossCalls`/`operandReg`.
  - JA SEGUROS (provados, sem mudar): `string_char_code_at`/`byte_at` (string em var reg), `string_slice`/`from_bytes`/`from_code_unit` (slots), `array_push/pop/splice`, `mem.*` (slot), `native:crypto` (slot), `native:u32` (pilha), `utc_from_parts`/`to_iso`, aritmetica/comparacao em geral e metodos de usuario (`slice`, `substring`, `indexOf`, `padStart`, `splice`, `Math.max/min`, `Float64Array`/`Uint8Array` `set/fill/subarray`, `Buffer` read/write/slice/toString, `Date.UTC`/`setUTC*`, `Map.set/get`, `JSON.stringify`) com chamada ou expressao funda entre os operandos: fixture `language/operands_across_calls_variants` (saida do Node em 4 modos).
  - NAO provado: `__ntsc_json_parse_typed_native(text, blob)` (o segundo operando e sempre o literal da passada `features/json/resolve-pass.ts`; nada a reproduzir, `args.map` mantido); `asm.temp()` antes de chave em `emitPropertyRead/Write` de `runtime-core.ts` (linhas ~732/770: o `keyReg` ainda nao guarda valor quando a chave e avaliada; o caminho dinamico de objeto nao e alcancavel em Strong sem `unknown`).
- **Fixtures.** `native-ts/native_ts_intrinsic_operands_across_calls` ganhou `get_part` e `timer_reserve`; nova `native-performance/native_performance_operands_across_calls` (auto-verificada: o loader do Node nao tem `native:performance`); nova `language/operands_across_calls_variants` (Node, 4 modos).
- **Tipos (`typecheck-diff`).** `EmitterContext` nao atribuivel a `StringCoreContext` em `expr.ts` vinha de `StringCoreAsm.loadGlobalAddress` declarado `string` enquanto o asm real devolve `void` (7 ocorrencias na baseline; `emitStaticStringInto`, adicionada hoje, somou mais uma). Corrigido o tipo da interface em `runtime/string-core.ts` (sem cast): 82 -> 67 erros, zero novos naquele grupo. Os 5 `Property 'body'` de `parser/lower.ts` (linhas de 2026-03) estao na baseline; o gate os acusa porque o TS imprime a uniao em outra ordem (so o texto muda), nao e do emitter.
- **Achados fora do escopo, NAO corrigidos (repro).**
  1. `__ntsc_string_index_of_native`/`last_index_of_native` (`emitNativeStringIndexOf`, sem nenhum chamador no repositorio) erram ate com operandos simples: `io("hello world hello", "hello", 0)` da 12 (certo 0), `io(..., "world", 1)` da -1 (certo 6), e a forma literal-direta da SIGSEGV. Nao ha caminho de producao que o use; remover ou consertar antes de usar.
  2. `__ntsc_time_set_part_native` devolve lixo (`sp4(1234567, 1, 5, 1)` ~ -8e17 / 3e17 conforme o modo, mesmo com operandos de identificador). Sem chamador fora do emitter; a correcao de operandos foi aplicada por simetria, sem prova.
  3. `performance.getEntriesByName(parametro)` devolve 0 quando o nome vem de parametro (com literal acerta); `mark`/`getEntriesByType`/`clearMarks` seguem um subconjunto proprio (`getEntriesByName("m", "mark")` acha medida, `clearMarks` nao remove). Pre-existente, independente de operandos.
  4. `a[i]!` fora do limite concatenado a string: `function f(i: number): number { return t[i]!; }` e `"b " + f(15)` imprime `nan`/`0.0` (Node: `undefined`); `"a " + t[15]!` direto imprime `undefined` certo. Estagio divergente: `emitToStringReg` (`expr.ts`) segue o tipo estatico `number` e chama `emitNumberToString`, que le o Value `undefined` como double (O0 e O2 iguais). A causa e a asserção `!` mentir sobre o tipo (a leitura fora do limite devolve `undefined`); corrigir so o formatador esconderia a mentira para um unico consumidor, entao fica como limitacao: leitura fora do limite deve usar `?? valor`/checagem, nao `!`.

## 306) Compilador: custo de alocação de `[]`, números fracionários e strings (2026-12-12; `[]` CORRIGIDO; boxing de double DESENHADO, não implementado)

- **Cenário controlado.** Microprogramas sem UI (`out/box/box-matrix.ts`, arm64 no Mac, executável de host): o `.s` do compilador é pós-processado para contar as chamadas de `_ntsc_alloc_heap`/`_ntsc_alloc_raw` (em executável elas são `malloc`; o contador `_ntsc_memory_snapshot_allocations` só existe nas imagens shared, ver `scratchpad/c02/alloc-counter.ts`) e o custo por iteração sai da inclinação entre N=1000 e N=3000. Contagem é a mesma em O0 e O2 salvo onde indicado; não é tempo de relógio.
- **(1) `[]` aloca 2 vezes: CONFIRMADO e CORRIGIDO.** Decisão em `emitArrayAlloc` (`packages/ts-native-compiler/src/llvm/emitter/runtime-core.ts`, ~943): cabeçalho (16 B de payload) + backing `max(len,4)*8`. Qualquer literal (`[]`, `[a,b]`, `number[]` local nunca usado) custava 1 heap + 1 raw. `new Array()` não compila (`Array` não resolve), não é variante possível. Correção: literal vazio grava `capacity = 0`, `dataPtr = 0` e não aloca backing (1 alocação, 48 B, em vez de 2); `emitNativeArrayPush` ganhou piso de 4 slots no crescimento para que `[]` + `push` continue em 1 heap + 1 raw (antes e depois idênticos: 5 pushes = 1 + 2). Auditados e já corretos com `capacity = 0`: escrita além do fim (`setArrayGrow`: `max(index+1, 2*cap)`), `splice` (`cap<<1`, depois `size`), `length =`, GC (`data_ptr !== 0`). Literal COM elementos continua em 2 alocações (cabeçalho + backing): fundir os dois exigiria elementos inline no objeto, mudança de layout do array (`dataPtr` indireto é contrato, VALUE_ABI) — não feito. Efeito no consumidor: `[]` por nó (listas vazias de filhos, memos) cai de 2 para 1 alocação.
  - Fixture `language_array_empty_literal_no_backing` (4 modos + armv7 compila): leitura, iteração, `map/filter/reduce`, `push` x20, `a[0]=`/`a[5]=`/`a[a.length]=`, `splice`, `unshift`, `length=`, `concat`, spread, `slice`, JSON, closure que captura array, 200 arrays vazios.
  - **Armadilha durável.** Array de tamanho 0 pode ter `dataPtr == 0` e `capacity == 0`: código novo que escreve elemento tem de passar pelo teste de capacidade.
- **(2) Número fracionário boxed: CONFIRMADO, com fronteira.** Cada resultado fracionário vira `HeapKind.Number` (cabeçalho 32 B + 8 B = 40 B) e só é normalizado de volta a int-tag quando integral. Medido (alocações/iteração; "frac" = a conta produz fração em metade das iterações, daí 0,5):
  - SEM alocação: local/parâmetro/retorno/elemento/campo com valor INTEIRO (`num-local-int`, `add(i,1)`, `a[0]=i`, `p.x=i`); resultado integral de conta com operandos fracionários (`add(0.5,0.5)`, `(i*2)/2`); constante fracionária só comparada (`const k = 0.25`: literal estático).
  - ALOCA 1 box por valor fracionário produzido, em QUALQUER posição: `let x = i*0.5` (0,5), retorno `half(i)` (0,5), `add(i, 0.5)` (1,0), acumulador `facc += 0.5` (1,0), elemento de `number[]` (+0,5), campo de objeto (+0,5), `number | undefined` e `unknown` (0,5). Não há diferença entre local, parâmetro, retorno, campo, elemento e união: o `Value` carrega o ponteiro do box; não existe lane FP em registrador nem campo `number` cru no layout. O0 × O2: igual, exceto literal de objeto, que em O2 some inteiro quando não escapa (`{x: i, y: 1}`: 1 -> 0).
  - Temporários intermediários contam: `(i*0.5)*2` boxa o `0.5` do meio mesmo com resultado integral.
  - **Funções de `Math` em TS puro sobre Value** (`packages/ts-native-compiler/src/features/globals/runtime/index.ts`): `Math.sqrt(i*i)` = 82 alocações por chamada (Dekker/Newton em doubles boxed), `Math.round(i*0.5)` = 1,0, `Math.floor(i*0.5)` só o temporário. Acusação do consumidor de "resultados integrais de `__ntsc_number_*_native`" NÃO reproduzida para `+ - * /`, `Math.max`, `Math.floor`; reproduz-se para `Math.round`/`sqrt`.
  - **Pontos de decisão.** Emissão de fração: `emitBoxedFloatImmediate` (`llvm/emitter/expr.ts`, ~480) e helpers `ntsc_number_*_runtime`; normalização integral em `ntsc_number_normalize_int_runtime`; contrato em VALUE_ABI ("Number fracionário canônico", "Lane inteira INLINE"). O contrato PERMITE a decisão de unboxing local só onde o emitter prova `number` estático dentro de uma função (temporários de uma expressão, locais que não escapam); não permite retorno/campo/elemento crus porque todo slot de heap e todo retorno é um `Value` de 64 bits low-tagged e o GC varre palavras por tag.
  - **Não implementado (exige mudança de representação).** Desenho em ordem de custo/benefício: (a) TEMPORÁRIOS FP no emitter: expressão `number` composta (`a*b+c`, `x*0.5 > y`) avaliada em registradores `d0..` e boxada só no destino (local/retorno/campo); elimina boxes intermediários (`(i*0.5)*2`, `Math.*` internos), ABI intacta; risco médio (pool de registradores FP em arm64/x86_64/armv7, spills, `-0`/NaN); ganho projetado: 30-60% dos boxes de código aritmético encadeado, 0% em atribuição simples. (b) Locais `number` que não escapam (sem closure/captura) em slot FP cru; precisa do TypedMIR provar tipo + não-captura; ganho em laços de acumulação (`facc += 0.5` 1,0 -> 0). (c) Campo `number` cru no layout tipado e retorno por `d0`: mudança de ABI de função/objeto e do varredor do GC (slot não-Value precisa de máscara por shape) — só com decisão explícita do dono. (d) NaN-boxing: reescreve toda a lane de Value (int-tag em bits baixos é contrato de tudo, inclusive FFI e asm do runtime) — descartado. (e) Barato e local: reescrever `Math.round/sqrt/floor` com ramo de entrada inteira sem boxar (`if int-tag return`); sem mudar ABI; fica como próximo passo.
- **(3) `x + ""`: CONFIRMADO, é o custo estrutural da string, sem desperdício evitável local.** String = cabeçalho + buffer separado (VALUE_ABI): toda string fresca custa 1 heap + 1 raw. int `i + ""`, `String(i)`, `i.toString()`, `` `${i}` `` = 1 + 1; `"a" + i` = 2 + 2 (a string do inteiro e depois a concatenação); `A + B` = 1 + 1; `A + ""` com `A` string = 0 (curto-circuito já existe). Fracionário -> string: ~21 heap + ~20 raw por conversão (metade das iterações, medido 11,5/10,3): a conversão monta o texto por etapas em strings intermediárias; é o maior ganho dessa família e fica como trabalho próprio em `features/globals/runtime/number-methods.ts`/`ntsc_number_to_string`. Reduzir o 1+1 para 1 exigiria string com dados inline (mudança de layout de String): não feito.
- **Achado extra (não corrigido): `new C()` custa 3 alocações** mesmo para classe vazia (144 B; com 1 campo, 152 B; medido): objeto + closure do construtor encadeado por `emitBindPinnedConstructorChain` (`expr.ts`, `emitConstructClassInstance` ~5434) + 1. Literal de objeto custa 1 (0 em O2 sem escape). Vale uma medição própria.
- **Não validado.** Contagem no celular (Android com o GC em TS) e `perf stat -e instructions`: o Mac usa `malloc` no executável, então a CONTAGEM vale (mesmas chamadas) e o tempo/instruções do alocador do runtime não; tempo de 1e7 iterações não medido. `fixtures/checks/arrays/array_push_element_write_frac.ts` falha em arm64 (`z0`) ANTES e DEPOIS desta mudança (pré-existente, conferido desligando a correção); `typecheck-diff` aponta 5 erros novos em `parser/lower.ts` de outra edição em andamento (não é deste item).
- **Fechamento (2026-12-12, itens 1 a 4).**
  - **Bug `z0` de `array_push_element_write_frac` (arm64): CORRIGIDO.** Causa: `xorImm` do backend arm64 chamava `nextTemp()` escondido para materializar a máscara e o pool (round-robin) devolveu o registrador VIVO do operando direito (`NTSC_ASM_TEMP_DEBUG=warn` mostra o pool 9/9). Correção na origem: `xorImm`/`andImm` usam x16 (fora do pool) ou `eor` imediato por corrida de bits (`packages/ts-native-asm/src/arch/arm64.ts`). Fixture `arrays_index_cast_add_pool_xor`. Armadilha durável: operação de backend NUNCA pode pedir temporário do pool por dentro.
  - **Lane de double em registrador** (`packages/ts-native-compiler/src/llvm/emitter/number-lane.ts`, gancho em `expr.ts` nos casos Binary, Unary neg, Call `__ntsc_math_*` e `Math.*`; ponte `f64Lane` em `arm64.ts`/`x86_64.ts`, ausente no ARMv7, que mantém o caminho antigo; `NTSC_F64_LANE=0` desliga para bisseção). Expressão `number` com >= 2 operações e evidência de fração (literal não inteiro, `/`, `sqrt`, nó `fractional-number`) é avaliada em d0/d1 (xmm0/xmm1) e só o resultado FINAL é boxado (e só se não integral); comparação entre fracionários não aloca; operandos que são chamadas preservam o acumulador na pilha. `add` e comparações exigem operandos numéricos tipados (`number | undefined`/`unknown` ficam fora). Fixture `language_number_f64_lane_expressions`. Medido (alocações de heap por iteração, antes -> depois): ver tabela do harness `out/box/fp-matrix*.ts` (ex.: `(i*0.5)*2`: 1 box a menos por temporário; K operações: no máximo 1 box).
  - **`Math.*` por instrução de máquina.** `abs/sqrt/trunc/floor/ceil/round/min/max` via `fabs/fsqrt/frintz/frintm/frintp/fmin/fmax` (arm64) e `sqrtsd/roundsd`/sequência com NaN e -0 (x86_64); `Math.round` com a regra do JS (meio rumo a +Infinity). `Math.sqrt(i*i)`: 85,9 -> 3,0 alocações; `Math.pow(i,3)` com inteiros: 4 -> 0; `Math.exp`: 26,4 -> 8,0; `Math.log`: 37,8 -> 18,8; `Math.round/abs/trunc` de fração: 2 -> 1. `pow/log/exp/log2/log10` continuam em TS puro (sem ramo inteiro rápido além de `pow` inteiro): resto aberto. O runtime TS ganhou corpos `*_f64` (ARMv7 executa os moles). O x86_64 já supunha SSE4.1 (`roundsd`); não há fallback.
  - **Double -> texto: 1 heap + 1 raw.** `__ntsc_number_format` (`features/globals/runtime/number-format.ts`) agora faz o Burger&Dybvig nos mesmos inteiros grandes de 24 bits, mas em um buffer bruto de 2 KiB (bytes de uma string de módulo, single-thread) e cria a string UMA vez por `__ntsc_string_from_bytes_native`; mantissa/expoente vêm dos bits do double (`mem.writeF64`/`readU32`), sem o laço `m*2` que boxava. `i*0.37`: 41,7 -> 1,99 heap por iteração (1 box do valor + 1 string); `i/3`: 29,9 -> 1,67. Fixture `language_number_to_string_fractional_table` (0.1+0.2, 1e21, 1e-7, 5e-324, 1.797...e308, -0, NaN, Infinity, inteiros grandes). `number-methods.ts` (`toFixed`/`toPrecision`/radix) ainda usa `__ntsc_fmt_shortest` e não foi reescrito.
  - **Defeitos achados e NÃO corrigidos.** (a) ~~Literal de array com `2**60` imprime o sinal trocado~~ **CORRIGIDO (§312):** a causa não era o array nem a lane. O literal inteiro `1152921504606846976` (2^60) passava como inteiro taggeado porque o teste de faixa usava `max = 2 ** 60 - 1`, que arredonda para 2^60 como double (`expr.ts`, `case "Literal"` e `isTaggedIntLiteral`: limite superior agora exclusivo), e, no x86_64, `movImm` imprimia `${value}` (dígitos mais curtos do double: 2^60 virava `1152921504606847000`, outro inteiro; `x86_64.ts` agora usa `BigInt`) fazendo `-2^60` sair positivo em O2. Fixture `language_number_literal_tag_limit` (4 modos). (b) `number_bitwise_metamorphic_contract` falha só no x86_64, já falhava antes desta tarefa. (c) `new C()` = 3 alocações (item opcional: não medido de novo nem alterado; desenho acima).
  - **Não validado.** ARMv7 (só compila, sem executar); Android; tempo/instruções (só contagem de alocações).
  - **Continuação (2026-12-12, §312):** a lane agora cobre ELEMENTOS de `Float64Array`/`Float32Array` e leitura de `number[]`, `mem.readF64/F32`/`writeF64/F32` e `DataView` float; ver o último item do §312 (piso de `number[]`, bordas de igualdade).

## 312) Compilador: elementos de `Float64Array`, `Float32Array` e `number[]` na lane de double (2026-12-12, arm64 e x86_64)

`buf[i] = i * 0.5` alocava um objeto por escrita, porque a conta virava argumento de `__ntsc_typed_set`. Com tipo estático exato, leitura e escrita vão direto por
`d0`, sem alocar. Limites: ARMv7 fica no caminho geral; gravar fração em `number[]` ainda aloca, porque o lugar guarda um `Value`; igualdade com leitura de elemento
não entra na lane (fora do array o resultado é `undefined`, não `NaN`); quando o valor de `a[i] op= v` é lido, `v` é avaliado antes de `a[i]`, ao contrário do Node.
Fixture `language_typed_float_element_lane`.

## 316) Compilador: escrita por chave no build shared e `campo = new C(<conta>)` (2026-12-12, CORRIGIDOS)

- **Escrita por chave.** Num `--artifact=shared`, `const o: Record<string, V> = {}; o["a"] = v` lia `undefined`: o runtime de expando só entrava em executável. Agora
  entra também no shared, e o coletor marca os valores e as chaves (`ntsc_gc_mark_expando`). Os descritores não eram liberados; desde o §497 voltam quando o objeto morre. Fixtures `gc_shared_expando_*`.
- **`campo = new C(m * 4)`.** O receptor era restaurado por cima do valor quando o pool dava a volta. `StoreField` recarrega o receptor em outro registrador.
  Fixture `codegen_computed_value_sink_matrix`.

## §317 Convenção FP interna: parte do §306/§314 fechada, resíduo medido
- **Feito:** parâmetros e retorno `number` de função privada sem box (`f64-abi.ts`, `NTSC_F64_ABI`, ligado por padrão), `c ? a : b` na lane (`NTSC_F64_SELECT`), alias de intrínseco `native:number` (`*_add_raw`) tratado como aritmética na lane. Fixtures `number_fp_abi_calls`/`number_fp_abi_metamorphic` iguais ao Node em arm64/x86_64 O0/O2.
- **Locais crus feitos** (`NTSC_F64_LOCALS`, ligado por padrão) e `numberField` (checker) como prova de tipo. app de e-mail: 17,2 mil -> 14,2 mil caixas de Number por rebuild; `allocs_per_rebuild` 41,1 mil -> 38,3 mil (teto 33 mil NÃO atingido). Resíduo: ~5 mil caixas nascem nos helpers genéricos `ntsc_number_add/sub/mul_runtime` (operandos Value sem prova de tipo) e o resto são resultados guardados em campo/array/argumento Value (box de armazenamento inevitável sem campo cru).
- **Não feito:** temporários de árvore em contexto Value sem prova de tipo. Medição app de e-mail (`.cache/coord/number-cru-medida.md`): campos 0,3% e arrays 0,1% — a Etapa 2 (campos crus) não tem alvo no app de e-mail.
- **Efeito medido no app de e-mail:** ver `allocs_per_rebuild` em `bun run check:ui-cost` (sem redução relevante só com retorno/argumento: os valores continuam entrando em locais Value).
- **Estado 3 (2026-12-12): gate `check:ui-cost` VERDE — `allocs_per_rebuild` 38.279 -> 32.243 (teto 33.000), instr 500,8 -> 484,8 M, `first_frame_hash=bf706231` e `rebuild_frame_hash=a56be0a2` inalterados.** Caixas de Number do rebuild 14,2 mil -> 9,6 mil (medido a 33.510 alocações; ver tabela em `.cache/coord/number-cru-desenho.md`, "Estado 3"). Medidas, cada uma com chave de desligamento: (A) orçamento de slots ordenado `NTSC_F64_RANKED_SLOTS` e locais sem exigir evidência de fração (`NTSC_F64_LOCAL_EVIDENCE=1` volta); (B) comparação `lt/le/gt/ge/eq/ne` como operação da lane/convenção `NTSC_F64_CMP`; (C) gancho de wrapper aritmético com operando cru; (E) `| 0`/`^ 0`/`>> 0`/`>>> 0` como sumidouro `NTSC_F64_INT32`; local do checker (`decl.numberTyped`) como operando numérico. Fixtures `number_f64_compare_int32_sink` (Node, 4 modos) e `native_ts_number_compare_lane` (auto-verificada, 4 modos, ligada == desligada).
- **Divergência PRÉ-EXISTENTE descoberta (corrigida em 2026-12-22 em arm64 e x86_64):** o caminho de Value de `x | 0` / `x >>> 0` saturava em 2^63, enquanto o Node reduz módulo 2^32. A lane (E) é exata; a fixture `number_f64_compare_int32_sink` com `NTSC_F64_INT32=0` diverge do Node só nessas linhas. `number_bitwise_metamorphic_contract` continua falhando em x86_64 (anterior a este trabalho, igual com todas as chaves desligadas).
- **Tentativa descartada:** permitir UMA leitura Value de local cru (a caixa só mudaria de ponto) AUMENTOU as alocações (33.510 -> 33.865): a leitura executa mais vezes que a definição em alguns caminhos. Não reintroduzir sem contador dinâmico por sítio.
- **Fora (por que):** `x += expr` em local NÃO cru (D) e relaxar o limiar `ops < 2` por consumidor (C) não foram feitos: o gate passou antes. Campos crus (Etapa 2) continuam não feitos; o teto de 2.767 caixas de campo tipado segue.

## 326) Compilador: `Map`/`Set` do runtime eram busca LINEAR; agora tabela de hash ordenada (2026-12-12, CORRIGIDO; Android/celular NÃO executado)

- **Problema medido.** `__ntsc_map_find_index` / `__ntsc_set_find_index` varriam o vetor de chaves: `set/get/has/delete` O(n). Instruções por operação (arm64, `/usr/bin/time -l`, 20 000 `get` sobre N entradas; programa em `scratchpad`, não versionado): inteiro 86 k (N=250) -> 341 k (1000) -> 1,36 M (4000) -> 5,44 M (16000); fração 57 k -> 3,6 M; string 63 k -> 4,0 M; objeto 58 k -> 3,65 M (Map e Set juntos no caso inteiro). Cresce linear com N. Repro sem UI: `.cache/coord/repro-map-linear.ts` (set 14 µs/op a 250, 159 µs/op a 16000).
- **Correção.** Tabela de hash ORDENADA (CPython/V8) em `features/map/runtime/index.ts` e `features/set/runtime/index.ts`, em arrays TS comuns (o GC os enxerga sem descritor novo; nada mudou no kernel nem no emitter): entradas densas em ordem de inserção (`__keys`/`__values`/`__hashes`) + índice de endereçamento aberto (`__index`, potência de 2, sondagem linear, `posição + 1`, 0 vazio, -1 lápide). Até 8 entradas NÃO há índice (varredura curta comparando o hash guardado). Só a inserção que acha a tabela cheia reconstrói: descarta buracos e dimensiona o índice (>= 4x os vivos). Hash coerente com SameValueZero: número por valor (NaN constante, `±0` iguais, inteiro e fração boxada com o mesmo valor = mesma chave), string pelos BYTES (`__ntsc_string_byte_at_native`, O(1) por byte, sem a varredura UTF-16), o resto por ENDEREÇO (`__ntsc_mem_value_address_native`; o GC não move objetos, `runtime/gc/kernel.ts`).
- **Iteração durante mutação.** Um rebuild que descarta buracos muda as posições. Cada rebuild deixa um nó de geração (`__gen`: posição antiga -> nova, ligado ao próximo); iteradores, `for...of` (o emitter guarda o índice fora do iterador) e `forEach` guardam o nó em que nasceram e traduzem a posição pela cadeia (transição do V8). O mapa só retém o nó mais novo: gerações antigas só vivem enquanto algum iterador as segura. Sem buraco o rebuild não troca de geração. `clear` é um rebuild que descarta tudo (um iterador vivo segue do começo, como a especificação).
- **Efeito medido (instruções/op, arm64, depois):** inteiro 4,0 k em todos os N (250..16000), fração 2,6 k, string 3,9 k -> 4,4 k (hash cresce com o comprimento da chave, `"key-N"`), objeto 2,4 k; fill por entrada ~3,5 k-6 k, também plano. UI (`scripts/ui-bench.ts`, hashes de quadro IGUAIS: first d1878e13, rebuild e57ea1e2, scroll 80c95843): `--gate-ui-reference` instr/rebuild 78,89 M -> 58,13 M (-26%), alocações/rebuild 7714 -> 5894; `--gate-ui-reference-scroll` pior caminhada 1263,8 M -> 696,4 M instr, 90 397 -> 47 332 alocações, crescimento vivo 2,24 -> 0,23 MB; scroll por evento 5,774 M -> 5,753 M (igual).
- **Achado de backend (contornado, NÃO corrigido): x86_64.** `__ntsc_array_set_native(array, i, a + 1)` (3º argumento uma SOMA) sobrescreve o registrador do array (`popq %rax` do `+` com o array em `rax`): segfault ao ler `size` de `1`. arm64 não é afetado. O runtime calcula a soma antes da chamada. A fixture mínima está na história desta seção (`__ntsc_map_index_place`); o defeito de emissão em si fica aberto no x86_64 (`emitNativeArrayStore`/binário em `expr.ts`).
- **Armadilha durável.** Teste que itera com `clear()`/mutação no corpo: se o `clear` não descartar de fato, o `for...of` reinicia para sempre e o programa cresce sem limite (foi o que levou um binário de teste a 27 GB antes da correção do descarte em `rebuild(map, cleared)`); rode toda fixture de iteração com `alarm` e teto de RSS.
- **WeakMap/WeakSet:** não existem no runtime (nenhuma pasta, só o `WeakSet` do próprio compilador em `parser/lower.ts`); nada a fazer.
- **Provas.** `fixtures/checks/native-map/map_hash_ordered_semantics`, `native-set/set_hash_ordered_semantics` (ordem, delete+reinserção, delete/insert durante `forEach`/`for...of`/iterador mantido, `NaN`/`±0`/fração boxada, chaves mistas, `clear`, 100 mil entradas), `native-map/map_hash_ordered_metamorphic` (Map + Set contra modelo de pares, semente fixa, 33 000 operações, 0 divergências), iguais ao Node em arm64/x86_64 O0/O2. Custo: `scripts/dev/map-cost-check.ts`.
- **Não validado.** Celular/Android (GC em TS), ARMv7 (só compila), `Map` com chaves `bigint`/`symbol`, tempo de relógio. O hash fracionário aloca boxes temporários (aritmética de double fora da lane quando a expressão tem uma operação só).

## 331) Compilador: tamanho do dylib de uma tela de UI (`examples/app de pedidos`, 2026-12-12) — fatias medidas

Base: `__text` 15,90 MB (3,98 M instruções), `__LINKEDIT` 14,39 MB (330 mil símbolos), dylib 30,8 MB, `dlopen` ~3 ms, `main` (init de módulos) ~12,2 ms. Medição: `bun run cli.ts compile examples/app de pedidos/features/login/ui.tsx --artifact=shared --platform=darwin`, `nm`, `size -m`, `scripts/ntui-headless-bench.c cold`.

- **Fatia 1 (símbolos) — FEITA.** Os ~320 mil símbolos eram rótulos `.L*` (no Mach-O só `L`/`l` é privado do montador; `.L*` vira símbolo local `t`/`d`) e `.private_extern` promovidos entre partes do `parallel-assemble`. O link Mach-O agora passa `-Wl,-x` (`cli.ts`): `dlsym` só enxerga exportados, que continuam (globais não são tocados). `--keep-symbols` ou `NTSC_KEEP_SYMBOLS=1` preserva os nomes (`sample`, `atos`, profilers; **o histograma/`sample` do scroll precisa disso**). Não renomeei `.L`→`L` no `.s`: o particionador promove rótulo local a global oculto para atravessar partes, e símbolo `L` é temporário no MC (não pode ser exportado). ELF/PE ficam sem `-x` (sem como validar o link cruzado aqui). Teste: `packages/ts-native-compiler/src/shared-symbols.test.ts`. Resultado: `__LINKEDIT` 14,39 → 1,10 MB, símbolos 330.495 → 8.951, dylib 30,8 → 17,5 MB; `__text` e `dlopen`/`main` inalterados.

## 335) Compilador: pós-passe `save-elim` (arm64) — FEITO, medido no app de pedidos (2026-12-12); achados pré-existentes ABERTOS
- **O que é:** `packages/ts-native-asm/src/post/` (parser arm64 + CFG + vivacidade; ver `post/README.md`) remove os pares `str xR,[sp,#-16]!`/`ldr xR,[sp],#16` de x9..x15 cujo R está morto depois do restore. O emissor salvava os 7 temporários em todo `bl` (18% das instruções). Funções com forma não modelada ficam intactas (helpers asm com frame `stp x29,x30,[sp,#-N]!`, `svc`, `[sp,x,lsl]`). Chaves: `NTSC_ASM_POST=0|1`, `NTSC_ASM_SAVE_ELIM=0`, `NTSC_ASM_POISON_DEAD=1` (veneno `0xdead<<48` no restore removido), `NTSC_ASM_POST_STATS=1`. `NTSC_GC_STRESS=N` (compilação): coleta a cada N alocações no shim `ntsc_alloc_heap/raw`.
- **Medido (app de pedidos, mesma árvore, `--artifact=shared`, antes → depois):** `__text` 13.512.388 → 11.293.332 B (-16,4%); dylib 15,32 → 13,09 MB; push+pop de x9..x15 ≈ 19,7% do baseline (critério ≤35%); `pushPackedDrawCommand` -22% (medição da versão anterior do passe: 20.198 → 15.754 instruções). Compilação: o passe custa ~3,3 s de ~42 s de CPU de usuário (3 pares alternados, diferença dentro do ruído). Dinâmico (ui-reference, `ui-bench`): instruções por rebuild 39,37 M → 37,92 M (-3,7%); escrita com veneno 38,86 M: a maior parte do que saiu está em caminhos lentos/frios, não nos quentes. Hashes de quadro idênticos (`first d1878e13`, `rebuild e57ea1e2`; rolagem `80c95843`) e `ui-host-image` com os mesmos 20 `ok`.
- **Prova:** `post/save-elim.test.ts` (17 testes: vivo através de chamada, laço com aresta de volta, desvio, argumento implícito de helper, rejeição, junção de pilhas, subsequência); fixtures `codegen_save_elim_{live_across_call,loop_backedge,try_setjmp,gc_held_in_callee_saved}` (+`_o2`) com `NTSC_ASM_POISON_DEAD=1`; amostra de ~200 fixtures de language/arrays/classes/async/codegen/native-json/map/set no celular (arm64 O0/O2 com veneno): nenhuma divergência (as que falham são fixtures negativas ou que o Node não roda, e `switch_constant_compile` O2, que falhava igual com o passe desligado; CORRIGIDO 2026-12-13, ver a seção "switch constante em O2"); `asm-fn-diff --subsequence`: 1.753 funções idênticas, 2.866 menores, 0 violações; `NTSC_GC_STRESS=997`/`37` com veneno: mesmo hash de quadro que sem o passe; x86_64/ARMv7: `.s` com o mesmo hash com o passe ligado e desligado (3 fixtures).
- **Contrato que o passe impõe ao builder:** `lines.length` nunca diminui (rótulos como `.L_jump_zero_skip_<n>` usam o comprimento); a linha removida vira `""` e `emit()` as descarta. Quem passar a depender de `lines.length` para outra coisa precisa saber disso.
- **ACHADO pré-existente (CORRIGIDO 2026-12-13, x86_64): `x += 1 + (f() % 2)` — atribuição composta com chamada no lado direito — travava ou dava resultado errado.** Causa: `emitExpr` de `Assignment` avaliava o rhs primeiro e só então pedia os temporários `current` (lado esquerdo) e `result`; o rhs com chamada deixa o pool de 4 temporários do x86_64 esgotado (releases fora de ordem não rebobinam), o `temp()` devolvia o registrador VIVO do valor (`%rax`) e `current` o sobrescrevia (`while (pos < n) { pos += ... }` não terminava; `n -= 1 + spin(n) % 2` dava 300 em vez de 33751). arm64 (9 temporários) escapava por folga. Correção em `packages/ts-native-compiler/src/llvm/emitter/expr.ts` (`case "Assignment"`): `+= -= *= /=` em identificador não-string cujo rhs contém `Call`/`Await`/`Assignment`/`++`/`--`/`?.`/`??`/`?:` usa o ramo em slots do frame (o mesmo dos bitwise): lê o lado esquerdo ANTES do rhs (ordem do JS: `x += (x = 100)` usa o x antigo) e o `Binary` relê dos slots. Rhs sem chamada mantém o caminho rápido (inalterado). Fixture `codegen_compound_assign_call_rhs` (+`_o2`, 4 modos contra o Node). Limites: `s += f()` em string e o alvo membro (`o.p += f()`, `emitMemberCompoundAssignment`) não mudaram (a fixture cobre o membro e passa; string coberta só com rhs sem chamada de pool). A fixture `codegen_save_elim_loop_backedge` ainda escreve `pos = pos + ...` (inofensivo).
- **ACHADO pré-existente (ABERTO, arm64): `typed_store_shape`, caminho lento** (`__ntsc_fn___ntui_owner_track_box` e irmãs): depois de `bl _ntsc_set_property`, a junção `.L_typed_store_shape_done_*` lê **x10** (o valor atribuído), que só o caminho rápido preserva. Hoje só serve ao valor da expressão de atribuição. Achado pela auditoria de ABI (`asm-traffic --audit`).
- **NÃO feito / limites:** (1) **o passe sai DESLIGADO por padrão** (`POST_ON_BY_DEFAULT=false`; ligar com `NTSC_ASM_POST=1`): o brief só o liga com tudo verde, e `--gate-input` (`mail.type.*`) e `walk.worst_instr_m` ausente seguem vermelhos (iguais com e sem o passe). Para ligar: trocar a constante depois de esses gates ficarem verdes e rodar o `check:compiler` completo uma vez; (2) 25 funções ficam fora (helpers asm à mão com frame não padrão; frames > 4095 B cuja constante não está a 6 linhas do `sub sp,sp,x16`); (3) `ui-host-input` é INSTÁVEL e pré-existente (o mesmo dylib sem passe deu 5, 6 e 7 `ok` em execuções diferentes); os gates `mail.type.*` falham igual SEM o passe; (3b) o hash x86_64/ARMv7 do `.s` é idêntico ao de uma árvore sem nenhuma linha do passe (o filtro de linhas vazias do `emit()` só roda se o passe apagou algo); (3c) a regra I2 agora propaga cópias (`mov x21,x9; add x22,x21,#8`); desvios para rótulo fora da região contam como leitura de todos os registradores; (4) `check:ai` está em 10 linhas ` :: ` por arquivos de outros trabalhos (`android-web-app.ts` com crase em comentário, `features/react`, `value-core-no-zero-sentinel`), nenhuma em `post/`.

## JSX intrinseco dentro de ternario/`&&` como filho reativo (RESOLVIDO, 2026-12-13)
- **Sintoma:** `{sig.get() ? <div /> : null}` falhava com `[emit] Unresolved identifier: div` (com componente `<Spin />` compilava).
- **Causa:** `collectCaptures` em `lowerJsxReactiveExpression` (`packages/ts-native-compiler/src/parser/lower.ts`) tratava TODO identificador como captura do closure reativo, inclusive o nome da tag intrinseca (`div`) e nomes de atributo (`id`, `className`); a captura virava `bindingReference("div")`, sem binding.
- **Correcao:** a coleta pula `JsxClosingElement`, tags minusculas e nomes de `JsxAttribute` (so valor/spread/componente capturam).
- **Fixture:** `tsx_jsx_in_conditional_child` (ternario, `&&`, ramos intrinseco/componente).

## Switch de discriminante constante em O2 perdia o alvo do `break` (RESOLVIDO, 2026-12-13)
- **Sintoma:** `switch_constant_compile` falhava em `-O2` com `break used outside switch or loop` (já falhava antes do passe `save-elim`).
- **Causa:** `simplifySwitch` (`packages/ts-native-compiler/src/optimizer/index.ts`) dobra o switch de discriminante constante concatenando os corpos das cláusulas a partir da escolhida, mas deixava os `break` nos corpos; sem o switch, o emissor não tinha alvo para eles. A concatenação também ignorava que o `break` encerra o fallthrough (o corpo de `case` seguinte entrava junto).
- **Correção:** a cadeia é cortada no primeiro `break` de topo do switch (que é descartado); se sobra `break` que sairia do switch em nível mais fundo (`if`/`try`, ou rotulado com o rótulo do switch), o switch é mantido. `break` dentro de laço/switch interno não conta.
- **Prova:** fixture `switch_constant_break_o2` (run, O2: fallthrough, `default` sem `break`, `break` dentro de `if`, `continue` de laço externo) e `switch_constant_compile` verdes em O0 e O2.

## 341) Windows x86_64: o que a primeira execução real corrigiu (2026-12-13)
- A pilha do código gerado não é alinhada em 16 bytes no ponto de chamada; a fronteira com o Windows realinha (`WINDOWS_ABI.md`, "alinhamento de pilha").
- `_abort`, `_puts`, `_strtol` e `ntsc_gc_*` ganharam entrada Microsoft x64 em `runtime/windows/ntsc_runtime.windows.c`.
- Função exportada sai na DLL por `emitPublicHostEntry`; símbolo de DADO não sai.
- App de interface hoje é um `.exe` só, com janela e D3D12 (`WINDOWS_ABI.md`, "App de interface no Windows").

## 342) Windows: FFI de DLLs do sistema, COM por vtable, callback e EXE (win-ffi, 2026-12-13)
- **Estado.** `foreign.lib("<dll>")` deixou de ser lista fechada no alvo windows (kernel32, user32, dxgi, d3d12, d3dcompiler_47, ole32, vulkan-1...): import por nome na ligação (`importLibraries` + `zig dlltool`); `foreign.table("vtable", { receiver }).fn<T>(slot)` chama método COM; callback via `abi.c` + `foreign.addressOf`; EXE = o assembly `shared` ligado sem `-shared`. Prova NO PC (`scripts/windows/windows-ffi-prove.ts`): GetTickCount64/QPC, VirtualAlloc/Free, DXGI `CreateDXGIFactory1` → `EnumAdapters1` → `GetDesc1` (3 adaptadores, HRESULT `DXGI_ERROR_NOT_FOUND` exato), `qsort` com comparador TS que aloca (55 166 chamadas, GC no meio), EXE com `ExitProcess(42)`. Detalhes: `WINDOWS_ABI.md`.
- **Bug corrigido na raiz.** Parâmetro `u32` de `abi.c` chegava como a palavra crua (lixo nos 32 bits altos de um `UINT` mudava `msg === WM_PAINT`); agora `u32` é zero-estendido (`juint`, `lower.ts`/`statements-functions.ts`), em todos os alvos. `number`/`i32` já eram Int32; `usize`/`ptr` seguem palavra inteira.
- **Limites.** Struct por valor, variádica com float, `u8/u16/i8/i16` em parâmetro de callback (chegam como palavra: declare `i32` e mascare). Callback: mesma thread, `throw` não atravessa a fronteira.
- **NÃO verificado.** Execução ARM64 Windows; DLL opcional por `GetProcAddress` num caso real; efeito do `juint` em ARMv7/Android (só darwin x86_64/arm64 rodou: `abi_c_word_params` e `native_ffi_indirect` passam).

## 343) Windows / D3D12: tradutor WGSL → HLSL (SM 5.1) provado no `D3DCompile` do PC (win-hlsl, 2026-12-13)
- **Estado.** `packages/native-webgpu/src/wgsl/hlsl.ts` (`writeHlsl`) emite HLSL por entry point (wrapper de estágio, semânticas `TEXCOORD<loc>`/`SV_*`, `register(b|t|s<binding>, space<group>)`, uniform com o layout de bytes do WGSL por padding explícito, `row_major`, `mul(b, a)`). No PC (`hlsl-check.c`, `D3DCompile` vs_5_1/ps_5_1): 224 shaders (os 16 programas da UI x vs/fs + o corpus do tradutor + 9 formas de uniform de layout), 223 sem erro nem aviso, 1 aviso (X3557, corpus), 0 erros, 0 truncamentos; 364 offsets de cbuffer na reflexão = WGSL. Fica de fora: 3 entry points do corpus (`&&`/`||` com chamada à direita: o HLSL não curto-circuita).
- **Causas achadas pela execução real (corrigidas no writer).** (a) `discard` condicional + derivada = `internal error: argument pulled into unrelated predicate` do FXC no `gradient (clip)` da UI: sai `clip(-1.0)`; (b) `return` antecipado = X4000 falso: `if/else`; (c) `continue` em `switch` = X3708: flag + `break`; (d) `v[k] = x` com `k` dinâmico = X3500: helper `ntwg_setlane_*`; (e) divisão inteira com sinal = X3556: por `uint`; (f) membro depois de struct: o HLSL não arredonda o struct a 16 (medido por `D3DReflect`: `float` depois de `struct{vec3}` cai em 12): padding pelo offset do WGSL; (g) `dpdx/dpdy/fwidth` simples = variantes `_fine`.
- **Limites.** `&&`/`||` com chamada de função à direita, compute, f16, storage, array dinâmico/retornado, matriz de duas linhas em array de uniform: recusados com diagnóstico. `SV_VertexID`/`SV_InstanceID` sem prova de incluir `firstVertex`/`firstInstance` (o backend confere).
- **NÃO verificado.** Equivalência numérica contra Metal/Vulkan e ligação VS↔PS no pipeline (só com `D3D12CreateDevice`); DXIL/SM 6; o writer de uniform foi conferido pela reflexão do FXC, não por um driver.


## 344) Windows / D3D12: backend do native-webgpu provado fora da tela; limites e o que falta (win-d3d12, 2026-12-13)
- **Estado.** `native-webgpu/src/d3d12/` roda o triângulo, 14 sondas de recurso e o corpus de expressões no PC (Intel UHD 620, NVIDIA MX130, WARP), via ssh sem desktop (`scripts/windows/d3d12-prove.ts`). Intel e WARP iguais ao Chrome; a NVIDIA (adaptador escolhido por padrão) difere por 1 no canal (127 contra 128) em 4 sondas: arredondamento de 127,5 → unorm do hardware, não afrouxado no teste (que por isso usa `intel,basic`).
- **Limites.** Cópia GPU só para buffer MAP_READ (buffers comuns vivem em heap UPLOAD); sem depth/stencil, multisample, storage buffer, compute; offset de cópia de textura múltiplo de 512 e `bytesPerRow` de 256; 4096 descritores CBV/SRV e 512 samplers por encoder; `firstInstance`/`baseVertex` não nulos recusados quando o shader lê `instance_index`/`vertex_index`.
- **Armadilha do runtime.** `usize` devolvido ≥ 2^61 aborta (0xC0000409) e passar handle GPU > 2^53 como `usize` também; endereço GPU e handles de GPU são lidos/passados como `ptr`.
- **FXC.** Leitura de lane de vetor de cbuffer (`[2]` e `[i]`) saía errada; corrigido no writer (swizzle / `ntwg_lane_*`). `builtins-trig` e os 3 `short-circuit-*` seguem fora do igual ao Chrome (sin/cos de argumento grande do D3D; `&&`/`||` com chamada à direita recusado).
- **NÃO verificado.** A debug layer em execução, depth, DXIL/SM6, `writeTexture` com um encoder aberto (o upload executa antes da lista dele), quadros simultâneos em voo.

### Chamada opcional de closure ausente — corrigido
O lowering descartava o operador em `props.callback?.(arg())`. A emissão entrava na armadilha de chamada inválida após avaliar argumentos. A flag `Call.optionalCall` testa o alvo resolvido antes de avaliar os argumentos. A guarda opcional do receptor continua independente. Ver `optional_closure_call`. O teste de despacho vertical também verifica que o evento foi tratado sem erro, pois o deslocamento calculado sozinho não comprova o sucesso do handler.

### O2 e estreitamento de variável após chamada
A leitura após uma chamada podia usar o literal inferido por uma guarda anterior, mesmo se a função modificasse a variável capturada. A otimização de literais de identificadores exige agora tipo literal do próprio símbolo para variáveis. Isso preserva a leitura corrente nas guardas com efeitos. Ver `closure-mutated-facts.test.ts` e `optional_closure_call`.

### Android arm64: `String` de fração calculada saía errado — corrigido, ver §415

### Ponteiro de C onde o tipo diz `number` (2026-12-23)

- **Corrigido.** `ptr` é `number` para o verificador e, em execução, um número, um objeto com o endereço ou `null`; `utf8` pode ser `null`. A pista numérica
  acreditava no tipo e lia o objeto como double: endereço 0 (`native_crypto_kernels` caía) ou `ponteiro === null` falso. `numeric/foreign-values.ts` segue de
  onde esses valores saem e onde são postos; o que eles alcançam fica como Value. Nenhuma função da tela de exemplo saiu da pista (370).
- **Corrigido no §412.** Conta direta sobre um `ptr` devolvido por C (`malloc(8) + 4`) dava `NaN` sem aviso.

### Pista numérica: limites (2026-12-22)
- arm64 e x86_64. ARMv7 segue no caminho geral. Em x86_64 nenhum registrador de ponto flutuante sobrevive a uma chamada: o double vivo vai ao frame.
- Suposições sem conferência em execução: menos de 2^47 somas num acumulador por ativação de laço; `mem.readUsize` guarda os 61 bits baixos,
  como no caminho geral.
- Fora da pista: literal de texto, objeto, closure, exceção, `await` e `%` de números não provados inteiros.

### `x++` de fração devolvia lixo — corrigido (2026-12-22)
`p++` com `p = 1.75` numa variável local tratava a referência ao Number como inteiro. Agora é `p - (-1)`. Ver `numeric-lane.test.ts`.

### Conversão para 32 bits de número acima de 2^63 — corrigido em arm64 e x86_64 (2026-12-22)
`1e19 | 0` dava −1 em arm64 e 0 em x86_64. Agora é o módulo 2^32 exato. ARMv7 não foi conferido. Teste: `number_to_int32_heap_double_runtime`.

### Soma longa travava a compilação — corrigido (2026-12-22)
A inferência de tipo visitava cada operando duas vezes: tempo exponencial no número de parcelas. Programas que passavam de 60 s compilam em 5 s.

### `String` de número com empate exato na última casa — corrigido (2026-12-25), ver §411

### `obj?.membro` lia o campo ou chamava o método errado, sem erro — corrigido (2026-12-22)
O acesso opcional tirava o deslocamento do tipo e não conferia a forma do objeto, ao contrário de `obj.membro` (§178). Dois casos:
`Classe | undefined` não era reconhecido como classe (com um campo declarado entre métodos, `panel?.grow()` chamava o método vizinho); e um
objeto mais largo que o tipo devolvia outro campo. A escrita por chave de união (`obj[chave] = v`) tinha o mesmo furo. Agora a guarda de
forma vale para toda leitura e escrita por `typedDispatch`, e outra forma vai pelo nome. Foi achado porque `screen?.resize()` chamava
`bookFor()` e o app caía ao abrir o teclado. Fixture `optional_chain_shape.ts`.

### `obj?.getter` dava sempre undefined — corrigido (2026-12-22)
O nome era lido como campo, e um getter não é campo. Agora a chamada opcional de método cobre o acessor. Fixture `optional_chain_getter.ts`.

### Propriedade declarada no parâmetro do construtor — corrigido, ver §410

## Interface: o que falta no motor (2026-12-22, aberto)

O motor em tabelas (`packages/ts-native-ui-engine/src/box-tree/`) é o único. As seções que descreviam defeitos do motor anterior saíram deste arquivo; estão no histórico do git.

**CSS**
- `display: grid` (2026-12-23) cobre o Grid nível 1. Fora: `subgrid`; área de grade como referência de um filho absoluto; lista com janela dentro de uma grade (as linhas são todas criadas).
- Aninhamento, `@layer`, propriedades lógicas, `unset`/`initial`/`revert`/`all`, `ch`/`lh`/`dvh`/`svh`/`lvh`, cores em qualquer espaço, `color-mix()`, cor relativa e `translate`/`rotate`/`scale` (2026-12-23).
  Fora: `@container`, `@scope`, `@property`, `rlh`, `cq*`; lado lógico em texto da direita para a esquerda; `currentColor` dentro de
  `color-mix()` ou de cor relativa; cor fora do sRGB é cortada canal a canal; `rotate` em eixo que não seja `z`; `revert` vale como `unset`.
- `url()` em `filter` e `backdrop-filter` (o resto dos dois existe desde 2026-12-24, `UI_FILTERS_DECISION.md`); `clip-path` com `polygon()` e `ellipse()` (§488), `mask`, `mix-blend-mode`, `float`, `columns`, tabelas, `text-wrap: balance`, `hyphens`; itálico sintético;
  raios elípticos.
- `background-clip: text` e `background-attachment: fixed` não têm efeito; borda `double`, `groove`, `ridge`, `inset` e `outset` sai sólida; a transição de
  `text-shadow` não tem quadros intermediários.
- `text-shadow`, camadas de fundo com `url()`, `text-overflow`, `line-clamp`, `overflow-wrap`, `word-break`, `pre-wrap`, borda tracejada e `tabular-nums`
  (2026-12-23) são comparados ao Chrome em `fixtures/screens/css-look` e na régua (`wrap-*`, `clamp-*`).
- Faixas `fr` com fator quebrado (`1.1fr`) podem diferir do Chrome em 1/64 px na última faixa; um item que atravessa faixas `fr` numa grade
  `max-content` quebra o texto no Chrome, que perde 1/64 px na soma, e não aqui.
- `::placeholder` (e `::-webkit-input-placeholder`) só aceita `color` (2026-12-24): vira `-hint-color` no próprio campo, sem herdar. Peso, tamanho e `opacity` da dica são os do
  campo.
- `html` e `body` são uma caixa só (`pageKind` em `compose.ts`): chegam a fonte, a cor, as variáveis, o `rem`, `padding`, borda, `display`, `gap`, altura e fundo.
  Ficam sem efeito a margem, a largura, `position` e `overflow` do `body`, a caixa do `html`, `::before`, animação e estado (`body:hover`) dos dois. A margem do
  `body` sem regra é 0, e não os 8 px do Chrome. Um degradê do `body` cobre a página, e não a janela.
- Mudar `display` por estado (`:hover`…) não refaz a estrutura. Valor herdado de elemento animado não chega aos filhos.
- `transform` não conta na extensão da rolagem; recorte arredondado não entra na busca do toque; a raiz não obedece a `scroll-snap`.

**Texto e imagem**
- Emoji, latim estendido e escritas fora do latim: no macOS e no Android vêm do sistema (§432); no Windows são desenhados como `?`. `monospace` desenha Roboto.
- Ligaduras, só as das fontes de ícones (§703): o Chrome junta `fi` do Roboto e a palavra fica 0,1 px mais estreita.
- `<img>` de SVG com `currentColor` devia ser preto. `<img>` quebrada com `alt` e só altura mede errado.
- O limite de 64 MP na decodificação e a orientação EXIF variam por sistema: o limite só existe no Android, e o Windows ignora a orientação.

**Interação**
- Não há `<select>` (`<textarea>`: §566). O `<select>` com lista veio depois: §710.
- Página nova abre na rolagem da anterior; Voltar não devolve a posição, nem fecha um menu aberto.
- Dado alterado no lugar (sem `set`) não atualiza a tela e não avisa. Proposta no §417.
- Android: exceção não capturada encerra o app em arrastes de 60 ms; a barra de status ficava branca sobre tela escura (corrigido em 2026-12-24: `Screen.backdrop`).

**Aparência**
- Texto pequeno em escala 1 fica serrilhado.
- `bun run test:ui-chrome` compara as caixas com folga de 0,25 px; tem 2 passos com diferença conhecida, em `scripts/ui-chrome.known.json`.

## Toque em caixas com `transform` · corrigido em 2026-12-22

Nada dentro de uma caixa com `transform` recebia toque: a busca reduz o recorte a um ponto, e `movedSpace` lia esse recorte já arredondado
para pixels, com largura zero. O ponto agora vem de `spaceBounds`, sem arredondar. Junto, `staysInside` ignorava filhos movidos por
`transform`: o pai fora do ponto (ou da tela) pulava o filho, e um pai com `overflow: hidden` não o recortava. Testes em
`packages/ts-native-ui-engine/src/box-tree/screen.test.ts`. No app de pedidos, o menu lateral abria mas o fundo escuro recebia todos os toques.

## O valor de uma variável era deduzido da última atribuição do texto · corrigido em 2026-12-22

O emissor guardava por variável o que o inicializador ou a atribuição mostrava (tipo, forma do literal, tamanho do texto, retorno da função)
e valia a última atribuição EMITIDA, em qualquer lugar do programa. `let a: string | undefined;` no módulo, atribuída em algum ponto, fazia
`a ?? "f"` devolver `undefined` em outra função; laço, ramo do `if` e closure tinham o mesmo furo, e em alguns casos o programa caía. O mesmo
valia para propriedade de literal: `const o = { s: "x" }; o.s = undefined; o.s ?? "f"`. Agora `emitter/reassigned.ts` levanta antes da emissão
o que é escrito de novo: variável reatribuída fica só com o tipo do checker (`numberTyped`, `stringTyped`), e propriedade escrita em algum
lugar do programa não é deduzida do literal. Achado porque as páginas do exemplo passavam no Bun e divergiam compiladas. Custo medido: dentro
do ruído (até 2%) no motor de UI. Fixtures `reassigned_variable_facts.ts` e `rewritten_property_facts.ts`.

### `texto += valor` em propriedade perdia o texto em -O2 — corrigido (2026-12-22)
Com o tipo do alvo desconhecido, `+=` numa variável somava como número. Agora passa pela soma binária, que confere se há texto.

### Expressão reativa de JSX não achava uma constante renomeada — corrigido (2026-12-22)
Dois módulos com uma constante de topo de mesmo nome, lida dentro de JSX, davam "Unresolved identifier". A captura agora usa o nome já trocado.

## Telas alteradas que diferiam da tela feita do zero · corrigido em 2026-12-22

Achadas pelo conferidor `box-tree/as-new.ts` nas páginas `touch-lab`, `drawer-lab`, `list-lab`, `form-lab` e `state-lab` do exemplo:
- `:checked + label` e outros estados lidos do vizinho não refaziam o vizinho (`beside` em `cascade.ts`/`tree.ts`);
- a tabela de estilos nunca devolvia lugares: muitas trocas de tamanho ou tema a enchiam (`resetLooks` no `resize`);
- `checked={sinal}` e `value={sinal}` não acompanhavam o sinal.

Limites que ficam: mudar `display` por estado (`:hover` etc.) não refaz a estrutura dos nós; valor herdado de elemento animado não chega aos
filhos; recorte arredondado não entra na busca do toque; `transform` não conta na extensão da rolagem; sinal criado dentro do corpo de um
componente é refeito quando o componente roda de novo.

## Uma regra de posição na folha tornava a tela inteira lenta · corrigido em 2026-12-22

Bastava um `:nth-child`, `:first-child`, `:empty`, `+` ou `~` em qualquer parte do CSS para o motor deixar de manter pedaços prontos em
todas as telas: cada linha que entrava numa lista fazia as outras serem escritas, medidas e posicionadas de novo. Agora
(`placedFor`/`placeBits` em `cascade.ts`, `staysAlike` em `tree.ts`) um elemento só é comparado com as regras de posição que podem casar com a
sua tag, id ou classe, e um componente é mantido se na posição nova casa com as mesmas. Nas listas, `nth-child`, `first-child` e `last-child`
contam as linhas todas, e não só as que existem. Prova: `lists.test.ts` (elementos escritos por passo de rolagem).
Scroll Lab, Redmi, versão de release, quadros perdidos: 1.000 linhas 74% → 0,0%; profundas 81% → 0,2%; mistas 64% → 0,0%; ricas 60% → 0,5%.
CPU por quadro: 32 → 6,4; 110 → 6,5; 25 → 5,8; 44 → 5,8 ms. Memória 59 MB.

Limite: com `+` ou `~` entre linhas de uma lista, a primeira linha existente (acima do que se vê) só sabe da anterior quando esta entra.

## Página nova abria já rolada · corrigido em 2026-12-22

A janela, ou a caixa do layout, continuava onde a página anterior a deixou. Agora a nova começa no início e, ao voltar, a anterior reaparece onde
estava (`box-tree/page-scroll.ts`, regras em `TS_NATIVE_UI_SCROLL_FLOW.md`; prova em `routes.test.ts`). Junto: a posição da janela de uma tela
desmontada valia para a tela montada depois dela (`clearScrolls`).

## `a ?? b` devolvia `undefined` depois de um índice com ternários aninhados · corrigido em 2026-12-22

`lista[x < n ? x : x === 3 ? 1 : 0] ?? reserva`, depois de um laço que lê `lista[c]?.campo`, saía `undefined` no arm64 em O0 e O2. O pool de
registradores temporários dava a volta e o indicador "é nulo" ocupava o registrador do valor que estava testando. É o caso do §99 (`&&`, `!`)
que faltava na `??`: `emitNullishFlag` e `emitNullishFlagFromValue` passaram a usar `flagRegisterBesides`. Visto na tela como
`border-radius: 8px 0 0 8px` sem canto nenhum no aplicativo, com o Bun certo. Fixture `nullish_computed_index_pool` (Node, 4 modos).

## Mac: expandir a janela congelava a tela e segurava memória de vídeo · corrigido em 2026-12-22

Dois defeitos do backend Metal, vistos ao mudar o tamanho da janela:
- a camada apresenta com a transação durante o arraste, e o `presentDrawable:` do command buffer não chega à tela nesse modo: a imagem parava e,
  ao soltar, o quadro seguinte esperava 1 s por um desenhável. Agora o desenhável é apresentado depois de `waitUntilScheduled`;
- cada `createView` retinha a textura e nada a soltava: 40 tamanhos deixavam 558 MB na GPU, agora 51 MB. O Vulkan tinha o mesmo erro nas vistas.

Prova: `webgpu-metal.test.ts` (memória depois de 40 tamanhos). O congelamento só aparece numa janela real, porque uma camada fora da tela não o
mostra: foi conferido por captura da janela durante e depois do arraste, e não tem teste automático.

## 345) Texto do C era emprestado, `JSON.parse<T>` caía no parse dinâmico em silêncio (2026-12-22, CORRIGIDO)

Achados ao escrever um app de códigos TOTP; os três primeiros davam valor errado ou queda, sem aviso.

- **Retorno `utf8` do FFI não copiava os bytes.** A `String` apontava para a memória do C; quando o sistema a liberava (pool de autorelease), o texto mudava.
  Agora copia (`ntsc_string_from_bytes`). Teste: `native_ffi_utf8_return_copy`.
- **`JSON.parse<T>` com `T | null` num campo.** O esquema não era montado e a chamada virava parse dinâmico, enquanto o resto do código lia os campos por posição
  fixa: `lista.length` dava 6 numa lista vazia. Agora `T | null` e uniões de escalares são lidos, e o que não couber é erro de compilação. Testes:
  `native_json_parse_unions`, `native_json_negative_parse_shape`.
- **`JSON.parse<T[]>(texto).map(f)`** derrubava o programa: o passe casava a chamada só pela posição no fonte, e o `.map` começa no mesmo lugar que o
  `JSON.parse`. Agora confere também o nome do método e o receptor (mesma família do §105).
- **`{sinal.get() ? ... : null}` no JSX não via o que as funções de dentro usavam** ("Unresolved identifier"), e o que via era uma cópia do valor. O trecho
  agora é tratado como a função que é: `collectCapturedVars` conta a expressão reativa como dona do código dela, e o ambiente é o registro em volta, igual a
  qualquer closure. Teste: `ts_native_ui_scene_reactive_capture`.

## 346) Nomes e posições tomados uns pelos outros, e registrador vivo sobrescrito (2026-12-22, CORRIGIDO)

Todos davam valor errado sem aviso. A causa comum era o compilador adivinhar a identidade de alguma coisa.

- **Nó do fonte achado pela posição (`linha:coluna`).** Agora cada `loc` lembra o nó de onde veio (`ir/source-node.ts`); quem não tem origem responde
  `undefined` e segue pelo caminho geral. O código que o próprio compilador gera nunca é perguntado ao verificador de tipos.
- **Local com o nome de uma declaração de topo de outro arquivo** lia e escrevia a do outro arquivo. `distinct-locals-pass.ts` renomeia o local. Teste:
  `module_local_hides_top_level`.
- **Duas declarações de topo com o mesmo nome** viravam uma. Agora é erro de compilação; só o apelido idêntico do mesmo import é emitido uma vez.
- **Módulos com o mesmo final de caminho** recebiam o mesmo sufixo, e as declarações homônimas se misturavam. O sufixo cresce até ser único. Teste:
  `module_same_tail_of_path`.
- **Função homônima de outra passada a `addressOf`** perdia o próprio nome: a comparação era por texto, agora é pela declaração.
- **Pool de registradores cheio devolvia um registrador vivo.** Em arm64 e x86_64 há alocação por varredura linear (`ts-native-asm/src/post`), e
  `NTSC_ASM_ALLOC_CHECK=1` prova cada alocação. `NTSC_ASM_ALLOC=0` volta ao pool; armv7 ainda usa o pool.
- **Texto + número caía em Linux e Android x86_64.** Um valor guardado com `pushq` antes de uma chamada deixava a pilha fora dos 16 bytes, e a biblioteca C
  falha nesse caso. O valor pendente agora é um registrador virtual. Teste: `stack-alignment.test.ts`.
- **`abi.c` com o primeiro parâmetro `usize`/`ptr`, ou com tipo nomeado por apelido**, tratava o número como objeto opaco. Testes: `abi_c_pointer_first`,
  `abi_c_aliased_types`.
- **Runtime fora do passe de layout** (`includeInTypedLayoutPass` falso, como o de `native:url`): com a origem exata, os acessos dele passaram a ser lidos por
  posição fixa e com o verificador errado (`url.format({...})` caía). `resolve-typed-layout-pass.ts` só atende os fontes que recebeu. Testes:
  `native_url_parse_format`, `native_util_inspect_format`.

## 347) Biblioteca que compilava e não funcionava, ordem de escrita e texto de números (2026-12-22, CORRIGIDO)

Uma sonda com um programa por membro da biblioteca, comparado ao Bun, achou cerca de 33 que compilavam e davam `undefined`, `NaN` ou queda.

- **Membro que o runtime não tem agora é erro de compilação** (`strict/lib-members.ts`), com a saída quando existe uma: `fn.name` e `fn.length` de função
  comum, `xs.entries().next()`, `xs.toLocaleString()`, `objeto.toString()`, `hasOwnProperty`, `match.input`, método de array lido sem chamar. O nome de uma
  classe (`Classe.name`, `erro.constructor.name`) funciona e continua aceito. Teste: `strict/lib-members.test.ts`.
- **Métodos de array que faltavam**: `reduceRight`, `flat`, `flatMap`, `toReversed`, `toSorted`, `toSpliced`, `with`, `copyWithin`, `toString`, e
  espalhamento em qualquer um. `reduce` de lista vazia sem valor inicial lança `TypeError`. Teste: `language_array_library`.
- **`a[i()] = v()`** avaliava o valor antes da chave quando um mexia no outro. Teste: `language_member_write_order`.
- **Função no valor padrão de um parâmetro** não via os outros parâmetros: agora eles têm registro próprio, em volta do corpo.
- **Inteiro acima de 2^53 no `console.log`** saía com todos os dígitos. Teste: `language_large_integer_text`.
- **Exceção que ninguém trata** só dizia "uncaught exception"; agora diz nome e mensagem. Teste: `language_uncaught_message`.

Em aberto: `erro.stack` é `undefined` (o tipo permite) e `Math.exp(1)` difere do V8 no último dígito.

## 348) Windows e bibliotecas compartilhadas: o que só valia no executável do Mac (2026-12-22, CORRIGIDO)

- **Número em texto numa biblioteca (`--artifact=shared`)** saía com 15 dígitos (`0.1 + 0.2` virava `0.3`): `number-format.ts` só era tecido em executável, e
  no Windows e no Android todo app é biblioteca ou sai dela. Agora entra onde o programa produz double e o converte, seja qual for o artefato.
- **`setTimeout` derrubava o programa no Windows.** A ordem das partes da inicialização em `.ctors` é a inversa da de `.init_array`, e o relógio era usado
  antes de existir.
- **Um import nativo com o nome de uma função do programa** (`setTimeout` de `native:timers/promises` e o global) se ligava ao errado.
- **Ponteiro de C lido como número**: os bits de um `ptr` com cara de `NaN` ou de inteiro eram convertidos.

Em aberto: aritmética direta sobre `ptr` não tem resultado
definido (use `mem.addr`); `Math.imul` não existe; `null + 3` dá `NaN` em vez de `3`. Em arm64 a alocação de registradores recusa, com erro e não em silêncio,
`sub sp, sp, xN` com registrador virtual.

## 349) JSX, pacotes por link e nomes do runtime (2026-12-23, CORRIGIDO)

- **Um componente chamado `Fragment` ou `jsx`** colidia com o runtime do JSX. As tags baixam para nomes internos. Teste: `ts_native_ui_jsx_import_source`.
- **Projeto que chega ao compilador por link simbólico** via cada pacote duas vezes (`Duplicate identifier 'Element'`). Cada pacote do workspace vale pelo
  caminho real. Teste: `pipeline/workspace-modules.test.ts`.

## 350) Mouse, X da janela e `performance` no Windows (2026-12-23, CORRIGIDO)

- **A janela não recebia mouse, teclado nem o fechar.** `export const WINDOW_TAKER = -21` de um módulo `"use raw"` é gravada como palavra de máquina e era lida
  como `Value` pelo módulo comum: `SetWindowLongPtrW` recebia outro índice e o endereço de quem trata as mensagens se perdia. Agora
  `optimizer/raw-module-names-pass.ts` põe o número no lugar do nome fora do módulo cru; ler ali uma variável dele que não seja constante inteira é erro de
  compilação. Vale também no sentido contrário: `const KB = 100` de um módulo comum entrava no cru como `Value` (801). Teste: `native_ffi_raw_module_constants`.
- **`performance.now()`** não ligava: o relógio monotônico do alvo é `QueryPerformanceCounter`, em `runtime/windows/ntsc_runtime.windows.c`.
- **Programa de terminal** terminava sem esperar timers e trabalho pendente: era montado como biblioteca. Agora é imagem de executável
  (`--artifact=executable --no-link` no alvo Windows; o kit liga com o mingw), com o mesmo fim de `main` do Mac e do Linux.
- **`native:process` no Windows e no iOS** caía no `platform.ts` genérico, que lança em cada operação, inclusive na de sair: uma exceção sem
  `catch` voltava a ele até estourar a pilha. Agora há `platform.windows.ts` e `platform.ios.ts`, e um erro lançado por um ouvinte de
  `uncaughtException` encerra com 7, como no Node. Teste: `native_process_uncaught_in_listener`. No Windows o laço só vigia sockets (§530).
- **`foreign.lib("c").fn("write")`** ligava ao `_write` interno, de outra convenção de chamada: nada saía em `stderr`.
- **`Date` não ligava**: `strptime`, `localtime_r`, `timegm` e as outras não existem no mingw. Estão no runtime do Windows, com calendário próprio
  (vale antes de 1970) e fuso do sistema. Limite: o Windows só guarda as regras recentes de cada fuso; em datas antigas ele aplica a mais
  antiga que conhece, e a hora local pode diferir da do Mac (São Paulo em 1969 sai com horário de verão). UTC é sempre igual.

## 351) Rede do navegador: limites e defeitos vizinhos · 2026-12-23

A API é nova (`WEB_NETWORK.md`, onde estão os limites por sistema). Em volta dela:

- **Corrigido: DLL chamada por um runtime não chegava à ligação.** `importLibraries` só olhava as chamadas do programa; `foreign.lib("winhttp")` num
  runtime tecido compilava e deixava o símbolo sem dono. Teste: `features/web/web.test.ts`.
- **Corrigido: no Windows o corpo não chegava em partes.** `WinHttpReadData` espera encher o espaço pedido, então o `EventSource` não andava; agora
  `WinHttpQueryDataAvailable` diz antes quanto há. E o `WebSocket` que o servidor derruba (12030) termina com `close` 1006, sem `error`, como no Node.
- **Não executado: `wss` com certificado aceito.** O `https` foi conferido em 2026-12-24 (`WEB_NETWORK.md`).

## 352) `toLowerCase`/`toUpperCase` quadráticos e a folha lida no aparelho · 2026-12-23 (CORRIGIDO)

- **`__ntsc_string_map_case` juntava letra por letra**: cada letra copiava o texto inteiro. 128 KB levavam segundos no Redmi 14C. Agora é uma
  cópia, em que só as letras que mudam são escritas; sem nada a mudar, volta o próprio texto. Continua só ASCII: `É` não muda (como antes).
  Fixture `native_string_case_linear` (+`_o2`).
- **A folha de estilos era lida ao abrir o app** (~255 ms no Redmi para as 1.182 regras do app de pedidos). O provider agora a lê na compilação
  (`write-sheet.ts`), e o app só relê tabelas (~7 ms). Teste: `write-sheet.test.ts` compara as 603 folhas do repositório com o parser.
- **Ainda aberto:** `s += x` em laço copia o texto a cada volta, em qualquer programa.

## 353) Baloo 2 e Quicksand saíram do motor · 2026-12-23 (MUDANÇA DE CONTRATO)

Eram fontes de um app, embutidas em todo app: 8,8 MB de atlas e seis tabelas de medida. O motor traz só o Roboto, regular e bold; os ids das fontes do
app começam em 2. Um app que usava `font-family: "Baloo 2"` ou `Quicksand` sem as trazer passa a ver Roboto: declare com `@font-face`, como na web
(`examples/pos-poc/app.css`).

## 354) Barra de rolagem: aparência padrão, ordem de pintura e caixas do fim para o começo · 2026-12-23 (CORRIGIDO)

- **A barra ficava atrás do conteúdo.** Era pintada ao sair do fluxo da caixa, e todo `View` do React Native é `position: relative`: suas camadas vinham
  depois. Agora sai após a última camada de dentro da caixa (`endBars`); um menu por cima da caixa continua cobrindo a barra.
- **Aparência padrão nova, nos três sistemas**: 4 px, redonda, a 2 px da borda, sem trilho. `scrollbar-width` e `scrollbar-color` continuam valendo.
- **`column-reverse` e `row-reverse` não rolavam**: o limite só aceitava posições positivas, e ali a sobra fica antes do começo. Testes em `screen.test.ts`.
- **Ainda aberto:** `wrap-reverse` e `direction: rtl` não invertem a rolagem.

## 355) Uma pilha de rede só: `packages/native-http` removido · 2026-12-23 (MUDANÇA)

- O pacote `native-http` (cliente e servidor bloqueantes sobre FFI) era anterior a `native:http`, `native:https`, `native:http2` e
  `native:tls`, e nada fora dos próprios testes o usava. Saiu com 62 fixtures, seus gates e quatro módulos do núcleo TLS que só ele chamava
  (`core/tls/{records,rsa-sign}.ts`, `core/tls13/{server-identity,trust}.ts`). As seções mais antigas que o citam ficam como história.
- **O que só ele fazia e foi trazido:** a renovação da chave de escrita. O TLS 1.3 limita cada chave a 2^24 registros (RFC 8446 §5.5); em `native:tls` a
  conexão falhava com `TLS13_EPOCH_EXHAUSTED` ao chegar lá. Agora quem escreve manda KeyUpdate na metade do limite
  (`TLS13_KEY_UPDATE_AFTER_RECORDS`) e um KeyUpdate malformado fecha com `ERR_SSL_BAD_KEY_UPDATE`. Fixture `tls_key_update_before_limit.ts`; contra o
  OpenSSL, `scripts/network/check-native-tls13-keyupdate.ts`.
- **O que não foi trazido:** recusar corpo em `205 Reset Content`. O Node envia o corpo, e `native:http` segue o Node.

## 356) Animações: o que custava o quadro e o que falta · 2026-12-23 (CORRIGIDO, com lacunas)

Medido no Redmi 14C (60 Hz) com as animações do app de pedidos.

- **GPU: tudo sob um `transform` ia ao programa que desenha tudo.** Na gaveta eram 26 ms por quadro contra 1,5 ms de uma rolagem. Quem só desloca
  agora é pintado no lugar, sem matriz (`onlySlides`): 4,3 ms. O grupo translúcido com matriz ocupava a tela inteira; agora tem o tamanho dele.
- **GPU: a sombra era calculada também embaixo da caixa e o grupo era colado pelo programa que desenha tudo.** Cada um tem o seu (`fs_shadow`, `fs_layer`).
- **GPU: foto e degradê do tamanho da tela não tinham programa barato** (cadastro: 15 a 26 ms por quadro). Só as pontas com canto usam o que desenha tudo.
- **CPU: um recorte de cantos redondos fazia cada quad perguntar se estava longe dos cantos**, 30% do quadro da folha. Agora a pergunta é da caixa.
- **CPU: classe trocada na raiz recompunha a tela** (613 elementos ao abrir a gaveta; agora 3): `rekind`/`settleKinds`.
- **Largura ou altura em `%` ou `calc()` parava no primeiro quadro da transição**: o valor novo era escrito na mesma expressão e parecia igual.
- **CPU: `!important`, a espera do `animation-delay`, a opacidade exatamente 1 e o estilo de imagem recompunham o estilo a cada quadro**: 15 vezes por
  quadro no fim da conta; agora nenhuma.
- **GPU: um lado de borda de cor própria pintava a caixa toda** com o programa mais caro, e foto sem transparência era misturada com o fundo.
- **Imagem que chegava no meio da animação ficava com tamanho 0** até o fim dela.
- **Coleta de lixo no meio da animação**: só começa acima de 16 MB. A matriz de cada caixa que se move (`movedSpace`) não cria mais objetos.
- **Android pedia o quadro seguinte depois de desenhar**: um quadro de 15 ms perdia a próxima batida e a animação ficava em 30 por segundo.
- **Aberto: a primeira vez que uma tela com muitos ícones SVG aparece.** Na primeira abertura da gaveta depois de abrir o app, os ícones são riscados
  todos no quadro em que entram na tela (`coverOf` → `ntuiSvgDocumentMark`): 58 ms no Redmi, um pulo de 67 a 83 ms. Depois ficam guardados e não custa mais.
  Repartir entre quadros não basta (os que vêm antes não têm essa folga); o ganho está em `svg-raster.ts`, onde 36% do tempo é criar número no heap.
- **GPU: o pixel da diagonal do canto entre dois lados de cor diferente** podia ser pintado duas vezes ou nenhuma: cada lado interpola por conta própria.
  Agora a distância é arredondada a 1/256 de pixel antes de escolher.
- **Falta:** `animation` com mais de um nome, `animation-play-state` e `calc()` dentro de `transform`.
- **Do compilador, ainda aberto:** `mem.readF32(a) + mem.readF32(b)` passa pela soma genérica (`ntsc_number_add_runtime`, que serve a texto) e cria um
  objeto; `mem.readF32(a) - mem.readF32(b) * -1` não. A primeira etapa da coleta marca todas as raízes de uma vez (20 a 40 ms no Redmi): é o quadro perdido que
  ainda aparece uma vez a cada poucos segundos de movimento contínuo.

## 357) `try` no macOS custava uma ida ao kernel · 2026-12-23 (CORRIGIDO)

- **Causa.** O compilador chamava `_setjmp` no arquivo Mach-O, que é o `setjmp` do C: ele guarda a máscara de sinais e para isso chama o kernel. Cada `try`
  custava 1,8 µs. O par que não guarda a máscara é `_setjmp`/`_longjmp` no C, ou seja, `__setjmp`/`__longjmp` no Mach-O. No Linux e no Android já era ele.
- **Efeito.** Entrar num `try` custa cerca de 2 ns. Um `throw` não restaura mais a máscara de sinais, que o ts-native nunca muda.

## 358) Classes: método genérico, sobrecarga, campo `declare` e getter em união · 2026-12-23 (CORRIGIDO)

- **Método genérico** era recusado pelo TS Native Strong, embora funcionasse. Agora é aceito; a classe genérica entrou no §440.
- **Assinatura de sobrecarga** e **campo `declare`** viravam membros do objeto. São só tipos: nada deles é emitido.
- **Falso erro de getter.** Dar um objeto com `get length()` a um parâmetro `Objeto | Uint8Array | string` era recusado, porque `length` é propriedade nos
  outros dois. Agora só conta o membro da união em que o valor cabe. Fixture `class_generic_methods`, teste `accessor-field-divergence.test.ts`.
- **Ainda aberto:** `mem.addr` de um inteiro acima de 61 bits dá outro número, sem avisar; `native:ffi` com retorno `isize`/`usize` acima de 2^53 encerra o
  programa. `apple:` confere a metade de cima antes e lança `RangeError`.
- **Ainda aberto:** não há literal `bigint` no ts-native. Por isso os inteiros de 64 bits de `apple:` são `number` com `RangeError`, e não `bigint` como
  dizia a proposta.

## 359) `native:ffi` com retorno `f32` dava 0, e a memória de `ArrayBuffer` nunca volta · 2026-12-23

- **CORRIGIDO: retorno `f32`.** O emissor convertia de `double` para `float` um valor que o C já devolve em `float`, e o resultado era sempre 0. Agora ele é
  promovido logo depois da chamada. Fixture `native_ffi_f32_return`.
- **CORRIGIDO: lista de objetos do sistema.** Os itens de uma lista que um método devolve nasciam numa função de seta, e quem devolve cada um não os via: em
  biblioteca sobrava uma referência por item. Agora vão para o coletor.
- **CORRIGIDO em 2026-12-24: `ArrayBuffer`.** Os bytes vinham de `calloc` e ninguém os devolvia. Agora são de um valor do heap que o `ArrayBuffer` segura, e
  o coletor devolve os dois juntos. O endereço vale enquanto alguém segura a vista ou o buffer.
- **Teste em aparelho:** `run-on-art.ts` desliga a marca no byte alto dos ponteiros (§71), como o manifesto de um app já faz.

## 360) Pista numérica: endereço com marca no byte alto perdia os bits baixos · 2026-12-23 (CORRIGIDO)

- **O que se via:** no Android, `FindClass` caía com SIGSEGV quando o `JNIEnv*` passava por uma função só de números (`function pronto(env: ptr): void`).
- **Causa:** `ptr` é `number` para o checker, e a entrada da pista guardava num `double` qualquer inteiro que recebesse. Com a marca da bionic (§71) o endereço
  passa de 2^53, e o `double` arredonda. O §71 fica: aqui o endereço só perdia bits por passar de uma função a outra.
- **Correção:** a entrada confere se o `double` guarda a palavra exata; se não, chama a versão geral, em ARM64 e x86-64. Teste em `numeric-lane.test.ts`.

## 361) Classe derivada: cinco objetos a mais por `new`; e um `Fragment` que não era o do JSX · 2026-12-23 (CORRIGIDO)

- **`new` de classe derivada.** Um construtor que só faz `super(a, b)` custava ~1.500 instruções e 270 bytes a mais: as closures ligadas e os registros
  `{ this, super, outer }` das duas pontas do `super`. Agora `new` chama direto o construtor da base (IR_SPEC, "Métodos por classe"). Objeto que uma chamada do
  Metal devolve: 3.213 → 1.745 instruções, 417 → 146 bytes. Prova: `method-environment.test.ts`. Um construtor que faz algo além do `super` ainda paga.
- **`Fragment` de outro módulo.** Um arquivo sem JSX que importava qualquer coisa chamada `Fragment`, `jsx`, `jsxs` ou `reactive` (a classe
  `android.app.Fragment`, por exemplo) era tomado por dono do runtime de JSX, e a compilação parava com `duas declarações de topo com o mesmo nome`. Só um
  arquivo com JSX tem runtime, e todos apontam para a declaração dele. Prova: `module-p1.test.ts`.

## 362) Pista numérica: constante acima de 2^50 perdia a marca de inteiro · 2026-12-23 (CORRIGIDO)

- **O que se via:** SIGSEGV quando uma função só de números passava adiante um literal grande, como `whole(-1, 0, 9007199254740991)`.
- **Causa:** a palavra marcada (`n * 8 + 1`) era calculada em `double` na compilação. Acima de 2^50 ela passa de 2^53, a conta arredonda e o 1 do fim some: o
  inteiro virava endereço.
- **Correção:** quando a palavra não cabe exata, o programa a monta com deslocamento e soma. Vale para ARM64 e x86-64. Teste em `numeric-lane.test.ts`.

## 363) Temporários do módulo eram raízes do coletor, e o `return` com `finally` não era reentrante · 2026-12-23 (CORRIGIDO)

- **Temporário no nível do módulo.** `allocFrameSlot`, sem função ativa, criava uma célula estática (`_var__local_N`). O coletor lê essas células a vida
  toda, então o primeiro valor de `let list = []` nunca morria. Agora ele vive no quadro de `main` (até 256 lugares, reaproveitados a cada instrução sob
  outro nome, porque as dicas de tipo e forma são guardadas pelo nome); o que passar disso continua estático. Fixture `gc_module_first_value.ts`.
- **`return` dentro de `try/finally`.** O valor esperava numa célula estática por função: se o `finally` entrasse de novo na mesma função, a de fora
  devolvia o valor da de dentro, em silêncio (`make(3).n` dava 0). Agora espera no quadro. O planejador conta uma cópia do `finally` por saída do `try`;
  antes contava uma só, e um `try` dentro do `finally` parava a compilação. Fixture `finally_return_reentrant`.
- **`mem.writeUsize` com um `ptr`** gravava o endereço da caixa do ponteiro. Há `mem.readPtr`/`mem.writePtr`, com a palavra inteira.
- **Ainda aberto:** o coletor lê a pilha como ela está; uma palavra velha pode segurar um objeto até aquele trecho ser reescrito.

## 364) O relógio desligava a pista numérica do programa inteiro · 2026-12-23 (CORRIGIDO)

`native:performance` procurava o nome importado (`performance`) no texto de todos os arquivos. Um sinal com esse nome em outra tela do app de pedidos contava como
uso do relógio, ligava o observador, e com ele um `__ntsc_performance_tick` por laço, o fim dos laços contados e da pista numérica: nenhuma função do app
estava nela. Agora cada uso é resolvido pelo símbolo do import, e só `PerformanceObserver` liga o observador: o objeto do relógio não leva a um.

app de pedidos no Mac, entrar e abrir os pedidos: 3,14 → 2,10 bilhões de instruções; quadro mais lento de ~55 para ~30 ms; 757 funções na pista; imagem idêntica.
Para isso a coleta de capacidades recebe `checkerByFile`. Teste: `performance-observer.test.ts`.

## 365) App Android que não chamava o Android não ligava · 2026-12-23 (CORRIGIDO)

Todo host de app guarda a Activity por `android:host`, mas a máquina do Java (`ntsc_jni_env`, `ntsc_jni_ready`) só entrava com um objeto da classe
`NativeObject` no programa. O app de pedidos, que não usa nenhum, parava no link; um app com área de transferência ou segredos passava. Agora basta a referência.
Teste: `features/native-object/reference.test.ts`.

## 366) Número curto em texto custava como um longo · 2026-12-23 (CORRIGIDO)

`__ntsc_number_format` fazia os inteiros grandes do Burger & Dybvig para qualquer fração. De 1e-6 a 1e15 e com até 15 dígitos há um caminho exato só com
doubles: 12,1 → 0,4 µs por número no Redmi. O longo continua em ~27 µs. Conferido com o Node em 60 mil valores e na fixture
`language_number_format_and_pow`.

## 367) `calc()` em propriedade flex saía como 0 no app compilado · 2026-12-24 (CORRIGIDO)

A folha pronta de um app é escrita na compilação. Um `calc()` misto ia para ela como índice de uma tabela que só existia no processo que compilou, e no
aparelho o índice apontava para nada (o Salão do app de pedidos mostrava cartões soltos). Agora a folha leva a conta (`V_CALC`). Regra: nada que seja posição
numa tabela do processo pode ir para a folha escrita. Fixture `ts_native_ui_scene_flex_calc_contract`.

## 368) `toUpperCase` e `toLowerCase` só mudavam ASCII · 2026-12-24 (CORRIGIDO)

"são joão".toUpperCase() dava "SãO JOãO". As letras fora do ASCII seguem agora o mapeamento simples do Unicode; o completo veio no §528. Fixture
`language_string_case_letters`.

## 369) O objeto de um método era calculado duas vezes · 2026-12-24 (CORRIGIDO)

Três erros silenciosos, achados medindo o `fetch`:

- `(await f()).m()` e `make().m(await x)` numa função assíncrona chamavam `f()` (ou `make()`) duas vezes: `(await fetch(url)).text()` fazia dois pedidos,
  e a segunda resposta, que ninguém lia, segurava o programa vivo. O passo async subia separadamente o objeto da chamada e o `this`; agora sobe um só.
- `(make())?.x` e `(x as T)?.y` calculavam a base duas vezes, mesmo sem `await`: o parêntese escondia a base já guardada do encadeamento.
- `super.m()` dentro de uma função assíncrona rodava com outro `this`.

Fixture `async_receiver_once`, em O0 e O2.

## 370) A coleta parava o programa para marcar tudo de uma vez · 2026-12-24 (CORRIGIDO)

No Redmi, com 77 mil objetos vivos do app de pedidos, a marcação era uma parada de 10 a 15 ms (até 24). Agora ela anda em pedaços enquanto a tela está quieta e
para em qualquer ponto; se o programa rodar no meio, recomeça sem desfazer nada. O maior pedaço de uma coleta fica em geral perto de 2 ms (de 1,8 a 3,5; 7,8 ms
na primeira do processo, sem causa apurada). A soma dos pedaços é maior, de 12 a 28 ms, toda com a tela quieta. A pilha do marcador saiu da pilha do programa: uma lista encadeada de 200 mil nós não
desce mais 200 mil chamadas.

As constantes do programa (textos, formas e números) deixaram de ser lidas como raízes: de 343 mil palavras para 19 mil no app de pedidos.

- **Continua inteira** a marcação pedida no meio do movimento, quando o lixo passa de 16 MB sem um instante quieto, e a de `ntsc_gc_collect`.
- **Não há barreira de escrita.** A garantia é que ninguém entrou no programa entre dois pedaços: toda função que o sistema chama conta a entrada
  (`_ntsc_host_entries`). Um laço dentro do programa diz ele mesmo que algo rodou (`PAGE_RAN`). Ver `GC_COOPERATIVE_COLLECTION.md`.

Teste: `gc_shared_still_mark.ts`.

## 371) Muitos temporizadores: custo quadrático, memória que não voltava e ordem errada · 2026-12-24 (CORRIGIDO)

Cada temporizador vivia para sempre numa lista percorrida a cada busca, e a compactação da fila de prontos copiava trechos sobrepostos. A prova com milhares de
temporizadores levava 50 s e 779 MB, perdia um disparo e trocava a ordem; hoje dá a saída do Node em ~0,5 s de CPU e 17 MB. O registro fica numa tabela por id e
sai ao cancelar ou ao disparar; o monte se compacta quando metade é de cancelados; a thread só acorda quando o novo temporizador é o próximo.

- **Limite**: `timeout.refresh()` num temporizador que já disparou não o arma de novo, como o Node faz.

Fixture `native_timers_many`, em O0 e O2.

## 372) Percorrer um vetor tipado fora do `for...of` dava lixo em silêncio · 2026-12-24 (CORRIGIDO)

`[...bytes]`, `const [a, b] = bytes`, `[a, b] = bytes`, `Array.from(bytes)` e tudo isso com `Uint8Array | number[]` liam o objeto do vetor como se fosse um
array: posições vazias, `undefined` ou `NaN`, sem erro. Só o `for...of` de um tipo que era vetor em todos os membros sabia converter. Agora há um passo só na
descida (`typedArrayValues`), usado por todos. Um programa que só cita o tipo (`(xs: Uint8Array) => xs[0]`) também compila; antes faltava o runtime.
Fixture `language_typed_array_iteration`, em O0 e O2.

## 373) Executável não devolvia memória, e o coletor guardava o que ninguém usava · 2026-12-24 (CORRIGIDO)

- **Executável sem coletor**: só app e biblioteca tinham o coletor. Um programa de terminal ou servidor alocava com `malloc` e nunca devolvia: 6 milhões de
  objetos descartados na hora custavam 1,8 GB no Mac e 2,3 GB no Linux. Agora todo programa tem o coletor: o mesmo caso fica em 19 MB no Mac (4% mais
  instruções) e 17 MB no Linux x86_64 (e mais rápido) e 21 MB no Windows. Custa 22 KB no binário.
- **Lixo dentro das listas**: o coletor lê o espaço de uma lista até a capacidade, e a parte ainda não preenchida guardava endereços do dono anterior daquela
  memória. Rodadas inteiras de objetos mortos ficavam vivas (947 MB onde cabiam 260), também nos apps. O crescimento virou uma função só (`ntsc_array_grow`),
  que zera a sobra, usada por `push` e por `lista[i] = x` além do fim; e uma lista literal nasce do tamanho exato, não com no mínimo 4 lugares.
- **Agenda sem quadros**: antes do primeiro quadro a próxima coleta vinha a cada 12 MB, então um programa com muito vivo relia tudo a cada passo (15 vezes mais
  lento com 50 MB vivos). Agora o heap dobra entre duas coletas, com o mínimo de 12 MB.
- **Limite**: o que `pop`, `shift` ou `length = 0` tiram da lista continua no espaço dela até ser escrito por cima ou a lista sumir, e segue vivo até lá.

Fixture `gc_executable_memory`, em O0 e O2.

## 374) `import { randomBytes } from "native:crypto"` não compilava · 2026-12-24 (CORRIGIDO)

O nome que um import nativo cria é um `const` do topo do programa, mas o plano que separa os homônimos dos runtimes só olhava as declarações. Quando um runtime
tecido junto tinha uma função interna do mesmo nome (o `randomBytes` do TLS, que o `native:crypto` usa), a compilação parava em "duas declarações de topo com o
mesmo nome". Agora esses nomes entram na conta, e quem troca de nome é a função interna. Fixture `language_native_import_homonym`, em O0 e O2.

## 375) `reuseAddr` do UDP não valia no macOS · 2026-12-24 (CORRIGIDO)

Com `reuseAddr: true`, o segundo socket na mesma porta falhava com `EADDRINUSE`: no macOS, `SO_REUSEADDR` sozinho não deixa. Agora vai `SO_REUSEPORT`, como no
Node. Linux, Android e Windows não mudam. Fixture `native_dgram_errors`.

## 376) Valor com `get` lido por uma função genérica dava lixo, e nenhum componente do sistema aparecia · 2026-12-24 (CORRIGIDO)

- **Causa**: em `f<V extends { readonly nome: T }>`, `x.nome` lê um campo. Se a classe do valor tem `get nome()`, não há campo nenhum ali. O compilador já
  recusava isso numa atribuição e num argumento (`accessor-field-divergence.ts`), mas não no tipo que uma chamada genérica infere. Agora compara também cada tipo
  inferido com o limite dele, e o erro diz para declarar `get nome()`.
- **Efeito**: desde `4567856d` o `nativeView` lia assim o endereço do objeto de `apple:` e `android:`, recebia 0 e não punha a vista na janela. O tipo agora
  declara `get nativeReference()`. O teste sem janela não via, porque no Bun a leitura funciona; o calendário foi conferido em janela no Mac e no Windows.
- **Limite**: o contrário, um objeto com o campo comum onde o tipo pede `get`, ainda compila e lança `TypeError` ao ler.

## 377) App de UI não ligava para o Windows · 2026-12-24 (CORRIGIDO)

O coletor em pedaços (`1bcb0959`) chama `ntsc_gc_step_still`, e no Windows cada função do coletor precisa de uma entrada em C
(`runtime/windows/ntsc_runtime.windows.c`), que faltou. `windows-gc.test.ts` (`ts-native-ui-app`) confere agora todos os nomes que a janela usa.

## 378) Timer com `unref()` segurava o processo · 2026-12-24 (CORRIGIDO)

O laço final de um executável perguntava se havia algum timer vivo, e não se havia algum que segura o processo: um `setInterval(...).unref()` nunca deixava o
programa sair. Agora `__ntsc_timers_run_until_idle` pergunta por `__ntsc_timers_phase_active()`, que só conta os que têm referência.

## 379) Threads com o coletor: objeto vivo liberado no Linux e no Android, e programa que não terminava no Linux · 2026-12-24 (CORRIGIDO)

Três causas, vistas só ao juntar as threads com o coletor em todo programa; no macOS e no Windows nenhuma aparecia.

- **Pilha da thread** (Linux e Android): `ntsc_gc_query_stack_bounds` declarava um dado no meio do corpo, e a cópia da função para as threads saía vazia. O
  coletor de uma thread não via a pilha dela e podia liberar objeto em uso. O dado vem agora antes do rótulo, e `thread-instance.ts` recusa instrução fora de função.
- **Raízes da thread** (Linux x86_64): as marcas `ntsc_gc_roots_start/end` têm outro nome no ELF x86_64, e as variáveis de módulo da thread ficavam fora delas.
- **Saída** (Linux): `_start` chamava `exit`, que encerra só a thread que chama; as outras seguravam o processo. Agora é `exit_group`, e no arm64 o código que
  `main` devolve também passou a valer (antes era sempre 0).
- **Provas**: `threads.test.ts` e `elf.test.ts`; no Linux x86_64, `native_threads_*` com e sem coleta forçada e 60 rodadas de `native_threads_api`.
- **Não executado**: Linux arm64 (só o assembly é conferido).

## 380) Número inteiro virava texto pelo `snprintf` · 2026-12-24 (CORRIGIDO)

Sem `native:string` com o formatador próprio, todo número passava por `snprintf("%.15g")`, lento e com uma trava única no macOS: 8 threads montando textos
eram mais lentas que 4. Inteiros até 2^53 são escritos agora em `ntsc_number_to_string_runtime` (arm64 e x86_64). Num programa que só monta textos, no Mac: 4203 → 1682 ms
sem threads e 2793 → 511 ms com 8. Fração continua no caminho antigo. Fixture `language_number_integer_text` (O0 e O2).

## 381) App: um evento longo criava objetos sem nunca coletar · 2026-12-24 (CORRIGIDO)

Num app a coleta acontece entre dois eventos (`quad-gc.ts`), e o alocador só pedia uma. Uma conta seguida na thread da tela nunca chegava a esse intervalo:
no Redmi, 4,8 milhões de objetos descartados levaram o app a 9,4 GB. Agora o alocador coleta ele mesmo quando o que está vivo passa do dobro do ponto em que
uma coleta seria pedida, com o mínimo de 128 MB: o mesmo caminho que um programa de terminal já usa, com a pilha varrida. O uso normal continua sem coleta no
meio do evento. No Mac, 2,3 GB → 147 MB. Fixture `gc_cooperative_long_event` (O0 e O2), que cobre também o evento que começa com uma coleta pela metade.

## 382) Importar valor de um pacote que só tem `.d.ts` gerava um binário quebrado · 2026-12-24 (CORRIGIDO)

- **Sintoma**: `import { TOTP } from "@meedwire/otpauth"` (JavaScript com tipos no `.d.ts`) compilava, dizia "Built", e o programa lançava
  `TypeError: value is not a function`. Um pacote só com JavaScript e sem tipos já era recusado.
- **Causa**: o grafo de módulos (`runtime/module-p1.ts`) recusa um módulo só com declarações, mas a exceção feita para os módulos escritos para o programa
  (`apple:`, `android:`) aceitava qualquer arquivo que o verificador conhecesse, inclusive o `.d.ts` do pacote.
- **Agora**: import de valor, `import "pacote"` e `export { x } from` param a compilação com o nome do pacote, o arquivo e o motivo. `import type`,
  `import { type X }`, `native:`, `apple:` e `android:` não mudam. Teste em `runtime/module-p1.test.ts`.

## 383) Dependência do npm em JavaScript: medida com `otpauth@9.6.0` · 2026-12-24 (DECIDIDO: o Strong não cede; o compilador avisa e sugere o fork; o `otpauth` vem em TypeScript)

`import { TOTP } from "@meedwire/otpauth"` sem editar o pacote é recusado (§382), e continua sendo: uma dependência não afrouxa o TS Native Strong. O compilador lê o
JavaScript do pacote só para dizer, com arquivo e linha, o que o impede, e como fazer o fork ([ARCHITECTURE.md](ARCHITECTURE.md#pacote-do-npm-que-não-compila)).
O que ele acha: 67 incompatibilidades de 10 tipos em `otpauth/bare`, 332 de 24 em `otpauth`. O relatório vê o que se vê sem gerar código: um pacote sem aviso
ainda pode ter algo que só aparece depois de convertido.

- **Regras do Strong que o pacote quebra**, e que ficam: todo arquivo de `dist/` abre com `// @ts-nocheck`, que desliga a verificação; o ponyfill de
  `globalThis` é `Object.<string, *>`, ou seja, `any`, e dele saem `TextEncoder`, `TextDecoder` e `crypto`; o mesmo ponyfill tem `delete` em
  `Object.prototype`; e `URI.parse` grava `objeto[chave]` com a chave que vem da URI. O `any` de JSDoc (`*`) quem vê é o relatório de pacote.
- **O que seria mudança de contrato**: ler `.js` com os tipos em JSDoc; valer `native:string` (33 lugares) e `native:date` (7) sem import; `texto[i]` (7), que
  o TypeScript diz ser `string` e fora do texto é `undefined`. Trocar por `charAt` muda o resultado: `Secret.fromHex("ABC")` deixa de lançar erro.
- **O que falta no compilador**: `Object.defineProperty` (5 usos, que trocam um `get` por um campo na primeira leitura; agora recusado com nome e lugar, como
  todo membro de `Object` que o runtime não tem; antes dava `Unresolved identifier: Object`. E o `value` dele é `any` na biblioteca do TypeScript).
- **A entrada padrão** (`otpauth`, não `otpauth/bare`) traz o `@noble/hashes` já em JavaScript sem tipos: sem o `@ts-nocheck` são 209 erros de tipo.
- **O que funciona**: um pacote do projeto (`workspaces`) com o mesmo nome vale no lugar do instalado em `node_modules`. O `otpauth` vem assim, com o mesmo nome e a mesma API: `packages/otpauth` (MIT, do original), que compila também com `noUncheckedIndexedAccess`, a regra de todo projeto (`ts-native-types/tsconfig.json`). A fixture
  `npm_otpauth` (O0 e O2) tem como esperado a saída do pacote do npm no Node 22, com os vetores das RFC 4226 e 6238, `validate`, `URI.parse`, `toString` e
  entradas inválidas. Fora: SHA-224 e SHA-3 lançam `Invalid digest`, porque o `native:crypto` não os tem.

## 384) Windows: `randomBytes` lançava `TLS_RANDOM_PLATFORM_UNSUPPORTED` · 2026-12-24 (CORRIGIDO)

O gerador do sistema tinha adaptador para Darwin, Linux e Android, e no Windows caía no arquivo que só lança erro. Atingia todo `native:crypto` que sorteia
(`randomBytes`, `randomUUID`, `randomInt`) e uma chave nova do `otpauth`. Agora usa `BCryptGenRandom` com o gerador preferido do sistema
(`random.platform.windows.ts`). Fixture `native_crypto_random_source`, executada também no PC Windows, assim como a `npm_otpauth`.

## 385) App: o que vinha depois de um `await` só rodava quando um timer disparava · 2026-12-24 (CORRIGIDO)

A fila de promessas se esvaziava no fim do `main` (executável) e depois de cada timer. Num app, o host chama o programa e volta: sem timer, um
`await` de algo já pronto ficava parado para sempre. Visto no Redmi com um `async` sem espera real; `parallel` e `fetch` andavam porque acordam por timer.
Agora a fila se esvazia ao fim de cada evento do host, como no navegador, e no começo e no fim de cada quadro:

- **Ponto de extensão**: o provider diz o nome de uma função vazia dele (`registerHostJobsFunction`), chamada no fim de cada entrada. O compilador escreve o
  corpo só se o programa tem promessas; sem elas, não custa nada. Teste sem janela: `features/async/host-jobs.test.ts`.
- **App**: `__ntui_jobs` em `ts-native-ui-app/src/program.ts` e, no Windows, depois de cada mensagem da janela. Se o que rodou no fim de um quadro mudou a
  página, sai outro quadro. O evento de um componente do sistema pede um quadro ao ler as props (`now()`), mesmo sem ter mudado nada ainda.
- A promessa rejeitada que ninguém trata, que num app era calada, sai no log: §413.

## 386) Limites da troca com o programa aberto (`ts-native dev`) · 2026-12-24 (ABERTO)

- `signal` criado dentro de um componente volta ao valor inicial a cada troca; os de topo de módulo ficam.
- Um texto no JSX é código: precisa ser compilado, montado e ligado. No macOS o trecho já não passa pela conferência do sistema (`HOT_RELOAD.md` §4), que somava de 180 a 355 ms por troca; no Android passa.
- Só o macOS guarda o aplicativo para o próximo `ts-native dev`; no Android cada `dev` compila tudo. Se havia trocas guardadas, a primeira mudança de código depois de abrir reabre o
  aplicativo na mesma rota, e os `signal`s voltam ao valor inicial.
- Só macOS e Android em arm64. O que falta no Windows, no Mac com Intel e no iPhone está em `HOT_RELOAD.md` §7.
- App com `.kt` próprio no Android precisa de `NATIVE_KOTLIN_COMPILER` no ambiente. Se o cabo sair, o `adb reverse` se perde: rode `ts-native dev` de novo.

## 387) `struct Pass` no WGSL não compilava no Windows · 2026-12-24 (CORRIGIDO)

O D3DCompile trata as palavras dos arquivos de efeito (`pass`, `technique`, `asm`, `PixelShader`...) como reservadas em qualquer mistura de maiúsculas, e `hlsl.ts` só
trocava o nome escrito igual ao da lista. Agora compara sem olhar a caixa. Caso em `hlsl.test.ts`; achado rodando os filtros da UI num PC.

## 388) `fixtures/screens/css-look` não compilava para nativo · 2026-12-24 (CORRIGIDO)

As tags `u`, `ins`, `s`, `strike`, `del`, `mark`, `sub` e `sup` tinham padrão em `tag-defaults.ts` e não tinham tipo no JSX (TS2339). No Bun a régua passava, porque lá
não há checagem de tipo. Agora têm tipo, `tag-types.test.ts` cobra um tipo para toda tag com padrão, e o `test:ui` confere os tipos de todo app de `examples/` e de toda
fixture de UI (`CHECKS.md`, "UI").

## 389) Página refeita com um componente recomposto dentro podia ler fora da lista · 2026-12-24 (CORRIGIDO)

Ao refazer uma página, o motor procura onde cada elemento continua (`twinAmong`, `box-tree/tree.ts`). Um elemento sem lugar conhecido logo em volta era tido
como do topo; dentro de um componente recomposto (regras por posição) ele não é, e a busca lia o índice -1: erro no Bun, valor inválido no app compilado.
Achado por `examples/ts-native-ui-example/tests`, na gaveta. Esses testes agora rodam no `test:ui` (grupo `exemplo`), que antes não os incluía.

## 390) Android: um app não tinha como pedir permissão do sistema · 2026-12-24 (CORRIGIDO)

O manifesto vinha só do host, sem `INTERNET`, e `fetch` e `WebSocket` só funcionavam no app do `ts-native dev`. Agora o projeto declara o que precisa em
`"android": { "permissions": [...] }`, no `ts-native.json`, e `INTERNET` entra sozinha quando o programa usa a rede: cada feature de rede diz isso ao compilador, que
o grava em `<saída>.link.json` (`androidPermissions`), e o Gradle do host junta as duas listas. Sem rede e sem declaração, o manifesto é o mesmo de antes. Testes:
`ts-native-ui-app/src/android-manifest.test.ts` (manifesto do Gradle), `web.test.ts` e `build-app.test.ts`. Conferido no APK de release e num Honor: `fetch` de uma página `https` num app de release instalado, sem
declaração, respondeu 200.

Limites:

- Declarar não pergunta nada à pessoa. Câmera, localização e outras "perigosas" ainda pedem `requestPermissions` em tempo de execução, e o ts-native-ui não tem API para isso.
- Rede feita por fora das features (uma classe de `android:`, um `.kt` do projeto, `foreign`) não é vista: declare `android.permission.INTERNET`.
- `maxSdkVersion`, `<uses-feature>` e permissões de outros fabricantes: só com `ts-native eject`.

## 391) Barras do sistema brancas no Android em tela de medida quebrada · 2026-12-24 (CORRIGIDO)

A cor da página continua atrás das barras (`Screen.backdrop`), da caixa mais de fora que cobre a tela. A conta comparava medidas exatas: numa tela de 1224 px a
3,25 (376,6 px de CSS) a caixa fica uma fração de unidade menor, nenhuma "cobria", e a cor virava branco. Em tela de medida inteira dava certo. Agora a caixa
cobre a página quando chega ao último pixel dela. Teste em `screen.test.ts` com três medidas de aparelho.

## 392) Hot reload não aceitava programa com threads · 2026-12-24 (CORRIGIDO)

`ts-native dev` recusava com `a program with threads does not change while it runs yet`, e o app de exemplo entrou nisso com a página Threads Lab. As portas só
existem no código do programa, e as threads rodam uma cópia dele: a troca deixaria as duas partes com códigos diferentes. Agora a mudança que chega às tarefas leva uma cópia inteira e
nova, e cada thread é de uma cópia só: o que já foi pedido termina com o código de antes, e o que é pedido depois usa o novo. Regra e limites em `HOT_RELOAD.md` §4, "Threads". Teste sem
janela: `packages/ts-native-compiler/src/live/threads.test.ts`.

- **Recomeça:** código de um `worker` mudado, porque a thread dele guarda o que o código antigo fez.
- **Falta medir no Android:** os trechos montam e ligam com o NDK, com todos os nomes achados na base; não foram rodados num aparelho.

## 393) Toque longe da caixa caía em quem tem `transform` dentro dela · 2026-12-24 (CORRIGIDO)

No app de pedidos, qualquer toque na tela da comanda abria o seletor de etapas. Uma caixa com `overflow: hidden` fora do ponto tem recorte vazio (o fim antes do começo).
`movedSpace` (`box-tree/paint.ts`) levava esse recorte para dentro da matriz pela caixa em volta dos quatro cantos, que vira do avesso: tudo entre o ponto e a
caixa passava a ser dela. Só aparecia com um filho `position: absolute` dentro (sem ele a caixa é pulada) e com deslocamento que não dá pixel inteiro, como
`translateX(-78%)` numa tela de 376,6 px. Recorte vazio agora continua vazio. Teste em `screen.test.ts` com 15 combinações. As 110 telas de celular do app de pedidos
foram varridas em 377 e 376,6 px: nenhum outro toque cai longe.

## 394) O menor programa tem 83 KB desde que o coletor entra em todo programa · 2026-12-25 (DECISÃO REGISTRADA)

O limite do otimizador ainda era o de antes do coletor (1.260 linhas de assembly e 54.000 bytes) e reprovava todo programa. Desde `e4a5582e` até o programa vazio leva
o coletor: 11.082 linhas e 83.032 bytes em arm64. O tamanho compra memória que volta (de 1,8 GB para 19 MB no caso medido naquela mudança). Os limites em
`scripts/compiler/optimizer-baseline.json` são agora 11.900 linhas e 88.000 bytes. O custo de um recurso, como `performance.now()`, é medido contra o programa vazio.

## 395) Um elemento aparecia duas vezes depois de um sinal mudar · 2026-12-25 (CORRIGIDO)

Um sinal que muda avisa pelo **número do lugar** que o leu, numa fila que é uma só para o programa, e a página lê a fila no quadro seguinte. O lugar que saía da tela
devolvia o número na hora. Quem o recebia antes de a fila ser lida era dado como mudado sem ter mudado; se fosse um elemento, que não tem nós próprios para trocar,
entrava uma cópia dele. Acontecia em dois casos:

- **na mesma página**: um componente que, ao rodar, escreve num sinal lido por outro que sai no mesmo quadro, e um elemento novo que entra em seguida;
- **entre páginas**: a que fecha com um aviso na fila, e a seguinte, que contava os números de 0 outra vez.

O número agora só volta ao uso depois que a fila foi lida, e a tabela de números é uma só (`forgetId`, `box-tree/tree.ts`). Testes em `tree.test.ts`. Achado porque
um teste do app de pedidos falhava conforme a ordem dos arquivos no processo.

## 410) Propriedade declarada no parâmetro do construtor · 2026-12-25 (CORRIGIDO)

`constructor(readonly name: string)` compilava e o campo ficava `undefined`. O lowering já cria o campo (`lowerParameterProperties`, `parser/lower.ts`); faltava
quem provasse. A fixture `class_parameter_properties` (+`_o2`) cobre valor padrão, opcional, classe derivada, expressão de classe, campo lido por interface e
convivência com campos declarados. Um caso continuava calado (achado pela frente do acaso no roteiro do app de pedidos): com um valor padrão que é função
(`readonly told: F = () => {}`) os parâmetros vão para o registro das closures, o padrão era gravado lá e o campo lia o lugar antigo, `undefined`. O campo agora lê
de onde o construtor guarda o parâmetro. A ordem em `Object.keys` é a do tipo (§89): no JavaScript os campos do construtor vêm primeiro.

## 411) `String` de número com empate na última casa · 2026-12-25 (CORRIGIDO)

`String(136074114435559.125)` dava `.13`; Node e Bun dão `.12`. Dois textos com os mesmos dígitos voltam ao mesmo número e estão à mesma distância dele: vale o de
último dígito par, e `number-format.ts` pegava sempre o de cima. Nem todo empate falhava (`834247512200691.25` já saía certo), por isso parecia corrigido.
Medido contra o Bun em 4.010 números: 27 diferentes antes, nenhum depois. Fixture `number_to_string_ties` (+`_o2`).

## 412) `ptr` devolvido por C não era número · 2026-12-25 (CORRIGIDO)

O tipo diz `number`; em execução vinha um objeto com o endereço, ou `null`. Tudo que não fosse `mem.*` ou outra chamada de C respondia errado, sem aviso:
`malloc(8) + 4` dava `NaN`, `p > 0` e `p === 0` davam sempre falso (`if (p === 0) throw` nunca disparava), `typeof p` dava `object`, `String(nulo)` dava lixo e
um `Map` por endereço não achava a chave.

- **Decisão: fazer valer, não recusar.** O tipo já promete um número, e recusar só a conta direta deixaria passar a mesma conta por parâmetro, campo ou lista.
  O valor agora nasce certo na fronteira (`emitBoxForeignPointerValue`): inteiro taggeado, sem alocar, e 0 quando é nulo.
- **Palavra de mais de 61 bits** (endereço marcado pelo Android, handle de GPU, `strtoull`): continua inteira num ForeignHandle, igual a outro com os mesmos
  bits, e volta a C e à memória sem perder nenhum. Uma conta sobre ela para o programa: `[runtime] a pointer of C with more than 61 bits is not a number`.
- **`p === null`, `p == undefined` e `p ?? x`** num valor declarado `ptr` ou `voidptr` são erro de compilação: o ponteiro nulo é `0`. `ptr | null`, em que o
  próprio programa põe o `null`, continua valendo.
- **Prova.** `native_ffi_pointer_is_number` (+`_o2`), `native_ffi_pointer_null_errors`, `features/ffi/wide-pointer.test.ts`; arm64 e x86_64 (Rosetta).
- **Falta.** Um `Map` com chave de mais de 61 bits compara o objeto, não os bits. ARMv7 só compila: a palavra que não cabe em 29 bits vira `Number`.

## 413) Promise rejeitada que ninguém tratou · 2026-12-25 (CORRIGIDO)

Num app ela sumia (§385). Num programa de terminal, só aparecia quando não havia mais nada a fazer, sem dizer onde: com um servidor ou um timer vivo, nunca.
Regra, igual à do Node: a conferência é ao fim de cada volta, com a fila de promises e a de `nextTick` vazias. Quem tratou até ali tratou a tempo.

- **Terminal**: `[runtime] uncaught exception`, `Nome: mensagem`, `    in a promise that nothing handled, at src/api.ts:12` e saída 1, na hora.
- **Com `native:process`**: `'unhandledRejection'` recebe o erro e a promise (o ouvinte compilava e nunca era chamado); sem ouvinte dele, `'uncaughtException'`,
  com a origem `'unhandledRejection'`. O programa segue. Sem nenhum dos dois, o mesmo texto no stderr, `'exit'` e saída 1.
- **App de UI**: uma falha de rede não derruba a tela, e o app não segue calado: o log do sistema recebe `uncaught (in promise) Nome: mensagem, at src/api.ts:12`,
  como o console do navegador, também em release. O host recebe a função por `registerHostJobsFunction(jobs, rejected)`; sem promises no programa, ela nem entra.
- **O lugar** é a função async (ou a chamada de `then`, `Promise.reject`, `new Promise`) onde o erro nasceu, e não as que ele atravessou, relativo ao
  `package.json` dono do arquivo. Fica no slot de resultado da promise que falhou: nada custa a quem dá certo. Limite: é a linha da função, não a do `throw`; um
  erro que não é objeto (`throw "texto"`) relançado por outra função leva o lugar desta.
- **Prova.** `async_unhandled_rejection`, `async_unhandled_rejection_turn` (+`_o2`), `native_process_unhandled_rejection` (+`_o2`), `host-jobs.test.ts`.

## 414) Coleção tomada como lista, `await` no topo e método sobre uma escolha · 2026-12-25 (CORRIGIDO)

Três casos em que o compilador, sem reconhecer o tipo, seguia com lixo. Achados pela frente do acaso.

- `[...set]`, `[a] = map.values()`, `Array.from(set)`, `f(...set)` liam o Map, o Set ou o iterador deles como se fosse array. Agora viram a lista dos valores
  (`__ntsc_map_to_array`, `__ntsc_set_to_array`). `[...map]` dá `{ key, value }`, o que `for...of` já dava. Limite: um padrão de array sobre um iterador o esgota; no
  JavaScript, ele para no último nome pedido. Fixture `collections_as_lists` (+`_o2`).
- `await` (e `for await`) fora de função sumia, com a expressão junto. Passou a não compilar, e desde 2026-12-26 funciona (§463).
- `(a ? m : n).get(k)` e `(m ?? n).has(k)`, com Map ou Set, lançavam `is not a function`. A mesma fixture `collections_as_lists`. O mesmo com o receptor que é
  atribuição (`(this.kept ??= new Map()).set(k, v)`) ou `await` (`(await load()).has(k)`).
- `for...of` sobre Map, Set ou iterador deles, fora da forma `for (x of map)` e `for (x of map.keys())` escrita no laço, contava por `length`, que eles não têm:
  - com `await` no corpo (ou em `for (x of await load())`), o laço **não terminava**, com `undefined` em cada volta;
  - com o iterador numa variável, num parâmetro ou numa escolha, ou num `Set<T> | T[]`, não dava volta nenhuma.

  Agora quem decide é o tipo (`lowerCollectionLoop`): coleção é percorrida pelo iterador; iterador guardado anda nele mesmo (`__ntsc_*_iter_more`/`iter_take`), e
  o que sobra depois de um `break` continua lá; um de dois tipos virava lista ao começar o laço (corrigido no §454).
- `for (last of xs)`, `for (box.value of xs)`, `for ([a, b] of pairs)`: a variável de fora do laço não recebia o valor. Agora recebe.
- `new Set(map.keys())` dava um conjunto vazio, e `new Set`/`new Map` de um iterador já andado recomeçavam do primeiro. Fixture `collection_loops` (+`_o2`).
- **Não compila mais** (fixture `native_set_iterable_errors`): `Map`, `Set`, iterador, array tipado ou string onde se espera `Iterable<T>` (é percorrido por índice:
  dava vazio ou `NaN`; `[...valor]` resolve), e método de coleção lido como valor (`const has = set.has`, `const { get } = map`, `map["get"](k)`: era `undefined`).
- **Não compila mais:** `Float64Array.from(xs)`, `Int32Array.of(...)` e os outros fora de `Uint8Array`, que lançavam `is not a function` ao rodar; use
  `new Float64Array(xs)`.

## 415) Android arm64: `String` de fração dava `012` no lugar de `0.5` · 2026-12-25 (CORRIGIDO)

Era o endereço marcado do Android (§71): `number-format.ts` escreve os dígitos num bloco de `malloc` e o endereço, com `0xB4` no byte alto, não cabia no
inteiro do Value. A conta `bloco + posição` ia parar noutro lugar, e o texto saía com o que estivesse lá (`012`, vazio, lixo no fim).
Reproduzido no emulador (`Pixel_9`, Android 16) com o compilador de 2026-12-23, `ac13ce1f5`, e resolvido por duas mudanças anteriores a esta seção:

- o executável de teste desliga a marca antes de qualquer módulo, como o app faz no manifesto (`9b9aaff8`, §150): o assembly das duas versões é idêntico;
- `native:mem` faz a conta com o ponteiro inteiro (`9ad6abd7`), e por isso hoje sai certo também com a marca **ligada**.

Conferido no emulador com a marca desligada e ligada: `language_number_to_string_fractional_table`, `language_number_format_and_pow`, `number_to_string_ties`,
`class_parameter_properties`, `collections_as_lists`, `async_unhandled_rejection_turn`. Só com ela desligada: `native_ffi_pointer_is_number` (com ela, a conta
sobre `malloc` para com a mensagem do §412) e `native_process_unhandled_rejection` (com ela, `native:process` aborta ao iniciar, sem mensagem).
Só `-O0` rodou no Android; o `-O2` não foi conferido lá.
**Regra:** quem carrega código do ts-native num app Android põe `android:allowNativeHeapPointerTagging="false"` no manifesto.

## 416) Função longa não compilava: `local slot budget exceeded` · 2026-12-25 (CORRIGIDO)

Uma função com umas 150 chamadas de método parava com `Function frame local slot budget exceeded` (erro claro, sem resposta errada). O plano da moldura
(`llvm/emitter/frame-planner.ts`) contava menos lugares do que o emissor usa em três formas, e uma folga fixa escondia a diferença em função curta: chamada de
método (o `this`), `objeto.campo++` (nada era contado) e chamada de função que está num valor (`f.call(x)`, `g()`). Medido com 36 formas repetidas 200 vezes (`try`, 40) numa
função: compilam todas. Testes em `frame-planner.test.ts` e fixture
`long_function_method_calls` (+`_o2`).

## 417) Dado alterado no lugar não atualiza a tela · proposta de 2026-12-25 (ABERTO, falta decidir)

```ts
const list = signal<string[]>([]);
list.get().push("a");                          // 1. ninguém fica sabendo
list.update((all) => { all.push("b"); return all; });  // 2. `writeCell` vê o mesmo objeto e sai
```

A escrita de campo é um `store` direto: avisar nela custaria no release. Duas saídas sem esse custo, que se somam:

- **A, pelo tipo (recomendada):** `get()` e o parâmetro de `update` devolvem uma vista só de leitura (`readonly T[]`, `Readonly<T>`). Os dois casos viram erro ao
  compilar, com custo zero em qualquer modo. É mudança da API pública da UI: todo código que guarda `signal.get()` num `T[]` precisa passar a `readonly T[]`, e
  `Readonly` é raso (`get()[0].name = "x"` continua passando). Por isso não foi feita aqui.
- **B, no `ts-native dev`:** o programa que a ferramenta gera (`ts-native-ui-app/src/program.ts`) instala um conferente; `writeCell` o chama quando recebe o mesmo
  objeto (caso 2, sempre um engano) e, ao fim do quadro, ele compara uma impressão rasa (tamanho e campos) dos objetos guardados em células observadas (caso 1). O
  release não instala nada. Falta para isso o motor saber que está em desenvolvimento: hoje não há marca que o compilador dobre, e um teste em `writeCell` seria
  pago por todos; o ponto tem que ser um gancho que o programa de release nem cite.

Não é simples nos dois casos: A mexe na API, B pede um gancho novo. A decisão é do usuário.

## 418) Lugares que ainda respondem errado sem avisar · levantamento de 2026-12-25 (ABERTO)

Achados ao procurar irmãos dos §§ 410 a 414. Do mais arriscado ao menos. O que foi só lido no código, e não rodado, está dito.

1. Corrigido no §453: `ptr` de 64 bits num argumento de tipo numérico de 32 bits era cortado em silêncio.
2. Corrigido no §451: `const { a, ...resto } = valor` deixava fora de `resto` um campo que o objeto tem e o tipo não declara.
3. Corrigido no §453: `utf8` devolvido por C podia ser `null` com o tipo dizendo `string`.
4. Corrigido no §452: `process.on("nome-errado", f)` era aceito e nunca chamava.
5. Corrigido no §454: `for...of` sobre `Set<T> | T[]` percorria uma cópia do momento em que o laço começa (§414).
6. Corrigido no §678: `new Array<number>(3)` e `x instanceof Map` paravam com a mensagem interna (`Unresolved identifier`).
7. Exceção dentro de um callback de timer num app de UI, e o destino de `console.error` no app Windows: não conferidos.

Corrigido depois da lista: `using r = null` compilava e chamava `r.dispose` ao sair do bloco. Passou a não compilar, e desde 2026-12-26 `using` funciona (§472).

Conferido e certo em O0 e O2: chave variável de união literal, campo lido por interface com literais em ordens diferentes, campo opcional ausente.

## 419) Valores de um literal de objeto rodavam na ordem do tipo · 2026-12-25 (CORRIGIDO)

`const c: Two = { b: ++left, a: ++left }`, com `a` antes de `b` no tipo, dava `a` 1 e `b` 2: valores trocados, sem erro, em O0 e O2. Valia para todo literal com tipo
declarado (argumento, `const`, elemento de lista, `return`, atributos de um componente). Causa: a passagem de layout põe as `properties` na ordem dos campos do tipo, e quem
emitia, quem separava os `await` e quem desmontava o objeto em variáveis seguia essa ordem. Agora o literal guarda também a ordem do texto (`writtenOrder`, IR_SPEC) e os
três rodam os valores por ela; o lugar de cada campo não mudou. Fixture `object_literal_written_order` (+`_o2`).
## 430) `trim` partia "à", "Р" e outros caracteres, e não tirava espaço fora do ASCII · 2026-12-25 (CORRIGIDO)

`"voilà".trim()` devolvia um texto quebrado: o runtime comparava byte a byte e tomava o 0xA0 final de "à" (`C3 A0`) por um espaço sem quebra. O mesmo
com qualquer caractere que termina em 0xA0. E U+2003, U+3000, U+FEFF e os outros brancos do JavaScript ficavam no texto. Agora o runtime lê o caractere
inteiro nas duas pontas. Fixture `string_trim_whitespace`, igual ao Node em arm64 e x86_64, O0 e O2.

## 431) `JSON.parse` corrompia todo `\uXXXX` a partir de `\u0080` · 2026-12-25 (CORRIGIDO)

`JSON.parse('"\\u00e7"')` devolvia o byte solto E7 em vez de "ç", e um par de escapes de emoji virava dois bytes soltos: o runtime gravava o code point como
se fosse um byte. Atingia qualquer serviço que manda JSON só em ASCII (o padrão do PHP e do Python). Agora o code point vira UTF-8, também no nome da chave.
Fixtures `native_json_parse_escapes` e `native_string_text_in_runtimes`, iguais ao Node.

## 400) O modo só de diagnóstico não acusava getter lido por um tipo com campo · 2026-12-25 (CORRIGIDO)

Quando um tipo declara um campo e o objeto que chega nele tem um getter com esse nome, a compilação recusa (`findAccessorFieldDivergences`). O `diagnosticsOnly` retornava
antes dessa conferência, e o grupo de tipos do `test:ui` e o editor não mostravam o erro. Agora os dois modos passam por `accessorFieldErrors` (`src/index.ts`).

## 435) `{ ...objeto }` custava umas 100 vezes o mesmo objeto escrito campo a campo · 2026-12-25 (CORRIGIDO)

A cópia listava as chaves em texto e lia e gravava uma a uma por nome. Agora, entre dois objetos simples de formas compiladas, o runtime calcula uma vez por par de
formas onde cada campo vai e depois copia por posição (`__ntsc_object_spread`), e a propriedade escrita depois do spread é posta direto, sem objeto intermediário.
Mesmo Mac, com carga, `-O2`, melhor de 7, objeto de 5 campos: com tipo 2060 → 248 ns; com opcionais 1999 → 400 ns; instância de classe 1867 → 1014 ns; campo a
campo, 19 ns. Limite: o objeto mais largo que o tipo continua por nome (uns 3,7 µs), porque ganha chaves que a forma do literal não tem. Fixture
`object_spread_by_position` (+`_o2`).
De novo em 29/12, com o Mac livre, os mesmos casos num programa refeito: com tipo 80 ns; com opcionais 112 ns; instância de classe 900 ns; campo a campo, 12 ns.

## 436) Literal espalhado direto apagava os outros campos · 2026-12-25 (CORRIGIDO)

`{ ...pedido, ...(cond ? { status } : {}) }` dava `id` e `total` `undefined`, sem aviso. O tipo que o TypeScript dá ao lugar de um literal espalhado é o do objeto
inteiro; o literal nascia com todos os campos, os não escritos como `undefined`, e a cópia os gravava por cima. Agora ele tem só o que escreve, também por trás de
parênteses, `?:`, `&&`, `||` e `??`, e em atributos de JSX (`objectLiteralType` em `optimizer/resolve-typed-layout-pass.ts`). Achado pela fixture do §435, a mesma
que o cobre.

## 437) `JSON.parse` para `unknown` devolvia um objeto de mentira · 2026-12-25 (CORRIGIDO)

O texto virava uma "visão" que procurava a chave no JSON a cada leitura. `Object.keys`, `in`, spread, `instanceof` e a escrita de volta não a entendiam, e dois
`JSON.parse` do mesmo texto davam o mesmo objeto. Agora `parse` devolve objetos e listas comuns, e o que existia só para a visão saiu: leitor, escritor, IPC do
`child_process` e o passo de layout (1.500 linhas). `JSON.stringify` passou a aceitar `unknown` e chaves abertas, e escreve `toJSON`, `Date`, `Map`/`Set`
(`{}`), `Error` (`{}`) e ciclo (`TypeError`) como o JavaScript. Fixtures `native_json_unknown_values` e `native_json_stringify_unknown` (+`_o2`), iguais ao Node.
300 pedidos com tipo, escrita em `-O2`: 12,8 → 10,1 ms, e o binário ficou 39 KB menor.

- Bytes (`Uint8Array`, `ArrayBuffer`) lançam erro: o JavaScript os escreve como um objeto de índices, que quase nunca é o que se quer.
- `JSON.stringify` de um tipo com `Map`, `Set` ou método continua recusado na compilação; só como `unknown` ele chega à regra acima.

## 438) Função TypeScript chamada pelo Java derrubava o app quando a thread principal tem ponteiro marcado · 2026-12-25 (CORRIGIDO)

O Android 11 e mais novos põem uma marca no byte alto dos ponteiros. O manifesto do app a desliga, mas o `JNIEnv` da thread principal nasce antes, no processo que
dá origem aos apps. Ele chegava à função do programa através de uma função guardada num `Map`, onde o ponteiro vira um valor comum e perde esse byte: "JNI DETECTED
ERROR ... using JNIEnv* from thread". Agora a função pede o `JNIEnv` ela mesma (`androidCalls_*`), como o resto da ponte. Conferido no emulador (Android 16) com um
`WebViewClient` em `.kt`, um sensor e o pedido de permissão. Regra que fica: `ptr` não passa por função guardada em valor.

## 439) Constante `static const` de um framework da Apple não era importável · 2026-12-25 (CORRIGIDO)

`NSModalResponseOK` e outras que o cabeçalho escreve como número davam "import não resolvido"; agora valem o número. As que são estrutura (`CGRectZero`) continuam
fora: escreva o objeto.

## 440) `implements`, `abstract` e classe genérica eram recusados · 2026-12-25 (CORRIGIDO)

- São só tipos: nada deles é emitido. O membro `abstract` some; quem o tem é a classe que estende.
- **O que o compilador passou a conferir.** Um campo e um `get` são guardados de modos diferentes, e TypeScript aceita trocar um pelo outro. Um campo onde a classe
  base ou o tipo esperado declara `get x()` (ou o contrário) é recusado com a mensagem de `accessor-field-divergence.ts`, em vez de ler `undefined`.
- Fixture `class_implements_abstract_generic`.

## 441) `enum` e chave calculada com constante eram recusados · 2026-12-25 (CORRIGIDO)

- **Chave.** `{ [ERRO]: 1 }`, `const { [ERRO]: x } = o` e `class { [ERRO]() {} }` valem quando a chave é um nome cujo tipo declarado é um só texto ou número
  (`parser/property-key.ts`). Ela vira a chave escrita, sem custo. Chave que só o programa sabe continua recusada: o lugar dela é `Map`.
- **`enum`.** `Rpc.OK` vira o próprio valor, sem leitura. O objeto existe para `Rpc[1]` e `Object.keys(Rpc)`, uma vez no programa, mesmo no `const enum`. Vale
  `export` e `export { Rpc }`. Recusados: membro sem valor constante e o mesmo `enum` declarado duas vezes.
- Fixtures `language_constant_keys` e `language_enum_values`. `fixture-check` passou a rodar o Node com `--experimental-transform-types`, que aceita `enum`.

## 442) `lista[-1]` com o índice escrito lia o elemento 0 · 2026-12-25 (CORRIGIDO)

- **O que se via.** `lista[-1] === undefined` dava `false`; `lista[1.5]` lia a posição 1; em um objeto, `mapa[CONSTANTE_NUMERICA]` dava `undefined` e
  uma chave como `"2fa"` podia ser tomada pela posição 2.
- **Causa.** `resolveNumericPropertyIndex` arredondava qualquer chave para uma posição. Agora só um inteiro a partir de 0 é posição; o resto é nome.
- Em um objeto com campos e sem índice, um número entre colchetes é o nome de um campo e vai como texto (`lowerElementKey`). Fixture `language_index_literal_keys`.
- **O que a mesma mudança quebrou, corrigido em 2026-12-26:** `new Headers([["b", "1"]])` lançava "expected name/value pair to be length 2, found 0", e `EventSource` e `WebSocket` com cookies, que passam
  por ali, falhavam junto. O número entre colchetes vira nome de campo só num objeto cujo tipo tem campos; dentro de um runtime, que não tem a lib do TypeScript, `unknown[]` é `{}` para o verificador, e
  `init[0]` lia o campo `"0"`. Um tipo sem campos agora fica com a posição (`lowerElementKey`, `parser/lower.ts`). Fixtures: `native_web_headers_response`, `native_web_event_source`, `native_web_cookies`.

## 443) `await` de um objeto com `then` próprio devolvia o objeto · 2026-12-25 (CORRIGIDO)

- `await`, `return` em função async, `resolve(valor)`, `Promise.resolve/all` e o resultado de um `then` agora esperam o objeto, na mesma ordem do Node: o `then` dele
  corre da fila e só a primeira resposta vale. A pergunta só existe no programa que escreve um membro `then` (`__ntsc_async_has_then`). Fixture `async_thenable`.

## 444) `for (const [chave, valor] of mapa)` não compilava · 2026-12-25 (CORRIGIDO)

- A entrada de `native:map` era `{ key, value }`, só nossa. Agora é `[chave, valor]`, como em JavaScript, em `for...of`, spread, `entries()` e `next()`; a de
  `Set.entries()` é `[valor, valor]`. **Muda o contrato:** `entrada.key` vira `entrada[0]`; o verificador de tipos acusa cada uso antigo. Fixture `map_entry_pairs`.
- **Aberto.** `Object.fromEntries(mapa)` e `Array.from(mapa.entries(), f)` são recusados com aviso; use `[...mapa]`.

## 445) `instanceof` de `Map`, `Set`, `Date` e `Promise`, e `erro.toString()` · 2026-12-25 (CORRIGIDO)

- Essas classes não existem como classe em tempo de execução: quem responde é o runtime que faz os objetos (`nativeClassTest`). `erro.toString()` é o mesmo texto de
  `${erro}`. Fixture `language_instanceof_native_classes`.

## 446) `JSON.parse<T>` com `Record<string, X>` e com tipo que contém a si mesmo · 2026-12-25 (CORRIGIDO)

- O esquema do parse tipado ganhou o registro de chaves livres e a referência ao tipo que está em volta. Um `Record` lido é dado para percorrer (`Object.entries`, `keys`,
  `values`); `registro[chave]` com chave que muda continua recusado. Fixture `native_json_parse_record_recursive`.

## 447) Recusado com aviso: função geradora e `[Symbol.iterator]` próprio · 2026-12-25 (ABERTO)

- **Geradora (`function*`, `yield`) e iterador próprio.** Não existem no compilador: uma função que para no meio e volta precisa de um lugar próprio para guardar o que
  estava fazendo. É peça de projeto, não ajuste. Até lá, devolva uma lista.
- **get/set em object literal** funcionam desde §462.

## 448) O que o mapa de suporte achou (`documentation/guide/support.md`) · 2026-12-25

- **CORRIGIDO: classe local que faz a si mesma.** `new L()` dentro de um método, numa closure de um método ou numa classe que estende `L`, com `L` declarada dentro de uma
  função, dava "value is not a function". O emitter descobria a classe pelo que já sabia do registro de ambiente, e isso dependia da ordem em que as funções saem. Agora
  o lowering põe a chave da classe em quem a nomeia (`localClass`, `llvm/emitter/local-classes.ts`). Fixture `language_local_class_makes_itself`.
- **CORRIGIDO: função com mais de 64 KB de valores no ARM64.** O montador recusava `mov` com uma distância maior que 16 bits (`arm64-frame.test.ts`).
- **CORRIGIDO: `\p{…}` com a flag `u`** respondia `false` sem avisar. Passou a não compilar; hoje funciona (§524).
- **CORRIGIDO: sombra e contorno saíam de um pai com `overflow: hidden`** quando os filhos cabiam nele: o motor pulava o recorte sem contar com a tinta (`paint.test.ts`).
- **CORRIGIDO: altura menor que o `padding`.** Com `box-sizing: border-box`, `height`, `max-height` ou `inline-block` menores que padding e borda deixavam a caixa menor que
  eles; o conteúdo não tem tamanho negativo (`overEnds`, `layout.ts`). Caso `box-sizing-border-box-less-than-edges` na régua de CSS.
- **ABERTO: caixa absoluta sem `top`/`left` depois de conteúdo em linha.** No Chrome um `div` absoluto depois de um texto ou `inline-block` nasce na linha de baixo; no
  motor nasce ao lado. Escrever `top` resolve.
- **ABERTO: valor de CSS que o motor não entende vale como `auto`.** `width: 4ex` e `color: Highlight` apagam a declaração anterior; no
  CSS, uma declaração inválida não diz nada e a anterior fica. Falta uma lista das palavras de cada propriedade em `pushEntry` (`cascade.ts`).
- **ABERTO: `@supports` diz sim sem ter.** `selector(:has(a))` vale porque o leitor aceita o seletor, e o motor não o casa; `(display: nada)` vale porque o valor não
  é conferido. É a mesma falta da lista de palavras acima.
- `inherit`, longa ou atalho (§480), e `::before`/`::after` (§486): feitos em 2026-12-26.

## 434) Linhas finas na borda das letras depois de muito uso · 2026-12-25 (CORRIGIDO)

A folha dos glifos, ao encher, recomeça do alto. A textura era a mesma, sem limpar: a tinta das letras de antes ficava no vão de
1 texel entre as novas, e uma letra em posição fracionária (aviso que desliza, rolagem) mostrava essa tinta como linhas na borda. O mesmo quando só a folha de
emojis enchia, porque a altura da outra não mudava. Agora cada recomeço tem texturas novas e vazias, na GPU (`quad-renderer.ts`) e no desenho de teste
(`raster.ts`). Provas: `paint.test.ts` ("a sheet that starts again...") e a cena `turned` de `quad-emoji.native.test.ts`, que sem a correção dá 88 pontos errados.

## 432) Letras que vêm do sistema: limites · 2026-12-25

O que nenhuma fonte do app tem é medido e desenhado pelo sistema (`box-tree/system-letters.ts`; [TS_NATIVE_UI_TEXT_FLOW.md](TS_NATIVE_UI_TEXT_FLOW.md) §4).

- **As tabelas e a folha só crescem.** Cada letra diferente já usada fica até o fim do programa: no máximo 65.535 letras e 1024×16384 texels de
  desenho. Passou disso, a letra nova vira `?` (tabela cheia) ou não aparece (área de desenho cheia). Só a página tocada ocupa memória.
- A folha dos glifos vai até 1024×4096, de todas as fontes, e a dos emojis também, com 4 bytes por texel (de 1 MB, no primeiro emoji, a 16 MB). Uma tela com mais letras diferentes do que cabe nela deixa as últimas sem desenho.
- No macOS e no Android. No Windows tudo isto continua `?`.
- Continuam `?` em todos: árabe, hebraico, as escritas da Índia, khmer, birmanês e mongol, que precisam de forma pela vizinha ou de direita para esquerda.
- Um acento solto depois de uma letra que a fonte do app tem é desenhado à parte, e conta como letra no `letter-spacing`.
- Os desenhos em cor também ficam até o fim do programa, com 4 bytes por texel: até 64 MB de páginas, se todas forem tocadas.
- O quadro do desenho tem 120 px à direita da pena, a 36 px por letra: uma sequência que o sistema desenha em várias figuras, por não ter a figura
  única, pode sair cortada, com a medida maior que o desenho.
- **Emoji e as outras letras do sistema são desenhados a 36 px e esticados**: num texto maior que isso, em pixels da tela (18 px numa tela de densidade 2), ficam menos nítidos que as
  letras das fontes do app, que são desenhadas no tamanho exato (§492). Saída: `draw` receber o tamanho, no CoreText e no `Paint`, e a letra ter um desenho por tamanho.
- Sem kerning entre essas letras e sem itálico; `line-height: normal` não abre espaço para a fonte do sistema.
- A fonte é a do aparelho: a mesma tela pode ter larguras diferentes em outro sistema.

## 433) Texto em UTF-16: limites · 2026-12-25

- **ARMv7** (fora de foco): `length` e as posições de texto montado durante a execução ainda contam bytes, a ordem é a dos bytes, e metade solta não se junta.
- **Expressão regular** anda sempre por caractere inteiro, como o Node com a flag `u`. Sem a flag, o Node anda por unidade: lá `/^.$/` não casa com `"🙂"`, e
  aqui casa. As posições (`lastIndex`, `search`, o argumento do `replace`) são em unidades.
- Bytes que não são UTF-8 guardados numa string (corpo de rede, cripto) não têm unidades com sentido: runtime que faz isso usa só a pista de bytes
  (`string-byte-lane.test.ts`).
- **Export JNI cru** (função TypeScript que o Java chama com `String`) recebe o texto em UTF-8 modificado: o emoji chega como as duas metades. O `length` é o do
  Java, mas o texto não é igual a `"🙂"` e sai quebrado. Era assim antes. As ligações geradas de `native:android` leem em UTF-8 e não têm o defeito.
- Ler posições em ordem ao acaso num texto grande fora do ASCII custa a distância entre elas, e intercalar dois textos assim recomeça a conta a cada troca:
  prefira `for...of`.

## 449) Pasta `app` tomada pelas rotas, e `http2` com `allowHTTP1` · 2026-12-25 (CORRIGIDO no §450 e no §455)

- **CORRIGIDO no §455: uma pasta `app/` ao lado da entrada virava a pasta das rotas**, mesmo num programa que não importa `native:router`: `main.ts` com `import { two } from "./app/other.ts"`
  não compilava (`[native:router] rota raiz ausente: app/index.tsx é obrigatória`).
- **CORRIGIDO no §450: `http2.createSecureServer({ allowHTTP1: true })`** terminava em SIGSEGV ao atender um cliente HTTP/1.1.

## 450) `http2` com `allowHTTP1` caía com um cliente HTTP/1 · 2026-12-26 (CORRIGIDO)

O código de HTTP/1 do `native:http` lê o servidor pela posição dos campos, e recebia o servidor http2, que não os tem: SIGSEGV no primeiro pedido. No Node os dois são o
mesmo código. Agora um servidor com `allowHTTP1: true` tem dentro um `Server` do `native:http` que não escuta: atende as conexões e devolve os eventos ao servidor http2
(`features/http2/runtime/http1.ts`). O ouvinte de `'request'` é um para os dois protocolos, e o que o pedido http2 calcula num getter o do HTTP/1 guarda num campo; o pedido e a
resposta daqui respondem dos dois jeitos. `close()` fecha também as conexões HTTP/1 paradas, como no Node. Um servidor sem a opção não cria nada disso.
Fixture `native_http2_allow_http1` (+`_o2`): GET, POST na mesma conexão, cliente h2, `upgrade`, `Expect`, pedido malformado e `close()`, com a saída do Node.

## 451) O resto de um objeto levava os campos do tipo, não os do objeto · 2026-12-26 (CORRIGIDO)

`const { a, ...resto } = valor` copiava os campos que o tipo de `resto` declara. Três respostas erradas e sem aviso: um campo que o objeto tem e o tipo não declara
sumia; um opcional ausente virava uma chave com `undefined`; e, por isso, `{ ...padrao, ...resto }` perdia o padrão. Agora `resto` leva o que o objeto tem ao rodar, menos
as chaves que o padrão tomou, pelo mesmo caminho do spread (§435): a primeira vez de cada forma acha os pares, as outras copiam por posição. `Record<string, X>`, que era recusado com
uma mensagem interna, também funciona. Fixture `language_object_rest_runtime_keys` (+`_o2`).

- **Custo.** Um resto de três campos passou de 730 para 2.100 instruções, o mesmo que um spread, e o programa que usa resto leva o runtime de cópia que o spread já levava
  (de 83 para 203 KB no menor caso). O spread ficou 1,2% mais caro. Programa sem um nem outro não muda.
- **Ordem.** Os campos declarados vêm na ordem do tipo e os outros depois, como em todo objeto com layout tipado. O Node dá a ordem em que o objeto foi escrito.

## 452) `process.on` com um nome que nada emite · 2026-12-26 (CORRIGIDO)

`process.on("exti", f)` compilava e `f` nunca era chamada. Agora não compila, e a mensagem diz os eventos de `process`. O mesmo para `once`, `off`, `addListener`,
`prependListener` e `removeListener`, e para os sinais que o sistema não entrega (os outros chegam desde a §511): antes o ouvinte era aceito e o sinal tinha o efeito padrão. Continua aceito o
nome que o próprio programa emite com `process.emit`, e o que só se conhece ao rodar (tipo `string`). Fixtures `native_process_unknown_event` e `native_process_own_event` (+`_o2`).

## 453) Endereço cortado e texto nulo na fronteira com C · 2026-12-26 (CORRIGIDO)

Os dois casos que o §418 tinha só lido no código, provados com um programa:

- **`ptr` num parâmetro inteiro de 32 bits ou menos** (`i32`, `u32`, `number`…) chegava a C sem a metade alta. Agora não compila. A conferência vê o valor que o programa declarou
  como `ptr`; uma conta com o endereço (`p + 8`) é um `number` e passa. Fixture `native_ffi_pointer_cut` (+`_o2`).
- **Função declarada `=> utf8` que devolve NULL** punha `null` num `string`, e o primeiro uso terminava em SIGSEGV. A chamada que não pergunta por `null` agora lança um `TypeError`
  ali mesmo, com o nome da função e o que declarar (`utf8 | null`). Quem compara com `null`, usa `??` ou `?.`, ou guarda num tipo com `null` recebe o `null` como antes.
  Custa uma comparação por chamada. Fixture `native_ffi_text_absent` (+`_o2`).

## 454) Percorrer um valor de mais de um tipo · 2026-12-26 (CORRIGIDO)

- `for...of` sobre `Set<T> | T[]`, e sobre um array tipado, percorria uma cópia: o que o laço punha, tirava ou escrevia à frente não era visto. Agora o laço pergunta ao valor a
  cada volta (`parser/live-loop.ts`).
- Achado junto: com `string | string[]`, o texto dava `undefined` a cada volta do `for...of`, no spread (`[...v]`) e no padrão (`const [a, b] = v`). E `[a, b] = texto`, por
  atribuição, também com o tipo só `string`. Agora o texto anda por code point nos quatro.

Laço de 1.000 bytes repetido 3.000 vezes, `-O2`: de 1.581 para 1.156 milhões de instruções, e o pico de memória de 20,7 para 1,7 MB, porque a cópia sumiu. Em `Set<T> | T[]`,
1,9% a mais de instruções e o pico de 20,4 para 1,8 MB. Fixture `language_mixed_loop_live` (+`_o2`).

## 455) Uma pasta `app` ou `routes` não é das rotas num programa sem roteador · 2026-12-26 (CORRIGIDO)

O compilador procurava as rotas em todo programa, e recusava a pasta que não tinha a página raiz. Agora só procura com `native:router` importado. Num app da UI quem lê as rotas
é o `ts-native-ui-app`, e é ele que recusa a estrutura errada, com as mesmas mensagens. Fixture `language_app_folder` (+`_o2`) e um teste em `ts-native-ui-app/src/program.test.ts`.

## 456) Sintaxe que o ts-native não tem, com mensagem própria · 2026-12-26 (CORRIGIDO)

- **`new Array<T>(...)`.** Com os elementos (`new Array<number>(1, 2)`, `new Array<string>()`) é o literal, e `new Array<T>(n).fill(v)` é uma lista já cheia, com o `RangeError` da
  linguagem para um tamanho inválido (`parser/array-constructor.ts`). `new Array<T>(n)` sozinho não compila: seriam posições `undefined` com o tipo dizendo `T`.
- **`namespace` só com tipos** funciona: não existe quando o programa roda. Com valores não compila, e a mensagem dá a forma com `import * as`.
- **`arguments`, `import()`, `debugger` e classe que estende `Array`, `Map`, `Set`, `Date`, `RegExp`, `Promise`…** não compilam, cada um com o que escrever no lugar
  (`strict/unsupported-syntax.ts`). Antes a mensagem era a interna (`Unresolved identifier`, `Unsupported statement`).
- **`x instanceof Map`** (`Set`, `Date`) sem o import diz qual import falta. Com o import já funcionava.

Mil listas de mil números, três vezes, `-O2`: `fill` gasta 183 milhões de instruções, contra 225 do laço com `push`. Fixtures `language_array_constructor`,
`language_namespace_types`, `language_unsupported_syntax` e `language_instanceof_not_imported` (+`_o2`).

## 457) Elemento de array tipado lido por `this`, por `T` ou por uma interseção · 2026-12-26 (CORRIGIDO)

Numa classe que estende `Uint8Array`, `this[0]` dava `undefined`, e `this[i] = v` não escrevia nos bytes. O mesmo com `lista: T` (`T extends Uint8Array`) e com `Uint8Array & { ... }`:
quem pergunta "é um array tipado" (`parser/typed-array-type.ts`) não abria esses três tipos. `bytes[i]! += 1` também compila. Fixture `language_typed_array_subclass` (+`_o2`).

Falta: `lista[i]! += 1`, `lista[i]!++` e `campo! += 1` fora de um array tipado não compilam (mensagem interna); sem o `!`, ou com `lista[i] = lista[i]! + 1`, funcionam.

## 458) Métodos de um valor dito por `T extends X`, por interseção ou por união de textos · 2026-12-26 (CORRIGIDO)

Compilava e parava ao rodar com `TypeError: … is not a function`: `m.get(k)` com `m: T` (`T extends Map<K, V>`), e o mesmo com `Set`, `Date`, `RegExp`, `string`, `number`, array, e
com `Map<K, V> & { ... }`; `k.match(/x/)` e `k.search(/x/)` com `k: "ab" | "cb"`; e `linha.quando?.getTime()` com `quando?: Date`. Cada parte do compilador perguntava pelo tipo do seu
jeito, e nenhuma abria essas formas. Agora a pergunta é uma só (`parser/type-is.ts`): `T` vale o limite dele, a interseção vale qualquer parte, a união precisa de todas.

Muda o que compila, em dois casos que antes passavam:

- **`v[0]` de um valor que pode ser texto, lista ou array tipado** (`string | string[]`, `number[] | Uint8Array`) dava `undefined` e não escrevia quando o valor não era a lista. Não
  compila mais, como `v[i]` já não compilava, e a mensagem diz como separar. O programa que só passava a lista funcionava e também precisa separar.
- **`T extends string` e `string & { ... }` seguem as regras de `string`:** pedem `import "native:string"`, e `s[0]` ou um método que falta não compilam. Antes só `s.length`
  sem o import funcionava; o resto falhava ao rodar.

Dos 1.759 programas do repositório (fixtures, testes portados do Node e medições), nenhum que compilava deixou de compilar. Fixtures `language_value_by_limit` e
`language_mixed_index` (+`_o2`).

## 460) `#privados` eram recusados · 2026-12-26 (CORRIGIDO)

Campo, método, `get`/`set`, estático e `#x in objeto` funcionam com o custo de um membro `private`. Cada classe tem o seu `#x`, mesmo quando a classe
de cima tem outro com o mesmo nome, e nenhuma lista de chaves o mostra (`Object.keys`, spread, `for...in`). Fixture `private_names.ts`.
- Um `#x` **estático** lido por `this` (ou por `#x in`) numa classe que outra estende é recusado, com o que escrever: a classe filha tem os estáticos em
  lugares dela, e leria um valor onde o JavaScript lança TypeError. Pelo nome da classe (`A.#x`) funciona sempre (`strict/static-private.ts`).
- `valor!.#x` com `valor` nulo dá `undefined`, como em qualquer campo depois de um `!` que mente.

## 461) `static { }` era recusado, e a classe não tinha o próprio nome nos campos estáticos · 2026-12-26 (CORRIGIDO)

- **`static { }`** roda na ordem em que está escrito entre os campos estáticos, com a classe em `this`, `super` e variáveis próprias. Fixture `static_blocks.ts`.
- **`static readonly RED = new Color("red")` compilava e quebrava** ("value is not a function"): a variável da classe só recebia o valor com a classe
  inteira pronta, e os campos estáticos rodam antes disso. Agora recebe antes do primeiro deles, só na classe que usa o próprio nome.
- **Campo de uma classe local que lê uma variável da função em volta** não compilava ("Unresolved identifier"): o valor de um campo e o bloco rodam em
  funções da classe, e a captura não os contava (`pipeline/lowering.ts`).
- Uma função **de fora** da classe, chamada por um campo estático, já vê a classe; no JavaScript esse acesso lança ReferenceError.

## 462) `get`/`set` em object literal eram recusados · 2026-12-26 (CORRIGIDO)

Leem e gravam como um campo, também por um tipo que declara o campo (`const p: Point = { get x() { … }, y: 1 }`), por chave (`o[k]`), por `in`, por
desestruturação e por `Object.assign`; aparecem em `Object.keys`, `for...in` e `JSON.stringify`, e uma cópia (`{ ...o }`) guarda o valor daquele momento. Fixture
`object_accessors.ts`. Onde o objeto é com certeza aquele literal (`const o = { get b() { … } }`), é a chamada direta de um método; por um tipo, é uma busca por nome.
- **Recusado, com o que escrever:** `get`/`set` e `...` no mesmo literal; chave calculada que não é constante.
- O valor da expressão `o.b = v` é o que o getter devolve, e não `v`, como já era nas classes.

## 463) `await` no topo do módulo era recusado · 2026-12-26 (CORRIGIDO)

Vale o que vale no Node: o módulo roda até o primeiro `await`, os que não dependem dele rodam enquanto ele espera, e quem o importa, direto ou não, roda depois. Uma
rejeição que ninguém trata sai com 1, e um `await` que nunca termina com 13. Fixture `modules/top_level_await/`.
- **Custo só de quem espera:** o módulo com `await` e os que o importam viram funções; os outros continuam na lista plana, com o mesmo assembly. Um laço num
  módulo desses custa o de uma `async function main()`.
- Um nome exportado que ainda não foi calculado se lê `undefined` numa função chamada antes da hora; no JavaScript esse acesso lança ReferenceError. Já era assim nos
  outros módulos.
- Com `native:process`, a saída com 13 não chama os ouvintes de `exit`.

## 464) Iterador próprio (`[Symbol.iterator]`) era recusado · 2026-12-26 (CORRIGIDO)

Classe, subclasse, object literal e interface com `[Symbol.iterator]()` entram em `for...of`, `[...x]`, `f(...x)`, desestruturação, `Array.from`, `Object.fromEntries` e
`Promise.all`, e o `return()` é chamado quando o percurso para antes do fim. Fixtures `own_iterator*.ts`; quem decide é o tipo
(`parser/own-iterator.ts`).
- **Custo só de quem escreve um iterador:** nos outros programas, `for...of` e espalhamento têm o mesmo assembly. Onde um há, `Iterable<T>` pode ser lista ou iterador, e o laço
  pergunta uma vez por percurso; a lista continua andada por índice. 20 milhões de voltas em -O2: 11,07 G de instruções, contra 10,55 G do mesmo `next()` escrito à mão.
- `new Set<T>(x)` e `new Map<K, V>(x)` de um iterador próprio não passam nos tipos: escreva `new Set<T>([...x])`.
- `Map`, `Set` e string continuam fora de `Iterable<T>` (§414), e `string | Classe` num `for...of` pede um `typeof` antes. `Symbol.iterator` só vale na declaração e em
  `valor[Symbol.iterator]()`; `lista[Symbol.iterator]()` e a leitura sem chamar são recusados.
- Se o corpo do laço lança e o `return()` também, sai o erro do `return()`; no JavaScript, sai o do corpo.

## 465) A função herdava a forma do object literal de uma das chamadas · 2026-12-26 (CORRIGIDO)

Quando uma chamada passava um object literal e outra um valor sem forma conhecida (uma instância, um parâmetro), o emitter guardava só a primeira e lia os campos do parâmetro
no lugar em que o literal os tem: `TypeError: x is not a function`, ou lixo. Atingia as funções do runtime em TypeScript, que não têm layout tipado; no código do usuário o
layout tipado resolve antes. A forma agora só vale quando todas as chamadas da função já foram emitidas e a mostraram (`llvm/emitter/param-callers.ts`).

## 466) Dois nomes curtos do mesmo objeto se expulsavam do cache de propriedades · 2026-12-26 (CORRIGIDO)

A tabela que lembra onde cada forma guarda cada nome achava a posição por `(forma ^ nome) >> 4`. Nomes curtos ficam lado a lado no binário (`done`, `value`), caíam na mesma
posição, e cada leitura apagava a outra e voltava a andar pela forma com `strcmp`. A posição agora usa todos os bits do endereço do nome (`emitPropertyEntryAddress`, um cálculo
só para a sonda e para o preenchimento). Um laço que lê `done` e `value` de objetos de duas formas foi de 17,29 G para 11,07 G de instruções. Nenhum resultado mudava, só o custo.

## 467) Cada salto de uma função `async` entrava de novo num `try` · 2026-12-26 (CORRIGIDO)

O corpo de uma função `async` é um laço de estados, e o laço ficava fora do `try`: cada salto (duas ou três vezes por volta de um laço com `await`) salvava os registradores
com `setjmp`. O laço agora mora dentro do `try`, que só se refaz depois de uma exceção. 3 milhões de `await` num laço em -O2: de 3,66 G para 3,33 G de instruções, com o
binário do mesmo tamanho.

## 468) Função geradora (`function*`) era recusada · 2026-12-26 (CORRIGIDO)

`function*`, método `*nome()` (também estático, privado e em object literal), `yield`, `yield*`, `next(v)`, `return(v)` e `throw(e)` funcionam como no JavaScript, na mesma
máquina de estados do `async` (`IR_SPEC.md`, "Geradores"). Fixtures `generator*.ts`; recusas em `strict/generator.test.ts`.
- **Custo só de quem escreve um:** o runtime é tecido só onde há `function*`, sem a fila de promessas, e o assembly dos programas com `async` não muda. 20 milhões de voltas
  em -O2: 11,19 G de instruções e 1,5 MB de memória com `for...of`, que não faz `{ value, done }`; 18,25 G chamando `next()` à mão. O iterador próprio faz as mesmas voltas
  com 11,06 G.
- Recusados, com o que escrever: `async function*` (vale desde a §470), `yield` dentro de `for...in` e `yield*` de uma string (`yield* [...texto]`).
- `map`, `filter`, `toArray` e os outros métodos de iterador são da ES2025; a lib do compilador é a ES2023, e a checagem de tipos os recusa.
- `console.log(gerador)` escreve `[object Object]`, como para qualquer instância; o Node escreve `Object [Generator] {}`.

## 469) Um laço de `await` guardava tudo o que já tinha rodado · 2026-12-26 (CORRIGIDO)

A fila de promessas só voltava ao começo quando esvaziava, e um laço de `await` que não espera nada de fora nunca a esvazia: 3 milhões de voltas
usavam 271 MB. O que já rodou agora sai em blocos (`__ntsc_async_drop_ran`), quando é 7/8 da fila, e a fila é um array só em vez de quatro.

- **Medido** (-O2): 3 milhões de voltas, 271 MB -> 1,7 MB e 3,33 -> 2,95 G de instruções; 3.000 funções ao mesmo tempo com 500 voltas cada, 142 MB ->
  8 MB e 1,63 -> 1,58 G. O binário não cresceu.
- **Fica**: uma função `async` que falha, com o erro tratado por quem a chamou, ainda é lembrada até a fila esvaziar, porque só ali se sabe quem ficou
  sem tratar.
- Fixture `async_long_chain`, -O0 e -O2, na matriz.

## 470) Gerador assíncrono e `for await` sobre outro iterável eram recusados · 2026-12-26 (CORRIGIDO)

`async function*`, método `async *nome()`, `[Symbol.asyncIterator]` próprio e `for await` sobre eles, sobre lista, `Map`, `Set` e iterador simples funcionam como no Node,
com a mesma ordem de microtarefas, na máquina de estados do `async` (`IR_SPEC.md`, "Geradores"). Fixture `language_async_generator`.
- **Custo só de quem escreve um:** o assembly dos outros programas com `async` não muda. 2 milhões de voltas em -O2: 6,98 G de instruções (o corpo espera o valor de cada `yield`,
  como manda a linguagem); 4,08 G com um iterador próprio cujo `next` é `async`, igual ao laço escrito à mão (4,42 G). Memória constante, 19 MB.
- Recusados, com o que escrever: `for await` e `yield*` de uma string, e um `ReadableStream` onde se pede `AsyncIterable` ou num `yield*` (percorra-o direto).
- Se uma promessa de uma **lista** ou de um gerador simples falha no `for await`, o iterador de dentro não é fechado, como no Node 22. A especificação de 2025 passou a fechá-lo.

## 471) Tarefa de `native:threads` caía num módulo com `await` fora de função · 2026-12-26 (CORRIGIDO)

A thread de uma tarefa refaz as constantes e classes do módulo que a tarefa usa, mas não roda o corpo de um módulo que espera (§463), e era nele que a classe ganhava valor: a
tarefa lia `undefined` e o processo caía com SIGSEGV. Agora nasce antes do corpo tudo o que ninguém percebe nascer antes: constante, e lista, objeto ou classe feitos só de
constantes (`isReadyBefore`, `pipeline/module-await.ts`).
- **Não compila:** a tarefa que usa o que o módulo calcula (`const N = ler()`, classe com `static readonly x = ler()`). A mensagem manda pôr o `await` numa `async function main()`.
- Do mesmo jeito, uma declaração que o compilador lê no topo do módulo (`const abrir = foreign.lib("c")…`) ia para o corpo e o programa não compilava (`Unresolved identifier:
  foreign`). A feature diz os nomes delas (`FeatureModule.compiledNames`), e elas ficam no topo. Fixture `native_ffi_top_level_await`.
- Na recarga ao vivo, mudar um `const x = await …` do topo deixava `undefined` em `x`. Agora pede reinício (`live/top-level-await.test.ts`).
- Fixture `native_threads_top_level_await`, -O0 e -O2.

## 472) `using` e `await using` eram recusados · 2026-12-26 (CORRIGIDO)

`using x = …` chama `x[Symbol.dispose]()` em toda saída do bloco (fim, `return`, `break`, exceção), na ordem inversa; `await using` espera `[Symbol.asyncDispose]()`, ou
`[Symbol.dispose]()` se só houver esse. `null` não é liberado. Se liberar também falha, o erro é um `SuppressedError` com os dois. Vale em bloco, função, `for...of`,
`for await`, gerador e `async` (`parser/using.ts`, `IR_SPEC.md`). Fixtures `language_using` e `using_declaration`, iguais ao Node 24 (o 22 não lê a sintaxe).
- **Custo só de quem escreve um:** o assembly dos outros programas não muda. 20 milhões de voltas: 12,74 G de instruções em -O2 e 23,69 G em -O0, contra 12,34 e 23,28 G do
  `try/finally` à mão; memória igual (19 MB). O binário ganha 18 KB com a classe do `SuppressedError`, como em qualquer `class X extends Error`.
- **Não compila, com o que escrever** (fixture `using_refused`, `strict/using.test.ts`): `using` no topo do módulo, numa cláusula de `switch` e no cabeçalho de `for (;;)` (ponha
  num bloco); de um gerador ou outro iterador da linguagem (chame `return()`); `DisposableStack`; `Symbol.dispose` como valor; e a cópia (`{ ...x }`, `Object.assign`,
  `...resto`) de um objeto que escreve `[Symbol.dispose]` ou `[Symbol.iterator]`, que perdia o método.
- `Object.keys` de um `SuppressedError` mostra os campos dele, como já mostrava numa `class X extends Error`; no Node não mostra.

## 480) `inherit` de propriedade que não se herda: limites · 2026-12-26

`border: inherit`, `background: inherit`, `box-sizing: inherit` e as demais tomam o valor do pai como no Chrome (casos `inherit-*` da régua,
`fixtures/screens/css-paint`), e acompanham o pai quando ele muda. Só o estilo que usa a palavra relê as regras do pai (`StyleBook.take`, `styles.ts`).
- **`em` dentro de texto** (`box-shadow: 0 0 1em`, `transform: translate(1em)`, `background-size: 2em`) é medido na fonte de quem herda, e não na do pai. Nas medidas
  comuns (`padding`, `border-width`, `width`, `calc()`) vale a do pai. Saída: `px` ou `rem` nesses valores.
- **Pai em animação**: o filho herda o valor parado do pai, e não o do instante.

## 481) Bordas em relevo: limites · 2026-12-26

`border-style` `double`, `groove`, `ridge`, `inset` e `outset` saem como no Chrome, com cantos redondos e lados diferentes (`fixtures/screens/css-paint`, tela `edges`).
- **`outline-style`** com essas palavras ainda sai como linha cheia. Saída: `solid`, `dashed` ou `dotted`, ou uma borda.
- **Dois estilos que se encontram num canto** (`double` ao lado de `solid`) dividem o canto na diagonal; no Chrome a linha de fora do `double` vai até a ponta.

## 482) Linhas do texto: limites · 2026-12-26

`text-decoration` `double`, `dotted`, `dashed` e `wavy`, `text-decoration-thickness` e `text-underline-offset` saem como no Chrome (`fixtures/screens/css-paint`, tela `lines`).
- **A linha não se abre nas letras** que descem até ela: é o `text-decoration-skip-ink: none`. No Chrome o normal é `auto`.
- **`text-shadow` com desfoque** faz de uma linha pontilhada, tracejada ou ondulada uma linha cheia fora de foco. Sem desfoque a sombra tem a mesma forma.
- **Uma linha dentro de outra** (`<u>` com um `<s>` dentro) usa o estilo, a cor e a espessura da de dentro para as duas.
- **`from-font`** é a espessura de `auto`.
- **Borda pontilhada de até 3 px** (de antes): quando um ponto começa exatamente no meio de um pixel, a conta de 32 bits da GPU e a de 64 bits do modelo
  (`raster.ts`) podem arredondar para lados diferentes, e o ponto fica a 1 px. No texto não acontece: lá os pontos não se esticam.

## 483) `conic-gradient` e gradientes que se repetem: limites · 2026-12-26

`conic-gradient`, `repeating-linear-gradient`, `repeating-radial-gradient` e `repeating-conic-gradient` saem como no Chrome (`fixtures/screens/css-paint`, tela `gradients`), no software e no Metal. A forma nova está no mesmo registro da GPU; Vulkan e Direct3D 12 usam o mesmo shader e não foram conferidos num aparelho nesta entrada.
- **Um gradiente tem oito paradas**, como antes: uma cor com duas posições conta por duas, e as que passam de oito não saem. Uma pizza de mais de quatro fatias se faz com dois gradientes.
- **Dica de cor** (`red, 30%, blue`) e **espaço de cor** (`in oklch`) não são lidos: o gradiente inteiro não sai.
- **Repetido sem comprimento** (todas as paradas no mesmo lugar) sai como o que não se repete.

## 484) `border-radius` com `/` · 2026-12-26 (ABERTO)

`border-radius: 30px / 10px` sai com os raios da primeira metade (30 px nos dois sentidos). O retângulo da GPU, o corte de `overflow` e o registro de cada caixa guardam
quatro raios; o canto oval com medidas próprias pede oito, mais bytes em todos os retângulos de todos os apps, por um valor raro. Saída: porcentagem, que já dá
o canto oval na proporção da caixa (`border-radius: 50%`).

## 485) Seletores que contam os parecidos: limites · 2026-12-26

`:first-of-type`, `:nth-of-type(An+B)` e `:nth-child(An+B of S)` casam como no Chrome (casos `selector-*` da régua). A conta anda para trás pelos irmãos só dos elementos que
a regra pode pegar, pela tag, id ou classe do fim do seletor.
- **`:last-of-type`, `:only-of-type`, `:nth-last-of-type()` e `:nth-last-child(… of S)`** continuam sem casar: dependem dos irmãos que ainda vêm.
- **Lista virtual**: as linhas que não existem na tela contam como parecidas. Numa lista com linhas de tags ou classes misturadas a posição pode não ser a do Chrome.

## 486) `::before` e `::after`: limites · 2026-12-26

As caixas de `content` existem como no Chrome (casos `made-*` da régua, tela `css-paint/made`): texto, `attr()` (os atributos que o motor guarda: `id`, `class`, `type`,
`placeholder`, `value`, `name`, `for`), estados, transição e animação próprias. Só existe nó onde uma regra com `content` pode pegar o elemento.
- **`content` com `counter()`, `url()`, `open-quote` ou gradiente** não faz caixa. Saída para imagem: `content: ""` com `background-image`.
- **`.a::before:hover`** não casa; `.a:hover::before` casa.
- **`::marker`, `::first-line`, `::first-letter` e `::selection`** continuam sem efeito.
- Campo de texto, `textarea`, `select`, imagem, `svg` e `iframe` não fazem as caixas, como no Chrome; `checkbox` e `radio` fazem.
- **Custo de uma regra larga** (`*::before { content: "" }`): dois nós por elemento, como no navegador. O preâmbulo comum `*, ::before, ::after` sem `content` não cria nada.

## 487) `env()`: o que cada nome vale · 2026-12-26

`env(safe-area-inset-*)`, `env(safe-area-max-inset-*)` e `env(keyboard-inset-*)` valem `0px`, com ou sem valor de reserva: a página já nasce dentro do que
as barras, o recorte da tela e o teclado deixam livre (`QuadWindow.resize`), como numa página do Chrome sem `viewport-fit=cover`. Outro nome (`titlebar-area-*`) usa a
reserva; sem reserva, a declaração não vale.

## 488) `clip-path`: limites · 2026-12-26

`inset()` (com `round`) e `circle()` recortam a caixa, a sombra e tudo o que está dentro, como no Chrome (tela `css-paint/shapes`). Usam o recorte de cantos redondos que a
GPU já fazia: nenhum sombreador novo, e nada a mais em quem não usa.
- **ABERTO: `polygon()`, `ellipse()`, `path()`, `url()`, raio em `%` ou com `/` em `round`, e caixa de referência diferente de `border-box`.** A declaração não vale e a anterior
  fica; `@supports` ainda diz sim. Um polígono pede uma máscara por elemento, isto é, mais uma textura por quadro ou um sombreador maior para todos.
- **O toque não conta os cantos.** Fora do retângulo do recorte passa para quem está atrás; no canto de um círculo, ainda pega o elemento (já era assim em `border-radius`).
- **Dois recortes redondos, um dentro do outro**: só o de dentro arredonda; o de fora corta pelo retângulo (já era assim em `overflow`).
- A transição de `clip-path` troca de uma vez, sem quadros intermediários.

## 489) `display: contents`, `@container` e `:has()` ficam de fora · 2026-12-26 (ABERTO)

- **`display: contents`.** O elemento some e os filhos passam a ser do avô. Cada laço de layout, pintura, rolagem e toque anda pelos filhos diretos na tabela, e uma mudança
  parcial sobe pelo pai (`N_UP`): seria mais um teste em todos eles, em todos os apps. Saída: `<>…</>` no lugar do elemento, que não cria caixa.
- **`@container`.** O estilo dependeria do layout: calcular o estilo, dispor, calcular de novo o que está dentro e dispor outra vez. Hoje o layout nunca chama a cascata. O bloco é
  recusado ao compilar (§695). Saída: `@media` pela largura da janela, ou uma classe a partir de `onLayout`.
- **`:has()`.** Vale e nunca casa. Uma mudança num filho teria de reavaliar os de cima, e `body:has(.x)` é uma busca na página inteira a cada mudança. Saída: uma classe no
  elemento de cima, que o app já sabe dar.

## 490) Elementos de HTML: limites · 2026-12-26

- **`<dialog>`** aparece com `open`, como no HTML: fora do fluxo, no meio da largura. O que o `showModal()` faz é o
  atributo `modal` (§659).
- **`hidden`** é uma regra da folha do navegador: um `display` do app a vence, como no Chrome.
- **`<a href>`** vai para o endereço no clique e no Enter com o foco, depois do `onClick` do app: um caminho é uma página do app (`push`), o resto abre pelo sistema com
  `openLink` (`native-app`), que só aceita `http`, `https`, `mailto`, `tel` e `sms`. Quem abre links só entra no programa quando um arquivo da pasta do app escreve `<a`; um `<a>` que
  venha só de um pacote de fora diz no log que nada abre o endereço. Não há `target`, `rel`, `download` (o tipo os recusa), nem `:visited`, e um clique não dá o foco ao link.
- O `Link` do roteador continua sendo um `div`, como nos apps que já existem; com endereço externo ele só chama o `onClick`. Para abrir fora, `<a>`.
- **`<progress>` e `<meter>`** têm a barra do Chrome, com `accent-color`, e a barra lisa que ele usa quando a página diz fundo, borda, cantos ou `appearance: none`. O `value` é obrigatório
  no tipo: `<progress>` sem ele é uma barra que anda sem parar, e pediria um quadro novo a cada instante. Só o `value` pode ser um sinal. Não há `::-webkit-progress-*` nem `::-webkit-meter-*`
  (quem quer outra barra a faz com duas caixas), e o `padding` de um `<progress>` encolhe a barra, que no Chrome vai por cima dele.
- **`<details>` e `<summary>`** abrem e fecham no clique, no Enter e no espaço, com o triângulo do Chrome; `onToggle` conta. O que a pessoa fez fica enquanto o app diz o mesmo `open`.
  O `<summary>` tem de ser filho direto do `<details>`: sem ele não há o rótulo que o navegador inventa ("Detalhes"), e o conteúdo só aparece com `open`. `list-style: none` e
  `display: flex` no `<summary>` tiram o triângulo; outra forma (`list-style-type: square`), `summary::marker` e `::details-content` não valem nada. Fora: `name` (abrir um fecha os outros).
  `[open]` e `:open` são o mesmo estado, que só `<details>` e `<dialog>` têm.
- **ABERTO, de antes: `accent-color` não passa de pai para filho.** No CSS ela é herdada; aqui só vale dita no próprio `<input>`, `<progress>` ou `<meter>`. Saída: uma
  regra pela tag (`input { accent-color: … }`).
- **ABERTO, de antes: letras vizinhas de elementos diferentes não se aproximam.** Em `<span>browser</span>,` o Chrome junta `r` e `,` (kerning) mesmo entre elementos da mesma
  fonte, e o `span` sai 1,3 px mais estreito. O motor mede cada trecho sozinho.

## 491) Atributos de HTML que ficam de fora · 2026-12-26 (ABERTO)

O tipo os recusa: aceitar e não fazer nada enganaria quem escreve.
- **`title` e `role`** (e `aria-*`): não há dica ao parar o mouse nem árvore de acessibilidade nos hosts. O `title` pediria uma janela do sistema; o `role`, a ponte com VoiceOver, TalkBack
  e Narrator, que é uma frente própria.
- **`inputmode` e `enterkeyhint`**: o teclado do Android abre sempre o de texto (`TYPE_CLASS_TEXT` em `MainActivity.kt`). O host teria de receber o tipo do campo; só se prova num celular.
- **`min`, `max`, `step`, `pattern`, `required` em `<input>`**: servem à validação e às setas do navegador, que não existem. Saída: conferir em `onInput`, que pode recusar o valor.
- **`<select>` é uma caixa com texto, e não um campo**: por isso não tem `disabled` nem `multiple`; pede uma lista do sistema. O `<textarea>` virou campo (§566). Virou campo: §710.
- **`<button>` não entra no Tab sem `tabIndex` ou `autoFocus`**, e o clique não lhe dá o foco: era assim, e mudar daria a linha do foco a todos os botões dos apps que já existem.

## 492) Texto borrado nos tamanhos grandes · 2026-12-26 (CORRIGIDO)

Um número de 64 px numa tela de densidade 2 saía fora de foco. Cada letra ia no programa como imagem, feita uma vez a 36 px (48 px nas fontes do app), e a GPU a esticava até o tamanho
do texto. Distância para a letra certa, em parte da tinta: 14% a 14 px, 17% a 64 px e 21% a 128 px. Agora vai o contorno, e a letra é desenhada no tamanho exato: 6%, 3% e 3%, que é só o encaixe
da posição em partes de px. As imagens somavam 1,2 MB no pacote; os contornos, 40 KB ([TS_NATIVE_UI_TEXT_FLOW.md](TS_NATIVE_UI_TEXT_FLOW.md) §2). Prova: `fonts.test.ts` ("a letter of any size is in focus").

O que fica:
- **Letras acima de 512 px da tela** são desenhadas a uma parte do tamanho e esticadas.
- Durante uma animação de escala a letra é esticada em até 9%, até o próximo desenho; parada, num tamanho que não é o do texto, também.
- Sem hinting nem subpixel de LCD, como o Chrome no macOS e no Android. No Windows o Chrome usa os dois, e o texto pequeno de lá pode parecer mais pesado.
- Onde dois contornos da fonte se cruzam dentro de um pixel (a cedilha do Roboto), a área dos dois é somada e o pixel sai um pouco mais escuro.

## 493) Folha de estilo de um pacote instalado do npm não era achada · 2026-12-26 (CORRIGIDO depois da 0.0.2-beta)

`import "@meedwire/ts-native-ui-react-native/style.css"` parava a compilação com "stylesheet not found" num projeto fora do repositório. O TypeScript só acha código, e a leitura do
`exports` só valia para os pacotes do workspace do compilador, que é onde todos os nossos exemplos moram. Agora o `package.json` do pacote instalado também é lido
(`installedStylesheet` em `workspace-modules.ts`). Prova: `workspace-modules.test.ts`. Na 0.0.2-beta publicada o defeito existe; o app de pedidos usa a correção como `patchedDependencies`.

## 494) O build do Android fazia o Mac compilar tudo de novo · 2026-12-26 (CORRIGIDO)

`ts-native build` e `ts-native dev` não refazem o Mac se nada de que ele veio mudou (`HOT_RELOAD.md` §5). Num projeto com Android, mudava sempre: o app lia as próprias fontes (`sourcesOf`, para saber se usa
`<a>` ou um SVG) descendo também em `dist/`, onde o Gradle escreve. Um `.js` gerado ali também contava como texto do app. A regra do que é do app agora é uma só, `isOfApp` em `app-sources.ts`, a mesma que o
servidor do `dev` usa. Prova: `app-sources.test.ts`. O que fica: a biblioteca do Windows é compilada em todo `ts-native build`.

## 495) TLS: cadeia do certificado com raiz cruzada e intermediário que não é CA · 2026-12-26 (CORRIGIDO)

Dois defeitos na conferência do certificado do servidor (`native:tls`, `native:https`), os dois na versão 0.0.2-beta:

- **Segurança:** quem tivesse um certificado comum, de um domínio seu, podia assinar com ele um certificado para outro domínio, e o cliente aceitava. Faltava exigir que o
  intermediário fosse uma CA (`basicConstraints`, `keyUsage`) e respeitasse o `pathlen`. Agora é recusado com o erro do Node.
- **Conexão recusada sem motivo:** a raiz só era procurada no topo da cadeia que o servidor manda. O Google manda a raiz dele assinada também por uma antiga, que já saiu do
  armazém, e toda conexão a `*.googleapis.com` dava `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`. Agora ela é procurada em cada nível, como no OpenSSL.

Prova: `fixtures/checks/native-tls/tls_chain_building.ts`, sete cadeias iguais ao Node.

O que fica: `nameConstraints` num intermediário é recusado, não avaliado. O uso do certificado (`serverAuth`, `clientAuth`) passou a ser conferido no §499.

## 496) O mesmo `import * as path from "native:path"` em dois módulos não compilava · 2026-12-26 (CORRIGIDO)

Cada módulo declara no topo do programa um objeto com o que o módulo nativo exporta. O passo que junta as declarações iguais só reconhecia o nome solto
(`import path from`), e o objeto parava a compilação em "duas declarações de topo com o mesmo nome". Agora dois objetos com as mesmas chaves e os mesmos nomes são um só;
com conteúdo diferente continua sendo erro. Fixture `module_scope_native_namespace_two_modules`, em O0 e O2.

## 497) Objeto que ganha chave depois de criado nunca devolvia a memória do descritor · 2026-12-26 (CORRIGIDO)

`o[k] = v` e `Object.assign` numa chave que o objeto não tem trocam a forma dele por um descritor próprio, com `malloc`. Nada o devolvia. Um servidor `native:http` cria um
objeto assim em cada pedido (os cabeçalhos): 576 bytes por pedido, de 1,6 para 89 MB em 120 mil pedidos. Hoje fica em 18 MB.

A varredura tira o descritor do objeto morto, apaga a forma e o deixa numa lista; o runtime que cria descritores (`features/objects/runtime/expando.ts`) devolve até quatro
objetos a cada descritor novo. Como o endereço volta a ser usado, a tabela de nomes conhecidos é zerada antes, e o descritor que um lugar do programa aprendeu
(`emitPropertyProbe`) nunca é devolvido: no máximo um por lugar que lê ou escreve um nome constante. O que um descritor substituiu espera a morte do objeto.

Achado junto: um erro com chave ganha que saía de uma tarefa (`native:threads`) levava o endereço do descritor da outra thread, e o programa caía ou lia lixo depois que ela
coletava. Agora as chaves vão por nome, como nos outros objetos.

Cada thread tem a sua lista e a sua tabela (a cópia das variáveis globais, THREADS.md). Custo no servidor mínimo, em `-O2`: 1% a 2% de instruções por pedido.

O que fica: o texto de cada chave **diferente** é guardado para sempre, uma vez; e um objeto que vive muito e faz `delete` muitas vezes guarda os descritores trocados até
morrer (`Map` não tem nada disso). Fixtures `gc_gained_keys_memory`, `gc_gained_keys_reuse`, `native_threads_error_fields` e
`native_threads_gained_keys`, em O0 e O2.

## 510) Executável Linux x86_64 não ligava com o musl, e nenhum executável Linux perdia o código morto · 2026-12-26 (CORRIGIDO)

Três causas, todas em `packages/ts-native-asm`:

- o `.s` de x86_64 trazia o próprio `_start`, que a libc também define (`duplicate symbol: _start`). Agora ele define só `main`, como o de arm64;
- o texto de um número pedia `__snprintf_chk`, que só a glibc tem. No ELF pede `snprintf`;
- um `.pushsection` impedia a divisão do `.s` em partes, e por isso nada era montado em paralelo nem saía o código morto. O servidor `native:http` mínimo caiu de 3,7 para
  3,4 MB em x86_64 e de 3,3 para 3,0 MB em arm64 (270 funções a menos).

Num Mac com `zig` no PATH (ou em `ZIG`), `compile --platform=linux --arch=x86_64|arm64` agora entrega o executável, estático, com o musl. Com `--no-link`, ou sem `zig`,
continuam saindo o `.s` e o `.link.json`. O `ts-native build --platform linux` ainda usa a glibc e a arquitetura do host.

Executado nos dois, com o musl: o servidor responde e para em `SIGTERM` sem cortar o pedido, e as fixtures `process_signals`, `process_usage`, `os_system` e
`process_sigterm_http_server` saem iguais ao Node. O arm64 rodou direto; o x86_64, pelo **Rosetta sobre o kernel arm64 do Alpine (7.3.9)**, numa máquina virtual: falta uma
máquina x86_64 de verdade. Sob o Rosetta, no Linux e no macOS, o `%` leva uns 2,5 µs, porque usa a instrução x87 `fprem`, que ele emula; não diz nada do custo num
processador x86.

## 511) `process.on("SIGTERM")` não compilava, e não havia `process.kill` · 2026-12-26 (FEITO em macOS e Linux)

O sinal chega ao ouvinte como no Node: `(nome, número)`, no laço de eventos, um por vez, com os jobs de `nextTick` e as promises entre um e outro. Sem ouvinte vale o efeito
do sistema, e ele volta quando o último ouvinte sai. Ouvir não segura o processo. `process.kill` tem os erros do Node (`kill ESRCH`, `kill EPERM`, `ERR_UNKNOWN_SIGNAL`).

O tratador pode interromper qualquer instrução, a coleta inclusive: só faz um `write` num pipe e devolve o `errno`. Os programas que este inicia não herdam o pipe nem o
tratador.

O que fica:

- `SIGKILL`, `SIGSTOP` e as falhas do próprio programa (`SIGSEGV`, `SIGBUS`, `SIGFPE`, `SIGILL`, `SIGTRAP`, `SIGABRT`, `SIGSYS`) não compilam. O Node aceita as falhas e fica preso;
- Windows e Android: ouvir um sinal, ou usar `process.kill`, lança erro ao rodar;
- com um ouvinte de sinal e um timer pendente, o laço acorda a cada 1 ms, como já fazia com uma conexão aberta e um timer: ele não sabe quando o próximo timer vence.

Fixture `process_signals`, em O0 e O2, igual ao Node.

## 512) `native:process` e `native:os` não diziam nada do processo nem da máquina · 2026-12-26 (FEITO em macOS e Linux)

Entraram `process.ppid`, `process.cpuUsage([anterior])`, `process.resourceUsage()`, `os.uptime()`, `os.cpus()`, `os.loadavg()`, `os.totalmem()`, `os.freemem()` e
`os.networkInterfaces()`, com os nomes, as unidades e a ordem dos campos do Node. Windows, Android e as demais plataformas lançam erro ao rodar.

O que muda do Node:

- `cpus()[n].speed` é 0 quando o sistema não informa a frequência: processadores da Apple e máquina virtual arm64. O Node escreve 2400 nos da Apple;
- `cpus()[n].model` é `unknown` em Linux arm64, onde o `/proc/cpuinfo` não traz o nome;
- `resourceUsage()` devolve o que o sistema preenche: o Linux deixa em 0 os tamanhos, as trocas, as mensagens e os sinais, como no Node;
- num contêiner com limite, `totalmem()`, `freemem()` e `cpus()` são os da máquina, não os do contêiner, como no Node.

Fixtures `process_usage`, `os_system` e `process_sigterm_http_server` (o servidor que para em `SIGTERM` sem cortar o pedido), em O0 e O2, iguais ao Node.

## 513) `join` de lista grande levava segundos, e ignorava o `toString` da classe · 2026-12-26 (CORRIGIDO)

- **Custo.** `join` anexava item por item, e cada anexo copia todo o texto já montado: o custo crescia com o quadrado da lista. Agora junta em metades (blocos de 16),
  na mesma ordem de conversão. Listas de 100, 1.000, 10.000 e 40.000 itens de 10 letras, em O2: de 13,0 bilhões para 235 milhões de instruções, pico de memória de 66 para
  22 MB, 72 bytes a mais de código. Vale também para os arrays tipados.
- **Resposta errada calada.** `lista.join()` e `lista.toString()` de objetos davam `[object Object]` quando o programa não convertia objeto em texto de outro jeito: o
  runtime do `toString` (`value-text.ts`) só entrava com `+`, template ou `String(x)`.

Em aberto: um laço `texto += parte` continua copiando o texto inteiro a cada volta; para textos grandes, junte as partes numa lista e use `join`.

Fixture `array_join_linear`, em O0 e O2, igual ao Bun.

## 514) Compilações ao mesmo tempo passavam o tempo perguntando ao sistema quem ainda roda · 2026-12-26 (CORRIGIDO)

Ao limpar as pastas de rascunho, o cache da máquina chamava o `ps` uma vez por PASTA dos outros processos; com vários processos juntos eram milhares de chamadas. Agora é uma
vez por processo em cada limpeza. O teste de quatro processos ao mesmo tempo (`cache-root.test.ts`) foi de mais de 30 s para 1,1 s.

## 521) `string.normalize` não existia · 2026-12-26 (FEITO)

NFC, NFD, NFKC e NFKD em TypeScript puro, com o Unicode 17.0, iguais ao Node em todo code point, em sequências de marcas, em Hangul e em metades de par substituto. Forma
inválida lança o mesmo `RangeError`. As tabelas saem do Bun e do Node instalados, que têm de concordar (`scripts/generate/gen-unicode-tables.ts`).

- **Tamanho.** Só entra o que o programa usa: nada sem `normalize`; 38 KB com NFC ou NFD; 55 KB com NFKC, NFKD ou uma forma que só se sabe em execução.
- **Tempo.** Texto ASCII, e Latin-1 em NFC, volta sem alocar em 0,04 µs. Uma frase com acentos, marcas, Hangul ou tailandês leva de 0,2 a 0,4 µs, em qualquer forma (Node:
  0,15 a 0,8 µs).
- **Memória.** Na primeira frase que precisa da tabela, ela ocupa 58 KB do heap; a da compatibilidade, mais 54 KB.

Fixture `native_string_normalize`, em O0 e O2, igual ao Node.

## 522) `string.localeCompare` não existia · 2026-12-26 (FEITO para português e inglês)

A ordem é a raiz do CLDR, com os pesos do ICU 78, a mesma do `Intl.Collator("pt-BR")` do Bun e do Node: pontuação, espaço, número, acento, caixa, emoji, contrações, Han e
Hangul. `sensitivity` tem os quatro níveis, e `numeric` compara os números pelo valor. O gerador lê os pesos do ICU do macOS e confere a ordem de 1.113.217 textos contra o
`Intl.Collator` dos dois; o runtime deu a mesma resposta em 17,8 milhões de comparações de vizinhos, nos oito modos.

- **O que não compila:** idioma fora de `pt-BR`, `pt-PT`, `pt`, `en-US`, `en-GB` e `en`, ou que só se sabe em execução; lista de idiomas; e as demais opções (`caseFirst`,
  `ignorePunctuation`, `usage`, `localeMatcher`, `collation`). O espanhol (`"es"`) e o `Intl.Collator` entraram no §743.
- **Sem idioma, a ordem é sempre esta**, e não a da máquina: num sistema em sueco, por exemplo, o Node usaria a ordem sueca.
- **Tamanho.** 157 KB com `localeCompare`, dos quais 97 KB são tabelas; nada sem ele.
- **Tempo.** Nomes em português: 0,07 µs, sem alocar (Node: 0,28 µs, e 13 µs com opções na chamada). Emoji, frações, texto decomposto e outras escritas: 0,3 a 0,5 µs (Node:
  0,27 a 0,4 µs). A primeira comparação fora do Latin-1 monta as tabelas em 0,5 ms e 164 KB; a de dois ideogramas diferentes, mais 1 ms e 408 KB.

Onde a resposta não é a do ICU:

- com `numeric`, dois textos iguais até um algarismo de quatro bytes de um bloco sem marcas (`𝟎` a `𝟿`, `🯰` a `🯹`, U+1CCF0 a U+1CCF9): o ICU perde os algarismos de antes e diz que
  `"1𝟘"` vem antes de `"1²"`. Aqui os dois números são comparados inteiros;
- U+16D68 depois de U+16D67 (vogais do Kirat Rai): aqui o texto e a sua forma decomposta dão 0; o ICU os separa;
- U+FDD1, que não é caractere, seguido de uma letra que se decompõe.

Fixture `native_string_locale_compare`, em O0 e O2, igual ao Node.

## 523) O texto de uma variável ia duas vezes para o programa · 2026-12-26 (CORRIGIDO)

`const a = "texto"` escrevia também uma cópia entre aspas, que nada lia, nos dados do programa. Com uma tabela de 40 KB numa constante eram 40 KB a mais. Prova em
`string-constant-once.test.ts`.

## 524) `\p{…}` em expressão regular não compilava · 2026-12-27 (FEITO para as categorias gerais e Extended_Pictographic)

Com a flag `u`, `\p{…}` e `\P{…}` aceitam as 30 categorias gerais do Unicode 17.0, os seus grupos (`L`, `LC`, `M`, `N`, `P`, `S`, `Z`, `C`), os nomes longos, `gc=` e
`General_Category=`, e `Extended_Pictographic`; soltos ou em classe, também negada, e com a flag `i`. Igual ao Node em todo code point.

- **O que não compila:** `Script=`, `Script_Extensions=` e as outras propriedades binárias (`Alphabetic`, `Emoji`…); e `\p{…}` com a flag `v`. Num padrão que só se sabe em
  execução, essas lançam `SyntaxError`.
- **Tamanho.** 35 KB com `\p{…}`, dos quais 9 KB são a tabela. Uma expressão sem ele não a leva, nem `new RegExp(texto)`; `new RegExp(texto, "u")` leva, porque o texto pode ter um.
  Quem usa expressão regular sem `\p{…}` ficou com 2,3 KB a menos de código e 256 bytes a mais de arquivo; quem não usa expressão regular, igual.
- **Memória.** 20 KB do heap, na primeira consulta.
- **Tempo.** Uma letra custa até 50% mais que numa classe de faixas curta; o casador, que é o mesmo, continua sendo a maior parte (cerca de 0,15 µs por letra).
- **ABERTO:** fora de `\p{…}`, a flag `i` só junta as letras ASCII e Latin-1.

Fixture `language_regexp_unicode_properties`, em O0 e O2, igual ao Node.

## 525) Texto lido como número podia errar o último algarismo · 2026-12-27 (CORRIGIDO)

`Number`, `+texto`, `parseFloat`, `parseInt`, `0x`/`0o`/`0b` e `JSON.parse` (que tinha um leitor só dele, pior) arredondavam mais de uma vez: um número de 16 ou 17
algarismos, que é o que `String(x)` escreve, podia voltar um passo ao lado. Agora todos dão o double mais próximo, com empate para o par, como o Node
(`features/globals/runtime/number-read.ts`):

- até 15 algarismos e expoente até 22: uma conta só, a mesma de antes;
- acima disso: um produto de uns 100 bits com erro conhecido; quando ele não basta para decidir, a comparação exata com o meio entre os dois candidatos;
- os literais do programa já estavam certos: quem os lê é o compilador.

Prova: 1 milhão de doubles ao acaso escritos por `String` e lidos por `Number` e `JSON.parse`, em arm64: 1.478.888 leituras erradas em 2 milhões antes, nenhuma agora; e
2,4 milhões de textos (meios exatos, subnormais, 800 algarismos, outras bases) iguais aos do JavaScriptCore.

Custo por 100 mil leituras no Mac: número curto 18,1 ms com `Number` e 16,1 com `parseFloat` (antes 17,9 e
15,9: é ruído da medida), 16,1 com `JSON.parse` (antes 18,0); inteiro 12 ms (antes 13); número de 17 algarismos 46 ms (antes 35, com o
resultado errado) e, em `JSON.parse`, 41 ms (antes 40). Programa que só imprime: os mesmos 81 KB; que chama `parseFloat`: 153 para 171 KB.

Fixture `language_number_text_rounding`, em O0 e O2, igual ao Node.

## 526) Byte que não é UTF-8 num endereço ficava solto no texto · 2026-12-27 (CORRIGIDO)

- `URLSearchParams` (e `URL.searchParams`) devolvia o byte de `%E9` como estava, um texto que não é texto: `length` errado, comparação errada e byte inválido na saída.
  Agora segue o "UTF-8 decode without BOM" do padrão, como o Node: um U+FFFD para cada pedaço inválido (`%E2%82` é um, `%ED%A0%80` são três), e o BOM fica.
- Host com esses bytes, ou com U+FFFD, é `Invalid URL`; `fileURLToPath` lança `URIError`. `decodeURIComponent` já lançava em todos esses casos.
- **Leitura fora do texto.** Num texto com bytes soltos, `slice`, `substring`, `at` e `split` podiam copiar até três bytes depois do fim (ou um antes do começo): a busca da
  posição confiava no primeiro byte do caractere. Chegava a isso quem fizesse `params.get("k").slice(0, 2)` com `?k=%F0x`. A posição agora fica dentro do texto,
  venham os bytes de onde vierem; e a cópia que troca meio par por U+FFFD na saída não escreve mais sobre o fim de um texto cortado em `ED A0`.
- **Custo.** Decodificar e escrever juntavam o texto byte a byte, com custo que crescia com o quadrado do tamanho. `URLSearchParams`, `decodeURIComponent`, `decodeURI`,
  `querystring.unescape` e `URLSearchParams.toString` escrevem agora numa cópia só. Um valor de 32 mil escapes: 1.110 ms para 2,3 ms; `decodeURIComponent` do mesmo tamanho: 65 ms para 2 ms.
- **Contagem.** `é` seguido de `%FF` tinha tantas unidades quanto bytes, e a troca por U+FFFD tomava o texto por ASCII: `length` saía maior. As fatias são contadas de novo.

O que fica: `new URLSearchParams("k=é%C3")`, com letra acentuada crua ao lado de um byte inválido, dá `é` e U+FFFD, como pede o padrão; o Node dá dois U+FFFD.

Fixture `url_search_params_utf8`, em O0 e O2, igual ao Node.

## 527) `Date.parse` aceitava texto que o Node recusa, e recusava o que ele aceita · 2026-12-27 (CORRIGIDO)

`new Date("2026-11-08-03:00")` dava uma data; no Node é inválida. O leitor do que passa do formato ISO tinha regras próprias: dia sem hora ignorava o fuso, palavra desconhecida
passava, `EST` e `PDT` não contavam, `10:20` com espaço estreito antes de `PM` (o que o `toLocaleString` do Node escreve) falhava. O leitor é outro
(`features/date/runtime/parse.ts`): um só, símbolo por símbolo, com as regras do V8 nos dois formatos.

Prova contra o Node 22, em três fusos: 225.624 combinações de dia, separador, hora e fuso, 1,5 milhão de textos ao acaso e 500 mil datas estragadas ao acaso, sem diferença.

O que fica: fuso com mais de quatro algarismos antes de `:` (`10:20-123456789:00`), em que o V8 estoura um inteiro de 32 bits. O texto de data difere entre motores fora do
formato ISO: o Bun recusa ou aceita outros casos. Custo de 90 mil leituras: formato ISO 58 para 47 ms, os outros 148 para 108 ms.

Fixture `date_parse_grammar`, em O0 e O2, igual ao Node.

## 528) `toLowerCase` e `toUpperCase` não eram os do Node em toda letra, e `toLocaleLowerCase` não compilava · 2026-12-27 (CORRIGIDO)

Só havia o mapeamento de uma letra em outra do mesmo tamanho, nas escritas mais comuns: `"ŉ"`, `"İ"`, `"ẞ"`, `"ﬃ"`, `"ᾀ"`, `"𐐀"` e as letras georgianas ficavam como estavam, e o
sigma do fim da palavra saía `σ`. Agora é o do Unicode 17.0, igual ao Node em todo code point, também com uma letra que vira duas ou três e com o sigma final (`ΟΔΥΣΣΕΥΣ` dá
`οδυσσευς`). `toLocaleLowerCase` e `toLocaleUpperCase` são os mesmos, sem idioma ou com os do `localeCompare` (§522).

- **O que não compila:** outro idioma (turco, azeri e lituano têm letras próprias), ou um que só se sabe em execução. Sem idioma, a resposta é a comum em qualquer máquina; o Node
  usa o idioma dela.
- **Sigma perto de uso privado.** Um code point de uso privado não é letra nem se ignora, como no Node; o Bun do macOS ignora 40 deles, da Apple.
- **Tamanho.** 6 KB de tabelas, e de 5 a 8 KB de código a menos. O arquivo de um programa pequeno no macOS pode crescer até 17 KB, porque os dados passam para outra página de 16 KB. Só
  entra no programa que muda a caixa de um texto; nos outros, 0 byte a mais.
- **Tempo** (arm64, O2). Um texto ASCII curto que não muda custa o mesmo (0,05 µs); os outros caem: 48 letras ASCII de 0,32 para 0,13 µs, 64 KB de 346 para 69 µs, um nome em português
  de 0,30 para 0,25 µs, grego de 0,95 para 0,41 µs. Um texto só em japonês sobe de 0,20 para 0,25 µs.

O `normalize` de um texto com metade de um emoji devolvia uma metade que `+` não juntava mais à outra; também foi corrigido. Fixture `native_string_case`, em O0 e O2, igual ao Node.

## 529) `console.warn` e `console.error` saíam na saída padrão, com prefixo e cor · 2026-12-27 (CORRIGIDO)

`console.error("x")` escrevia `[ERROR] x` em vermelho na saída padrão, mesmo num arquivo ou num cano: quem lia a saída do programa recebia os erros no meio, e quem lia a de
erros não recebia nada. `info` e `debug` também tinham prefixo. Agora o texto é o do Node, sem prefixo nem cor, com ou sem terminal: `warn`, `error`, `exception`, `trace` e
`assert` na saída de erros; `log`, `info` e `debug` na padrão. Vale nas três arquiteturas.

O que fica:

- `console.trace` diz o lugar da chamada, e não a pilha; `console.assert` com mensagem que não é um texto literal escreve só `Assertion failed`;
- uma exceção que ninguém pega, num programa sem `native:process`, ainda é escrita na saída padrão (`[runtime] uncaught exception`).

Teste `llvm/emitter/runtime-console.test.ts` (as duas saídas, em arm64 e x86_64, O0 e O2, iguais às do Node) e fixture `native_console_streams`.

## 530) `native:net` não compilava para Windows · 2026-12-27 (CORRIGIDO; executado num PC em 2026-12-28)

Um app com `Socket` de `native:net` parava em `integer variadic FFI is supported only on POSIX LP64 and ARMv7 targets`: a camada de sockets era só POSIX, e o `fcntl`
era a primeira chamada dela que o alvo recusa. Agora as chamadas estão em `process/runtime/tcp-calls.ts`, com a versão do Winsock em `tcp-calls.windows.ts`, e o laço
espera pelos sockets com `select`. Cliente e servidor são o mesmo código, então `native:http`, `native:https`, `native:tls`, `native:http2` e `native:dns` também passaram
a compilar e a ligar. FFI variádica com inteiros continua recusada no Win64.

Provado no Mac: `windows-net.test.ts` compila `net_client_life.ts` em O0 e O2, confere os 19 símbolos importados de `ws2_32` e liga com zig sem símbolo faltando. Executado
num PC em 2026-12-28, com a saída igual à do Node: o cliente de rede em O0 e O2 e, com `--also=http,https,tls,http2,dns`, um programa de cada um desses módulos:

```sh
NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-net' bun run scripts/windows/net-prove.ts [<ip da impressora> 9100]
```

Limites no Windows, a conferir ou a fazer:

- **Recusados ao compilar:** `process.stdin` e `native:child_process` (com sockets eles passariam a compilar e falhariam ao rodar) e `native:dgram`, ainda pelo `fcntl`.
- **Pipes** (`path` em `connect`/`listen`): no Node são named pipes; aqui dão erro ao rodar.
- **`connect()` por nome com `lookup` próprio** recebe `hints: 1024`; no Node do Windows é 0. Sem `lookup`, só `localhost` o tira, para existir sem rede.
- **Nome de host fora do ASCII** vai ao `getaddrinfo` estreito, na página de código do sistema, e não em Unicode.
- **Recusa em `127.0.0.1`** pode levar uns 2 s: o Windows tenta de novo antes de desistir, e o libuv encurta isso com `SIO_TCP_INITIAL_RTO`, que aqui não é usado.
- **`setKeepAlive` com tempo** pede Windows 10 1709; antes dele ficam os tempos do sistema.

Em todos os sistemas, e não só no Windows:

- **App de interface não atendia sockets.** Corrigido: §541.
- **`EHOSTUNREACH` e `ENETUNREACH` saem como `EIO`** no macOS, no Linux e no Android: `net/runtime/errno.ts` não os conhece. No Windows saem com o nome certo.

## 531) Escrever um endereço custava o quadrado do tamanho · 2026-12-27 (CORRIGIDO)

`encodeURIComponent`, `encodeURI`, `querystring.escape`, `url.parse`, `url.format` e a retirada de tabs do `new URL` juntavam o texto pedaço a pedaço. Agora contam o
tamanho e escrevem uma vez só. Textos iguais aos de antes e aos do Node.

| 128 KB, em ms | antes | agora |
|---|---|---|
| `encodeURIComponent` | 1.628 | 7 |
| `encodeURI` | 1.397 | 9 |
| `url.parse` | 1.609 | 9 |
| `url.parse` com credencial | 10.096 | 22 |
| `new URL` com um tab | 643 | 8 |

Os textos curtos ficaram iguais ou mais rápidos: `encodeURIComponent` com acentos 1,3 para 0,6 µs, `url.parse` 4,9 para 4,3 µs. Um programa com `URLSearchParams` cresceu 320 bytes.

Fixture `native_url_write_linear`, em O0 e O2, igual ao Node.

## 532) `readFile` com callback segurava o laço durante a leitura · 2026-12-27 (CORRIGIDO)

O arquivo era lido na hora da chamada, e só o callback vinha depois. Um arquivo de 512 MB parava o programa por 0,4 s, e um pipe em que ninguém escreveu ainda o parava para sempre.
Agora o que passa de 64 KB, e o que não é arquivo comum, é lido numa thread do sistema, direto no `Buffer` do programa; até quatro de cada vez. Até 64 KB a leitura é feita na
hora: acordar a thread demora mais do que ler.

| maior parada do laço, ms (macOS arm64) | antes | agora |
|---|---|---|
| 64 MB | 36 a 92 | 13 a 16 |
| 512 MB | 409 a 684 | 91 a 131 |

O que resta da parada é o alocador, que registra página por página o bloco grande (uns 0,17 ms por MB). Um arquivo pequeno custa um `stat` a mais: 7% de
instruções, 19 µs antes e 19 a 20 agora.
A thread não é uma das de `native:threads`: aquelas têm cada uma uma cópia do código do programa e recebem valores copiados. É solta, como as de rede de `features/web`, e acorda
o laço pelo timer (`ntsc_timer_signal`). Só entra no programa que diz `readFile`: 21 KB num que já usa timers, 78 KB num que não os usa. Os que usam só o resto de `native:fs`
cresceram 224 bytes.

O que fica: `fs.promises` não existe, e as outras formas com callback (`writeFile`, `stat`, `readdir`…) ainda fazem a chamada na hora. Com `encoding`, o texto é montado no
laço, depois da leitura. No Linux só foi emitido, não executado; no Android `native:fs` continua sem ler arquivos.

Fixture `native_fs_read_file_thread`, em O0 e O2, arm64 e x86_64, igual ao Node.

## 533) Um módulo importado como default num arquivo e como namespace em outro não ligava · 2026-12-27 (CORRIGIDO)

`import http from "native:http"` num arquivo e `import * as http from "native:http"` em outro davam duas declarações de topo com o mesmo nome. Não era só o `native:http`:
qualquer par em que o mesmo nome liga coisas diferentes de módulos `native:` (`{ join as x }` e `{ basename as x }`) dava no mesmo, porque só uma declaração do
programa sabia mudar de nome, e um import não.

Agora o import cede, com um nome por arquivo, quando ele é um `const` do que o runtime exporta (`collectNativeBindingCollisions`). Continua com o aviso de sempre
o nome que a feature lê do próprio import (o que ela baixa sozinha, sem `const`), quando dois arquivos o usam para coisas diferentes.

Fixture `module_scope_native_import_two_ways`, em O0 e O2, igual ao Node.

## 534) `listen({ reusePort: true })` de `native:http` não estava nos tipos · 2026-12-27 (CORRIGIDO)

O servidor de `native:http` é o de `native:net` por baixo e já ligava `SO_REUSEPORT`; só faltava declarar a opção em `ListenOptions`. Com ela dois servidores escutam na mesma
porta, e a porta responde quando um dos dois fecha; se um deles não a pede, `EADDRINUSE`.

No macOS o Node recusa a opção (`ENOTSUP`, da libuv, porque lá o sistema não divide as conexões entre os que escutam). Aqui ela funciona, e quem recebe cada conexão é o sistema
que decide. Por isso as linhas da fixture `native_http_listen_reuse_port` não vieram do Node: foram provadas no macOS, arm64 e x86_64, em O0 e O2. No Linux não foi executada.

## 535) `index` e `indices` do resultado de uma RegExp · 2026-12-27 (FEITO; `groups`: §679; `input` segue recusado)

`match.index` era erro de compilação. Agora `exec`, `match` e `matchAll` dão `index`, em unidades UTF-16, e, com a flag `d`, `indices`. Servem `m.index`, `m["index"]`, `m?.index` e
`const { index } = m`. O `match` com a flag `g` dá uma lista comum, e nela `index` é `undefined`, como no Node.

O resultado é uma lista de textos, que não tem lugar para outra propriedade. O runtime guarda o que falta na palavra `flags` do cabeçalho dela, que nas outras listas é 0
(`documentation/reference/VALUE_ABI.md`), e a leitura é decidida pelo tipo (`features/regexp/match-members.ts`). O coletor passou a olhar essa palavra.

Custo, em instruções, no macOS arm64: num programa que só cria e coleta listas, 0,1%, dentro do ruído; `exec`, 0,3%; o tamanho de um programa sem RegExp é o mesmo.

O que fica:

- só se lê: `m.index = 3` é recusado;
- um resultado visto como outro tipo (`{ index: number }`) não tem as propriedades, e a leitura dá `undefined`; ler `index` de uma união de um resultado com outro tipo é recusado;
- `input` e `indices.groups` são recusados (`groups` entrou no §679), também como `m["groups"]`;
- numa atribuição com padrão dentro de padrão, a chave entre aspas (`({ m: { "index": i } } = o)`) ainda dá `undefined`; sem aspas funciona, e agora também com um getter.

Fixture `language_regexp_match_index`, em O0 e O2, igual ao Node; e com o coletor a cada 13 alocações.

## 536) Uma tarefa de `native:threads` alcançava o `readFile` pelo objeto do módulo · 2026-12-27 (CORRIGIDO)

Uma tarefa só pode usar de `native:fs` o que termina em `Sync`: o callback do resto espera o laço do programa. `import { readFile }` já era recusado, mas `fs.readFile`, com `fs` importado
como default, passava calado; e com `import * as fs`, até `fs.readFileSync` derrubava o compilador (`undefined is not an object`). Agora os três jeitos de importar valem o mesmo, por nome ou por chave
(`fs["readFile"]`), em `native:fs` e nos outros módulos do laço. O módulo inteiro como valor (`const { readFile } = fs`) é recusado, com o que escrever no lugar.

Assim não há leitura com callback começada numa thread de `native:threads`: o timer que `ntsc_timer_signal` acorda, a conta de leituras em curso e o `Buffer` que a thread enche são sempre os
do programa. Provado com leituras do programa e `readFileSync` em tarefas ao mesmo tempo, sobre os mesmos arquivos (128 respostas certas por rodada; O0 e O2, arm64 e x86_64, e com o coletor
a cada 997 alocações), e com `process.exit` durante a leitura: 200 saídas, em oito momentos, todas com o código pedido, e também com a thread presa num pipe sem escritor.

Fixture `native_threads_read_file` (sem Node: ele não tem `native:threads`) e `features/threads/threads.test.ts`.

## 537) O app não tinha como receber a resposta de outra Activity · 2026-12-27 (FEITO para Android)

`activity.startActivityForResult` abria a outra tela, e a resposta se perdia: o Android a entrega a um método da Activity, que é do host. Agora `startForResult`, de
`android:app`, recebe a função que a espera; ver `features/android/README.md`. É por ele que `native-file-picker` devolve o arquivo escolhido.

- **Processo encerrado.** Se o Android encerrar o app enquanto a outra tela está aberta, a promessa que esperava morre com ele, e a resposta que chega ao processo novo é
  ignorada. O programa pede de novo.
- **Host tirado antes.** Um projeto que fez `ts-native eject` antes desta data não tem `onActivityResult`: o pedido lança e diz a função que falta em `MainActivity.kt`.
- **ABERTO:** a resposta de `activity.requestPermissions` continua sem chegar como evento.
- **ABERTO:** `native-file-picker` não existe no iOS.

## 538) `const { 0: primeiro } = lista` dava `undefined` · 2026-12-27 (CORRIGIDO)

Um número como chave num padrão de objeto virava a leitura de uma propriedade chamada "0", que uma lista não tem: `undefined` numa lista, numa tupla ou no resultado de um `exec`, na declaração e na
atribuição. O tipo dizia `string`, e a compilação passava calada. Quando o tipo é de lista, a leitura agora é a de um elemento; num objeto com a chave `0`, segue como era.

Na mesma volta (§535): um getter dentro de um padrão aninhado de atribuição (`({ box: { twice } } = { box })`) também dava `undefined`. Linhas novas na fixture `destructuring`, iguais às do Node.

## 539) Um padrão aninhado de atribuição lia pelo nome o que tinha outro jeito de ler · 2026-12-27 (CORRIGIDO)

`({ box: { "full-name": name } } = value)` dava `undefined` quando `full-name` é um getter, `({ row: { 1: x } } = value)` também, e `({ box: { size } = { size: 0 } } = value)` consultava o tipo do
valor padrão em vez do tipo de `value.box`. Só na atribuição: a declaração (`const { ... }`) estava certa. O tipo de cada parte agora se calcula do padrão de fora para dentro
(`parser/pattern-type.ts`), em qualquer profundidade e no `for...of`. Fixture `language_destructuring_nested_key`, igual ao Node em O0 e O2 nas duas arquiteturas.

## 540) O retorno `i32` de uma função C perdia o sinal num módulo `"use raw"` · 2026-12-27 (CORRIGIDO)

C preenche só a metade baixa do registrador. Num módulo `"use raw"` a palavra inteira ia adiante, e `-2` virava `4294967294`: `resposta < 0` dava falso para um erro. O valor agora se ajusta à largura
do tipo do retorno (`i32`, `u32`, `u16`, `u8` e os com sinal) antes de sair do wrapper; `isize`, `usize` e `ptr` não ganham instrução nenhuma. Fixture `native_ffi_raw_return_width`.

## 541) App de interface não recebia evento de socket · 2026-12-27 (CORRIGIDO no macOS, no Android e no Windows)

Num programa montado como biblioteca (`--artifact=shared`, o de todo app com janela) o `main` volta ao host e ninguém dava as voltas do laço do `native:process`. Provado com
janela de verdade: o app dizia `connecting` e o servidor não via nem a conexão, porque o `connect` do Node começa num `nextTick`, e aquela fila também era do laço.

Agora `features/process/runtime/host-loop.ts` dá as voltas, na thread do programa, como callback de um timer que uma thread do runtime sinaliza quando um descritor fica
pronto (kqueue no macOS e no iOS, epoll no Android, `WSAEventSelect` no Windows). Quem serve timers serve sockets, e o host não tem código para eles. Como funciona:
`packages/ts-native-compiler/src/features/process/README.md`. O compilador gera, para um programa sem socket, o assembly byte a byte igual ao de antes.

Provas: `host-loop.test.ts` (um host em C que só espera por timers: conversa, 3 MB de uma vez seguidos de `destroy`, máquina desligada; O0 e O2) e um app com janela,
`fixtures/labs/net-app`. Medido nele, em O2, num Mac e no emulador Pixel 9:

| | macOS, janela | macOS, escondido | Android, na frente | Android, atrás de outro app (`127.0.0.1`) |
| --- | --- | --- | --- | --- |
| atraso do evento (mediana de 19) | 15 ms | 14 ms | 15 ms | 38 ms (uma chamada) |
| CPU com o socket aberto e parado | até 10 ms em 20 s | não medido | 0 em 20 s, 7 despertares | 0 em 3 s |
| CPU sem socket | 0 em 20 s | não medido | 0 em 4 s | até 10 ms em 4 s |

No Mac parado, 44 trocas de contexto em 20 s com o socket aberto e 43 sem ele. O atraso é quase todo a espera pelo quadro. No Windows, num PC (2026-12-28): eventos em 6 a 15 ms,
3 MB de uma vez, e 6,7 ms depois de 6 s parado:

```sh
NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-net' bun run scripts/windows/net-app-prove.ts
```

Limites:

- **`connect` por nome** consulta o DNS na thread da interface (`getaddrinfo`), que espera a resposta. Por IP não há consulta.
- **O evento espera o quadro seguinte** do host, onde rodam os timers: até um intervalo de quadro a mais.
- **`nextTick` e `setImmediate` sem socket** continuam sem rodar numa biblioteca: nada ali vigia descritores e `host-loop.ts` não entra.
- **Processo filho** (`native:child_process`) num app não foi provado; onde o kernel não avisa do fim dele (Android), nada acorda o laço para o `'exit'`.
- **Erro sem `catch` num callback de socket** encerra o processo, como no Node, em vez de ir para o tratamento de erro da interface.

**Android com o app atrás de outro.** Sem quadro, um timer vencido não era atendido e a thread que espera por ele pedia de novo a cada 4 ms (medido: 650 despertares por
segundo) até o app voltar. Agora o host chama `nativeTick`, como o do macOS já fazia: timers e sockets são atendidos também ali.

O defeito era dos timers e existia sem socket; por isso todo app Android leva a função `nativeTick`. Medido no emulador; o teste sem aparelho só confere que a biblioteca tem
toda função que a `MainActivity` declara.

**A rede do app Android que sai da frente.** Visto no emulador (API 36), nas quatro voltas contra um endereço de fora do aparelho (`10.0.2.2`): 6 a 7 segundos depois de o app sair
da frente o sistema destrói os sockets TCP dele (`InetDiagMessage: Destroyed live tcp sockets for uids=...`). O processo continua vivo e uma impressão em curso sai cortada. Conexão com o
próprio aparelho (`127.0.0.1`, a coluna da tabela) não é cortada. Um serviço em primeiro plano provavelmente evita isso; não foi provado, e o ts-native-ui não o oferece.

**Conexão derrubada no meio do envio.** O retorno de `end(bytes, retorno)` é chamado também quando o envio falha, com o erro no argumento, como no Node: quem o ignora toma o corte por
sucesso. ABERTO, em `native:stream`/`native:net`, também em programa de terminal: se esse retorno chama `destroy()`, o `'error'` não sai e o `'close'` diz `false`; no Node 22 o `'error'` sai.

**Voltas perdidas no emulador.** Com as portas por `adb reverse`, a ligação do `adb` caiu em três de quatro aparelhos recém-ligados e levou as conexões junto; o app continuou vivo. Na
primeira prova o processo morreu nessa hora: o app de teste abria um socket sem ouvinte de `'error'`, o que encerra o processo. É a explicação provável; o registro não foi guardado.

## 542) Hash e HMAC paravam em 1 MB · 2026-12-27 (CORRIGIDO)

`createHash` e `createHmac` guardavam a entrada em `Bytes`, cujo teto de 1 MB é o do protocolo HTTP/TLS: um `update` maior dava `HTTP_BYTES_CAPACITY` e pedaços que
somavam mais, em SHA-256, `HTTP_BODY_LIMIT`. Um servidor que resume uma foto de 2 MB respondia 500.

Agora há um digest só, em pedaços, para os cinco algoritmos e para o HMAC (`crypto/runtime/digests.ts`): estado e um bloco parcial, em memória do coletor. Os blocos inteiros são lidos
onde a entrada já está, sem cópia. SHA-1, MD5 e SHA-384/512 saíram de listas de números para palavras cruas (`digest-raw.ts`). Fixture: `native-crypto/hash_large_input.ts`.

Medido no M1, -O2, em milhares de instruções por operação (antes -> depois):

| | 64 B | 1 KB | 64 KB | vazão (Node) |
| --- | --- | --- | --- | --- |
| sha256 | 47 -> 39 | 52 -> 43 | 256 -> 163 | 2299 MB/s (2289) |
| hmac sha256 | 131 -> 62 | 137 -> 63 | 346 -> 183 | |
| sha1 | 458 -> 63 | 3057 -> 113 | 177532 -> 3443 | 179 MB/s (2268) |
| md5 | 304 -> 52 | 1855 -> 69 | 105446 -> 1201 | 281 MB/s (658) |
| sha512 | 2299 -> 138 | 19350 -> 293 | 1101105 -> 9903 | 124 MB/s (1321) |

O processo fica em 6,5 MB com 1 ou com 400 `update` de 1 MB. Programa sem crypto não mudou de tamanho; um que só faz hash perdeu 119 KB.

Limites:

- **SHA-1, MD5 e SHA-512 são mais lentos que no Node**: só o SHA-256 usa a instrução do processador.
- **ARMv7**: a versão do SHA-512 em pares de 32 bits foi conferida no Mac, forçada; no alvo só foi compilada.
- **ABERTO**: `createSign`/`createVerify`, `timingSafeEqual` e `randomBytes` ainda passam por `Bytes` e continuam no teto de 1 MB.

## 543) App de interface no iOS: o que ainda falta · 2026-12-27 (ABERTO)

No simulador (iPhone 17 e 17 Pro, iOS 26.5) os seis exemplos abrem, com toque, rolagem, teclado, componentes do sistema, timers, threads e edição ao vivo. O host
é TypeScript (`packages/ts-native-ui-ios`). Falta:

- **Aparelho** (`ts-native build --platform=ios --device`): o app é montado (iOS 15.1 ou mais novo, sem assinatura), e nenhum foi aberto num iPhone. Tempo de quadro,
  120 Hz e memória só foram medidos no simulador.
- **Composição** (japonês, chinês, coreano): `setMarkedText` tem o teste `text-input.test.ts`, sem janela; não foi vista com um teclado desses na tela.
- **Leitor de tela**: a página é um elemento só para o VoiceOver, o mesmo limite dos outros três sistemas.
- **Filtros no simulador**: a primeira página com `filter` ou `backdrop-filter` demora cerca de 1,5 s para aparecer, enquanto o simulador prepara os programas da GPU
  (0,3 s da segunda vez). Quem trabalha é o compilador do Metal, fora do app (`MTLCompilerService`, 0,6 s de processador contra 0,09 s do app);
  o custo num aparelho não foi medido.

## 544) `apple:` entregava ao sistema outra cópia de uma constante de texto · 2026-12-27 (CORRIGIDO)

`NSRunLoopCommonModes` era lida como `string` e, ao voltar, virava um `NSString` novo com o mesmo texto. O Core Animation do iOS compara o endereço: um `CADisplayLink` somado ao
laço com a cópia nunca chamava o programa, sem erro nenhum (o mesmo acontece em Objective-C com uma cópia). Agora o texto de uma constante que o programa cita volta como o objeto
do sistema. Fixture: `apple_call`.

## 545) `prefers-color-scheme` valia sempre `light` · 2026-12-27 (CORRIGIDO no motor e no iOS; ABERTO nos outros hosts)

O motor avaliava `@media` com o esquema escrito no código, e `scene.env({ colorScheme })` era aceito e ignorado. `Screen.showDark` refaz a página só quando o esquema muda, e a janela do
iOS o chama com o que o sistema diz. macOS, Android e Windows ainda não dizem: neles continua `light`, como era. Fixture: `ts_native_ui_scene_selectors_media`.

## 546) O que o campo pede ao teclado só vale no iOS · 2026-12-27 (ABERTO nos outros sistemas)

`inputMode`, `enterKeyHint`, `autoCapitalize`, `autoComplete`, `autoCorrect` e `spellCheck` são aceitos em `<input>` e `<textarea>` (e `returnKeyType` e companhia no `<TextInput>`).
Só o host do iOS os lê. O Android pede sempre um teclado de texto com a tecla de concluir (`MainActivity.kt`, `onCreateInputConnection`), também para `type="email"` e senha; macOS e
Windows não têm teclado na tela.

## 547) Tocar num `<textarea>` com a página levantada pelo teclado escolhia outra linha · 2026-12-27 (CORRIGIDO)

O cálculo da linha tocada não descontava o quanto a página subiu para o campo continuar à vista (`panned`). Valia para todo host com teclado na tela. Prova: `box-tree/text-input.test.ts`.

## 548) `apple:` não deixava escrever `copy:` nem outro método que começa por `new` ou `copy` e não responde nada · 2026-12-27 (CORRIGIDO)

O leitor de cabeçalhos marcava o retorno como do chamador só pelo nome do método, e um método assim ficava fora de `X.implement`. A regra do Objective-C só vale para quem devolve objeto.
Prova: `features/apple/generate.test.ts`.

## 549) Com o teclado aberto, a página sobe só até o campo em foco · 2026-12-27 (LIMITE no Android e no iOS)

`Screen.cover` levanta a página o necessário para o cursor continuar à vista. Arrastar com o dedo não leva aos campos que o teclado cobre, como o Chrome do Android faz ao rolar a área
visível: tocar fora do campo fecha o teclado e mostra o resto. Numa página que rola (`overflow-y: auto`) vale a rolagem dela, até o fim do conteúdo.

## 560) Elemento de array tipado inteiro custava uma chamada de runtime · 2026-12-27 (CORRIGIDO; achado pelo `native-image`)

`a[i]` e `a[i] = v` de `Int8Array` a `Uint32Array` chamavam `__ntsc_typed_get`/`__ntsc_typed_set`, que leem `length`, o tipo e o endereço por propriedade e, na
escrita, fazem `Math.floor` e `%`. O primeiro objeto que passava fixava o cache de forma, e um `Buffer` depois de um `Uint8Array` pagava a busca por nome.

Agora, com o tipo estático de elemento conhecido, o emitter faz o acesso no lugar (`llvm/emitter/typed-element.ts`, arm64 e x86_64): confere que o objeto é um
array tipado daquele tipo (o campo `__ntsc_kind` é uma constante que não se confunde com um número comum), que o índice é inteiro e menor que `length`, e lê ou
grava na largura do elemento. O resto (outro objeto, índice ou valor que não é palavra inteira, ARMv7) segue pela chamada, como antes. `a[i] op= v` e `a[i]++` de
todo array tipado avaliam o objeto e o índice uma vez; nos inteiros o elemento é lido ANTES de avaliar `v`, como o Node (nos de ponto flutuante, `+= -= *= /=`
seguem a ordem do §312); `??=`, `||=`, `&&=` e `**=` em elemento, que não
compilavam ou gravavam por fora do array, passam por aí.

Medido em `-O2`, laço sobre 1 MB, por elemento, antes e depois (Mac arm64; x86_64 por Rosetta):

| Operação | arm64 | x86_64 |
| --- | ---: | ---: |
| `a[i] = i` em `Uint8Array` | 34 -> 3,4 ns | 228 -> 3,5 ns |
| somar `a[i] ?? 0` | 18 -> 9,2 ns | 26 -> 12,6 ns |
| a mesma soma recebendo um `Buffer` | 29 -> 9,4 ns | 42 -> 14 ns |
| `a[i] += i` e somar, `Int32Array` | 81 -> 15 ns | 225 -> 21 ns |

No `native-image` (4000x3000, arm64): JPEG 3,3 -> 2,3 s, progressivo 4,6 -> 2,6 s, PNG 5,3 -> 2,4 s, redução 1,1 -> 0,85 s, `encodeJpeg` 2,8 -> 2,3 s,
`encodePng` 10,3 -> 6,7 s. Custo: o acesso em linha fica em cada lugar do programa; o binário do `native-image` com todas as funções passou de +628 KB para
+661 KB. Programa vazio, `number[]`, `Float64Array` e hash: mesmo tamanho. `number[]` e `Int32Array` agora custam o mesmo. Fixtures
`language_typed_int_element_lane` e `typed-element.test.ts` (canário do que o emitter gera).

## 561) `%=` e outras atribuições compostas não compilavam · 2026-12-27 (CORRIGIDO; achado pelo `native-image`)

`a %= 7` e `a **= 2` paravam em `[lower] Unsupported expression` (local, módulo, captura, campo, elemento). Também `a[i]! += v` e `(a.x) ||= v`. E
`lista[i++] ||= v` (ou `f().x ??= v`) avaliava o receptor e a chave duas vezes, gravando no lugar errado sem erro. Agora todas as compostas compilam e o receptor
e a chave são avaliados uma vez (`llvm/emitter/logical-member.ts` para as três lógicas). Fixture `language_compound_assign_operators`.

## 566) `<textarea>` é um campo de várias linhas · 2026-12-27 (FEITO)

Antes era só uma caixa. Agora é o campo do motor com várias linhas, e `<TextInput multiline>` do pacote compatível com React Native o usa (fluxo em
`TS_NATIVE_UI_INPUT_FLOW.md` §2). Provas: `box-tree/textarea.test.ts`, `ts_native_ui_textarea_lines` (no Bun e compilada) e `fixtures/screens/textarea` contra o Chrome.
Cada tecla mede só o parágrafo que mudou, mas o texto do campo ainda é percorrido e dividido inteiro, e as linhas vistas são pintadas. No Bun, inserir e apagar
uma letra, com os dois quadros, custou 43 µs com 1 linha, 118 µs com 20 (mais linhas à vista para pintar) e 200 µs com 200. O campo de uma linha não mudou: 15 µs por tecla,
antes e depois.

Limites: sem puxador de `resize`, PageUp/PageDown nem Shift+clique. Divergências do Chrome: §568 e §569.

## 567) Setas para cima e para baixo não chegavam ao `<textarea>` no macOS nem no Android · 2026-12-27 (CORRIGIDO nos hosts; falta ver em aparelho)

O motor tem os códigos 11 (cima) e 12 (baixo), e o host do Windows já os mandava. O do macOS mandava as setas verticais como Home (5) e End (6), e o do Android não
mapeava `DPAD_UP`/`DPAD_DOWN` (teclado físico). Agora os três mandam 11 e 12; no campo de uma linha o motor os trata como começo e fim (`screen.ts`), como antes.
No Android o Enter do teclado já insere a linha; o ícone da tecla continua o de concluir.

## 568) `<textarea>` vazio com `field-sizing: content` fica 2,3 px mais largo que no Chrome · 2026-12-27 (ABERTO)

A linha vazia mostra um espaço, para ter altura, e a caixa tem a largura dele; no Chrome o conteúdo vazio tem 1 px, o do cursor. A diferença está anotada em
`scripts/ui-chrome.known.json` (`textarea/...`, `#bare-grows`). Com texto escrito o tamanho é igual.

## 569) O motor não tem fonte monoespaçada: `<textarea>` sem `font-family` difere do Chrome · 2026-12-27 (ABERTO)

O padrão do navegador, que a folha das tags segue, é `font-family: monospace`; o motor não tem essa face e usa a fonte comum, e a largura por `cols` e a quebra das
linhas saem diferentes. A tela `fixtures/screens/textarea` fixa `sans-serif`. Saída no app: dar `font-family` ao campo.

## 576) A CLI não lia o esquema de endereços do app · 2026-12-27 (CORRIGIDO)

`"scheme": "meuapp"` no `ts-native.json` chega ao build como `AppBuild.scheme`. Esquema do sistema ou da web, com maiúscula ou espaço é recusado pelo nome.

## 577) macOS: o endereço que abre o app fechado não é entregue · 2026-12-27 (ABERTO)

O sistema entrega o Apple event `GURL` ao terminar de abrir o aplicativo, antes de `applicationDidFinishLaunching`, onde o host chama `ntui_host_start`; a
biblioteca do programa só roda o topo dos módulos nessa chamada, então `native-app/links` assume o evento tarde demais (medido: `currentAppleEvent` é nulo ali).
Os que chegam com o app aberto são entregues. Saída: `application(_:open:)` no `Delegate` de `ts-native-ui-macos/host/main.swift` guardando o endereço para o
programa; exige Swift novo no host.

## 578) Android: com o app aberto, o endereço novo não chega · 2026-12-27 (RESOLVIDO em 2026-12-31)

O link que abre o app é lido de `activity.getIntent()`. Com o app aberto, o sistema entrega o `Intent` a `onNewIntent`, que `MainActivity`
(`ts-native-ui-android/host/app/src/main/java/dev/nativets/ui/MainActivity.kt`, linha 61) não sobrescreve: `getIntent()` continua o antigo e o app só vem à frente
(visto no emulador). O módulo já relê o `Intent` a cada volta à frente; faltava `MainActivity` guardar o novo em `onNewIntent`.

Havia um caso pior: aberto por outro app, sem o ícone, o sistema criava uma segunda `MainActivity` por cima. O programa é um por processo, e a primeira, ao perder a
superfície, tirava a da segunda: a tela congelava. Agora a Activity é `singleTask`, e a que está aberta recebe o `Intent`. Conferido num Redmi 14C (Android 16); o manifesto é
preso por `android-manifest.test.ts`. A entrega do endereço com o app aberto não foi conferida em aparelho.

## 579) `native-app/storage` grava na thread do programa · 2026-12-29 (ABERTO, muito menor)

Desde a 0.0.5, `openStore` e `createKv` acrescentam só o que mudou (`packages/native-kv`): a gravação continua na thread do programa, mas custa o tamanho do valor
mudado, não o do arquivo. O que continua:

- **Sem `fsync` a cada mudança.** Um processo morto não perde nada; uma queda de energia pode perder o que veio depois do último `flush` (chamado ao sair e ao
  perder o primeiro plano). Antes cada volta com mudança era sincronizada.
- **Um valor grande numa chave ainda é gravado inteiro**, e a compactação (quando o que não vale passa do que vale e de 64 KB) reescreve o arquivo na mesma chamada.
- **Um arquivo é de um processo só.** Uma segunda cópia do programa recebe um erro em `openStore`; antes as duas abriam e uma gravava por cima da outra.
- **Voltar de versão.** O `<nome>.json` antigo fica no lugar e a versão anterior só lê ele: o que foi gravado na 0.0.5 não aparece nela, e, ao avançar de novo,
  o `<nome>.kv` já existe e o que a versão anterior gravou no meio tempo não é trazido.
- **Chave de `openStore`** agora tem de 1 a 65.535 bytes: a vazia lança `RangeError` (e uma vazia guardada no formato antigo não é trazida).

## 580) `native-app` no Windows não foi executado · 2026-12-27 (ABERTO)

Pasta, armazenamento, primeiro plano e links só foram compilados. Além disso, abrir um endereço com o app aberto inicia outro processo (não há instância única), e
o registro em `HKCU\Software\Classes` só é feito quando o app roda uma vez.

## 581) Android: `native-app/storage` e `activity` só depois da janela · 2026-12-27 (LIMITE)

Como o resto de `android:`, o `Context` chega com a Activity: chamar no topo de um módulo lança. Use em componentes e eventos.


## 582) Windows: programa com `get`/`set` em literal de objeto não ligava · 2026-12-29 (CORRIGIDO)

`lld-link: undefined symbol: ntsc_object_accessor_pair`. No assembly a função de `features/objects/runtime/accessor-pair.ts` sai como `_ntsc_object_accessor_pair`
e a chamada por `foreign.lib("c")` de `accessors.ts` pede o nome sem o `_`. Repro (app de UI, `buildWindowsApp`):

```tsx
const o = { get size(): number { return 1; } };
export default function App() { return <a>{String(o.size)}</a>; }
```

A causa era o `delete`, que com um getter no programa procura o par: `accessors.ts` chamava pelo nome C uma função do ABI de Value. No macOS o `_` do
nome é o do sistema e a ligação dava certo. Agora ele chama `ntsc_object_accessor_slots`, a mesma busca com ABI C. O teste
`runtime/windows/runtime-link.test.ts` liga um programa com getter e `delete` para Windows a partir do Mac.

## 570) Elemento de `Float64Array`/`Float32Array` ainda chama `__ntsc_typed_element_address` · 2026-12-27 (ABERTO)

O caminho do §312 não aloca, mas pede o endereço a uma função do runtime que lê `length` e o endereço por propriedade: cerca de 20 ns por leitura em arm64 `-O2`,
o dobro de um elemento inteiro depois do §560. A guarda de `typed-element.ts` serve para os dois tipos de ponto flutuante; falta usá-la em `number-lane.ts`.

## 571) `lista[i++] ||= await f()` avalia `i++` duas vezes · 2026-12-27 (ABERTO)

Quando o valor de `??=`, `||=` ou `&&=` tem `await`, a atribuição é escrita como a leitura seguida da gravação, para o `await` não rodar quando a leitura decide que
não há o que gravar. Um receptor ou uma chave que faz algo (`i++`, `f().x`) é então avaliado duas vezes, como era antes do §561. Saída: guardar a chave num local.
Também fica de fora um acessor cujo receptor é calculado (`f().x ||= v`), que grava a propriedade sem chamar o `set`.

## 553) Expressão regular global e `replaceAll` ficavam lentos com o quadrado do texto · 2026-12-27 (CORRIGIDO)

- **RegExp.** `exec` decodificava o texto inteiro a cada ocorrência. `replace`, `match`, `matchAll` e `split` agora leem o texto uma vez e casam sobre essa leitura; o laço
  `while (m = re.exec(texto))` do programa reaproveita a leitura anterior enquanto o texto é o mesmo (só uma fica guardada, e sai quando a busca acaba). `replace` global
  com 1.000 palavras levava 337 ms; com 8.000 leva 50 ms. `split(regex)` com 1.000 levava 2,8 s; com 8.000 leva 65 ms.
- **`replaceAll` com texto.** Cada troca copiava todo o resultado já montado. Agora junta em metades: 16.000 partes levavam 285 ms, 128.000 levam 87 ms.

Régua: `library-growth.test.ts` (mede com N e com 4N e falha se o custo crescer mais que os dados). O que ainda cresce errado está na lista `KNOWN` do teste, com a causa.

## 554) App com socket não compilava uma tarefa que usa `randomBytes` · 2026-12-27 (CORRIGIDO)

`randomBytes(n, callback?)` enfileira o callback, e num programa montado como biblioteca com socket (§541) enfileirar acorda o laço do host. A análise das threads seguia esse
caminho e recusava a tarefa, com uma variável do motor de interface na mensagem, mesmo sem callback. Na cópia que a thread roda, acordar o laço agora é um erro com o motivo
(`TASK_FUNCTIONS` em `features/threads/index.ts`), que só acontece se a tarefa enfileirar. Num programa de terminal o callback de uma tarefa continua sem ser chamado e sem aviso
(ABERTO). Prova: `host-loop.test.ts`.

## 555) `native:os` lançava erro no Windows e no Android, e um app não abria · 2026-12-27 (FEITO, menos as interfaces de rede)

`platform()` respondia `unknown` e `release()`, `hostname()`, `arch()` e o resto lançavam erro ao rodar. Um app que manda a versão do sistema num pedido compilava, e no Windows
caía depois do login. Agora os dois sistemas respondem; no Windows a saída é a do Node do próprio PC (`scripts/windows/os-prove.ts`, O0 e O2).

- `release()` no Windows vem de `RtlGetVersion`: `GetVersionEx` mente para programa sem manifesto;
- `EOL`, `devNull`, `tmpdir()` e `homedir()` do Windows são os do Node de lá;
- falta: `networkInterfaces()` no Windows e no Android e `loadavg()` no Android (só no Android 10 em diante) lançam erro. No Android, `cpus()` é vazio onde o sistema fecha o `/proc/stat`;
- falta: recusar ao COMPILAR a operação que o sistema de destino não tem, em vez de lançar erro ao rodar. `process.ppid`, `cpuUsage()` e `resourceUsage()` estão no mesmo caso (§512).

## 590) Pointer Events: o que ainda difere do navegador · 2026-12-27 (LIMITE)

- `setPointerCapture`/`releasePointerCapture` ficam no evento (`event.setPointerCapture(id)`, pelo `currentTarget`), não no elemento: `UIElement` é dado sem métodos.
- Não há `gotpointercapture`, `lostpointercapture`, `pointerenter`/`leave`/`over`/`out`, `pressure`, `width`/`height`, modificadores nem `getCoalescedEvents`.
- `target` é o elemento mais próximo com `Place` (com algum handler), não o mais fundo sob o ponto, como no `click`.
- Os hosts mandam só o botão esquerdo e a caneta chega como toque.
- A folga antes de um dedo virar rolagem ou arrasto é 8 px (`SLOP`); o Chrome headless mediu perto de 15.
- O arrasto do mouse que solta noutro elemento não clica o ancestral comum (já era assim sem `onPointer*`); com `setPointerCapture` o clique é de quem capturou.
- `user-select: none` não muda nada: o motor não tem seleção de texto da página. Num campo, só `preventDefault` no `pointerdown` impede a seleção (no Chrome o
  `user-select: none` também não a impede).
- O pan de um segundo dedo manda `pointercancel` a todos, mas só o primeiro rola a página: o primeiro, se ficou parado, ainda clica ao soltar.
- No Android o movimento do mouse chega como toque (`mouse` = 0): sem botão apertado não há `pointermove`.
- macOS manda `CANCEL` quando o ponteiro sai da janela; se isso acontecer com o botão apertado, o mouse recebe `pointercancel`. Não verificado em janela.

## 591) `touch-action`: `pan-left`/`right`/`up`/`down` valem o eixo inteiro · 2026-12-27 (LIMITE)

A direção dentro do eixo não é distinguida (`pan-down` deixa arrastar também para cima). `pinch-zoom` é lido e não faz nada: não há zoom.

## 592) Clique perdido num painel que entrou com animação, se a tela mudou entre apertar e soltar · 2026-12-28 (CORRIGIDO)

- **Causa.** O elemento refeito numa atualização guardava o começo da animação, mas ficava no estilo do primeiro instante dela até o próximo quadro, mesmo com a animação já
  terminada. O desenho não mostrava, porque o quadro anda antes de pintar; o teste de toque usa a posição e errava o alvo. No app: num painel com `translateX(25px)` na
  entrada, apertar o botão de fechar com um acento ainda sendo composto na busca grava o acento, refaz o painel e o soltar caía ao lado.
- **Condição.** Só quando o soltar chega antes do próximo quadro: com 16 ms entre os dois o motor antigo já acertava. Reproduzido só sem janela.
- **Correção.** `startMotion` anota quem continua uma animação e `Tree.layout` leva cada um ao instante do último quadro (`catchUp`, `box-tree/tree.ts`). Quem começa agora
  não paga nada a mais. Teste: `click-while-remade.test.ts`.

## 593) Um erro dentro de um timer fechava o app, sem aviso nem relatório · 2026-12-28 (CORRIGIDO)

- **Causa.** O motor continha o que um handler e uma promise lançam, mas o timer roda antes, no tique do host, e ali nada o segurava: o programa saía com código 1. Como não é um
  sinal, o sistema não grava relatório de falha, e de fora parece que a pessoa fechou o app. Com `process.on("uncaughtException")` era pior: o ouvinte rodava, e o laço de
  E/S do programa ficava com a thread da tela para sempre.
- **Correção.** `registerHostTickFunction` aceita um terceiro nome, o da função que recebe o erro do timer; os outros timers seguem, e o que se repete também. A UI registra a dela.
  Um programa sem host continua saindo com código 1, como no Node. Teste: `host-loop.test.ts`, "a timer that fails".
- **`onError(ouvir)`** (`ts-native-ui`) entrega ao app o que handler, timer e promise lançaram e ninguém tratou, com onde foi; antes só ia para o console, que num app instalado
  ninguém lê. Fixture `ts_native_ui_on_error`.
- **Ainda encerra:** o que o desenho do quadro lança, mas o `onError` ouve antes (`"frame"`), e o que o começo do programa lança, sem aviso. `error.stack` continua `undefined`.
- **Windows:** ao desligar ou sair da conta, o sistema mata o programa sem o fim normal. A janela agora termina por si no `WM_ENDSESSION`, e o que o app pediu ao `atEnd` (`native-app/storage`) roda.
- **`takeWork()` e `onStall(ms, ouvir)`** (`ts-native-ui`): quadros, quadros lentos (mais de 34 ms), paradas (mais de 250 ms) e a maior, contados pelo próprio programa em volta do que o sistema chama.

## 556) Trocar uma lista grande por outra comparava cada linha nova com cada linha antiga · 2026-12-27 (CORRIGIDO)

Ao trocar conteúdo, o motor procura no que sai o componente igual ao que entra. A marca que separava os candidatos contava objeto e função como
zero, então linhas que recebem um registro e um `onPress` tinham todas a mesma marca: 5.150 comparações para 50 linhas e 321.200 para 400. No app
real, 1.500 clientes no Windows levavam 155 s. Agora a marca usa a identidade de cada valor e o que não serve sai do índice
(`box-tree/tree.ts`, `find`/`among`). Teste: `tree.test.ts`, "the same for a list in place of another" (conta comparações, não tempo).

## 562) `JSON.parse` e `JSON.stringify` de texto grande com aspas levavam segundos · 2026-12-27 (CORRIGIDO)

- **Causa.** Os dois montavam o resultado com `+`, e cada pedaço copia todo o texto já montado: um pedaço por escape ao ler e ao escrever um texto, e um por item ao escrever
  lista e objeto. O custo crescia com o quadrado do tamanho, quase todo em cópia e coleta. Um texto JSON guardado dentro de outro (é o que a loja de textos do `native-app` faz)
  tem um escape em cada aspa: com 280 KB, escrever levava 6,3 s e ler 7,5 s, na thread da tela.
- **Correção.** Ao ler, o texto com escapes é escrito uma vez num espaço do tamanho que ele tem no JSON, que nunca é menor. Ao escrever, tudo vai para um texto só, que dobra
  quando falta espaço; a propriedade que não tem o que escrever devolve o nome e a vírgula. O mesmo dado: 14 ms e 16 ms, pico de memória de 71 para 14 MB, 17 KB a mais de código.

Fixture `native_json_large_escaped_text`: o tempo, e 3.000 textos ao acaso com a mesma saída do Bun em arm64 (O0 e O2) e x86_64.
## 498) TLS 1.2, certificado de cliente nas duas versões e autoridades do sistema · 2026-12-26 (IMPLEMENTADO)

O `native:tls` só falava TLS 1.3. Agora cliente e servidor negociam 1.2 ou 1.3 por `minVersion`, `maxVersion` e `secureProtocol`, com os padrões do Node.

**O que o TLS 1.2 aceita:** `ECDHE-RSA-AES128-GCM-SHA256` e `ECDHE-ECDSA-AES128-GCM-SHA256`, sobre X25519 ou P-256, com `extended_master_secret`. O servidor marca o
rebaixamento no `random` e recusa `TLS_FALLBACK_SCSV`; o cliente confere a marca. O cliente atende também o HelloRetryRequest do 1.3.

**Certificado de cliente:** `key` e `cert` em PEM no `tls.connect` e no `https`, RSA ou EC P-256, nas duas versões. O servidor pede com `requestCert`.

Código: `runtime/core/tls12/` ao lado de `tls13/`; o que os dois usam está em `core/tls/`. Quem abre é sempre o ClientHello do `tls13/client-handshake.ts`, que passa a
conversa adiante se o servidor escolhe 1.2.

Custo: conferir uma cadeia EC de dois certificados e a assinatura do servidor levava 1,3 s de CPU por conexão, e agora leva 0,2 s (Mac M1, `-O2`). O produto modular
de `prime-curve.ts` e a verificação RSA de `rsa.ts` passaram para palavras cruas, com o mesmo código que já assinava RSA (`rsa-montgomery-raw.ts`). Ainda é muito acima
do OpenSSL e trava o laço enquanto dura: reaproveite conexões. O que sobra está nas somas e subtrações de `prime-curve.ts`, ainda em listas.

Prova: `fixtures/checks/native-tls/tls_12.ts` e `tls_12_attacks.ts` iguais ao Node; `tls_client_cert_request.ts` agora é igual também em TLS 1.2; `core/tls12/handshake.test.ts` conversa com o
OpenSSL local nos dois papéis.

O que fica:
- **Fora, de propósito:** troca de chave por RSA, CBC e SHA-1. Quem só fala isso não conecta.
- **Renegociação não existe.** Um servidor que pede o certificado de cliente só depois do primeiro pedido, como um IIS antigo, não é atendido. Se a SEFAZ faz isso não foi medido.
- Sem AES-256-GCM, ChaCha20, Ed25519 e chave `rsa_pss_pss`; P-384 e P-521 só na conferência de assinaturas. Um servidor que exija AES-256 recusa a conexão.
- `ciphers` é validado e não restringe a escolha. Sem retomada de sessão. O servidor não pede outro ClientHello (HelloRetryRequest).
- Cadeia de até 4 certificados no 1.3 e 10 no 1.2. `exportKeyingMaterial` no 1.2, até 512 bytes.
- Não há limite para um par que peça troca de chaves (`KeyUpdate`) sem parar.
- Depois que o 1.3 começa a cifrar, o cliente que acha uma falha fecha a conexão sem mandar alerta; antes disso, e no 1.2, manda.
- Dois erros têm código diferente do Node: assinatura ruim no ServerKeyExchange (`ERR_SSL_BAD_SIGNATURE`) e Finished estragado. Nos dois a conexão é recusada, como lá.
- Tempo constante só em parte, como já era (§269), e sem auditoria externa.

## 499) TLS: ataques contra o OpenSSL local, e o que eles acharam · 2026-12-26 (CORRIGIDO)

`fixtures/checks/native-tls/tls_attacks.ts` põe o cliente diante de servidores que não são quem dizem: nome errado, vencido, ainda não válido, autoridade falsa com os mesmos
nomes, cadeia incompleta, assinatura mexida, certificado de cliente usado por servidor, e resposta em TLS 1.1, 1.0 e SSL 3.0. O resultado é igual ao do Node, com o mesmo erro, e
o servidor recusado não lê um byte do que o programa escreveu.

`fixtures/checks/native-tls/tls_attack_curves.ts` faz o mesmo com uma cadeia assinada em P-384 e P-521, como as das autoridades reais. Ela funciona e custa uns 0,5 s a mais
por conexão que uma toda em P-256 (Mac M1, `-O2`).

`core/tls13/handshake-attacks.test.ts` e `core/tls12/handshake.test.ts` mexem no meio da conversa: um bit trocado em cada mensagem, mensagens tiradas, repetidas ou fora de ordem,
versão rebaixada. `core/tls/chain-verdict.test.ts` compara o veredito de cada cadeia com o do Node.

Corrigido por causa deles:
- o uso do certificado não era conferido: um certificado só de cliente servia a um servidor (`INVALID_PURPOSE` agora);
- cadeias com P-384, P-521, SHA-384 ou SHA-512, comuns nas autoridades reais, não eram verificadas;
- um certificado com número de série negativo não era lido, e autoridades reais têm um (RFC 5280, 4.1.2.2);
- um nome que nenhum host pode ter na lista do certificado fazia o certificado inteiro ser recusado;
- o cliente fechava sem alerta ao recusar o ServerHello.

O que é mais rígido que o OpenSSL: `nameConstraints` é recusado sem avaliar, e o emissor precisa de `basicConstraints` (um certificado versão 1 só serve como raiz confiável).
## 520) Custo de um pedido no `native:http` · 2026-12-26 (BAIXOU; ABERTO frente ao Bun)

Instruções por pedido, Mac arm64, `-O2`, `GET` com cinco cabeçalhos, resposta de dois bytes, oito conexões reaproveitadas: 455 mil antes, 206 mil agora
(`native:net` com resposta fixa: 84 e 58 mil). O `Bun.serve` gasta 38 mil, e responder direto do laço de eventos do ts-native, 34 mil.

- Dois campos de um caminho quente que caíam na mesma casa da tabela de nomes conhecidos se expulsavam sempre, e cada acesso procurava o nome por texto. Agora o lugar
  aprende na primeira busca.
- As funções do runtime feitas só de números e bytes entram na pista numérica (`emitter/README.md`).
- O cabeçalho simples e inteiro numa leitura é lido de uma vez. O que foge disso (em pedaços, dobrado, modo tolerante, resposta) segue pela máquina de estados do llhttp.
  Endereço e cabeçalhos iguais aos do pedido anterior da conexão reaproveitam o texto.
- Os bytes vão do socket ao analisador sem `Buffer`, enquanto só o servidor lê o socket. Um segundo ouvinte de 'data', 'readable', `pipe` ou `setEncoding` traz o caminho normal.
- `end(texto)` numa resposta em que nada foi escrito é uma escrita só. Com `Buffer` ainda são duas partes.
- `setTimeout` de um socket reaproveita o temporizador quando o tempo pedido é o mesmo.

`features/http/request-cost.test.ts` mede e tem o teto. Fixture `native_http_whole_messages`, igual ao Node.

O que fica: com a API do Node cada pedido cria `IncomingMessage`, `ServerResponse`, os dois estados de stream e quatro tarefas de `nextTick`, e é aí que está a diferença.
Diferença antiga para o Node: um cabeçalho com letra acima de U+007F, numa resposta de `end(texto)` em UTF-8, sai em latin1; o Node o codifica com o corpo, em UTF-8.

## 550) iOS: a tela parada usava um núcleo inteiro · 2026-12-27 (CORRIGIDO)

A coleta em pedaços recomeça quando o programa foi chamado entre um pedaço e outro, e cada pedaço diz quantas entradas são da própria coleta. O pedaço vinha de um
bloco de `NSTimer`, que entra no programa duas vezes: a coleta recomeçava para sempre. Agora cada pedaço vem por `dispatch_async_f` direto a uma função de `abi.c`,
uma entrada só. Medido parado: 100% de um núcleo antes, 0 em 10 s depois.

## 551) iOS: a edição ao vivo não chegava ao simulador · 2026-12-27 (CORRIGIDO)

O programa lê o endereço da sessão num arquivo do app, e `ts-native dev --platform=ios` o passava de outro jeito. `iosPlace` agora guarda o mesmo que `macPlace`.
Teste: `packages/ts-native-ui-app/src/hosts.test.ts`.

## 552) iOS: um componente do sistema mudava de forma ao rolar sob o relógio · 2026-12-27 (CORRIGIDO)

O UIKit diz a cada vista quanto dela está sob as barras, e um `UIDatePicker` que rolava para lá empurrava e espremia o calendário para fora delas. Quem cuida das
barras é a página. A camada dos componentes responde agora que não tem área coberta (`safeAreaInsets`) e não a soma às margens que os filhos herdam. Visto no
simulador com `examples/native-view`: depende do UIKit, e não há teste sem janela.

## 563) Imagem da internet nunca aparecia · 2026-12-27 (CORRIGIDO)

- **Sintoma.** `<Image source={{ uri: "https://…" }} />` ficava em branco: a política aceitava o endereço, e o host o abria como arquivo do app.
- **Correção.** `quad-pictures.ts` decide o que trazer e `far-pictures.ts` baixa; o leitor de ImageIO em TypeScript que era do iOS serve os dois sistemas e
  aceita o que foi baixado (`TS_NATIVE_UI_IMAGE_FLOW.md` §1). O leitor em Swift do macOS saiu. No Windows e no Android o leitor aceita os bytes, decodifica no tamanho
  pedido e respeita a orientação da foto (`quad-picture-file.windows.ts`, `quad-picture-file.android.ts`); a do app também, que antes era lida inteira.
- **Falta.** Guardar em disco: cada abertura do app baixa de novo ([IMAGE_CACHE_PROPOSAL.md](IMAGE_CACHE_PROPOSAL.md)). O resto está em §815.

## 557) Trabalho cortado em fatias rodava todo num quadro só, e a janela parava · 2026-12-27 (CORRIGIDO)

- **Sintoma.** Um app que corta um trabalho longo com `setTimeout(proxima, 0)` parava a janela do mesmo jeito. No Windows, ao chegar uma lista grande do banco: um
  quadro de 672 ms com as fatias de 6 ms todas dentro.
- **Causa.** O tique do host drenava até não haver timer pronto. Com duas correntes de fatias, quando uma acabava a outra já estava pronta, e o tique não terminava.
- **Correção.** O tique roda ao menos um timer e para quando passaram 8 ms; o que sobra fica na fila, na ordem, e acorda o host de novo
  (`features/timers/README.md`, "The host tick"). O laço de programa de terminal não mudou.
- **Limite.** Um callback longo sozinho ainda para a janela: só o programa pode cortá-lo.
- Teste: `packages/ts-native-compiler/src/features/process/host-loop.test.ts`.

## 558) Dados chegando em rajada deixavam o heap da UI muitas vezes maior do que o que vive · 2026-12-27 (CORRIGIDO)

- **Sintoma.** Um app com uns 27 MB vivos ficava com 5.900 blocos de 32 KiB (189 MB) depois de ler a lista do banco; 3.600 deles tinham menos de 2 KB em uso.
- **Causa.** A coleta entre quadros andava um passo fixo (16.384 objetos) por quadro. Enquanto ela não termina, o que é criado abre blocos novos, e uma
  rajada criava lixo mais depressa do que o passo recolhia. O pouco que fica de cada quadro prendia um bloco inteiro.
- **Correção.** Cada 8 bytes criados durante uma coleta devem a ela um objeto a mais do que o passo, e um quadro paga até 524.288. A coleta seguinte espera
  16 MB, ou tanto quanto o que vive, se for mais.
- **Medido no Mac**, 12.000 textos JSON de 50 linhas lidos em 300 quadros, pico do processo: 375 -> 165 MB com 8 MB vivos no fim, 702 -> 378 com 94, 1.327
  -> 1.088 com 378, em 2 a 24% menos tempo e com parada menor. Recolher tudo de uma vez a cada 16 MB chegava a 30 MB com pouco vivo, mas com 94 MB vivos
  levava 2,8 vezes o tempo: recusado.
- **Limite.** A marcação ainda é inteira dentro de um quadro (uns 20 ms com 94 MB vivos no Mac, e com 28 MB num PC barato).
- Teste: `packages/ts-native-ui-gpu/src/quad-gc.native.test.ts`.

## 559) Windows: a interface rodava na placa mais forte, e não na que tem a tela · 2026-12-27 (CORRIGIDO)

- **Sintoma.** Num notebook com Intel UHD 620 e NVIDIA MX130, o app de pedidos tinha 248 MB privados na NVIDIA, a escolhida, e 162 na Intel, com os mesmos tempos.
- **Causa.** O backend Direct3D 12 ordenava as placas pela memória própria. O driver da NVIDIA ocupa uns 85 MB do processo e leva uns 390 ms para criar o
  aparelho (a Intel, 26), e o quadro ainda é copiado para a placa que tem a tela.
- **Correção.** As placas são tentadas na ordem do DXGI, que começa pela que tem a área de trabalho; a de software fica por último.
  `NTWG_D3D12_ADAPTER` continua forçando uma. Teste no PC: `scripts/windows/d3d12-prove.ts` ("default").

## 564) `Object.keys/values/entries` procurava cada chave de novo no objeto · 2026-12-27 (CORRIGIDO)

- **Sintoma.** Ler um campo de um objeto de 45 campos por `Object.entries` custava 13 µs, e o custo de listar crescia ao quadrado do número de campos. Num
  aplicativo com o catálogo inteiro lido assim, era a maior parte de uma parada de 100 ms ao abrir.
- **Causa.** As chaves saíam numa passada, mas a presença e o valor de cada uma eram buscados pelo nome (`ntsc_get_property`), do começo do descritor.
- **Correção.** `__ntsc_list_run` (`features/globals/runtime/index.ts`) anda uma vez pelos slots, por posição, e troca a lista de chaves pela resposta no
  próprio lugar. Instância de classe, acessor, membro privado e índice de lista fora de ordem continuam pelo nome, assim como tudo em 32 bits.
- **Limite.** Escrever e ler uma chave num objeto muito largo ainda procura uma a uma (`object.fromEntries`, `object.spread-wide` em `library-growth.test.ts`).
- Teste: `fixtures/checks/language/object_lists_by_position.ts` e os casos `object.*` de `library-growth.test.ts`.

## 565) Procurar uma expressão num texto alocava em cada posição, e `search` ignorava a flag `y` · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Tirar o acento de 2.000 textos de 85 letras (`texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "")`) levava 108 ms. Num aplicativo com 2.000 produtos,
  cada letra digitada na busca parava a tela por 360 ms.
- **Causa.** `__ntsc_match_at` criava um casador, a lista de capturas e duas funções para cada posição do texto, também onde nenhum casamento podia começar. O `split`
  ainda repetia isso com uma busca inteira por posição.
- **Correção.** Ao criar a expressão, `__ntsc_re_first` guarda os caracteres com que um casamento pode começar; a procura anda até o primeiro deles sem alocar nada, e o casador é
  um só por busca. Quando o começo não se sabe (âncora, `a*`, olhar em volta, alternativa vazia), cada posição é tentada como antes. O `split` procura o próximo
  casamento, em vez de tentar posição por posição. Um `replace` que não acha nada devolve o próprio texto.
- **Medido** (macOS arm64, `-O2`, os 2.000 textos): acentos 108 → 28 a 57 ms; `split(/\s+/)` 119 → 50 a 57 ms; `/catupiry|bacon/i.test` 47 → 18 ms; `/[^0-9]/g`, que casa em quase
  toda letra, ficou igual (128 → 130 ms).
- **Defeito achado pela prova.** `texto.search(/a/y)` procurava no texto todo; com `y` só vale o começo, como no Node.
- Teste: `fixtures/checks/language/language_regexp_first_character.ts`, 36 expressões contra textos ao acaso, igual ao Node.

## 572) Montar um texto num laço copiava, a cada parte, tudo o que já estava pronto · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `texto += parte` em laço custava o quadrado do tamanho do texto: 20.000 linhas levavam 84 ms, e o dobro de linhas, quatro vezes isso. O mesmo dentro da biblioteca:
  `URL`, `querystring`, `util.format`, `list.toString()`, streams com codificação.
- **Causa.** Um texto não muda depois de feito, então cada `+` fazia outro e copiava os dois lados.
- **Correção.** `optimizer/text-append-pass.ts` acha o texto local que só a sua variável segura; nele, `ntsc_string_append` escreve a parte no fim, num bloco que dobra quando enche. Antes
  de o texto ir para outro lugar (argumento, `return`, lista, outra variável), `ntsc_string_settle` o fecha e devolve o que sobrou. Ver IR_SPEC (`Assignment.text`) e ABI_SYMBOLS.
- **Medido** (macOS arm64, `-O2`): 20.000 linhas, 84 → 3,9 ms; 200.000 textos de quatro partes, 33 → 20 ms; tamanho do binário igual. Nove casos saíram da lista de
  `library-growth.test.ts`.
- **O que continua como era.** O texto capturado por uma função, o campo de um objeto, a variável do topo do módulo, funções `async` e geradoras, e o texto com metade solta de um caractere
  de duas unidades: nesses, cada `+` copia. Quem monta texto grande ali usa uma lista e `join`.
- Teste: `fixtures/checks/language/language_text_append.ts` (igual ao Bun em O0, O2 e x86_64) e `optimizer/text-append-pass.test.ts`.

## 573) Andar por um texto e procurar nele deixavam quilobytes de lixo · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Abrir uma lista de 2.000 produtos no Windows criava uns 46 MB de lixo: cada nome passava por `normalize`, `replace(/[\u0300-\u036f]/g, "")` e `for...of`, 23 KB por nome.
- **Causa.** `for...of` fazia um texto novo por letra (uns 150 bytes). A expressão regular copiava o texto para duas listas de números antes de saber se havia o que achar, e um literal
  dentro de função relia o padrão a cada vez.
- **Correção.** A letra ASCII vem da tabela pronta que `charAt` já usava (`lowerStringCodePointLoop` e `__ntsc_string_code_points`). Na expressão regular (`features/regexp/runtime/index.ts`):
  `__ntsc_misses` lê o texto no lugar e responde quando nada nele começa um casamento; `replace` global de um caractere só, com texto sem `$`, troca direto (`__ntsc_re_swap`); e os
  últimos 32 padrões lidos ficam guardados (`__ntsc_re_program`), cada RegExp com o seu `lastIndex`.
- **Medido** (macOS arm64, `-O2`, texto de 50 letras): `for...of` 8.800 → 0 bytes; `test` e `replace` que não acham nada 3.700 → 0; `replace` de acentos em NFD 13.000 → 1.650; literal em
  função 6.100 → 290. O nome do produto inteiro, 23 → uns 2,4 KB.
- **O que continua como era.** Letra fora do ASCII é um texto novo por volta. Padrão de mais de um caractere que acha algo ainda copia o texto para as listas. Sem a flag `u`, um caractere
  de duas unidades (`🍔`) vale por um, e no Node por dois.
- **Custo.** Um programa que usa RegExp cresce uns 35 KB (o de busca, 781 → 816 KB em `-O2`); o programa mínimo, 16 bytes.
- Teste: `fixtures/checks/language/regexp_one_character.ts` (igual ao Node em O0, O2 e x86_64) e `fixtures/checks/native-gc/text_without_garbage.ts`.

## 574) A textura de uma foto ficava na memória depois de ela sair da tela · 2026-12-28 (CORRIGIDO)

- **Sintoma.** As fotos da tela de entrada de um app continuavam na placa com o app já na página de pedidos; numa lista de fotos da internet, cada linha que passava somava a sua.
- **Causa.** Só uma textura nova da mesma foto tirava a antiga.
- **Correção.** `PictureReader.leave`, chamado quando nada se mexe: [TS_NATIVE_UI_IMAGE_FLOW.md](TS_NATIVE_UI_IMAGE_FLOW.md), "Fora da tela".
- **Medido** (PC Windows com placa Intel, loja de 200 produtos). Na mesma execução, da primeira para a segunda volta à página inicial, depois dos 30 s: a memória do processo desce 13 a 14 MB
  em três execuções, e sem a mudança sobe 1. A memória de vídeo desce de 41 para 27 MB. Num app mínimo, só a de vídeo desceu quando a textura saiu; a do processo não mexeu.
- **Provado** em Metal, em Vulkan (Redmi) e no Windows (Direct3D 12): a foto sai, a textura volta para a placa, e ela é desenhada de novo quando reaparece, com a vizinha no lugar.
- **Limites.** A devolução espera um quadro depois dos 30 s: num app em que nada muda na tela, a textura fica. Não há cópia em disco: uma foto da rede que saiu é decodificada dos últimos 8 MB baixados, e baixada de novo se já não está neles (§815). As texturas de um SVG girado ou escalado continuam guardadas, até 16 por desenho.
- Testes: `packages/ts-native-ui-gpu/src/quad-pictures.test.ts` e `quad-away.native.test.ts`.

## 575) macOS e iOS: sem imagem da janela para desenhar, o programa terminava · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `Error: WebGPU: the surface has no drawable available` e saída com código 1. A camada empresta três imagens; quando nenhuma volta em um segundo (tela dormindo, outro espaço, GPU
  atrasada), `nextDrawable()` responde que não há.
- **Causa.** `MetalSurface.getCurrentTexture()` lança, como manda a API, e `presentQuads` não tratava. No Android, o quadro perdido já era deixado de lado.
- **Correção.** `MetalSurface.nextTexture()` responde `null`, `presentQuads` deixa o quadro, e `QuadWindow.frame` o pede de novo em 500 ms, com o que mudou nesse meio tempo. Vale também para o
  Android, onde o quadro perdido só voltava com a próxima mudança.
- **O que continua.** Cada tentativa pode segurar o programa por até um segundo, que é a espera do sistema.
- Teste: `packages/ts-native-ui-gpu/src/quad-no-drawable.native.test.ts` (sem janela).

## 594) Windows: fechar a janela não garantia o que o app deixou para o fim (2026-12-28)

- O host encerrava com `ExitProcess`. A lista de `atexit` é da UCRT, e o contrato dela só a roda em `exit`: `atEnd` de `native-app/storage` (a gravação que
  estava esperando, a marca de fim normal) dependia de um detalhe do sistema. Agora o fim é o `exit` da mesma biblioteca que guarda a lista, no fechar da janela,
  no desligar do Windows (`WM_ENDSESSION`) e no erro sem dono.
- Provado num Windows de verdade: fechar a janela deixa a marca limpa (duas vezes); morto pelo sistema ou com erro no quadro, a abertura seguinte conta exatamente uma queda.
  O desligar do Windows não foi provado.

## 630) Windows: a fila de impressão não se ligava, porque ela mora em `winspool.drv` · 2026-12-28 (CORRIGIDO)

- `foreign.lib("winspool")` compilava e o programa pedia `winspool.dll`, que não existe; `"winspool.drv"` era recusado como nome. Agora `.drv` é aceito e
  segue até a biblioteca de importação. Outras extensões (`.cpl`, `.ocx`) continuam recusadas: ninguém pediu.

## 631) A tarefa recusava função do sistema que vem de uma constante com a biblioteca · 2026-12-28 (CORRIGIDO)

- `const c = foreign.lib("c"); const pid = c.fn<…>("getpid")` usado numa tarefa dava `` `pid` is a variable of the program's thread ``; só
  `foreign.lib("c").fn<…>(…)` direto passava. A biblioteca é só um nome, igual em toda thread. O que a função **respondeu** na abertura continua recusado.


## 632) `native:fs` não existia no Android nem no Windows · 2026-12-28 (CORRIGIDO)

- Compilava, e toda operação lançava. **Android:** `fs-os.android.ts` é o arquivo do Linux; só o nome da função do `errno` muda (`errno.<sistema>.ts`).
  **Windows:** `fs-os.windows.ts` sobre o kernel32, com os números de erro, os modos e os `O_*` que o Node mostra lá.
- **Como o POSIX, e não como o Win32 de fábrica:** arquivo aberto não impede de renomear, trocar por cima nem apagar (`FileRenameInfoEx` com semântica POSIX; onde o
  disco não a tem, `MoveFileExW`); ler e escrever numa posição não move a do arquivo; caminho absoluto acima de 240 bytes vai na forma `\\?\`.
- **Diferenças que ficam no Windows:** `chmod` só muda se o arquivo pode ser escrito; `uid`/`gid` são 0; `readFile` com callback lê na própria thread; caminho relativo
  longo não ganha a forma `\\?\`; duas threads com o MESMO descritor não podem usar posição ao mesmo tempo. `native:path` continua POSIX.
- Provado em execução num Windows 11 x86_64 e num Redmi arm64: `fixtures/checks/native-fs/fs_devices.ts`, com a saída igual à do Bun e à do macOS.

## 633) Função da FFI com o nome de uma local do código gerado · 2026-12-28 (CORRIGIDO)

- `const end = kernel.fn<…>("ExitProcess")` no topo de um módulo fazia todo `JSON.parse<T>` do programa lançar `parse trailing content`: a passada da FFI trocava
  o nome `end` em toda a IR, sem olhar escopo, e o leitor tipado que o compilador escreve tem uma local `end`. Locais do programa não sofriam: já saem renomeadas.
- Agora cada bloco tira da troca os nomes que ele declara (`features/ffi/transform.ts`, `transformBlock`). Teste em `features/ffi/collision.test.ts`.

## 634) Android: o erro que derruba o app na abertura não aparecia, e `process.env` não via o que o lançador deixa · 2026-12-28 (CORRIGIDO)

- O Android joga fora o que um app escreve em stderr: um erro sem dono na abertura encerrava o app com código 1 sem uma linha. O que vai para stderr agora vai também para o
  registro do sistema (`adb logcat -s ts-native`); num programa de terminal nada muda.
- `process.env` lia uma cópia do ambiente. Agora lê o do processo, que é por onde o lançador das atualizações diz à versão de onde ela veio.

## 635) Android: `process.exit` num app terminava com `Fatal signal 6` · 2026-12-28 (CORRIGIDO)

- O `exit` do sistema desmonta as bibliotecas dele enquanto as threads que desenham ainda as usam (`hwuiTask`); uma abortava, e a saída contava como queda do app. Com
  `_exit` direto isso some, mas o que o programa deixou para o fim (`atEnd`, gravação pendente do `openStore`) não rodaria.
- Agora o aborto que vier durante a saída só termina o processo, sem contar como queda. Provado num Redmi pela troca de versão do `updates.reload()`: a linha `Fatal signal 6` sumiu.
- Não provado: que uma gravação pendente do `openStore` no instante do `reload()` chega ao disco. O `exit` roda o que foi deixado para o fim antes de desmontar as bibliotecas, mas
  um aborto que venha antes disso corta o resto. O que não pode se perder se grava antes de chamar o `reload()`.

## 636) Lista que rola: cada linha que entrava refazia as que já estavam lá · 2026-12-29 (CORRIGIDO)

- O quadro em que entrava uma linha escrevia a lista inteira: lia os props de todos os componentes à vista para montar índices de semelhança, conferia as regras de posição de
  cada linha e copiava os nós e os lugares de todas. Numa lista de produtos num Redmi, 7,6% dos quadros atrasavam, e o lixo adiantava a coleta de memória (44 ms).
- Agora só as linhas que entram e saem são tocadas (`Tree.passRows`), e os índices de semelhança só são montados quando se procura algo que não é o mesmo objeto (`Tree.markPool`).
  Medido compilado e sem janela (`tools/list-cost.tsx`, Mac M1): 2,5 ms para 0,25 ms e 462 KB para 56 KB por quadro.
- No Redmi, com fotos e o mesmo gesto (§637 e §638 juntos): quadros atrasados de 7,6% para 0,7% e 1,0% (duas medidas), o p95 da pior volta de 40,6 para 16 ms, e o
  pior quadro de 44 para 24 ms. O que resta é a primeira passada e uma coleta do heap inteiro, de uns 40 ms, a cada 9 s de rolagem sem parar.
- Continua pelo caminho inteiro o que está em `TS_NATIVE_UI_SCROLL_FLOW.md` §5 (regras que leem os irmãos, linhas de zero ou dois elementos com regras de posição).
- Uma linha que saiu não passa mais para a que entrou o que a pessoa fez nela (rolagem para o lado, estado de toque): são linhas diferentes.


## 640) As APIs de JavaScript que faltavam em String, Number e Object · 2026-12-28 (ENTROU)

- **Entraram, iguais ao Node nas fixtures.** `codePointAt`, `concat`, `isWellFormed`, `String.raw` antes de template, `Object.is`, `hasOwnProperty` (e `Object.prototype.hasOwnProperty.call`),
  `Object.groupBy`, `Object.freeze`, `toLocaleString` de número, `structuredClone`, `Object.create(null)`, `getPrototypeOf`, `setPrototypeOf` e `defineProperty` nas formas de §643.
- **Custo de tamanho.** Cada uma só entra no programa que a chama: os programas de `check:budget` têm a mesma soma de seções de antes. Uma função que ninguém chama sai do binário, mas os textos e as
  variáveis do arquivo dela ficam; por isso cada API tem arquivo próprio (`features/globals/library.ts`, `features/string/resolve-pass.ts`). `Object.hasOwn(lista, "length")` respondia `false`; corrigir custa
  124 bytes a quem usa `Object.hasOwn`.
- **Custo de tempo.** Mais rápidas que no Node: `structuredClone`, `defineProperty` e, fora do ASCII, `isWellFormed`; com moeda, `toLocaleString`. As outras perdem pelo que já existia: `concat` é `+`, `codePointAt` é
  `charCodeAt`, `Object.is` de textos é `===`, `groupBy` e `create(null)` criam propriedades.
- **Diferenças do `groupBy` e do `String.raw`.** `Object.groupBy` não aceita `symbol` como chave. Sobre um `Set` do `native:set`, o tipo de cada item vem com `undefined`, que é do tipo do iterador.
- Testes: `language_string_code_points`, `language_object_is_group_by` e as dos números seguintes; as recusas, em `strict/lib-members.test.ts`.

## 641) `Object.freeze` congela de verdade, e só paga quem chama · 2026-12-28 (ENTROU)

- **Como.** A marca é o bit 0 do tamanho que o coletor guarda antes do objeto. No programa que chama `Object.freeze`, cada escrita (`=`, `+=`, `++`, `delete`, padrão, `for (o.x of …)`, `Object.assign`,
  métodos que mudam a lista) pergunta antes de escrever, e lança `TypeError` depois de calcular o valor, na ordem do JavaScript. Campo `#privado` continua mudando, como no JavaScript.
- **Recusado, com mensagem.** Função ou classe; lista de bytes (no JavaScript já é `TypeError`); `Map`, `Set`, `Date` e `RegExp`, em que congelar não impede `set` nem `setTime`: use `ReadonlyMap`, `ReadonlySet`.
- **Diferenças.** O texto do erro não é o do V8. Escrever por um tipo de interface num `set` de um objeto literal congelado lança, e no JavaScript chamaria o `set`. `Object.isFrozen`, `seal` e
  `preventExtensions` continuam de fora.
- **Limite.** A pergunta está nas escritas do programa. O que um módulo nativo escreve num objeto que recebeu não pergunta.
- Teste: `language_object_freeze`.

## 642) `structuredClone` e `toLocaleString`: o que não entra · 2026-12-28

- `structuredClone` copia objetos, listas, `Map`, `Set`, `Date` e primitivos, com ciclos e referências repetidas. É recusado ao compilar para função, `symbol`, instância de classe, erro, `RegExp`, lista de
  bytes (`.slice()`), objeto com `get`, tipo genérico e o segundo argumento. Escondido atrás de `unknown`, lança `TypeError`; no JavaScript, é `DataCloneError`, e uma instância viraria objeto comum.
- A ordem das chaves da cópia é a de todo objeto do ts-native, original ou cópia: um campo opcional escrito depois aparece no lugar em que o tipo o declara, e uma chave inteira não passa para a frente.
- `toLocaleString` pede o idioma escrito: sem ele o texto dependeria da máquina. (Desde §740 os idiomas, as moedas e as opções são os de `Intl.NumberFormat`.) No começo: `pt-BR`, `pt-PT`, `pt`, `en-US`, `en-GB`, `en`. Moedas: BRL, USD, EUR, GBP, JPY, ARS, CLP, MXN, CAD, AUD, CNY, CHF, PYG,
  UYU, PEN, BOB, INR, KRW, NZD. COP ficou de fora porque Node e Bun discordam das casas. Opções: `style`, `currency`, `minimumFractionDigits`, `maximumFractionDigits`, `useGrouping`.
- Testes: `language_structured_clone`, `language_number_locale`.

## 643) Protótipo é para comparar: as formas aceitas de `create`, `getPrototypeOf`, `setPrototypeOf` e `defineProperty` · 2026-12-28

- **Por quê.** Um objeto do ts-native tem a forma e a classe com que nasceu, e é isso que o tipo diz. O que as troca faria o tipo mentir.
- **`Object.create`**: só `null`, um dicionário vazio. Vale nele a regra de todo objeto: chave que só se sabe em execução não se escreve com `[]` (use `Map`). `Object.create(outro)` é recusado: `class … extends` ou `{ ...outro }`.
- **`Object.getPrototypeOf`**: comparado com `Object.prototype`, `null`, `C.prototype` ou o protótipo de outro valor; o laço de `isPlainObject` das bibliotecas funciona. O tipo é `object | null`, sem propriedades para ler.
  `Object.getPrototypeOf(C.prototype)` é recusado: escreva a classe mãe.
- **`Object.setPrototypeOf`**: `null` e `Object.prototype` num objeto comum, e a classe que o objeto já tem (`Object.setPrototypeOf(this, new.target.prototype)`). O resto é recusado.
- **`Object.defineProperty`**: `{ value }` numa propriedade declarada e que se escreve, com os três atributos `true` quando ela pode ainda não existir. `get`, `set`, `writable: false`, `enumerable: false`, chave que só se sabe
  em execução e propriedade que o tipo não tem são recusados, cada um com a alternativa.
- **Diferença.** `typeof Object.getPrototypeOf(umaFunção)` é `"object"`, e no JavaScript é `"function"`.
- Teste: `language_object_prototype`.

## 644) `BigInt` continua fora, agora com mensagem própria · 2026-12-28 (ABERTO)

- O literal `5n`, `BigInt` e as contas e comparações com um `bigint` que veio do código nativo são recusados ao compilar, com a alternativa: `number` até 2^53, texto ou partes para mais, centavos para dinheiro.
- **Por que não entrou.** Um inteiro de 64 bits estouraria calado. O de tamanho livre existe como desenho, e pede mais que as contas: igualdade por valor onde o tipo não é conhecido (`===` em genérico, `includes`, chave de
  `Map` e `Set`, `switch`), `0n` falso em toda condição, `typeof`, texto, e a troca com os `i64` de C e Java, que hoje são caixas opacas. Pela metade, daria respostas erradas sem aviso.
- **Desenho final:** [`bigint-desenho.md`](../agents/bigint-desenho.md), com as fixtures que ele terá de passar.
- **Caminho.** Os dígitos num valor do heap comparado pelo conteúdo, como o texto já é, com um bit que o distingue; operadores escolhidos pelo tipo; conversão nas chamadas nativas.

## 610) Função perdia, calada, o que se escrevia nela · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `Object.assign(fn, { get })`, `fn.get = ...` e uma interface com assinatura de chamada e campos compilavam; chamar a função funcionava, e ler a propriedade dava
  `undefined` (`fn.get(...)` lançava "is not a function"). É a forma de um cliente (`client(url)` e `client.get(url)`) e de um estado que se chama.
- **Causa.** Uma função nasce sem descritor de forma, e a escrita por nome desistia aí. O runtime que acrescenta chave (`features/objects/runtime/expando.ts`) só aceitava objeto e `Error`.
- **Correção.** A função ganha o descritor próprio na primeira escrita. O cabeçalho de toda função diz 0 lugares (`FUNCTION_SLOTS`): os valores ficam todos fora dela, porque as suas palavras são o
  código e o que ela fecha. O coletor lê essas palavras pelo tamanho da alocação, marca os valores e devolve o descritor quando a função morre. Escrever propriedade numa função tece o runtime.
- **Custo de quem não usa.** Uma função tem o mesmo tamanho de antes, e o coletor, ao marcar uma, lê a sua forma e vê que não há (uma leitura e uma comparação). Medido contra o compilador anterior nos
  programas de `benchmarks`: de 256 a 292 bytes de código (o arquivo cresce 0 ou 16 bytes), de −0,21% a +0,09% de instruções; com 500 mil funções vivas, +0,42%.
- **O que continua como era.** `name` e `length` (§204). Uma função com propriedades não vai para outra thread: `A function cannot go to another thread`.
- Teste: `fixtures/checks/language/function_properties.ts` (igual ao Bun em O0 e O2, com 30.000 funções e coletas no meio).

## 611) `JSON.parse<T>` dentro de uma função genérica não conferia nada · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `function load<T>(text: string): T { return JSON.parse<T>(text); }` compilava, e um texto de outra forma entrava como `T`. Ler o que falta dava `undefined` ou `NaN`, e
  `.length` ou `.map` de uma lista que falta terminava o processo (SIGSEGV), fora do alcance do `try`: em 42 casos de forma errada, 15 caíam assim. `JSON.parse<Item>` sempre lançou.
- **Causa.** O `T` de uma função genérica não existe em execução, e sem a forma o parse tipado virava, calado, o parse sem tipo.
- **Correção.** `T` aberto em `JSON.parse<T>` é erro de compilação. Quem lê JSON para o chamador recebe um `JsonReader<T>` (`native:json`) como último parâmetro, opcional, e o usa com
  `jsonReader(read)(texto)`. Onde a chamada não o passa, o compilador põe o leitor do `T` daquela chamada (`features/json/reader.ts`, `resolve-pass.ts`); se o `T` da chamada também é
  aberto, o erro manda passar o leitor adiante. `T` omitido (`unknown`) lê sem conferir, e `void` não lê.
- **Campo que o tipo não cita.** `JsonReader<T>` passa por ele, desde que seja JSON, e ele não fica no valor: o texto vem de fora, e um campo novo num servidor não pode derrubar o programa que
  não o usa. `JSON.parse<T>`, escrito com o seu `T`, continua a recusá-lo (§10.3).
- **O que continua.** Uma função guardada sob um tipo que não fala do leitor (`const f: (text: string) => Item = load`) é chamada sem ele, e `jsonReader` lança `TypeError`. Desde
  2026-12-31 o compilador põe o leitor também em `new Box<Item>(texto)`, no `super(...)` e na classe que herda o construtor; antes, ali se passava à mão. Um literal (`"a" | "b"`) é lido como texto qualquer, e união de objetos não tem parse tipado. No ciclo de UI pelo Bun ninguém confere a forma.
- **Corrigido em 2026-12-31:** um programa cujos leitores eram todos de `unknown` ou `void` não compilava ("não achou o valor de `__ntsc_json_reader_any`").
- Teste: `fixtures/checks/native-json/json_reader.ts` (O0 e O2), `json_reader_any.ts` e `json_reader_negative.ts`.

## 612) `obj["nome"]` de um `get` de classe lia o campo, e não chamava o `get` · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `headers["content-type"]`, com `get "content-type"()` na classe, dava `undefined`; escrever por ali não chamava o `set`. `obj.nome` sempre chamou, então só o nome que precisa de
  aspas, ou quem escreve com colchetes, caía nisso, e calado.
- **Causa.** A chamada do acessor era feita só para o acesso com ponto (`parser/lower.ts`, `propertyAccessor`). Com colchetes, o nome virava uma leitura de campo, que a classe não tem.
- **Correção.** As mesmas funções atendem as duas formas, para ler, escrever, `+=`, `++` e `??=`, quando a chave é um texto só (literal ou constante). Se a chave pode ser mais de uma e uma delas é
  um acessor, é erro de compilação.
- Teste: `fixtures/checks/classes/accessor_by_key.ts` (O0 e O2) e `accessor_by_key_negative.ts`.

## 613) `AbortController` trazia o `process` inteiro para o programa · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Um programa que só cancela um pedido (`AbortController`, `AbortSignal.timeout`) levava o objeto `process`, os seus fluxos e o laço de eventos, sem os usar.
- **Causa.** O runtime de `EventTarget` importava `native:process` por duas funções: o aviso de um ouvinte inválido e o erro lançado por um ouvinte, que sai no tique seguinte.
- **Correção.** As duas viraram ganchos fracos, como o aviso dos timers: `features/process/index.ts` os preenche quando o programa tem `process` (`PASSED_ON`). Sem ele, o erro de um ouvinte
  sai num timer de 0 ms, e encerra o programa como qualquer exceção sem dono; o aviso do ouvinte `null`, que o modo Strong já recusa no tipo, não é escrito.
- Teste: `fixtures/checks/native-events/listener_error_without_process.ts`.

## 637) Foto que chegava parava a tela: copiada byte a byte e lida pixel a pixel · 2026-12-29 (CORRIGIDO)

- Os bytes de um arquivo baixado iam para a memória do sistema um por um, na linha da tela, porque o programa não tinha como saber onde um typed array guarda os seus.
  `mem.bytes(view)` (`native:mem`) dá esse endereço, e o bloco vai inteiro com `mem.copy`. Vale enquanto o objeto está vivo: quem chama o segura.
- O alfa de cada pixel era lido no envio da textura, também na linha da tela. Quem lê agora é a thread que decodifica (`box-tree/solid.ts`).
- As outras cópias byte a byte passaram pelo mesmo caminho: as chamadas ao Java e aos objetos da Apple com bytes, `mapAsync` dos três backends de GPU, arquivos do
  `native-app`, do `native-win32` e do seletor de arquivos, e o cofre do Windows.
- Chamar de um módulo `"use raw"` uma função de um módulo comum, ou o contrário, compilava e entregava a palavra crua a quem espera um `Value` (no Windows a decodificação
  caía com `0xC0000005`). Agora é erro de compilação (`optimizer/raw-module-names-pass.ts`), como já era ler uma variável.
- No ciclo do Bun (`test:ui`) `mem.bytes` não existe: a memória crua de lá é um bloco à parte. Nenhum caminho da cena o chama.
## 638) Vulkan: cada foto e cada letra nova esperava a GPU · 2026-12-29 (CORRIGIDO)

- `writeTexture` e o zero de uma textura nova mandavam, cada um, um trabalho à GPU e esperavam a sua volta, com um buffer criado e solto a cada vez. Numa Mali-G52 é mais de
  1 ms por envio, e o primeiro ainda esperava o quadro anterior: a primeira passada de uma lista com foto parava.
- Agora seguem num lote só, antes do próximo `submit` e no mesmo envio (`VulkanQueue.uploads`), como no Direct3D 12. 65 envios foram de cerca de 70 ms para 2 a 3 ms.
- Um `writeTexture` maior que 4 MB derrubava o programa (`scratch arena exhausted`): os texels passavam pela memória de rascunho. Não passam mais.
- O driver da Mali às vezes derruba o processo na saída, depois da última linha (`FORTIFY: pthread_mutex_lock called on a destroyed mutex`), com e sem esta mudança. Só
  atinge os programas de teste de linha de comando, e o teste aceita essa saída quando tudo já foi dito.

## 645) `native:util`: comparar, ler argumentos, colorir e mostrar a biblioteca · 2026-12-29 (ENTROU)

- **Entraram, iguais ao Node 22 nas fixtures.** `isDeepStrictEqual`, `types` (12 perguntas, e o tipo se estreita), `parseArgs`, `styleText`, `stripVTControlCharacters`, `callbackify`, `deprecate`, e `TextEncoder`/`TextDecoder`
  importados do módulo.
- **`parseArgs` tem o tipo das opções.** `values.port` é `string | undefined`; com `default`, `string`; com `multiple`, lista. Com `strict: false` os valores saem num dicionário solto. `tokens` só existe no tipo quando se pede.
- **Defeito corrigido.** `inspect` e `format` de `Map`, `Set`, data, expressão regular, lista de bytes, `Buffer`, `ArrayBuffer`, `DataView` e promessa mostravam os campos internos do ts-native. Agora saem como no Node.
- **Tamanho.** Cada nome importado leva o seu arquivo e nada mais.
- **Diferenças.** Instâncias aparecem sem o nome da classe. `values` de `parseArgs` tem protótipo comum, e no Node é nulo. O export padrão continua com cinco membros: importe as APIs pelo nome. `isDeepStrictEqual` não compara
  `cause` (§679). `styleText` não reconhece os terminais do tipo `con80x25`.
- **De fora.** `toUSVString` (o texto do ts-native não tem `toWellFormed`), `inspect.custom`, cores no `inspect`, `formatWithOptions`, `types` de `Proxy`, gerador e primitivo embrulhado (não existem aqui), `inherits` e os `isArray`,
  `isString`… que o Node já aposentou, `MIMEType`, `parseEnv` e `diff` (ninguém pediu).
- Testes: `native_util_deep_equal`, `native_util_parse_args`, `native_util_text_tools`, `native_util_inspect_library`.

## 646) `native:buffer`: base64 de texto, perguntas sobre bytes, `transcode`, `Blob` e `File` · 2026-12-29 (ENTROU)

- **Entraram, iguais ao Node 22 nas fixtures.** `atob` e `btoa` (com o `DOMException` do Node nos erros), `isUtf8`, `isAscii`, `transcode` entre `utf8`, `utf16le`/`ucs2`, `latin1`/`binary` e `ascii`, e `Blob` e `File`, que são as mesmas
  classes dos globais. `transcode` bate com o Node em 20 mil sequências ao acaso, inclusive nas inválidas.
- **`DOMException` tem arquivo próprio** (`features/events/runtime/dom-exception.ts`): `atob` traz o erro sem trazer `EventTarget`. Quem usa o
  `DOMException` global continua levando os dois.
- **Tamanho.** Cada nome importado leva o seu arquivo e nada mais; `atob` e `btoa` já não vêm com o `Buffer`.
- **De fora.** `atob` e `btoa` como globais (só o import existe), `resolveObjectURL` (não há `URL.createObjectURL`), `SlowBuffer` (o Node já aposentou), `INSPECT_MAX_BYTES` (é um número que se troca no módulo, e o `inspect` daqui não o lê)
  e as leituras em `BigInt` (§644).
- Testes: `native_buffer_text_tools`, `native_buffer_blob_import`.

## 647) `native:fs`: copiar, ligar, abrir pasta e as formas com callback que faltavam · 2026-12-29 (ENTROU)

- **Entraram, iguais ao Node 22 nas fixtures.** `access`, `exists`, `copyFile`, `cp`, `mkdtemp`, `opendir` com `Dir` (também no `for await`), `symlink`, `readlink`, `link`, `realpath`, `readv` e `writev`, cada uma nas formas
  `Sync` e com callback, e as formas com callback de `read`, `write`, `fsync`, `ftruncate` e `truncate`.
- **Tamanho.** Cada arquivo de `runtime/` entra só com o nome importado, `fs.constants` inclusive. `import * as fs` traz só os membros que o programa escreve.
- **`realpath` é o `realpathSync.native` do Node:** pergunta ao sistema. O erro sai como `realpath` com o caminho pedido, e não como o `lstat` do pedaço que falta.
- **`cp` segue uma regra só, a do `cp` com callback.** No Node o `cpSync` sem `filter` tem outra, em C++: pasta nova sem o modo da original, link reescrito para o caminho real, `dereference` que não vale dentro da pasta, e uma
  pasta copiada para dentro de si por um link até o caminho não caber. Uma exceção: copiar de novo uma pasta com links por cima da cópia funciona, como no `cpSync`; o `cp` do Node recusa.
- **Outras diferenças.** `copyFile` de uma pasta dá `EISDIR` em todo sistema (o Node dá `ENOTSUP` no macOS). `COPYFILE_FICLONE_FORCE` sempre dá `ENOSYS`: não há cópia que só divida os blocos. `Dir` lê os nomes ao abrir, então não
  mostra o que nasceu depois. `readv` sem nenhum buffer dá 0 (o macOS diz `EINVAL`). As formas com callback rodam a chamada na hora e só o callback vem depois: um `cp` grande segura o laço.
- **De fora.** `watch` e `watchFile` (cada sistema conta a mudança por um serviço próprio, e o nome do arquivo não vem em todos), `utimes` e `preserveTimestamps`, `chown`, `statfs`, `glob`, o tipo `junction`, e o módulo `fs/promises`.
- **Sistemas.** Executado no macOS (arm64 e x86_64), num Redmi arm64 e num Windows 11 x86_64, contra o Node 22 (o do próprio PC, no Windows). No Android o link físico é negado pelo sistema (`EACCES`, também no `ln`), e o
  resto da fixture é igual. No Windows os caminhos guardam a barra que o programa escreveu, onde o Node mostra `\`: nas mensagens, no que o `filter` do `cp` recebe e no que o
  `opendir` lista. Ali o Node também recusa copiar de novo uma pasta com links por cima da cópia, a exceção acima. Linux e iOS só foram compilados e ligados.
- Testes: `native_fs_copy_links`, `native_fs_opendir_vectors`.

## 595) `export default` de um `import * as` não chegava a quem importava · 2026-12-28 (CORRIGIDO)

- `import * as Lib from "./lib.ts"; export default Lib;` (e `export { Lib }`) compilava, e o `import` do default parava com "default import sem default export no
  módulo de origem". O nome que a exportação dá era procurado na declaração apontada, e um módulo inteiro não tem nome: quem o guarda é o `ns` do `import`.
- `runtimeNameFromSymbol` (`runtime/module-p1.ts`) agora para nesse `ns`. É a forma de um pacote cujo default junta os nomes e os tipos (`React.FC`, `React.useState`).
- Teste: `module_namespace_default`.

## 596) Mudar um componente custava a página inteira · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Numa página com 1.000 componentes, um que lê o sinal no corpo (todo `setState` do React) levava mais de 1 ms para mudar, e mudar todos crescia ao quadrado.
- **Causa.** Cada mudança procurava quem mudou em todos os lugares, copiava a lista de lugares inteira e refazia as listas de quem rola, anima ou ouve `onLayout`, lendo
  esse nome nas props de cada elemento da página.
- **Correção.** Em `box-tree/tree.ts`: `inOrder` vai aos lugares avisados, `putFresh` troca no lugar quando a quantidade é a mesma, e `isListed` diz quando as listas mudam.
- **Medido** (`benchmarks/ui-hooks`, macOS arm64, `-O2`, o mesmo programa com o `tree.ts` de antes e o de depois), em bilhões de instruções: hooks do React, 158 → 28 (20.000
  mudanças de um, 200 de todos); com 4.000 e 40, `signal` lido no corpo, 29,6 → 5,0, e lido no JSX, 4,2 → 1,0. O binário cresceu 17 KB.
- **O que continua.** Quando a quantidade de lugares muda, a lista é copiada. O layout do pai, que passava pelos irmãos, saiu no §599.
- Teste: `tree.test.ts` ("one component among many costs that one").

## 597) `f<T>` como valor passa nos tipos e para ao compilar · 2026-12-28 (recusado com mensagem própria: §678)

- `const inteiro = lista<number>;` ou `jsxComponent(Linha<T>, …)` para com "Unsupported expression: ExpressionWithTypeArguments", com arquivo e linha. Deixe a inferência
  achar o tipo (`jsxComponent(Linha, …)`) ou anote quem recebe.

## 599) Trocar um componente refazia o layout do pai com todos os irmãos · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Numa lista de 1.000 linhas, um `setState` (ou um `signal` lido no corpo) que muda um texto custava de 150 a 190 µs no Bun, quase tudo em `flow` e `settleStyled`.
- **Causa.** `replace` marcava o pai, mesmo quando a caixa nova tinha a altura da antiga; o pai passava por todas as linhas.
- **Correção.** Uma caixa que entra no lugar de outra, as duas sozinhas no componente, no fluxo e com o mesmo estilo, herda o que o pai leu da antiga e segue por `layoutChange`
  (`box-tree/tree.ts`). Se a altura, a linha de base, as margens, os mínimos ou a dependência da altura mudam, o pai é refeito como antes. Com filho que sai animado, também.
- **Medido.** 12 a 15 µs no Bun e 8 µs compilado (12 a 20 com a máquina ocupada), com o mesmo programa (`benchmarks/ui-hooks/limits`).
- Teste: `tree.test.ts` ("as tall as it was"), pela contagem de caixas arrumadas, e `ts-native-ui-react/src/cost.test.ts`.

## 600) `setState` no corpo da primeira execução perdia o estado · 2026-12-28 (CORRIGIDO)

- Um componente que chama `setState` no corpo logo na primeira vez criava outro estado a cada volta e parava com "Too many re-renders". Agora a volta usa o mesmo estado, como no
  React 19.3: a linha "state in the first run" de `react_hooks/order.tsx` é igual nos dois.

## 601) O objeto de um `import * as` só exportado ia para quem não o usa · 2026-12-28 (CORRIGIDO)

- `import * as React from "./react.ts"; export default React;` montava o objeto na abertura do programa mesmo sem ninguém importar o default, e ele segura todas as funções do
  módulo: nenhuma saía do binário.
- `buildImportAliasPreludes` (`runtime/module-p1.ts`) não escreve mais o objeto quando nenhum arquivo usa o valor dele. `import React` só para `React.FC` também não o monta. No
  programa com troca ao vivo ele continua, porque um arquivo pode passar a usá-lo depois.
- Teste: `module-p1.test.ts` ("the object of an import * that a module only exports").

## 602) `new Uint8Array(n)` fazia todo programa carregar um construtor por classe · 2026-12-28 (CORRIGIDO)

- O construtor de uma classe que vem de um valor (`__class_construct_*`, §210) só fica no binário quando algum `new` pede. O tipo do TypeScript diz `declare var Uint8Array`, uma
  variável, e o `new` dela contava como um desses. O motor da UI usa listas de bytes: todo app de UI levava 38 construtores, 48 KB. Um programa pequeno com um `new Uint8Array`, 18 KB.
- `newTargetIsClassName` (`parser/lower.ts`) agora aceita as classes da biblioteca padrão. `const K = Uint8Array; new K(3)` continua sendo por valor.
- Teste: `pipeline/class-construct.test.ts`.

## 603) O alocador procurava um bloco livre entre blocos pequenos demais · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Num programa que cria muitos objetos pequenos, metade do tempo de criar um estava em `ntsc_free_list_take`.
- **Causa.** Os blocos livres ficavam em dez listas por potência de dois. Um pedido de 96 bytes olhava até oito blocos de 64 a 127, espalhados pela memória, antes de subir de
  lista, e a sobra de cada corte voltava para uma lista e saía de novo no pedido seguinte.
- **Correção** (`runtime/gc/kernel.ts`). Até 1 KB há uma lista por tamanho, e o primeiro bloco dela serve sempre. Sem um do tamanho exato, o pedido é cortado de um bloco corrente,
  que só é trocado quando não cabe mais. Um limite (`OFF_FREE_TOP`) diz a partir de que lista está tudo vazio, para não procurar de novo. As listas continuam sendo montadas só na
  coleta, e o bloco corrente é esquecido junto com elas no fim da marcação.
- **Medido.** Instruções, contra o alocador de antes: 12% a menos em `work/classes`, 9% em `json-regexp`, 6% em `maps`, 5% em `strings`, 3% em `ui` (que soma os §601 e §602);
  `arrays` igual. Memória entre -2% e +1,5%. O binário cresce 288 bytes.
- Teste: `fixtures/checks/native-gc/mixed-sizes.ts` e os do coletor (`features/gc`).

## 615) `persist` (`native-store`): um campo gravado com o tipo errado entrava no estado sem conferência · 2026-12-28 (CORRIGIDO)

- **Sintoma.** O estado é `{ s: string }` e o armazenamento tem `{"state":{"s":5},"version":0}`: ler `s.length` termina o processo (saída 139), fora do alcance do `try`. Número onde há
  texto, `null` ou lista dá `NaN` calado. Texto quebrado, versão antiga sem `migrate` e estado que não é objeto não derrubam nada.
- **Causa.** O que foi gravado é `unknown`, e `{ ...current, ...kept }` com `kept: object` passa por `T`: o TypeScript aceita, e em execução o `T` da biblioteca não existe. É a mesma causa
  do `JSON.parse<T>` com `T` aberto.
- **Correção** (2026-12-29). `persist` recebe do compilador o leitor do tipo do estado (`read?: JsonReader<KeptForm<T>>`, `native-store/src/kept-form.ts`) e compara o que foi gravado antes de juntar.
  O que não bate vira erro em `onRehydrateStorage` e uma linha no console, e o estado inicial fica.
- **O que passa.** Campo que faltava, campo que o estado não tem mais, e o que um texto não prova: ação, `Map`, data e união de objetos. O que vai para `migrate` ou para um `merge` do app é
  conferido por eles.
- **O que muda para quem já usa.** `persist` dentro de uma função genérica, com o `T` do estado aberto, é recusado ao compilar: receba o leitor e passe-o adiante (§611). No Bun ninguém confere.
- **Custo.** Só na abertura: o que foi gravado vira texto mais uma vez. Quem não importa `persist` não leva nada.
- Teste: `fixtures/checks/native-store/persist_wrong_type.ts` (O0 e O2).

## 616) `{ ...a, ...b }` dentro de função genérica montava o objeto chave a chave · 2026-12-28 (CORRIGIDO)

- **Sintoma.** Com `a` de um tipo aberto (`T`), a cópia custava 10 vezes a de um objeto com tipo, e o objeto que saía era lido umas 4 vezes mais devagar pelo resto da vida, também por quem
  sabe o tipo. É o que toda biblioteca genérica faz para juntar estado ou opções: o `setState` do `native-store` levava 1,5 µs.
- **Causa.** O tipo aberto não dá campos ao literal. Ele nascia com uma forma de zero chaves, a cópia por posição (§435) não achava lugar para nenhuma, e cada uma entrava por nome, num
  descritor próprio daquele objeto.
- **Correção.** Se o objeto em construção ainda está vazio e a origem é um objeto simples de forma compilada, o resultado é uma cópia inteira dela, com a mesma forma
  (`__ntsc_object_twin`, `features/globals/runtime/index.ts`). Instância de classe, acessor, chave acrescentada, lista e texto continuam por nome. `Object.assign` devolve sempre o próprio alvo.
  Quando a primeira origem do literal tem tipo aberto, o `{}` nem chega a existir (`__ntsc_object_spread_open`).
- **O que era caro depois disso.** O plano da cópia era consultado em código geral, com um Value por conta. As funções que o seguem (`__ntsc_copy_*`) e as que listam as chaves
  (`__ntsc_list_*`) só têm números e memória crua, e rodam na pista numérica. A pista é tudo ou nada por função: uma chamada fora dela devolve a função ao caminho geral sem aviso;
  `NTSC_NUM_LANE_STATS=1` diz o motivo.
- **Medido**, instruções por operação, `-O2`, Mac arm64, da primeira correção para esta: `setState({ n })` do `native-store` com 4 campos 4448 → 1682; `{ ...a, ...b }` genérico 3427 → 1419;
  com tipo 3572 → 1403; troca do estado inteiro 1443 → 694; `shallow` de 4 campos 12449 → 6800. Em tempo, `setState({ n })` foi de 1449 para 448 e agora 162 ns.
- **Custo.** 18 KB no programa que copia ou lista objeto pela forma, quase todos da versão geral que cada função da pista guarda para o endereço que ela não aceita (o Android marca o byte alto
  dos seus). Nada no que não usa: em `check:budget` só `http-server` mudou, de
  3468336 para 3485776 bytes, 0,503% contra um limite de 0,5%: passa do limite por esta mudança.
- **O que falta.** 45% do `shallow` são as quatro listas de `Object.keys` e `Object.values`, oito reservas de memória que morrem na mesma função. Só somem com lista na pilha (análise de
  escape), que o compilador não tem.
- **O que continua.** O campo opcional que faltava e é posto pela segunda origem aparece na ordem do tipo, e não no fim, como já era com tipo conhecido.
- Teste: `fixtures/checks/language/object_spread_generic.ts` (O0 e O2).

## 617) `console.log(n, f(), n)`: a variável é lida depois das chamadas · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `let r = 0; function next() { r += 1; return 1 } console.log(r, next(), r)` imprime `1 1 1`; no Node, `0 1 1`. O mesmo com um acessor no lugar da chamada. Só no `console`: numa
  lista e numa chamada qualquer a ordem é a do JavaScript.
- **Causa.** A correção do §230 guarda cada argumento num slot antes de escrever, menos literal, variável e estrutura literal (`llvm/emitter/runtime-console.ts`). A variável, a lista e o objeto
  literais mudam se um argumento seguinte roda código.
- **Correção** (2026-12-29). Tudo o que não é literal e vem antes do último argumento que roda código é guardado antes de escrever. `console.log(a, b)`, só com variáveis, fica como era.
- **Prova.** `runtime_console_argument_order` (O0 e O2), igual ao Bun.
- Achado escrevendo a fixture do §616.

## 618) `1 / a === 1 / b` trazia o formatador de decimais inteiro para o programa · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Uma comparação que separa 0 de -0 custava 32 KB de binário, num programa que só escreve inteiros.
- **Causa.** `sourceMayProduceDoubles` (`features/globals/index.ts`) traz o formatador quando acha uma divisão, sem olhar para onde vai o resultado.
- **Correção.** A divisão que é operando direto de uma comparação não conta: vira booleano ali mesmo. O que está dentro dela continua contando.
- Teste: `packages/ts-native-compiler/src/features/globals/doubles.test.ts`.

## 620) `native-query`: o tipo do que está no cache é palavra de quem escreveu a chave · 2026-12-28 (ABERTO, por desenho)

- **O que é.** O cache guarda consultas de tipos diferentes numa tabela só, por texto da chave. Quem pede `["user", 7]` recebe a consulta que estiver lá, e o tipo genérico não existe
  no binário: nada confere que o que uma tela gravou como `User` é o que a outra lê como `Order`.
- **Por que não é como no JavaScript.** Lá o engano dá `undefined`. Provado em macOS arm64, com o tipo dito errado: um número lido como texto (`.length`, `.slice`), como lista ou
  como `Map`, um texto lido como `Map` e uma lista de números lida como lista de textos encerram o programa (SIGSEGV); um número que falta no objeto sai como `2.69e308`.
- **O que o pacote faz.** O engano só cabe num lugar. `trustedQuery` (`packages/native-query/src/query-cache.ts`) é a única função que afirma o tipo, e não é exportada.
  `getQueryData` só dá tipo à chave que o carrega (`queryOptions`), e `unknown` a qualquer outra; `setQueryData` só aceita a chave que o carrega. Sobra um caso: duas
  `queryOptions` com a mesma chave e tipos diferentes. O mesmo defeito existe na original, e a regra é a mesma: uma chave, uma `queryOptions`.
- **O que fecharia.** Uma testemunha do tipo, preenchida pelo compilador no lugar da chamada (como o `JsonReader<T>` do §611): cada consulta guardaria a sua, e a segunda `queryOptions`
  com outro tipo lançaria um erro com o nome da chave. É mudança de contrato do compilador; não foi feita.

## 621) `native-query`: o que difere de `@tanstack/query-core` 5.103.1 · 2026-12-28 (POR DESENHO)

- **Prova.** `fixtures/checks/npm/native-query.ts`, 24 cenas com relógio controlado; o esperado é o que a original imprime no Node 22: 824 linhas, com estados do observador, buscas,
  repetições, limpezas e a ordem dos avisos. As diferenças abaixo não aparecem no roteiro ou são tiradas dele ali mesmo, com comentário.
- **Um temporizador a menos.** A original marca a limpeza ao fim de toda busca, mesmo com alguém olhando, e deixa vivo o da mutação que `clear()` apaga. Aqui a limpeza só é marcada
  quando ninguém olha e sai com a mutação. O relógio da limpeza também não segura um programa que já acabou.
- **`observerOptionsUpdated`** é avisado a cada `setOptions` de quem está sendo ouvido; a original compara antes as opções uma a uma.
- **Todo erro é um `Error`.** O que foi lançado e não era vem em `cause`.
- **Compartilhamento estrutural** reaproveita os objetos antigos dentro da resposta nova, sem criar outra: a resposta que `queryFn` deu é a que fica no cache, com partes trocadas. Instância
  de classe, `Date`, `Map` e `Set` são comparados por identidade.
- **Opção `undefined`** vale como não dada: o padrão entra no lugar.
- **O resultado** é um objeto com getters: `{ ...result }` e `...rest` são recusados pelo compilador (§622).
- Fora: a lista está em `documentation/guide/query.md`.

## 622) Cópia por `...` de um valor cujo tipo repete um getter da classe: compilava e quebrava ao rodar · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `TypeError: copy.__ntsc_get_status is not a function`, sem aviso ao compilar.
- **Causa.** `{ ...value }` leva os campos, e um getter de classe não é um deles. O TypeScript tira o getter do tipo da cópia, mas não quando uma interseção diz o membro de novo
  (`View & { readonly status: "ok" }`, o jeito de estreitar uma união). A cópia ficava com um membro no tipo que não existe no objeto.
- **Correção.** O compilador recusa com o nome e o lugar (`parser/accessor-field-divergence.ts`), em `{ ...value }`, `const { a, ...rest } = value` e no parâmetro. Escrito de novo depois do
  `...`, ou tirado pelo nome, passa. Só recusa: o binário de quem compila não muda.
- Teste: `packages/ts-native-compiler/src/parser/accessor-field-divergence.test.ts` e a fixture `copy_getter_as_field_refused`.

## 623) Três limites do compilador achados com o `native-query` · 2026-12-28 (ABERTO)

- **Uma função de mais de 1 MB de código não monta em arm64**: `fixup value out of range` num `cbnz` para `.L_try_catch_*`, que alcança 1 MB. Aconteceu com 24 cenas escritas no topo do módulo.
  Saída: pôr cada parte na sua função. A correção é o salto longo quando a função passa do tamanho.
- **`tabela[i]!.length` com `i` fora de um `number[][]`** encerrava o programa (SIGSEGV), onde o JavaScript lança `TypeError`. Corrigido em 2026-12-29: antes de ler ou escrever o tamanho de uma
  lista, e em `push`, `pop` e `splice`, o código testa se ela existe (`llvm/emitter/absent-list.ts`). Vale para os métodos, `for...of` e uma lista passada a uma função. O desvio fica fora do
  caminho, um por função: +0,9% de instruções num programa que só mexe em listas, e +0,5% a 1% de tamanho.
  **Continua:** ler ou escrever um elemento de uma lista que não existe (`tabela[9]![0]`) dá `undefined` ou não faz nada, e um campo de um objeto que não existe (`linhas[9]!.n`) dá `undefined`.
  Teste: `runtime_absent_list_throws` (O0 e O2).
- **`console.log(k, muda(), k)`** com um `let` capturado que `muda` altera imprimia o valor novo também no primeiro argumento: corrigido, §617.

## 624) Cancelar um temporizador percorria todos os outros · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `clearTimeout` do mais antigo entre 20.000 vivos custava 20.000 passos: cancelar todos nessa ordem levava 8 s, e na ordem contrária 3 ms. Um cache com um temporizador
  por consulta (`native-query` ao limpar) cancela assim; eram 40% do tempo de buscar 1.000 consultas.
- **Causa.** As duas tabelas de temporizadores (`features/timers/runtime/index.ts` e `kernel.ts`) guardam cada um no lugar que os últimos bits do número dizem. Os números são seguidos, então
  os lugares também: a tabela vira uma fila só, e quem tira um do começo anda até o fim dela para fechar o buraco.
- **Correção.** O lugar é o número vezes 40503 (ímpar: numa tabela, números seguidos nunca dividem o lugar). Média de zero a 4 passos por cancelamento, em qualquer ordem. O binário cresce 64 bytes.
- Fixture: `native_timers_cancel_in_order`.

## 625) A classe levava para o binário uma lista do que ela tem, que só o compilador lê · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `native-query` somava 1.712 KB a um programa. Com isto, o §626 e a mesma limpeza na biblioteca, soma 1.558 KB.
- **Causa.** O objeto da classe guardava `__instanceMembers` e `__staticMembers`: um objeto por membro, com nome, tipo e uma função que calcula o valor inicial do campo. Quem usa essas listas
  é o compilador (`runtime/core-shapes.ts`, `pipeline/module-await.ts`); nenhum código do runtime as lê. O campo de instância é escrito pelo construtor, então a função dele nunca era chamada.
- **Correção.** Os dois lugares continuam no objeto, vazios, e só o campo estático tem função, porque ela é um passo da criação da classe.

## 626) Cada leitura de campo com tipo conhecido testava duas vezes se o valor era um objeto · 2026-12-28 (CORRIGIDO)

- **Causa.** O teste da forma virava um booleano, e o booleano virava um salto: 15 instruções antes de cada leitura ou escrita.
- **Correção.** `branchOnHeapShape` (`ts-native-asm`) salta direto, com 8. O caminho de quem não é daquela forma não muda.
- **Medido com o §625**, o mesmo `check:budget` no compilador de antes e no de agora: `work/classes` 100.240 → 83.392 bytes e 1,1% menos instruções, `fs` 1.826 → 1.687 KB, `http-server`
  3.468 → 3.195 KB, `fetch` 1.053 → 994 KB, `json-regexp` 628 → 605 KB; os outros mudaram menos de 0,2% de tamanho e de instruções. A memória
  varia de uma execução para outra: em `work/maps`, oito de cada, a mediana é a mesma. A linha de base guardada é anterior a muita coisa e acusa 13 programas no
  compilador de antes, 9 no de agora.

## 627) Dois arquivos com JSX, um deles com `await` no topo, não compilavam · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `duas declarações de topo com o mesmo nome: __ntsc_jsx_runtime_jsx`. Com um arquivo só, compilava.
- **Causa.** Cada arquivo com JSX declara o mesmo nome para a função do runtime, e um basta. O módulo com `await` no topo recebe as suas constantes só quando roda, então o nome dele
  valia `undefined` até lá, e já não era igual ao dos outros.
- **Correção.** `pipeline/module-await.ts`: esse nome é sempre de uma função que já existe, e fica fora do que espera. Um programa sem `await` no topo não muda.
- **Prova.** `pipeline/module-await.test.ts` e a fixture `ts_native_ui_query_order`.

## 628) Getter lido por um tipo que o declara como campo: `undefined`, calado, em oito de dez formas · 2026-12-28 (CORRIGIDO)

- **Sintoma.** `const p: Plain = tracked; p.isSuccess` dava `undefined` quando a classe tem `get isSuccess()` e `Plain` diz `readonly isSuccess: boolean`. O mesmo em `{ item: tracked }`, numa
  lista, em `list.map(one)` e em `run(value, { combine: one })`, onde `one` pede um `Plain`. No Bun, certo. Achado com `useQueries({ combine })`: contava 0 em vez de 2.
- **Causa.** `parser/accessor-field-divergence.ts` já recusava o caso, mas pulava o nome à direita de `const x: T =` e de `item:`, e não olhava dentro de listas, de promessas nem do que uma
  função recebe e devolve.
- **Correção.** Olha nesses lugares, até quatro níveis. É um erro de compilação, com o lugar e o que escrever; o binário não muda. Quem só usa o tipo inferido não vê nada.
- **Objeto que troca de tipo inteiro** (2026-12-29). `const b: { item: Plain } = holder`, com `holder: { item: Tracked }`, e o que um hook devolve em `{ orders: useQuery(...) }` entregue a uma
  função: cada campo do objeto é comparado com o do tipo de destino, por até quatro níveis, e a mensagem diz o caminho (`item.isSuccess`). Mais fundo que isso continua calado.
- **Prova.** `parser/accessor-field-divergence.test.ts`; nos 708 programas da matriz e nos 18 apps só o caso negativo é recusado.
- **No app de pedidos.** A consulta de CEP lia `ok` e `status` da resposta do `fetch` por um tipo assim e nunca dava certo no app compilado; no Bun passava. Esta recusa foi quem mostrou.
- **Getter da biblioteca** (2026-12-29). A checagem desistia quando nenhum arquivo do programa escrevia um getter, e os de `Response` são da biblioteca: `const ask: Ask = (url) => fetch(url)`, com um `Ask`
  que promete `{ status: number }`, passava. Agora confere sempre.

## 639) `toFixed` abria todos os dígitos exatos do número, e `String` de decimal guardava cada passo no heap · 2026-12-29 (CORRIGIDO)

- `(24.9).toFixed(2)` custava 52 mil instruções: o valor exato, em inteiros grandes, para duas casas. Agora o produto por 10^casas decide, e só vai ao valor exato
  quando está perto demais da metade para um double dizer de que lado ele fica, ou com mais de 15 casas (`__ntsc_nf_rounded`): 1.700 instruções.
- `String(n)`, template e concatenação com decimal: de 5.200 para 1.800. A conta era a mesma, mas a função recebia um booleano e devolvia texto, e isso tira do
  compilador a prova de que tudo ali é número: cada dígito virava uma caixa no heap. A conta mora agora em funções que só recebem e devolvem números.
- Conferido com o Node em 600 mil números, de 0 a 20 casas, com as metades exatas e as que só parecem metade.
- `Math.pow(10, -5)` dá `0.00001` aqui e `0.000009999999999999999` no Node: o valor certo é o nosso.

## 648) Escrever a mensagem de um erro trazia todos os vetores tipados · 2026-12-29 (CORRIGIDO)

- `native:errors` perguntava `received instanceof Uint8Array` para dizer "an instance of Buffer". Citar a classe tece a família inteira (`TypedArray`, `DataView`, `ArrayBuffer`): 265 KB
  num programa que só cria um `AbortController` (658 para 393 KB, com os símbolos). Agora lê a marca do objeto (`__ntsc_kind`), como o JSON já faz com a data.
- **Regra para runtime:** `instanceof` de uma classe global num módulo que muitos importam custa a classe a todos eles.
- Aqui o `AbortController` ainda chega aos vetores pelo `native:process`; sem ele, só na branch das bibliotecas.

## 649) Cada função do runtime que mexe com endereços ia duas vezes no binário · 2026-12-29 (CORRIGIDO)

- A pista numérica compila uma função para registradores e deixa outra, geral, para o argumento que não for o esperado. No runtime esse argumento não existe: quem chama só passa endereço,
  tamanho e contagem. A geral era de um terço a quatro quintos do código dessas funções: 35 KB num programa que copia objeto, 65 KB com JSON.
- Agora o tipo do parâmetro diz isso (`usize`, `i32`, `f64` de `native:ffi`) e a geral não sai (`machineOnly`, em `llvm/emitter/numeric/plan.ts`). Um inteiro que chegue guardado como
  fração (`-0`, por exemplo) passa por um trecho único no programa, que o converte e volta. Nenhuma instrução a mais no caminho normal.
- **Fica com as duas:** Android e Linux em arm64, porque ali o endereço não cabe nos 47 bits que a entrada confere; e a função que lê uma variável publicada.
- Medido no Mac, `-O2`: zustand 285 para 251 KB, com persistência 557 para 505 KB.

## 604) A sobra de uma lista ou de um texto segurava objetos que ninguém usa · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Abrir e fechar a mesma página de 5.000 componentes: em 32 voltas, os objetos vivos foram de 45 mil a 125 mil, em degraus de uma página inteira. Apareceu depois
  do §603, que devolve mais vezes um bloco do mesmo tamanho, mas o defeito é de antes: o alocador antigo falha no mesmo teste.
- **Causa.** O coletor lê o bloco de uma lista ou de um texto até o fim, também a parte ainda não preenchida. O §373 já limpava essa parte no `push` e em `lista[i] = x`. Ficaram de
  fora o que `splice` tira (nascia com lugar para 4), `splice` que insere, `length` maior, `Object.keys` (também 4) e o texto que cresce com `+=`: ali sobravam endereços do dono
  anterior da memória, e um objeto novo no mesmo endereço ficava vivo.
- **Correção.** `splice` que insere e `length` crescem por `ntsc_array_grow`, a função que já limpava. O que `splice` tira e `Object.keys` nascem do tamanho exato. O texto que
  cresce limpa a sobra do bloco novo (`llvm/emitter/string-append.ts`).
- **Custo.** Nenhum medido: tamanho igual, e instruções a menos de 0,2% de antes em todos os programas do `check:budget`.
- **Limite.** O de sempre (§373): o que `pop`, `shift` e `length = 0` deixam no bloco. E em `-O0` um quadro da pilha guarda endereços próprios.
- Teste: `fixtures/checks/native-gc/spare-room.ts` (`gc_spare_room_o2`); numa tela, `benchmarks/ui-hooks/limits` com `leaves`.

## 650) No arm64, a passada que encurta o acesso ao quadro não tocava em função nenhuma · 2026-12-29 (CORRIGIDO)

- **Sintoma.** `NTSC_ASM_POST_STATS=1` num programa com a TanStack Query: 1.184 funções, 1.184 rejeitadas (`sp-writeback:stp`). Só tamanho e tempo: o resultado sempre foi certo.
- **Causa.** Desde a alocação de registradores, a função abre com `stp x29, x30, [sp, #-96]!` (o par e os registradores salvos num bloco só). O leitor (`post/arm64-parse.ts`) só
  conhecia `#-16`, e forma desconhecida deixa a função inteira como está. Um quadro maior que 4.095 bytes tinha ainda a constante escrita sem `lsl #0`.
- **Correção.** O leitor aceita o bloco do par `x29`/`x30`, de qualquer tamanho; a leitura para o próprio `x16` também encurta. E o que sobrava em volta: `foldFarBranches` junta o par
  que outro par deixou, `post/neighbours.ts` faz de duas gravações vizinhas um `stp` e não relê o que acabou de gravar, o cabeçalho de um objeto grava zero por `xzr`, e os
  argumentos que faltam numa chamada levam `undefined` de um registrador só. A função de cada método de classe nasce em `_ntsc_method_object`, e um objeto novo grande preenche os
  campos em laço.
- **Medida.** O programa da Query (`benchmarks/native-query/size-with.ts`, `-O2`): 268.119 -> 255.468 instruções.
- Testes: `post/frame-access.test.ts`, `post/neighbours.test.ts`, `branches.test.ts`, `llvm/emitter/method-environment.test.ts`.

## 651) Dar uma chave nova a um objeto custava 547 ns · 2026-12-29 (CORRIGIDO)

- **Sintoma.** `{}` mais uma chave que o tipo não declara: 547 ns contra 1 no Node; `Object.groupBy` paga isso uma vez por grupo. Só tempo e tamanho: o resultado sempre foi certo.
- **Causa.** Não era a descrição do objeto, como o levantamento supunha. O runtime das chaves (`features/objects/runtime/expando.ts`) corria inteiro fora da pista numérica, com cada
  endereço embrulhado e desembrulhado como número: ela recusava `mem.wordBytes()`, `mem.copy`, `mem.fill` e o que uma função de C devolve, e a tabela de nomes era `number[]`.
- **Correção.** A pista entende os quatro, e a tabela de nomes vive em memória crua (endereço da cópia, texto e hash por nome); a lista de textos continua sendo a raiz do coletor.
- **Medida.** 1,5 milhão de `Object.groupBy` de 4 itens, `-O2`, Mac arm64: 27,97 -> 18,18 bilhões de instruções (-35%) e o programa de 194.760 para 160.392 bytes. `{}` e uma chave: 547 -> 312 ns.
- **Falta.** O que sobra é a alocação do objeto com lugar para chaves e o agrupamento em si; o Node ainda é mais rápido.
- Testes: `llvm/emitter/numeric/numeric-lane.test.ts` (os dois últimos) e as fixtures de objeto, espalhamento, `delete` e JSON da matriz.

## 652) O compilador não terminava com `native:http2`, e um programa sem parâmetros de máquina não ligava · 2026-12-29 (CORRIGIDO)

- Só na branch das bibliotecas; achados pela matriz (`native_http2_set_local_window_size`, `object_literal_written_order_o2`) antes de chegar à `integracao/0.0.3`.
- **Laço sem fim.** `namespaceImportOf` (`runtime/module-p1.ts`) segue os apelidos um passo por vez, e o verificador responde com o próprio apelido quando não há passo seguinte. Agora
  para no que já viu e cai na busca de sempre.
- **`Undefined symbols: __ntsc_num__words`.** A entrada de uma função da pista sem parâmetro ainda levava o trecho para argumento recusado, que ali nunca corre, e o destino dele só sai
  no binário quando alguma função tem parâmetro. O trecho não é mais escrito.

## 653) Uma soma de vários textos fazia um texto por `+` · 2026-12-29 (CORRIGIDO)

- **Sintoma.** `a + "/" + b + "?" + a`: 2.400 instruções. Cada `+` alocava e copiava tudo o que veio antes, e um template fazia dois por valor, mesmo com o pedaço vazio.
- **Correção.** `llvm/emitter/text-join.ts`: a soma cuja esquerda já é texto, e o template, avaliam e convertem os pedaços na ordem do JavaScript e chamam `ntsc_text_join` uma vez
  (até seis pedaços por chamada; quatro no Windows). Ela mede tudo, aloca uma vez e copia uma vez. Com metade de par (`"\ud83d"`) os pedaços vão dois a dois pelo `ntsc_strcat`, que sabe
  juntar as metades. Soma de dois continua no `ntsc_strcat`; no ARMv7 nada mudou.
- **Medida.** Mac arm64, `-O2`, 3 milhões de voltas: 7,21 -> 3,38 bilhões de instruções (-53%), 1,46 -> 0,34 s de processador. O programa da Query ficou do mesmo tamanho (+48 bytes).
- **Falta.** O Node anota os pedaços e só junta quando alguém lê; por isso ainda é mais rápido. O que sobra aqui é a alocação.
- Testes: `llvm/emitter/text-join.test.ts` e `language_string_join_pieces` (O0 e O2), conferida também em x86-64, no Windows e no Android.

## 654) `JSON.parse<T>` copiava a resposta inteira e fazia um texto de cada chave · 2026-12-29 (CORRIGIDO)

- **Sintoma.** 17,2 mil instruções para ler 45 bytes. É o caminho de `fetch`, axios, Query e zustand com tipo.
- **Causas**, medidas uma a uma no mesmo programa (300 mil leituras, Mac arm64, `-O2`, bilhões de instruções):
  - 5,17 -> 3,87: quase toda chamada para pular espaço não acha nenhum; agora sai na primeira comparação, e a posição é lida sem passar por outra função.
  - 3,87 -> 3,50: cada chave virava um texto novo, comparado e jogado fora. Agora é comparada onde está (`__ntsc_json_pass_key_cursor_api`); só a que tem escape ainda vira texto.
  - 3,50 -> 3,10: os três laços sobre os bytes usam o endereço do texto e correm na pista numérica.
  - 3,10 -> 2,81: a resposta era guardada como modelo e devolvida em cópia já na primeira leitura, à espera do mesmo texto outra vez. Agora a primeira só anota o texto; o modelo nasce na segunda.
- **No total:** -46% de instruções. Ler sempre o mesmo texto custa o mesmo que antes (365 milhões), e a última resposta não fica mais presa na memória.
- **Defeito que saiu junto:** a chave vazia (`{ "": 1 }` com `interface { "": number }`) era recusada como campo desconhecido.
- Teste: `native_json_typed_keys` (O0 e O2), conferido também em x86-64 e com coleta forçada.

## 655) `{ ...dicionário, campo }` punha o campo antes das chaves do dicionário · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Com `record: Record<string, string>`, `{ ...record, last: "z" }` listava `last` primeiro (`Object.keys`, `for...in`, `JSON.stringify`). O mesmo em `{ first, ...record, last }`. Os
  valores estavam certos; só a ordem diferia do JavaScript.
- **Causa.** O literal nascia com a forma do tipo, que tem os campos declarados, e as chaves do dicionário entravam depois dela, como chaves extras (§115).
- **Correção.** `optimizer/resolve-typed-layout-pass.ts`: um literal que escreve um campo depois de espalhar um dicionário nasce sem forma, e guarda as chaves na ordem em que foram escritas. O
  dicionário no fim (`{ first, ...record }`) continua com forma: ali a ordem já é a certa.
- **Fica como é.** `{ ...a, campo }` com `a` de tipo fechado lista na ordem do tipo (§89).
- **Prova.** `language_object_spread_dictionary_order` (O0 e O2), igual ao Bun.

## 656) Android: o identificador de um campo do Java passava como `usize` e fechava o programa · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Num Android 16 (ART 373041800), o primeiro emoji que o app pedia ao sistema encerrava o processo com SIGABRT, sem mensagem.
- **Causa.** `GetStaticFieldID` devolveu `0x008000006f9ff9a0`. É um valor opaco, que só o Java lê, mas estava declarado `usize`, que é número: acima de 2^53 a volta do C encerra o programa
  (§358). Em ART anterior o valor cabia, por isso a prova passava.
- **Correção.** `ts-native-ui-android/src/{system-letters,native-layer}.ts` declaram identificador de método e de campo como `ptr`, que guarda os 64 bits. `android:` e os outros pacotes já faziam assim.
- **Prova.** `java-ids.test.ts` recusa `usize` num identificador em qualquer pacote; `ts_native_ui_android_system_letters` roda no aparelho.
- Junto: `android_call` esperava que `"ç".slice(0, 1)` cortasse a letra ao meio, o que deixou de acontecer com `length` em UTF-16; agora corta um emoji.

## 657) `{...props}` em JSX era recusado · 2026-12-29 (CORRIGIDO)

- **Sintoma.** `<Card {...props} />` e `<div {...props} />` paravam a compilação, embora `{ ...props, title }` e `const { id, ...rest }` já entrassem.
- **Correção.** O espalhamento é copiado no seu lugar, pelos mesmos `__ntsc_object_spread` e `__ntsc_object_put` do objeto (§435): vale o último valor de cada nome, a expressão roda uma vez
  e o que não foi escrito fica de fora. Sem `{...}` nada muda no código gerado.
- **Fica como é.** Repetir depois, em `{...props}`, um campo obrigatório que já foi escrito (`<Card id="a" {...props} />`) é erro de tipo (TS2783), como no TypeScript.
- **Prova.** `ts_native_ui_jsx_spread_props` (Bun, O0 e O2 iguais); está também em `ts_native_ui_compiled_like_bun`.
- **Velocidade** (M1, `-O2`): componente com `{...props}` 119 ns, contra 65 ns com os atributos escritos; elemento 232 ns contra 184 ns; trocar de página com 42 rotas 6,9 µs, com ou sem guarda.

## 658) `Funcao.Propriedade = outra` no topo de um módulo prendia as duas no binário · 2026-12-29 (CORRIGIDO)

- **Sintoma.** `Stack.Screen = …` em `ts-native-ui` somava 29 KB de código a todo app, inclusive aos que não usam `Stack`.
- **Causa.** O topo do módulo é raiz: a atribuição citava as duas funções, e o código morto não as tirava.
- **Correção.** `pipeline/function-properties.ts` tira a atribuição quando nada mais no programa cita a função dona. Na troca com o programa aberto ela fica: o módulo que chega depois pode ler.
- **Cuidado.** A atribuição que fica entrega o valor dela: com `Menu.Item = itemOf` lido, `itemOf.Label = …` fica também.
- **O valor pode ser uma constante** (`const TabsScreenOf: (props: P) => UINode = ScreenOf`): até 29/12 só valia entre duas funções, e `Stack`, `Tabs` e `Drawer` tinham voltado a todo app (uns 40 KB comprimidos).
- **Prova.** `function-properties.test.ts`; `ts-native-ui/src/unused-routes.native.test.ts` (um app sem elas não as cita); exemplo `threads`: 29 KB → 6,9 KB (o que resta é a checagem de tela fechada em `push` e `replace`).

## 659) `<dialog open modal>` e o `<Modal>` do React Native: limites · 2026-12-29

- **O que há.** O que o `showModal()` faz no Chrome: camada por cima de tudo, medida pela janela, `::backdrop`, e a página de trás sem toque, mouse, rolagem, tecla nem foco.
- **Quem fecha é o app.** `onClose` só pede: o `open` continua sendo o que o app diz. No navegador o Esc fecha e o evento avisa depois. Sem `onClose`, Esc e o voltar do Android não fazem
  nada, e não vão para a página de trás.
- **Foco ao abrir.** Só `autoFocus` dentro dele recebe o foco. O navegador dá ao primeiro que aceita; no celular isso abriria o teclado sozinho.
- **Dois abertos:** responde o último que abriu, e escrever a página de novo não muda a vez. Montada do zero com os dois abertos, a ordem é a da página.
- **`onToggle`** conta que abriu e que fechou; ao fechar, vem no começo da saída, não no fim da animação. O `onDismiss` do `<Modal>` é ele.
- **Fora:** `show()`/`showModal()`/`close()` como funções, `returnValue`, `method="dialog"`, `popover`; no `<Modal>`, `presentationStyle`, `statusBarTranslucent`, `supportedOrientations` e o gesto de arrastar.
- **Defeito achado no caminho, corrigido:** `height: fit-content` com `top` e `bottom` ia de um lado ao outro; só `auto` vai (`position-absolute-inset-fit-content`, medido no Chrome).
- **Custo.** Todo app de UI leva 49 KB a mais no binário (6.546.456 → 6.596.024 bytes no macOS, 0,8%), use ou não: o compilador não sabe de antemão se um `<dialog>` vai receber `modal`.
  Tempo e memória de quem não usa não mudaram (medianas de 7 rodadas intercaladas, página de 500 linhas, M1: quadro 216 → 219 us, parado 1,4 us, pico 19,9 MB).
  Com ele, só o motor, sem a GPU: abrir 0,5 ms e quadro da animação 0,22 ms no M1; no Redmi (Android 16), 1,9 ms e 0,61 ms (pior de cada 100: 6,3 e 1,1 ms).
- **Prova.** `modals.test.ts` e a fixture `ts_native_ui_modal`, no Bun e compilada.

## 660) Método com o nome de uma função de módulo tira dela o caminho rápido · 2026-12-29

- **O que há.** `Modals.reaches(place)` e a função `reaches(n: number)` de `update.ts` não têm relação. Com os dois no programa, a função passou a sair só na versão que recebe valor genérico
  (`__ntsc_fn_reaches` de 8.984 para 72 bytes, mais `reaches__value` com 8.984). O resultado é certo; o custo é tempo. Com o método chamado `admits`, voltou ao que era.
- **Causa não investigada.** Hipótese: a chamada de método conta como uso da função como valor, só pelo nome. Aberto no compilador; a troca do nome é desvio.

## 661) Outra janela (`openWindow`, `presentation: "window"`): limites · 2026-12-29

- **No máximo 6** além da primeira, com 131.072 nós cada. A sétima não abre: sai no log e `onClose` é chamado.
- **Fora desta versão:** componente do sistema (`nativeView`) dentro de outra janela; lembrar onde ela estava.
- **`push` depois de um `await` ou num timer** vai para a primeira janela. Para ficar na janela da tela, use o que `useRouter()` devolve.
- **Entrada com componente:** o app cuja entrada exporta um componente é de uma página só, e nele `push` não faz nada, com ou sem `presentation`. As rotas pedem uma entrada que só importa (`ui.tsx`).
- **Ponte `apple:`, corrigido no caminho:** `NSNotFound` (2^63 - 1) parava o programa quando o app o devolvia ao sistema; agora é a constante dele.

## 662) Telas em modal (`presentation: "modal"`): limites · 2026-12-29

- **Dentro de outra janela** (`openWindow` ou `presentation: "window"`) a tela abre como página daquela janela, não como modal.
- **Só `push` (e `navigate`) abre um modal.** O endereço inicial e um `replace` a partir da página mostram a tela como página comum.
- **Sem gesto de arrastar para fechar**, e sem as alturas parciais do iOS (`sheetAllowedDetents`).

## 663) `Tabs` e `Drawer`: limites · 2026-12-29

- **O `Drawer` não abre arrastando da borda**: abre pelo botão do cabeçalho ou por `openDrawer()`.
- **Um layout por linha guarda telas.** `Tabs` direto dentro de `Tabs`, na mesma pasta de layouts, funciona porque cada aba tem a sua linha; dois layouts irmãos com `Tabs`, na raiz, não
  guardam os dois ao mesmo tempo: ao passar de um para o outro, o primeiro é refeito ao voltar.
- **Página por cima que troca também o layout em volta das abas** refaz as abas na volta, com a rolagem no início.
- **A tela aberta em aba fica na memória** até o layout sair do histórico. `unmountOnBlur` do Expo não existe.

## 664) `animation` numa `Stack`: limites · 2026-12-29

- **Sem gesto de voltar arrastando da borda**: a animação começa depois do toque ou do voltar do sistema.
- **O padrão é sem animação**, ao contrário do Expo: `default` é `slide_from_right` nos três sistemas.
- **A página é um cartão com rolagem própria** (`.ntui-stack-page`): numa `Stack` com `animation` a janela não rola, e quem lê a rolagem da janela lê zero.

## 665) Método do programa chamado `addressOf` ou `symbolAddress` era tomado pelo do `native:ffi` · 2026-12-29 (RESOLVIDO)

- **Sintoma.** `duas declarações de topo com o mesmo nome: name` ao compilar, num programa com `name` no topo de dois arquivos. Bastava um método chamado `addressOf` recebendo uma variável
  `name` em qualquer arquivo; o roteador da UI passou a ter um, e um app com páginas podia parar aí.
- **Causa.** O nome entregue ao `foreign.addressOf` não pode ser trocado, e a busca (`collectStringReferencedNames`, `pipeline/diagnostics.ts`) olhava só o nome do método.
- **Correção.** O verificador diz de quem é o método: declarado no programa, não é o do FFI. O verdadeiro segue protegido.
- **Prova.** `module_scope_method_named_address_of` (O0 e O2) e `abi-annotation.test.ts`.

## 670) Apple: uma palavra em qualquer arquivo do programa compilava o membro daquele nome · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Um comentário `// removeItem` num programa com `NSMenu` trazia `NSMenuItem` para o binário. No app `battery`, só o `removeItem` que o
  `native-kv` declara para uma loja trazia 84 funções de `NSMenuItem`, `NSView`, `NSImage` e `NSShadow`.
- **Causa.** `pipeline/system-modules.ts` junta as palavras do texto de todos os arquivos, e `features/apple/generate.ts` escreve cada membro com um desses
  nomes. Método de classe que ninguém chama não sai como código morto.
- **Correção.** O gerador não mudou: o verificador continua vendo tudo, e nenhum erro de tipo muda. Depois da checagem, `pipeline/unreached-members.ts` diz o
  que o programa não alcança nos arquivos que só declaram (`SystemModuleFiles.declaring`), e isso não é baixado. Um membro conta como lido quando o nome dele é
  lido de um valor que pode ser do sistema: é uma classe gerada, nada se sabe do tipo, ou alguma classe gerada tem todos os nomes que o tipo exige.
- **Na dúvida, fica.** `import * as X from "apple:..."` e leitura por nome dinâmico de um valor sem tipo desligam a retirada inteira; na troca com o programa
  aberto (`live`) ela não roda.
- **`android:` também, desde 2026-12-29.** O Java não chama estas classes pelo nome: chama funções que o programa entregou, e os nomes do Java são textos dentro dos métodos que ficam. Uma
  classe que o módulo exporta com outro nome (`java_util_Iterator as Iterator`) fica quando o nome de fora é usado. `android:app` cria um objeto e conta como código do programa. Medido no
  `battery` (arm64, `-O2`): 10.623 → 9.549 KB (gzip 2.816 → 2.539).
- **Classe do programa sobre uma do sistema, `A & B` e `Object.assign`.** O valor tem nomes que nenhuma classe gerada tem. O que o programa acrescenta conta como
  do sistema na comparação; sem isso o membro sumia e a leitura falhava ao rodar.
- **Tamanho**, macOS arm64, `-O2`, arquivo ligado: `threads` 9.844 → 9.729 KB; `battery` 9.495 → 9.364 KB; `battery` com `createKv` 10.276 → 9.910 KB. O passo
  leva de 80 a 146 ms na compilação do `threads`.
- **Prova.** `unreached-members.test.ts` (o primeiro caso falha sem o passo) e as fixtures `apple` em `-O0` e `-O2`.

## 671) O programa chamava uma função `@abi("value")` pela entrada errada · 2026-12-29 (CORRIGIDO 2026-12-31)

- **Sintoma.** `rc=139` em `fixtures/checks/language/object_accessors.ts` quando `ntsc_object_accessor_slots` (`abi.c`) chama direto `ntsc_object_accessor_pair`. Era em `-O0` também, não só
  em `-O2`. Num programa pequeno não caía: dava o número errado (`join(7, 3)` = 1007, e não 703).
- **Causa.** O nome público de uma `@abi("value")` é a entrada para o assembly: os argumentos começam no primeiro registrador. Uma chamada do programa põe o ambiente (nulo) nele e
  os argumentos depois. A chamada, e o valor de função, iam para o nome público: cada argumento chegava uma posição depois, e o primeiro era a palavra do `null`.
- **Correção.** Chamada do programa e valor de função usam `programSymbol` (`__ntsc_fn_<nome>`), a mesma função com a convenção do programa, emitida só quando alguém a cita. Quem não chama uma
  dessas sai com o mesmo `.s`. Chamada entre um módulo `"use raw"` e um comum passa a ser recusada também para `@abi("value")`, como já era para as outras.
- **Prova.** `abi_value_program_call` em `-O0` e `-O2`: macOS arm64 e x86_64, Linux arm64 e Windows x86_64. O lugar original, com a chamada direta, passa nos dois níveis.

## 672) Conta com constante importada, `+=` em campo e `.length` de `Uint8Array` saem maiores do que precisam · 2026-12-29 (ABERTO)

- **Sintoma.** A função que carrega o arquivo no `native-kv` ocupa 14,6 KB em macOS arm64 `-O2`, e escrevê-la de outro jeito não a encolheu (14.576 → 14.600 B).
  O resultado é certo; só o tamanho incomoda.
- **O que se achou.**
  1. `let at = EIGHT`, com `EIGHT` importado de outro arquivo, não era visto como número: `exactLiterals` (`optimizer/facts.ts`) só aceitava o símbolo da variável,
     e o do import é um apelido. **Corrigido em 2027-01-01:** o apelido é resolvido, em O1 e O2 (em O0, o modo da troca em execução, nada é dobrado). Um programa com a UI
     perdeu de 100 a 160 KB de código. Testes: `language_imported_constants`, `language_imported_constants_o2` e `optimizer/closure-mutated-facts.test.ts`.
  2. `e.size += s` cria temporárias sem tipo (`llvm/emitter/expr.ts`). Dar o tipo não mudou o tamanho dela.
  3. `while (at < f.length)`, com `f: Uint8Array`, lê `length` pelo nome. O efeito não foi medido.
- **Falta.** A causa da maior parte. As mudanças 2 e 3 foram só sondagem, sem suíte rodada, e não estão no código.

## 673) Classe, função ou constante que ninguém usa ia para o binário · 2026-12-29 (CORRIGIDO)

- **Sintoma.** O `examples/threads`, sem nenhuma rota, trazia os métodos de `Panes`, das abas, e tudo o que eles chamam. No Windows e no Android vinham também as funções soltas, porque lá
  o corte por alcance no assembly não roda (`--no-link`).
- **Causa.** Importar um nome de um pacote traz todos os módulos da entrada dele. Uma classe se monta quando o programa abre, e montar escreve o endereço de cada método: para o corte por
  alcance, todos estavam em uso.
- **Correção.** `pipeline/unreached-declarations.ts`, depois que os recursos escreveram as chamadas deles: declaração de topo do programa que nenhum código que fica cita sai antes de gerar
  assembly. Desde o §721 vale também para o que o runtime declara. Vale para função, para constante que só guarda um valor e para classe que nada roda ao ser feita. Campo `static`, bloco `static` e constante que chama algo ficam, porque rodam.
- **O que uma biblioteca mostra fica:** `Java_*` e os prefixos de `--export-prefix`. `export` num arquivo não torna a função pública.
- **Na dúvida, fica.** Qualquer texto igual ao nome conta como uso, menos nome de membro, de propriedade e de variável da própria função. Se um passo de depois citasse o que saiu, a compilação
  pararia com `Unresolved identifier`. Com o programa trocado em execução (`live`) o corte não roda.
- **O que sai não é mais conferido na emissão:** uma recusa que nasce ali, como chamar de ts-native um método `@jni.method`, não aparece se a função que chama não tem uso.
- **Prova.** `pipeline/unreached-declarations.test.ts` e `pipeline/host-names.test.ts`.

## 674) `Tabs` e `Drawer` sem estilo num app instalado do npm · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Na 0.0.6-beta, `import { Tabs } from "@meedwire/ts-native-ui"` abre a barra sem cor, altura nem distribuição; o mesmo com `Drawer`. No repositório, onde o pacote se chama
  `ts-native-ui`, está certo, e por isso nenhum teste viu.
- **Causa.** `app-sources.ts` põe as regras de estilo dos dois só para quem os importa do kit, e procurava o nome sem escopo. A cópia pública troca os nomes dos `import`, não os de uma expressão.
- **Correção.** O escopo é aceito. Prova: `app-sources.test.ts`.

## 675) O temporizador pedia uma função da UI a qualquer host · 2026-12-29 (CORRIGIDO)

- **Sintoma.** Um programa com host próprio e temporizador parava com `Unresolved identifier: getContentRevision`, a não ser que declarasse uma função com esse nome.
- **Causa.** `features/timers` escrevia a chamada para passar a revisão ao aviso registrado em `registerHostTickFunction`. O único host que a recebia não a usava.
- **Correção.** O aviso recebe quantos temporizadores rodaram. Prova: `process/host-loop.test.ts`, sem a função falsa que ele declarava.

## 676) Recusas com mensagem que não diz o que fazer · 2026-12-29 (CORRIGIDO no §678)

- `new Map<string, Promise<unknown>>()` é recusado com "não permite V com `unknown`": a regra olha dentro do tipo, e a mensagem fala como se o valor fosse `unknown`. Diga o tipo de dentro.
- `Object(valor)` dá `Unresolved identifier: Object`, sem dizer que a função não existe aqui.

## 677) `--keep-dead` não guardava mais o que ninguém usa · 2026-12-30 (CORRIGIDO)

- **Causa.** O corte de declarações sem uso (§673) roda antes do que a opção desligava, o corte por alcance no assembly.
- **Correção.** A opção desliga os dois. Prova: `shared-symbols.test.ts`.

## 678) Nome ou membro sem suporte saía com a mensagem de dentro do compilador · 2026-12-30 (CORRIGIDO)

- **Sintoma.** `new Intl.NumberFormat()`, `new WeakMap()`, `x instanceof Map`, `f<number>` como valor e `new Array(3)` paravam com `Unresolved identifier` ou `Unsupported expression`; `Temporal`, `localStorage`, `require` e
  `Map.groupBy` saíam como um nome que não existe nos tipos. Nenhuma dizia o que usar.
- **Causa.** Havia uma lista do que se recusa, e o que faltava nela seguia até o emissor. TypeScript declara a biblioteca inteira do JavaScript, e só o fim do compilador sabia que o nome não existe.
- **Correção.** As listas passaram a dizer **o que funciona**, e tudo o mais é recusado antes de baixar a árvore, com a linha e a alternativa:
  - `strict/library-values.ts`: cada valor global e o que se faz com ele (chamar, `new`, `instanceof`, `extends`, passar adiante);
  - `strict/lib-members.ts`: cada membro de cada classe da biblioteca. Onde dá, a tabela é a mesma que o lowering usa;
  - `strict/unknown-names.ts`: o erro de TypeScript sobre um nome que ele não acha, quando é do navegador, do Node, de um JavaScript mais novo ou de um módulo `native:` que não foi importado. Só roda quando há erro.
  - Um nome que não existe em lugar nenhum continua com o texto do TypeScript, que está certo.
- As recusas antigas que só diziam "proibido" agora dizem o que escrever.
- **O que garante por construção.** `strict/library.test.ts` passa pelo compilador todos os valores globais e todos os membros das classes da biblioteca (perto de 400): cada um passa ou diz o que usar. `scripts/support-map.ts` falha se
  uma peça da página de suporte for recusada com mensagem de dentro do compilador ou só do TypeScript. As mensagens: `strict/unknown-names.test.ts` e `strict/lib-members.test.ts`.
- **Custo.** Nenhum no programa: é só verificação de tipos.
- **O que continua.** Erros de tipo do programa saem com o texto do TypeScript, em inglês.

## 679) `Promise.any`, `Promise.withResolvers`, `Map.groupBy`, `m.groups` e `cause` · 2026-12-30 (FEITO)

- `Promise.any` lança `AggregateError` com as razões na ordem da lista; `Promise.withResolvers<T>()` dá a promessa e as duas funções; `Map.groupBy` compara a chave como um `Map` e aceita o que `for...of` percorre.
- `m.groups` de `exec`, `match` e `matchAll`, com ou sem a flag `d`; sem nome no padrão é `undefined`, e um grupo que não participou também.
- **`new Error(m, { cause })` era aceito e perdia a causa, calado.** Agora ela fica no erro. `JSON.stringify` não a mostra, como no Node; **Aberto:** `Object.keys`, `values`, `entries`, `for…in`, o espalhamento e `Object.assign` a listam, e no Node não (lá ela não é enumerável). Escondê-la pede uma marca no erro, lida por todo `Object.keys` de quem usa `cause`. A opção tem de estar escrita na chamada: um objeto feito antes, e a classe do programa que estende um
  erro, são recusados.
- **Quem não usa não paga.** Cada um é um arquivo de runtime posto só quando o programa o chama. Uma função a mais num arquivo que já entra sai se ninguém a cita (§721).
- **O que continua fora.** `m.indices.groups`; os grupos como último argumento da função de `replace`; `Object.groupBy` e `Map.groupBy` sobre um `Map` ou `Set` dão o item com `undefined` no tipo (§643); `cause` numa classe do programa que
  estende um erro: declare um campo.
- Testes, iguais ao Node em O0 e O2: `language_regexp_groups`, `async_promise_any`, `native_map_group_by`, `language_error_cause`.

## 690) Elementos de texto e de estrutura que faltavam, e o que ficou de fora · 2026-12-30 (CORRIGIDO em parte)

- **Entrou.** `abbr`, `bdi`, `data`, `time`, `output`, `q`, `hgroup`, `menu`, `search`; `fieldset` e `button` nascem como no Chrome; `<q>` põe as aspas (“ ” e, dentro de outro, ‘ ’), que `::before`, `::after` e `content: none`
  trocam ou tiram. `title` em `abbr` sublinha com pontos; `value` de `data` e `li` é atributo, não texto. Telas: `fixtures/screens/html-elements`, `html-fieldset`, `html-quotes`.
- **Recusados no tipo, com o que usar no nome da propriedade:** `table`, `tr`, `td`, `th`, `ruby`, `canvas`, `audio`, `video` (`UIRefused` em `jsx-types.ts`).
- **Diferente do Chrome, e não é a folha de nascença:** `code`, `kbd`, `samp` e `pre` não têm fonte de largura fixa, porque o motor não traz uma. Marcador e número das listas: §713.
- **Diferença de meio pixel a um pixel e meio nas aspas com letras dentro.** A tela `html-quotes` usa algarismos. Provável: o Chrome aplica o kerning de um lado a outro de uma fronteira de elemento e o motor
  não; spans escritos à mão, partidos no mesmo lugar, não mostraram a diferença, então a causa não está provada.

## 691) Valores de CSS: o que vale e onde para · 2026-12-30 (CORRIGIDO em parte)

- **Entrou.** `ex` (a altura do `x` da fonte do próprio elemento, também dentro de `calc()`); `sqrt()`, `pow()`, `sin()`, `cos()`, `tan()` em `calc()`; `translate3d(x, y, 0)`; `:dir(ltr)` e `:dir(rtl)`;
  `background-position-x` e `-y`, também depois do atalho `background`. Tela `fixtures/screens/css-values`, fixture `ts_native_ui_scene_html_text_elements`.
- **As funções de números são calculadas quando a folha é lida:** dentro delas cabem números e ângulos; uma medida relativa (`sqrt(1em)`) invalida a declaração.
- **`:dir(ltr)` casa com tudo:** o motor só escreve da esquerda para a direita, e `dir` não é atributo aceito.
- **`translate3d` e `translateZ` com profundidade** continuam fora.
- **`border-radius` com `/`:** o que vem depois da barra é ignorado, e os cantos saem circulares com o raio horizontal. Cantos elípticos pedem oito raios e mudança no desenho.

## 692) `text-align: justify` e `text-align-last` · 2026-12-30 (CORRIGIDO)

- **Entrou.** A linha justificada alarga os espaços até a largura do bloco: texto próprio, através de `span` e caixas em linha, com `text-indent` e sublinhado. A última linha e a que um `<br>` ou `\n` encerra
  seguem `text-align-last` (`auto` = começo). Tela `fixtures/screens/css-justify`.
- **Custo:** quem não usa paga uma comparação por linha; o que cada espaço ganha fica no registro do fragmento (`G_CUT` menor que -1), sem tabela nova.
- **Não estica:** campo de texto e `textarea` (o cursor é posto só pelas letras), `white-space: pre` e `pre-wrap` (os espaços são letras), e a linha cortada por reticências.
- **Também corrigido:** a caixa de um `<br>` é a das letras dele, como no Chrome, e não a da linha inteira.

## 693) Atributos de formulário e de lista: o que tem efeito · 2026-12-30 (CORRIGIDO em parte)

- **Entrou.** `min`, `max` e `step` em `<input type="number">`: as setas para cima e para baixo do teclado andam como o `stepUp()` do HTML e disparam `input` e `change`. Em campo `readOnly` ou desativado não andam.
- **Só com teclado de teclas:** não há os botõezinhos de subir e descer do navegador, e no celular o teclado do sistema não manda essas setas. O valor digitado não é conferido contra `min` e `max`.
- **Recusados no tipo, com o que usar:** `minLength`, `required`, `pattern` (não há validação de formulário: `:valid` e `:invalid` nunca casam); `start`, `reversed` e `type` de `<ol>` e `value` de `<li>` (a lista não desenha número).

## 694) CSS que ficou de fora e por quê · 2026-12-30 (ABERTO)

Tudo abaixo, menos `:has()`, é recusado ao compilar, com o arquivo, a linha e o que usar (§695).

- **`word-spacing`:** o avanço do espaço é guardado por texto, em unidades da fonte, e a largura de um texto é pedida em muitos lugares; somar pixels por espaço pede mudar o registro do texto.
- **`display: contents`:** a árvore de caixas é uma tabela contígua em que o pai de uma caixa é também de quem o filho herda o estilo e para quem o evento sobe; um elemento sem caixa pede separar os dois.
- **`background-attachment: fixed` e `local`:** o fundo parado em relação à tela pede redesenho a cada quadro de rolagem. `scroll`, o padrão, é o que o motor faz.
- **Canto elíptico (`border-radius: 10px / 20px`, ou dois raios num canto):** o quadrado arredondado do desenho tem um raio por canto; antes a metade vertical era descartada.

## 695) CSS que o motor aceitava e ignorava passa a parar a compilação · 2026-12-30 (CORRIGIDO em parte)

- **Entrou.** `check-css.ts` (`ts-native-ui-app`) lê cada folha do app em `readStylesheets`, só na compilação (nada entra no binário), e para com `arquivo:linha: declaração - o que usar` para:
  propriedade que o motor não lê; valor de palavra que o motor não distingue (`display`, `position`, `overflow`, alinhamentos, bordas, texto, flex…); `animation-play-state` diferente de
  `running`, que era lida e nunca consultada; duas animações num elemento; `background-attachment: fixed`/`local`, também dentro de `background`; canto elíptico; `@import`, `@container`,
  `@property`, `@page` e outras regras `@` que eram descartadas.
- **Aceito porque é o que o motor já faz:** `word-spacing: normal`, `float: none`, `resize: none`, `-webkit-font-smoothing: antialiased`, `user-select: none`, `direction: ltr`, palavras
  globais (`inherit`, `initial`, `unset`, `revert`), prefixos de outros navegadores (`-moz-`, `-ms-`, `-o-`) e um `-webkit-` ao lado da propriedade sem prefixo. `-webkit-box-orient: vertical` vale quando a folha tem `-webkit-line-clamp`.
- **Sem caso em `feature-matrix.json`:** a recusa só acontece no build de um app (biblioteca, pelo provider), que a matriz não faz; o teste é `check-css.test.ts`.
- **`style={…}` no TSX:** `display` é recusado no tipo quando não é um valor que o motor distingue (`display: "contents"` aparece no erro como
  `ElementDisplayUseAFragmentForContents`), o que também recusa um `string` solto: o valor tem de ser dito no lugar ou ter o tipo dos valores. `borderRadius: "10px / 20px"` ainda passa,
  e a metade vertical é descartada: recusar a barra num texto pede um tipo de modelo por forma (um a quatro valores, cada um com as unidades), que pesa em toda checagem, e recusaria o
  valor que um tema entrega como `string`. `wordSpacing` e `backgroundAttachment` o tipo já recusava.
- **Não é conferido:** o que vem de `var()` (só o nome é: `display: var(--x)` com `--x: contents` passa e o elemento fica com a caixa); seletor que não casa (`:has()`, pseudo-classe que
  não existe, seletor inválido), que descarta a regra em silêncio; CSS entregue como texto a `createScene`; e, dentro de `@keyframes`, uma propriedade que o motor lê mas não anima. A
  lista de palavras por propriedade foi escrita a partir do passo de estilo: uma propriedade fora dela aceita qualquer valor que gere entrada.

## 696) `overscroll-behavior: contain` e `none` · 2026-12-30 (CORRIGIDO)

- **O que era.** A propriedade não era lida: no fim de uma caixa, a roda e o arrasto passavam para a de fora, e dela para a página.
- **Entrou.** `overscroll-behavior`, `-x` e `-y`, com `auto`, `contain` e `none`. A caixa que rola (`auto`, `scroll` ou `hidden`) e diz `contain` ou `none` num eixo segura nele o gesto e a
  roda, mesmo sem ter o que rolar; `visible` e `clip` não seguram. As de dentro continuam passando para ela. Medido no Chrome 159 com a roda. `contain` e `none` são a mesma coisa: o motor
  não tem o elástico nem o "puxar para atualizar" do navegador, que é o que os separa.
- **Custo.** Dois bits no registro raro do estilo, lidos quando um gesto passa de uma caixa para a de fora e, na montagem, uma vez em cada elemento que nada mais põe na lista das
  caixas que o gesto percorre (uma leitura para quem não tem registro raro). Uma caixa `overflow: hidden` que segura a rolagem entra nessa lista. Nada por quadro, nenhum objeto a mais.
- **Fora:** `overscroll-behavior-block` e `-inline` (recusados ao compilar).
- **ABERTO, de antes:** a rolagem sobe pelos pais na árvore, e no Chrome pelo bloco que contém: num `position: fixed` dentro de uma caixa que rola, a roda no Chrome rola a página, e aqui a
  caixa.

## 700) `[threads] function … is not in the program` com uma tarefa que ninguém usa · 2026-12-30 (CORRIGIDO)

- **Sintoma.** Na 0.0.6-beta, um programa com `background`, `parallel` ou `worker` pode não compilar. Bastava uma função que manda uma tarefa e que ninguém chama, ou
  `(await parallel(lista, (x) => conta(x))).join(" ")`, em que o lowering lê a chamada duas vezes e uma das duas funções da tarefa fica sem uso.
- **Causa.** O corte de declarações sem uso (§673) tira a função, e a lista de tarefas, feita da leitura do código, ainda pedia o assembly dela.
- **Correção.** `threadProgram` recebe os nomes cortados e não os conta como tarefa. Na 0.0.6, `--keep-dead` não contorna (§677).
- **Aberto.** O lowering ainda lê a chamada duas vezes e gera a função repetida. Sem opção nenhuma ela sai do binário; com `--keep-dead` fica, com a cópia da thread.
- **Prova.** `pipeline/unreached-declarations.test.ts` e, na matriz, `native_threads_api`, `native_fs_devices` e `native_threads_top_level_await` (`-O0` e `-O2`).

## 701) Código sem uso fica no binário por ter um nome comum · 2026-12-30 (ABERTO)

- **Sintoma.** Um app que não usa `AppBar` crescia 18 KB (Windows, `-O2`). A função sem uso `controlOf` ficava porque `Screen` tem um método com esse nome (7 KB); um objeto com
  `minimize`, `close` e outros, criado quando o módulo abre, ficava sempre (5 KB).
- **Causa.** O corte de declarações sem uso (§673) compara nomes, não símbolos, e não tira um `const` cujo valor é um objeto com funções.
- **Por ora.** Os nomes da barra são próprios e `appWindow` é um módulo à parte (`ts-native-ui/app-window`): sobrou 1 KB. A correção é do compilador.

## 710) `<select>` abre a lista · 2026-12-31 (CORRIGIDO)

- **O que era.** O `<select>` era uma caixa com o texto do `value`: não abria, e `<option>` e `<optgroup>` não compilavam.
- **Entrou.** A lista é uma caixa do motor dentro do `<select>` (fechada tem altura zero, e é dela que sai a largura), aberta por cima de tudo, embaixo ou em cima conforme o espaço, com
  rolagem. `value`, `defaultValue`, `selected`, `label`, `disabled` (também no `<optgroup>`), `onInput` e `onChange` com `event.value`; setas, Home, End, Enter, Esc, Tab, letra digitada;
  clique fora fecha e não chega ao que está atrás. O rótulo mostrado, a largura e a altura do fechado foram conferidos no Chrome 159 (`fixtures/screens/html-select`).
- **Diferente do Chrome.** A lista aberta é desenhada pelo motor (a do Chrome é do sistema). Enter, espaço e setas num `<select>` fechado abrem a lista, como no Chrome do Mac (no do
  Windows as setas trocam a opção sem abrir). `select > option` e `select > optgroup` não pegam: a lista é uma caixa entre os dois (`select option` pega). O recuo das opções de um grupo é
  de 1,11em (os quatro espaços da Arial); com outra fonte fica até 2px mais largo. Um `<select>` vazio é 3px mais largo.
- **Custo.** O programa do app só chama `useSelects()` quando as páginas citam `<select>` ou `<datalist>` (`showsSelects`). Depois de uma mudança, só o `<select>` em que ela caiu é olhado
  de novo (um teste com 1.000 opções cobra).
- **O que fica em todo app.** O que é do `<select>`, das listas e do `<legend>` entra por registro (`useSelects`, `useLists`, `useLegends`); no motor fica só a chamada a cada um. Num app sem nenhum
  deles (`examples/system`, objeto arm64, `-O2`, com o `<wbr>` e o defeito de §710 juntos) são 45 KB a mais que antes destes elementos: cada chamada a um registro custa uns 400 bytes de código.
- **Junto, um defeito de antes:** um filho que passava a `position: absolute` ou `fixed` por um estado do pai (`.menu:hover .lista`) não saía do lugar em que nasceu, porque o layout não
  passava pelo pai à procura dele. Agora passa.

## 711) `<legend>` na borda do `<fieldset>` · 2026-12-31 (CORRIGIDO)

`<legend>` era recusado por tipo. Agora o que começa o `<fieldset>` fica na borda de cima, aberta atrás dele, do tamanho do que diz, no lugar que `text-align` ou margens `auto`
disserem; o conteúdo vai para baixo dele, em bloco, flex ou grid. O que está nele não fica desligado com o `disabled` do `<fieldset>`. Tela: `html-legend`.

Diferenças para o Chrome:
- Só o primeiro filho vai para a borda (é onde o HTML manda pô-lo). Um `<legend>` em outro lugar é uma caixa comum; o Chrome leva o primeiro que achar.
- Num `<fieldset>` flex que é item de um flex em coluna e diz a própria altura, o Chrome não estica os itens de dentro; o motor estica, como diz o CSS.
- `margin-top` do `<legend>` não conta (como no Chrome); `width: 100%` é do conteúdo do `<fieldset>`, e no Chrome passa um pouco dele.

**Custo numa página sem `<fieldset>`** (10.002 caixas, compilado O2 para macOS, menor de 12 rodadas, máquina ocupada): repintar depois de trocar um texto custa de 2% a 4% a
mais que em `cca8726d` (0,01 a 0,04 ms em 0,75 a 0,88 ms), e não foi criada marca para o `<fieldset>`. Refazer a tela inteira custa 13,1 ms contra 14,9 ms em `cca8726d`; esse ganho
não é do `<legend>`, é da troca da busca de nomes de tag (`hasPlace`, em `tree.ts`).

## 712. `<datalist>` e `<input list>`

O `<datalist>` não aparece na página; um `<input list="id">` de texto mostra as `<option>` dele na lista do `<select>` (`box-tree/select.ts`): ao clicar no campo, ao escrever e
pelas setas. Ficam as que têm no `value` ou no rótulo o que está escrito, sem contar maiúsculas; desligada ou sem valor não é sugestão. Enter ou um clique escrevem o valor
(`onInput` e `onChange`); Esc, Tab, a roda e o toque fora fecham, e o toque fora continua valendo para a página.

Diferenças para o Chrome:
- A lista do Chrome é do sistema, fora da página: a daqui é desenhada na página e herda a família de letra de onde o `<datalist>` está.
- O campo não ganha a seta que o Chrome mostra ao passar o mouse.
- `<input type="range|color|date">` não lê `list`: só os campos de texto.

## 713. Marcadores e números das listas

`ul`, `menu` e `ol` desenham marcador ou número como no Chrome: `list-style-type` (`none`, `disc`, `circle`, `square`, `decimal`, `decimal-leading-zero`, `lower-alpha`, `upper-alpha`,
`lower-roman`, `upper-roman` e os `-latin`), `list-style-position`, o atalho `list-style`, `start`, `reversed` e `type` no `<ol>`, `value` e `type` no `<li>`. Cada `<li>` que é item de lista
tem uma caixa a mais para o marcador (a do número tem ainda o texto). Com `list-style: none` a caixa não é criada; se um estilo mostrar o marcador depois, ela nasce nessa hora, e daí em
diante todo `<li>` da tela a tem. Os números saem de `box-tree/ordinals.ts`, que só entra no app com `ul`, `ol`, `li`, `menu` ou `list-item` (`showsLists`, `useLists`) e só roda quando
itens entram, saem, mudam de ordem ou de estilo. Um `<li>` com outro `display` não tem a caixa. Tela `fixtures/screens/html-lists`.


Diferenças para o Chrome:
- Não há `::marker`, `list-style-image` (só `none`), texto em `list-style-type` nem `counter()`; `<div style="display: list-item">` não ganha marcador, só o `<li>`.
- `type` no `<ul>` é recusado no tipo (obsoleto no HTML). `start` e `reversed` são valores simples, não `Signal`.
- O avanço do marcador de dentro (`inside`) usa a subida da Roboto; em outra família pode diferir em 1 px.
- O número conta só os itens filhos diretos da lista: um `<li>` dentro de um `<div>` dentro do `<ol>` não é numerado.

## 714. `<wbr>`

Um `<wbr>` é um lugar onde a linha pode quebrar: não ocupa nada, e, como no Chrome, vale também dentro de `white-space: nowrap` e `pre` (a especificação do CSS não o pede).
Tela `fixtures/screens/html-wbr`.

- Um `<wbr>` filho direto de um flex em coluna tem aqui altura zero (o `gap` conta dos dois lados); o Chrome dá a ele a altura de uma linha.
- **Aberto, achado ao fazer o `<wbr>`:** sem letras do sistema (o caso do motor no Bun e do Windows), o espaço de largura zero (U+200B) escrito no texto ocupa a largura de um `?` (7,6 px em 16 px).

## 702) Ícones de fonte: `@font-face` só lia TTF, e `content: "\e900"` saía `?` · 2026-12-31 (CORRIGIDO)

- **O que era.** WOFF e WOFF2 paravam a compilação, `src` com lista usava o primeiro arquivo, e uma fonte do app só levava os 244 pontos comuns: um ícone nunca chegava ao programa.
- **Entrou.** TTF, WOFF e WOFF2, a escolha do `src` como no navegador, e os ícones que o app cita, no código ou no CSS (`TS_NATIVE_UI_TEXT_FLOW.md` §5). O CSS das bibliotecas entra como
  está: `text-rendering`, `speak` e `font-feature-settings: "liga"` são aceitos, e de um CSS em `node_modules` só conta a regra cujas classes o app usa.
- **Custo** (O2, M1, por letra): medir um texto comum 8,61 -> 8,64 ns e pintar 40,90 -> 40,89 ns; um texto de símbolos (setas, •) ficou mais rápido, 13,5 -> 10,0 e 54,5 -> 46,5 ns, porque
  a tabela por ponto trocou uma busca.
- **Limite.** O ícone cujo código só existe em dado, ou só é citado por um pacote de `node_modules`, não é visto na compilação. Uma fonte só de ícones leva junto o ASCII do Roboto que
  lhe falta (5 KB), como já era.
- **Prova.** `icon-fonts.test.ts`, `ts_native_ui_scene_icon_font` e a tela `fixtures/screens/icon-fonts` contra o Chrome.

## 703) Ícone de fonte pelo nome (`home` com Material Icons) saía escrito · 2026-12-31 (CORRIGIDO)

- **O que era.** O motor não lia ligaduras: `<i class="material-icons">home</i>` mostrava quatro letras vazias ou do Roboto.
- **Entrou.** As ligaduras das fontes de ícones, só dos nomes que o app cita, com `letter-spacing`, `font-variant-ligatures`, `font-variant` e `font-feature-settings` como no Chrome
  (`TS_NATIVE_UI_TEXT_FLOW.md` §5).
- **Limites.** Nome que só chega por dado não entra. Fonte de texto fica sem ligaduras (`fi`). Num campo de texto o nome aparece letra por letra, e o Chrome mostra o ícone.
  `text-rendering: optimizeSpeed` é recusado: no Chrome ele também desliga as ligaduras.
- **Prova.** `icon-fonts.test.ts` (a tabela do Chrome), `ts_native_ui_scene_icon_font` (troca de estilo e de nome com o app aberto) e a tela `names` de `fixtures/screens/icon-fonts`.

## 704) `@font-face` da mesma face em vários arquivos (`unicode-range`) usava só o último · 2026-12-31 (CORRIGIDO)

- **O que era.** Dos blocos de mesma família, peso e estilo valia o último, e `unicode-range` era ignorado: com o CSS do Google Fonts copiado para o app, `ł` ou o latim inteiro saíam em Roboto.
- **Entrou.** Os arquivos viram uma fonte só na compilação (`TS_NATIVE_UI_TEXT_FLOW.md` §5). Dois blocos sem `unicode-range` também: o segundo vale primeiro, e o que ele não tem vem do
  primeiro, como no Chrome. No motor nada mudou.
- **Limites.** Uma linha com `line-height: normal` não cresce pela letra de um arquivo mais alto. Numa cena de teste (`scene.fonts`), que recebe a fonte já gravada, vale o último bloco. A faixa entra inteira no programa, uns 200 bytes por letra: uma de chinês são megabytes.
- **Prova.** `icon-fonts.test.ts` e a tela `ranges` de `fixtures/screens/icon-fonts`.

## 705) `text-transform` que chega ou sai por um estado (`:active`, `:hover`) não refazia o texto · 2026-12-31 (CORRIGIDO em 2027-01-01)

- **O que era.** `.item:active { text-transform: uppercase }`: ao apertar, o texto seguia como estava, com a largura de antes. A troca por estado refaz só o estilo, e as letras já transformadas
  ficavam. Por classe (sinal, `computed` ou componente que roda de novo) o texto já mudava.
- **A repetição antiga estava errada.** Ela usava uma função em `className`, que não compila (§715). Foi vista no Bun, que não confere tipos: a função era ignorada, e por isso a classe não mudava.
- **Entrou.** Quem muda de estilo por estado refaz as letras a partir do que o app escreveu, que só é guardado para os textos que aparecem em outra forma
  (`letter-case.ts`). Esse código só entra no app que diz `text-transform` no CSS, num estilo ou num pacote.
- **Custo.** macOS arm64, `-O2`: quem não a usa leva 552 bytes do ponto de ligação em 7,9 MB de código, nenhuma instrução a mais por texto e umas 4 por nó que muda de estado. Quem a usa leva 4,8 KB.
- **Prova.** `ts_native_ui_scene_text_case` e `states.test.ts`, que compara 1.000 árvores ao acaso com a página feita do zero.

## 706) `<button>` com `display: flex` ou `block` e largura automática ocupava a linha toda · 2026-12-31 (RESOLVIDO em 2027-01-01)

- **Repetição.** `<div style={{ width: 336 }}><button style={{ display: "flex" }}>Go</button></div>`: o botão saía com 336 px. No Chrome, um botão de largura automática tem a largura do que
  há nele, também com esses dois. O mesmo valia para `<select>` e para `<input type="date">` e `type="time"`.
- **Correção.** `writeBox` (`styles.ts`) dá a esses controles `fit-content` quando são blocos e não são itens. Item de flex ou grade continua esticando. Testes: telas `html-select` e `html-date`.

## 707) No celular, a barra dentro de um modal de tela cheia sai mais escura atrás do relógio · 2026-12-31 (ABERTO)

- **Repetição.** Num `<dialog>` modal que cobre a tela (ou no `openWindow`, que no celular é um), um `<AppBar>`, com `system` ou sem: a faixa atrás do relógio sai 10% mais escura que a barra
  (vermelho 227 em vez de 253).
- **Causa.** `barStrips` acha a barra do modal e depois escurece as duas faixas com o `::backdrop`, que está atrás dela.
- **Por ora.** `::backdrop { background: transparent }` nesse modal.

## 708) `<AppBar system>`: o que não foi visto em janela, e as janelas de `openWindow` · 2026-12-31 (LIMITE)

- **Visto em janela.** macOS e Windows 11: cor escura, cor clara, título, troca por estado, e ida e volta com o `<AppBar>` comum.
- **Não visto em janela.** Windows 10, iPhone e Android. No celular há só a faixa conferida no Bun (`system-bar.test.ts`).
- **Windows 10.** Trocar entre clara e escura com a janela aberta pode só aparecer quando ela for ativada de novo.
- **`openWindow` no computador.** Vale só a primeira janela. Um `<AppBar system>` dentro de outra não ocupa lugar e não pinta nada: a barra dela é a do sistema, com o `title` das opções.
  No celular a janela é um modal da página, e a cor vale enquanto ele está aberto.

## 715. `className={() => sinal.get()}` · 2026-12-31 (NÃO É DEFEITO, revisto em 2027-01-01)

Uma função num atributo que não é evento não compila: `TS2322`, o atributo pede um valor ou um sinal. É assim também no React. A nota antiga veio de um teste no Bun, que não confere tipos.
O que reage: o sinal (`className={classe}`), `className={computed(() => up.get() ? "up" : "")}`, ou ler o sinal no componente.

## 716) `<input type="date">` e `type="time"`: o que difere do navegador · 2026-12-31 (ENTROU)

- **Só o tipo escrito no código é visto.** O que desenha a data entra no app que tem `type="date"` ou `type="time"` escrito. Com `type={tipo}` o campo é um campo de texto comum. A busca é por texto: um `type: "date"` em outra coisa, num arquivo que também diz `input`, traz o código sem precisar.
- **Sem seletor do sistema:** o calendário e as colunas são do motor, iguais em todas as plataformas. O do Chrome é nativo, e por isso só o campo fechado é comparado com ele.
- **Idioma:** o do sistema entre os que o app cita em `Intl`/`toLocale…`. Um app que só cita `"en-US"` mostra datas em inglês num aparelho em português.
- **Escolhas diferentes do Chrome de computador:** o clique em qualquer ponto do campo abre (não só no ícone); Enter abre em vez de enviar o formulário; Tab sai do campo em vez
  de andar pelas partes; Home e End trocam de mês no calendário; escolher a hora nas colunas preenche o minuto que falta.
- **Não entrou:** `step` (recusado nos tipos; o teclado anda de um em um), segundos (um `value` com eles é aceito e eles não aparecem), `datetime-local`, `month`, `week` e `required` (recusado
  nos tipos, como nos outros campos).
- `ntuiInputSetValue` não escreve num campo destes: o valor é o `value` do app ou o que a pessoa escreveu.
- Contra o Chrome, um campo com fonte maior fica 1,7 px mais largo (193,7 para 192 na tela `html-date`; registrado em `scripts/ui-chrome.known.json`).

## 720) `import fs from "native:fs"` trazia o módulo inteiro · 2026-12-31 (CORRIGIDO)

- **Sintoma.** `fs.readFileSync` pelo objeto padrão pesava 1,36 MB (macOS arm64, `-O2`); a mesma leitura com `import { readFileSync }`, 0,80 MB.
- **Causa.** O objeto padrão cita todas as funções do módulo, e o corte por alcance as via em uso.
- **Correção.** `features/module-members.ts` lê o que o programa inteiro pega de cada objeto. Se todo uso é por membro (`fs.nome`, `fs["nome"]`, desestruturado), o objeto nasce só com esses
  membros, e os módulos do runtime que os outros pediam não entram. Vale para `import x from` e `import * as x from`. Que o membro é a exportação de mesmo nome quem diz é o tipo do módulo
  (`readFileSync: typeof readFileSync`): não há lista de nomes.
- **Fica inteiro**, em todos os arquivos, quando algum o passa adiante, escreve nele, o reexporta ou o pega por outro caminho (`{ default as x }`); e no modo ao vivo, em que a próxima versão
  de um arquivo pode ler outro membro.
- **Onde não há ganho.** `path` e `os` já pesavam o mesmo dos dois jeitos. `assert` e `process` ficam como estavam: o tipo deles não diz que o membro é a exportação.
- **Medido** (antes → depois, KB, `-O2`): `fs` macOS 1.359 → 796, Android 1.955 → 1.409, Windows 2.327 → 1.769; `crypto` 1.557 → 1.491, 2.065 → 2.026, 2.482 → 2.434; `util` 664 → 631,
  999 → 961, 1.259 → 1.216.
- **Prova.** `features/module-members.test.ts` e, na matriz, `module_native_object_members` (`-O0` e `-O2`).

## 721) No Windows e no Android ia o runtime inteiro de cada módulo usado · 2026-12-31 (CORRIGIDO)

- **Sintoma.** Um programa que lê um arquivo pesava 1.769 KB no Windows e 1.409 KB no Android; no macOS, 796 KB.
- **Causa.** O corte de declarações sem uso (§673) só valia para os nomes do programa. O que sobrava do runtime dependia do corte no assembly, que só roda onde o compilador liga o
  binário: nos outros dois o `.s` sai com tudo.
- **Correção.** `stripUnreachedDeclarations` olha também o que o runtime declara. Continua fora do corte o que é chamado de fora do TypeScript: função com `@abi` ou `abi.c`, de FFI ou exportada
  pela biblioteca. O que só o emissor chama está no mesmo arquivo: `CALLED_BY_EMITTER`, `CALLED_FOR` (por uma operação: `x **= 2`, `bytes[i] += 1`, `bytes[i]++`) e `ofSchema` (as duas
  funções de cada `JSON.parse<T>`).
- **O que o host de uma biblioteca procura por nome** (`dlsym`, `GetProcAddress`) e não é `abi.c` fica dito em `calledByHost`, na feature dona da função (hoje, só `native:timers`).
  `pipeline/host-names.test.ts` lê os nomes que o código do repositório procura e falha se um deles puder sair. Host de fora do repositório: `abi.c`.
- **Se o corte errar, a compilação para** com o nome da função, no produto e não só no teste (`llvm/emitter/program-functions.ts`): quando o emissor cita a função, pergunta se ela existe, a
  chama pelo símbolo ou pega o endereço dela. `NTSC_KEEP_DEAD=1` desliga o corte.
- **Medido** (antes → depois, KB, `-O2`): um programa de terminal com arquivo, hash, data, JSON e `Map`: Windows 3.355 → 2.146, Android 2.781 → 1.695, macOS 2.136 → 1.491. `fs.readFileSync`:
  1.769 → 1.140, 1.409 → 843, 796 → 747. `console.log("ola")` não muda. `examples/threads`, com janela: 12.259 → 11.986, 9.985 → 9.767, 9.813 → 9.585.
- **ABERTO.** Num app de UI o ganho é pequeno: `_main` e os dados citam quase tudo. Tirar também as constantes que não são só um valor daria no máximo 0,2 % do assembly a mais, e uma delas
  pode ter efeito ao ser criada: ficou de fora.
- **Prova.** `pipeline/unreached-declarations.test.ts` e `pipeline/host-names.test.ts`.

## 730) Tabelas: `table`, `thead`, `tbody`, `tfoot`, `tr`, `th` e `td` · 2026-12-31 (CORRIGIDO)

- **O que era.** Os elementos eram recusados pelos tipos e `display: table` parava a compilação.
- **Entrou.** Os elementos e os `display: table*`, com o layout do Chrome 159: largura automática das colunas (mínimo, `%`, px e o que sobra), `border-spacing`, `vertical-align`, altura de
  linha, grupo e tabela, linhas e células que ninguém escreveu, tabela em linha e tabela dentro de tabela. `table-layout.ts` e `table-styles.ts`; tela `fixtures/screens/html-table`.
- **Como.** As caixas são as mesmas das outras (`F_TABLE`, e a parte em `S_PART`); as colunas são números na pilha do layout, refeitas quando a tabela é arrumada. A célula é medida uma vez e o
  `vertical-align` só a desce, sem arrumar o conteúdo de novo.
- **Custo.** Quem não tem tabela não leva os dois arquivos: o programa do app só chama `useTables()` quando o CSS ou as páginas citam uma (`showsTables`). Trocar o texto de uma célula sem mudar o
  que a coluna pede arruma a célula e a linha; se muda, mais a tabela e, só se a largura da coluna mudar, as células dela. A folha padrão das tabelas também só entra com `useTables()`.
- **Tabela de uma biblioteca do npm.** Saía em blocos, sem aviso: só o texto do app era lido. Agora a compilação lê também os pacotes que o app declara, importa e que dizem no `package.json`
  usar a UI ou o React (`packageSources`), sem resolver `import`. Basta um arquivo do pacote ter uma tabela, mesmo que o app não use aquele componente. O `<select>`, o `<datalist>`, as listas e o `<fieldset>` são achados pelo mesmo caminho. Prova: `program.test.ts`.
- **ABERTO:** a tabela que está só numa pasta ao lado do app (`../comum`), ou num pacote que não declara a UI, ainda sai em blocos. Contorno: citar `display: table` no CSS. O mesmo vale para o `<select>`, as listas e o `<fieldset>`: contorno, citá-los numa página.
- **ABERTO:** com `border-spacing`, o fundo de `tr` e de grupo é pintado nas células, que é onde o Chrome o mostra. Fica diferente quando ele é um gradiente, quando a célula tem `border-radius` e
  numa célula que ninguém escreveu.
- **ABERTO:** partes sem uma tabela em volta. Uma linha ou um grupo num bloco comum é uma tabela sozinha, como no Chrome (`display: block` no `<table>`), mas duas linhas vizinhas não dividem as
  colunas, e uma célula num bloco é um bloco. Contorno: `display: table` na caixa em volta.

## 731) Tabelas: `colSpan`, `rowSpan`, `caption`, `colgroup`, `col` e `table-layout: fixed` · 2026-12-31 (CORRIGIDO)

- **Entrou.** Os atributos e os elementos acima e `caption-side`, medidos no Chrome 159 caso a caso: `fixtures/screens/html-table-spans`, 50 tabelas, cada uma com o nome do que mostra.
- **Como.** Quantas colunas e linhas uma célula ocupa mora no registro de estilo dela, numa variante como a de `rows` e `cols` do `textarea` (`SPANS`). As colunas perguntam às células de uma, de duas,
  de três..., e o que falta para uma célula larga se reparte como a largura de uma tabela. A altura das células de várias linhas só entra depois das linhas, das que ocupam menos para as que ocupam mais.
- **`col`.** Tem caixa, como no Chrome, e o fundo dela é pintado em cada célula que começa nela. A legenda fica fora da borda e do fundo da tabela, e a altura da tabela não a conta.
- **ABERTO:** no Chrome a legenda também centra um bloco mais estreito que ela (`text-align: -webkit-center`); aqui só o texto e o que está na linha. Contorno: `margin: 0 auto` no bloco.

## 732) Tabelas: `border-collapse: collapse` · 2026-12-31 (CORRIGIDO)

- **O que era.** O valor parava a compilação.
- **Entrou.** A regra do W3C para a borda que vence (`hidden`, a mais larga, o estilo, e célula, linha, grupo, coluna e tabela, nesta ordem) e a pintura do Chrome 159 nos cantos e nas bordas
  translúcidas. Como no Chrome, `inset` conta e se pinta como `ridge`, e `outset` como `groove`. Tela `fixtures/screens/html-table-collapse`, 48 tabelas.
- **`content-box`.** Um `div` com `display: table` e `width: 100px` tem 100 px mais a metade de fora das bordas, como no Chrome (`<table>` nasce `border-box` e não soma). Só a grade
  sabe quanto é, então `usedWidth` e `resolveTall` perguntam à tabela (`beyond`).
- **Como.** Uma tabela tem uma grade de arestas no mesmo lugar das grades de `display: grid`. Ela guarda de que veio (as bordas, os vãos e o lugar de
  cada parte) e só é refeita quando isso muda: trocar um texto não a refaz. O estilo da célula não muda: ela veste metade das bordas vencedoras enquanto é
  medida, num registro emprestado. Só as linhas com uma largura que mudou são arrumadas de novo.
- **ABERTO, custo:** alargar uma coluna de 1.000 linhas com `collapse` leva de 15 a 20 ms no programa compilado para o Mac, contra 2 a 3 ms sem `collapse` e 6 ms do mesmo código no Bun. A grade não é refeita; a
  diferença entre o compilado e o Bun ainda não tem causa medida. Trocar o texto sem alargar leva menos de 0,05 ms.
- **ABERTO:** as marcas de uma borda `dotted` ou `dashed` entre células ficam a até uma marca das do Chrome (`3px dotted`: 5 pontos lá, 6 aqui).
- **ABERTO:** o que passa da célula fica por baixo da borda; uma transição de borda pula para o fim; uma tabela só com
  texto, sem célula, e uma célula dentro de `display: contents` não mostram borda.

## 740) `Intl.NumberFormat`: o que entrou e o que não entra · 2026-12-31 (ENTROU)

- **Entrou, igual ao Node nas fixtures.** `new Intl.NumberFormat(idioma, opções)` com `format`, `formatToParts` e `format` lido como função (`lista.map(moeda.format)`). Idiomas: `pt-BR`,
  `pt-PT`, `es`, `en-US`, `en-GB`, `pt` e `en`. Opções: `style` (`decimal`, `currency`, `percent`), `currency`, `minimumIntegerDigits`, `minimumFractionDigits`, `maximumFractionDigits`,
  `useGrouping`, `signDisplay`, `notation: "compact"`. `toLocaleString` de número usa o mesmo formatador e ganhou as mesmas opções, o espanhol e as moedas da ISO 4217 em uso.
- **Só entra no programa o que ele cita.** Idioma e moeda precisam estar escritos na chamada ou no tipo (`"pt-BR" | "en-US"`), e as opções, na própria chamada. Outro idioma, moeda ou opção é erro ao compilar.
- **Sem idioma** (`new Intl.NumberFormat()`): vale o do sistema, entre os que o programa cita. Se ele não está entre eles, vale outro da mesma língua (`pt-PT` para `pt-BR`), e depois o primeiro que o
  programa cita. No Node seria sempre o do sistema. `toLocaleString()` de número continua a exigir o idioma.
- **Recusado:** `style: "unit"`, `notation: "scientific"` e `"engineering"`, `compactDisplay: "long"`, `percent` junto de `compact`, `maximumSignificantDigits`, `currencyDisplay`, `resolvedOptions`, `formatRange`,
  `supportedLocalesOf`, e as moedas em que Node e Bun discordam das casas (COP, HUF, IDR).
- **`format` só recebe `number`.** O do JavaScript aceita texto e `bigint`.
- Testes: `language_intl_number`, `language_number_locale`; recusas em `features/intl/intl.test.ts`.

## 741) `Intl.DateTimeFormat` e `toLocaleDateString("pt-BR", …)`: o que entrou e o que não entra · 2026-12-31 (ENTROU)

- **Entrou, igual ao Node nas fixtures.** `new Intl.DateTimeFormat(idioma, opções)` com `format`, `formatToParts` e `format` lido como função, e `toLocaleString`, `toLocaleDateString` e
  `toLocaleTimeString` de `Date` com idioma e opções, pelo mesmo caminho. Opções: `dateStyle`, `timeStyle` (`medium` e `short`), `weekday`, `year`, `month`, `day`, `hour`, `minute`, `second`, `hour12` e
  `timeZone`. Os idiomas, e o que vale sem idioma, são os do §740.
- **`timeZone`** é o nome da base IANA (`America/Sao_Paulo`), `UTC` ou uma distância (`-03:00`), e pode ser um valor do programa. As regras são as do sistema, lidas no primeiro uso: `/usr/share/zoneinfo` no
  Linux, no macOS e no iOS, a base `tzdata` do Android e a ICU do Windows (10, versão 1903, ou mais novo). Nada delas vai no binário. Nome que o sistema não tem dá `RangeError`, como no Node: num Linux
  sem o pacote `tzdata`, isso é qualquer nome fora `UTC` e as distâncias.
- **A regra é a da base do sistema, não a do Node.** Onde um país mudou o horário depois da base do Node os dois divergem: medido em `Africa/Casablanca`, com a base 2026f no macOS e 2025c no Node 22.
- **Recusado ao compilar:** `timeStyle` `full` e `long` e `timeZoneName` (levam o nome do fuso), `hourCycle`, `dayPeriod`, `era`, `fractionalSecondDigits`, `calendar`, `numberingSystem`, `resolvedOptions` e `formatRange`.
- `toLocaleString()` e os outros dois **sem nenhum argumento** continuam a responder em en-US, em qualquer sistema. Com o idioma escrito, o texto é o dele.
- Escreva o nome do fuso com as maiúsculas da base: o Node aceita `america/sao_paulo`, e aqui dá `RangeError` (`America/sao_paulo` depende do sistema de arquivos).
- Testes: `language_intl_date`; recusas em `features/intl/intl.test.ts`.

## 742) `Intl.PluralRules`, `Intl.RelativeTimeFormat` e `Intl.ListFormat`: o que entrou e o que não entra · 2026-12-31 (ENTROU)

- **Entrou, igual ao Node na fixture.** `PluralRules` com `select` e `type` (`cardinal`, `ordinal`); `RelativeTimeFormat` com `format`, `formatToParts`, `numeric` e `style`; `ListFormat` com `format`,
  `formatToParts`, `type` e `style`, com a troca do espanhol (`padre e hijo`, `siete u ocho`). Os idiomas, e o que vale sem idioma, são os do §740.
- **Recusado ao compilar:** as opções de casas do `PluralRules` (a categoria é a do número com até três casas), `selectRange`, `resolvedOptions`, `supportedLocalesOf`, ler `format` ou `select` como função, e
  dar ao `ListFormat` o que não é lista (escreva `[...valores]`).
- **Meio exato na quarta casa:** `RelativeTimeFormat` arredonda como o `NumberFormat` e como a ECMA-402 (`295.0005` é `295,001`); o Node escreve `295`, porque a ICU ali arredonda o meio para o par.
- **De 10^18 em diante** a categoria é a do número inteiro. A ICU só olha os últimos 18 algarismos, e o Node escreve `1.000.000.000.000.000.000.000 segundo`; aqui é `segundos`.
- Testes: `language_intl_words`; recusas em `features/intl/intl.test.ts`.

## 743) `Intl.Collator` e `Intl.DisplayNames`: o que entrou e o que não entra · 2026-12-31 (ENTROU)

- **Entrou, igual ao Node na fixture.** `Collator` com `compare`, também lido como função (`nomes.sort(ordem.compare)`), `sensitivity` e `numeric`: é a ordem do `localeCompare` (§522), e em espanhol o ñ é
  uma letra entre o n e o o, também em `a.localeCompare(b, "es")`. `DisplayNames` com `of`, `type` `region`, `currency` e `language`, e `fallback`. O programa leva só a lista do idioma e do tipo citados.
- **Recusado ao compilar:** as outras opções (`usage`, `caseFirst`, `ignorePunctuation`; `style`, `languageDisplay`), os outros `type`, `resolvedOptions`, `supportedLocalesOf`, `of` lido como função,
  `localeCompare` entre `"es"` e outro idioma escolhido em execução (use `new Intl.Collator(idioma)`), e as classes `Intl.Segmenter`, `Intl.DurationFormat` e `Intl.Locale`.
- **Código em minúscula:** `of("br")` de região é `Brasil`, e o código sem nome volta em maiúscula, como diz a ECMA-402 e faz o Bun. O Node só acha a região em maiúscula, e devolve o código como veio.
- **O código de uma língua** é língua, escrita e região: `pt`, `pt-BR`, `zh-Hans`, `zh-Hans-CN`. Com mais do que isso (`ca-valencia`), dá `RangeError`; o Node escreve `catalão (valenciano)`.
- **Sem nome aqui, com nome ou outro código no Node:** `und` (o Node escreve `root`); região de um país que se dividiu depois da língua (`uz-SU`), que sai como `uzbeque (SU)`; região em número que tem letras
  (`pt-076`); e o código antigo de uma língua sem nome (`aam`, que o Node troca por `aas`).
- **Tempo**, ordenando 10.000 nomes (Mac com carga 7, O2, mínimo de 5 rodadas; Node entre parênteses): português 27,7 ms (22,4), espanhol 31,5 (22,9). Só com letras sem acento, 22,3 (12,6) e 30,3 (15,0); em instruções, que não
  dependem da carga, o programa em espanhol gasta 9% mais que em português. Os dois idiomas usam o atalho das letras simples, e o resto é de `__ntsc_string_locale_compare`: três chamadas ao código `raw`, cada uma com umas 190 instruções de conversão, e
  somas de endereço feitas como número comum. Vale também para o `localeCompare`.
- Testes: `language_intl_names`; recusas em `features/intl/intl.test.ts`.

## 744) Foco, colunas da hora e lista longa do `<select>` ao toque · 2026-12-31 (RESOLVIDO)

- **O campo não perdia o foco.** `Screen.up` só tirava o foco sobre o vazio (nó 0) ou sobre um elemento com lugar. Sobre um texto ou uma caixa que não ouve nada, o toque acabava antes, e o host do
  Android ainda mostrava o teclado de novo. Só com o dedo: o mouse decide ao apertar, e os testes usavam o mouse.
- **As colunas da hora não andavam**, com o dedo nem com a roda: a busca de quem rola começava no elemento do app, e pulava as caixas que o campo faz para si. Agora começa na caixa mais próxima (`Screen.under`).
- **Um `<select>` mais longo que a janela não rolava**, nem pelo teclado: a lista nascia fechada, sem lugar na árvore, e abrir não lhe dava um. Com `overscroll-behavior: contain` ela tem lugar desde o começo.
- **Escolhida a hora, as colunas voltavam ao começo** quando o app guardava o valor e a tela era escrita de novo (`Dates.keepColumns`).
- Testes: `screen.test.ts`, `dates.test.ts`, `select.test.ts` e a fixture `ts_native_ui_scene_date`.

## 745) `<img src="data:image/png;base64,…">` não aparecia · 2026-12-31 (RESOLVIDO)

- A política de origem aceita `data:` até 4 MiB, mas só o SVG tinha quem o abrisse: PNG, JPEG e os outros eram procurados como arquivo do app, com o endereço inteiro no lugar do caminho, e o `<img>` ficava vazio.
- Agora `PictureReader.read` tira os bytes do endereço (`ntuiImageDataUrlBytes`) e os dá ao decodificador do sistema, como os que vêm da rede. O app não precisa da parte da rede.
- **Fora:** uma imagem que não é SVG com o conteúdo em `%XX`, sem `;base64`. Falha e mostra o `alt`.
- Teste: `ts-native-ui-gpu/src/quad-pictures.test.ts`.

## 746) O andamento da compilação: o que a linha não mostra · 2026-12-31 (LIMITE)

- `ts-native` e `ntsc` dizem a etapa, a porcentagem e o tempo de uma compilação ([HOT_RELOAD.md](./HOT_RELOAD.md), "O andamento da compilação"). O compilador ocupa o processo inteiro: em `build` e `run` o relógio só anda quando
  uma etapa avança, e para enquanto o sistema monta e liga. No `dev` ele não para, porque quem desenha é outro processo.
- A porcentagem vem da última compilação igual. Na primeira não há; com o computador mais ocupado do que da outra vez, ela anda mais devagar; com menos coisa a fazer (montagem já guardada), ela salta.
- **Fora da linha:** o que vem depois do compilador (o programa da janela no Mac, `codesign`, Gradle, instalar no aparelho) e o `ts-native build` de biblioteca fora de um terminal.

## 747) `import { Tipo }` sem a palavra `type` era recusado · 2026-12-31 (RESOLVIDO)

- `import { Item } from "./tipos"`, com `Item` uma `interface`, parava em `binding de import não resolvido`, e o `tsconfig` publicado exigia `import type` (`verbatimModuleSyntax`).
- **Sai do programa** o nome sem valor (`interface`, `type`, inclusive por reexport: `export { Item } from`) e o que o arquivo só escreve em tipos, mesmo sendo uma classe. `import type` continua valendo.
- **Os efeitos do módulo** seguem o TypeScript comum: arquivo de que só vêm tipos não entra no programa e não roda. Quem precisa que ele rode escreve `import "./arquivo"`.
  A diferença: um `import { nome }` que o arquivo **nunca menciona** ainda carrega o módulo, para não mudar os programas de hoje; o TypeScript o tiraria.
- O que um app pode sentir: um módulo que só rodava por causa de uma classe usada como tipo, sem `import type`, deixa de rodar.
- **Fora:** um módulo `native:` importado só por tipos sem a palavra `type` ainda conta como usado (a permissão de rede do Android, por exemplo).
- Testes: `module_erased_names`, `runtime/module-p1.test.ts`.

## 748) Importar `yup` derrubava o compilador · 2026-12-31 (RESOLVIDO)

- Um pacote CommonJS que lê o próprio `module.exports` dá uma propriedade cuja declaração é o arquivo, e arquivo não tem pai: `isOfMatch` (`features/regexp/match-members.ts`) lia `parent.kind`.
- Agora o pacote recebe a mensagem de fork, com o que o impede, como `dayjs`. `yup` continua sem compilar: é JavaScript com `any`.
- Teste: `strict/package-report.test.ts`.

## 749) O erro da leitura tipada de JSON não dizia o campo · 2026-12-31 (RESOLVIDO)

- `JSON.parse<T>`, `jsonReader<T>` e o axios recusavam certo e diziam só `native:json parse invalid number`. Agora dizem o caminho, o esperado e o que veio:
  `itens[3].preco: esperava número, veio texto`; `itens[3].preco: campo obrigatório ausente, esperava número`; `raiz do JSON: esperava objeto, veio lista`.
- **`null` em `campo?: T` continua recusado**, com a sugestão de declarar `| null`.
- **Nada do conteúdo entra na mensagem.** Do que veio, só o tipo. Uma chave só aparece se é nome de campo de um tipo que o programa lê; as outras (as de um `Record`, que podem ser
  um CPF, e a de um campo a mais) saem como `[chave]`: `precos[chave].valor`.
- **Quem lê sem erro não paga:** o caminho não é guardado durante a leitura; quando algo falha, o texto já lido é percorrido de novo até ali (`__ntsc_json_path_to`).
  Medido em O2 com um pedido de 200 itens: 0,4% menos instruções e a mesma memória. Um programa sem leitura tipada sai com o mesmo assembly de antes. Um com leitura tipada cresce uns 10 KB, mais o que cada forma pede.
- Texto que não é JSON tem a mensagem do `JSON.parse` sem tipo (`Unexpected end of JSON input`, `Unexpected token in JSON at position 9`).
- **Muda para quem trata o erro:** toda recusa é `SyntaxError` (a de campo ausente era `Error`), e o texto da mensagem é outro. A do `AxiosError` termina com a do leitor.
- Testes: `native_json_typed_paths`, `native_json_typed_keys`, `npm_axios_own`.

## 750) `valor as Tipo`, com `valor: object`, compilava sem prova · 2026-12-31 (RESOLVIDO)

- Só `unknown` e `any` eram recusados. De `object`, a conversão passava, e ler o campo que faltava dava `NaN` ou parava o programa.
- **Recusado** (`strict/unproven-cast.ts`): a origem não promete nada (`object`, `{}`) e o destino pede mais que isso; também quando ela é uma parte da união (`object | null`) ou o que uma
  lista ou um genérico guarda (`object[]`, `Map<string, object>`). `{} as Item` entra na regra se `Item` tem campo obrigatório.
- **Continua valendo:** converter para um tipo mais largo, `as const`, e o que o verificador já sabe depois de `in`, `instanceof` ou `typeof`.
- **O que escrever no lugar:** guardar o valor já com o tipo dele (uma `interface`, uma união, um genérico `<T>`), ou estreitar antes de ler.
- **Fora, por decisão:** a conversão entre tipos que prometem algo (`Forma as Quadrado`, `string as "a" | "b"`) ainda passa sem prova. Recusá-la hoje pegaria 67 lugares dos nossos pacotes, 57 deles em
  `native-webgpu`, e 21 das fixtures. Também passa `object` para um tipo só de campos opcionais, que o TypeScript aceita até sem `as`.
- Testes: `strict/unproven-cast.test.ts`, `language_unproven_cast_negative`.

## 751) Parâmetro de rota só chegava com seis nomes, e sem decodificar · 2026-12-31 (RESOLVIDO)

- `RouterParams` tinha `id`, `slug`, `tab`, `value`, `name` e `query`; qualquer outro, como o da pasta `[terminalId]`, sumia calado. `Jo%C3%A3o` chegava assim mesmo.
- **Agora** qualquer nome chega, do caminho ou da consulta, decodificado (`router.ts`). O malformado chega como foi escrito, sem erro.
- **Muda para quem já usa:** um app que decodificava por conta própria decodifica duas vezes; tire a conta dele. `Object.keys(useParams())` só tem o que o endereço tem. Um nome que a rota não tem é
  `undefined`, e deixou de ser erro de tipo: o tipo ainda não vem da rota.
- **Fora:** `setParams`, `dismiss`, `push({ pathname, params })` e o tipo vindo da rota. De um nome repetido na consulta fica o último.
- Testes: `box-tree/stack-screens.test.ts`, `ts_native_ui_route_params`, que também roda em `bun run test:ui-native`.

## 752) Mudar a sessão e navegar no mesmo passo não levava à página pedida · 2026-12-31 (RESOLVIDO)

- `sessao.set(...)` e `replace("/orders")` no mesmo toque: a navegação lia as guardas do último quadro. A pessoa ficava no login, ou caía na primeira página. No expo-router, `signIn()` seguido de
  `router.replace("/")` é o exemplo da própria documentação.
- **Causa e correção:** as guardas só mudam quando o layout roda, no quadro seguinte. Agora o endereço fechado pelo valor velho espera por ele, e é o layout que o deixa ou o tira
  (`TS_NATIVE_UI_API_FLOW.md`, "Parâmetros e guardas de uma rota"). Vale para `push`, `replace`, `navigate`, `dismissTo` e `<Link>`.
- **Entre o passo e o quadro**, `getRouterState()` já diz o endereço pedido, também se ele acabar fechado.
- **Limite:** a guarda precisa ler algo que a tela acompanha (sinal, estado do React, store). Uma variável comum do módulo não faz o layout rodar de novo, como antes.
- Testes: os mesmos de §751.

## 753) Tarefas em segundo plano (`native-background`): o que cada sistema não faz · 2026-12-31 (LIMITE)

- **iOS:** o sistema escolhe a hora, e um app fechado pela lista de apps abertos não acorda. Só há serviço nos `kind` `media-playback`, `microphone`, `location` e `connected-device`; outro é erro de
  compilação com o motivo. O simulador recusa todo agendamento: ali só se prova a fila com o app aberto.
- **Android:** serviço só começa com o app à vista, e depois de reiniciar o aparelho só volta quando o app abre. `data-sync` e `media-processing` param com 6 horas por dia.
- **macOS e Windows:** só com a pessoa na sessão. O app apagado sem `unregister` deixa o pedido no sistema, que não acha o programa e não faz nada.
- **Service worker:** roda no programa, não à parte; um por app; `install` e `activate` só na primeira vez. O worker não ouve que o sistema vai encerrar o programa (a web também não diz): o que não
  terminou é tentado de novo. A tabela do que difere da web está em `documentation/guide/background.md`.
- **`start({ signal })` sem tipo não compila** (TS7031): `extends` não dá tipo aos parâmetros de um método, e o Strong não aceita `any`. Escreva `start({ signal }: ServiceRun)`.
- **`sync.register` chamado dentro de um serviço, no macOS e no Windows,** com a janela aberta: o evento pode demorar até um minuto. O app aberto lê o arquivo da fila a cada 60 segundos (`LOOKS`, em
  `host-desktop.ts`), também com ela vazia, para achar o que outro processo pôs. Avisar no lugar de consultar pede uma thread que durma no sistema (`native:timers` e `native:threads`, uns 155 KB, fora o
  soquete ou o pipe), e quem só usa o service worker a pagaria: não vale por uma leitura pequena por minuto. Muda quando um pacote puder acordar o programa sem thread própria.
- **`BroadcastChannel`:** a mensagem vai em JSON, com até 16 milhões de caracteres. Entre processos, só no macOS e no Windows, e só entre o mesmo executável, no mesmo caminho, aberto pela mesma
  pessoa. Um processo que parou de ler perde a fila quando ela passa de 64 MB ou quando quem mandou termina, e quem termina espera no máximo 250 ms (2 s se o outro estiver parado).
- **`navigator.locks`:** sem `steal` e sem `query()`. A ordem dos pedidos vale dentro de um processo; entre processos quem decide é o sistema.
- **Um programa sem identificador de app** deixa a pasta das travas (`native-background-<hash>/locks`), uma por caminho de executável.
- **Erro no topo de um módulo, no Android, não chega ao logcat:** sai na saída padrão, que o sistema descarta, e o que se vê é um `FORTIFY: pthread_mutex_lock` do encerramento. Vale para qualquer app.
- Testes: `bun run test native-background`, `native_background_registry`, `service_worker`, `native_background_channel`, `native_background_locks`; no Chrome, `bun fixtures/labs/native-background/chrome.ts`.

## 754) A FFI de um arquivo usado só pelos tipos tomava o nome de uma função de outro · 2026-12-31 (CORRIGIDO)

- **Sintoma.** "o compilador não achou o valor de `__ntsc_ffi_drop`", num programa com `function drop()` e um `import type` de um arquivo que tem `const drop = lib.fn<...>("unlink")`.
- **Causa.** O arquivo importado só pelos tipos não entra no programa, então a troca de nomes repetidos não o vê; mas a passada da FFI juntava as ligações de todos os arquivos, e pelo nome.
- **Correção.** `features/ffi/transform.ts` usa só as ligações dos arquivos que são compilados. Teste: `features/ffi/collision.test.ts`.

## 755) `localStorage` e `sessionStorage` (`native-app`): o que difere do navegador · 2027-01-01 (LIMITE)

- **Só pelos métodos.** `localStorage.tema`, `localStorage["tema"]`, `delete`, `in`, `for...in`, `Object.keys` e `{ ...localStorage }` não compilam, e a mensagem manda usar `getItem`, `setItem`, `key(i)` e
  `length`. Quem diz isso é a marca `@entries` no tipo `Storage` do pacote (`strict/kept-entries.ts`): o compilador não conhece o nome.
- **Sem a cota de 5 MB**, e sem `QuotaExceededError`: o limite é o do `native-kv` e o do disco.
- **Chave:** de 1 a 65535 bytes. Vazia, `setItem` lança `RangeError`; no navegador ela vale.
- **Meio caractere UTF-16** (um par quebrado) volta como `\ufffd`, porque o texto é gravado em UTF-8.
- **Sem o evento `storage`:** na web ele avisa as outras abas, e aqui só um processo tem o arquivo.
- **Um processo por vez.** Num segundo processo do app, e no que o sistema abre para o segundo plano no macOS e no Windows (fila ou serviço), a primeira chamada lança e diz o que usar. No Android e no iOS
  esse trabalho roda no processo do app, e o `localStorage` funciona.
- **Num programa de terminal** não há id de app, e a primeira chamada lança. `sessionStorage` funciona em qualquer um.
- **`window.localStorage`** não existe: escreva o nome solto.
- **No Bun** (`test:ui`) os dois ficam na memória.
- Testes: `native_app_web_storage`, `strict/kept-entries.test.ts`. Windows, Android, iOS e Linux foram só conferidos pelo compilador, não executados.

## 756) `event.target` de um campo: o que difere do navegador · 2027-01-01 (LIMITE)

- **É o campo no momento do evento.** Guardado para depois, `event.target.value` diz o que dizia, e não o que o campo tem agora. É só para ler: `event.target.value = ""` não compila. Para limpar o
  campo, mude o sinal do `value`.
- **Só em `onInput`, `onChange` e `onSubmit` do campo** (e `checked`, `name` e `value` nas caixas de marcar). Em `onFocus` e `onBlur` o `target` é o elemento, sem `value`.
- **Sem `name` num campo de texto:** um tratador para vários campos os distingue por `event.target.id`.
- **Entra em todo app de tela** (2,7 KB de código). Não dá para pôr só em quem lê `target`, como se faz com `text-transform`: a busca lê a pasta do app e os pacotes que citam a UI, e o evento pode ir para
  uma função de outro lugar. Ali `event.target.value` daria `undefined` com o tipo `string`, sem erro ao compilar.
- Teste: `ts_native_ui_field_event_target`.
## 775) Nove grupos de tamanho saíam diferentes do Chrome sem aviso · 2027-01-01 (RESOLVIDO)

- **`lineHeight: 1.5` no `style`** virava 1,5 px. É quantas vezes a fonte, como no React; no `StyleSheet` do `ts-native-ui-react-native` o número continua em pixels, como no React Native.
- **Campo e `<textarea>`** não esticavam em `absolute` com os dois lados presos, nem o `<textarea>` em grade ou com `flex: 1`. Quem pode esticar guarda o tamanho próprio no registro raro
  (`RARE_NATURAL`, `RARE_TALL`), e o layout decide.
- **Imagem, `<svg viewBox>` e `aspect-ratio`:** a largura que vem da proporção era escolhida no estilo, antes de se saber a altura. Agora é `widthByRatio` (`layout.ts`), um lugar só para bloco, linha,
  flex, grade e `absolute`, com os limites das duas direções.
- **`padding` em %** não contava na largura de quem se ajusta ao conteúdo (`percentSides`), e **`height` em %** não valia em `inline-block` e `inline-flex` (`heightFor`, que marca o bloco para
  ele arrumar a linha de novo quando a altura muda).
- **Também:** `justify-self`, `align-self` e `<table>` em `absolute` com os dois lados; `flex-basis` na soma de uma linha que se ajusta ao conteúdo; linha de base de `column-reverse`, `row-reverse` e
  `wrap-reverse`; `space-around` e `space-evenly` invertidos sem espaço; `<fieldset>` mais estreito que o conteúdo.
- **`<button>` e `width: fit-content`, `min-content` ou `max-content` com `aspect-ratio`** seguem a altura quando ela é dita ou limitada (`widthIn`, `contribution`). Falta: em grade e em coluna flex,
  com a altura automática, o Chrome mede a altura antes e a usa na largura (`<div style="width: fit-content; aspect-ratio: 4">` com uma linha de 21 px sai com 84 px); a nossa fica com a do conteúdo.
- Testes: tela `image-sizes`, e na régua de CSS `svg-view-box-only`, `percent-height-in-a-line`, `percent-padding-with-own-width`, `absolute-own-alignment`, `flex-reverse-overflow-and-baseline`,
  `flex-basis-in-a-shrunk-row`, `fieldset-holds-its-contents`, `button-by-its-ratio` e `width-by-contents-and-ratio`.

## 776) Tamanhos que ainda diferem do Chrome, todos raros · 2027-01-01 (ABERTO)

- **Checkbox e radio não esticam.** Num item de flex ou grade, ou em `absolute` com os dois lados, o Chrome estica a caixa e desenha a marca no meio dela; a nossa fica com 13 x 13. Esticar sem mudar o
  desenho deformaria a marca, e por isso as duas coisas mudam juntas. Por ora: `align-items: center`.
- **Borda e margem de um `<span>` com um `<div>` dentro** somem. O `<span>` vira um bloco sem lados (`splitStyle`); fazer como o Chrome pede três caixas para um elemento. `height` em % num bloco
  dentro de `<span>` também não vale, pela mesma causa. Por ora: `display: inline-block` no `<span>`.
- **`height` em % dentro de quem só tem `min-height` ou `max-height`** usa a altura que o limite deu. No Chrome conta como automática.
- **`flex-direction: column` com quebra e altura dita:** a largura automática é a da coluna mais larga, e não a soma das colunas, quando a caixa se ajusta ao conteúdo.
- **`<svg>` de largura dita numa linha flex sem espaço** guarda a largura; no Chrome encolhe até 0.
- **`<progress>` e `<meter>` em `inline-flex`:** a linha sai com 24 px e não 21.

## 777) `import * as` guarda o valor do início de um `export let` · 2027-01-01 (ABERTO)

- **Sintoma.** Com `export let turns = 1` e uma função do mesmo módulo que soma nele, `import * as all from "./values.ts"; all.turns` continua 1 depois da chamada, em O0 e em O2. No padrão ES é o valor
  atual. Compila sem aviso.
- **Causa provável.** O objeto do `import * as` é feito uma vez, com os valores copiados. Não foi confirmado no código.
- **Por ora.** `import { turns }` lê o valor atual.

## 778) Ler a memória nativa no caminho geral copia a conversão do endereço em cada uso · 2027-01-01 (ABERTO)

- **O que se mediu.** Cada `mem.readI32(ptr, CONST)` fora da pista numérica traz a conversão inteira de valor para endereço (`emitForeignPointerToRaw`, `llvm/emitter/ffi.ts`), uns 160 bytes. Um programa com
  a UI tem cerca de 3.500 cópias. Com o caso raro numa rotina só, a estimativa é de 400 KB a menos; não foi feito.
## 795) Um endereço de C passado a um parâmetro-função tirava o pintor da tela da pista numérica · 2027-01-01 (CORRIGIDO)

- **Sintoma.** No Mac, cada quadro de rolagem criava de 100 a 460 KB de números no heap. O quadro do meio ficava dentro do prazo, e os piores não: a coleta entrava no meio da rolagem.
- **Causa.** `giveBackDead(giveBack)`, de `native-object`, chama um parâmetro com um `ptr`. `foreign-values.ts` tomava então todo parâmetro do programa como possível endereço de mais de 61 bits; `Screen.paint(out)`
  escreve um parâmetro em `quadAt`, e quem lê `quadAt` (`newQuad`, `paintGlyphs`, `paintLine`, `paintPage`) saía da pista. Nada disso dependia do app.
- **Não é regressão da 0.0.6 à 0.0.9.** As quatro versões têm o defeito: 92.848 bytes por quadro na lista da 0.0.6, 93.006 na 0.0.7, 100.850 na 0.0.8 e na 0.0.9, com o mesmo tempo de processador. O aumento da 0.0.8 é o
  `text-align: justify`, que pôs mais contas no pintor já fora da pista. Pela história do código, o defeito entrou em 23/12/2026, quando o Metal passou a usar `native-object`, antes da 0.0.1 (não medido).
- **Correção, no compilador.** Uma variável que só por esse caminho receberia um endereço continua número, e a entrada de cada função que a lê confere a palavra; com um endereço, roda a versão geral
  (`guarded`, na seção "Numeric lane" de `llvm/emitter/README.md`). O parâmetro de uma função que só é chamada pelo nome não é mais suspeito.
- **Medido** (M1): bytes por quadro de rolagem de 102.327 para 12.796 na lista, de 462.721 para 12.820 numa tela de texto e de 291.804 para 13.415 numa tabela; processador de 2,12 para 0,77 ms no texto. As oito telas estão em
  `TS_NATIVE_UI_SCROLL_FLOW.md` §7. O programa cresce 1%: as funções que entram na pista têm as duas formas.
- **Limite.** Se um endereço assim chega à variável no meio de uma função da pista, por uma chamada que não se vê pelo nome, a leitura termina o programa com a mensagem que a soma já dava na versão geral. Antes, comparar
  esse valor funcionava. Nunca se lê a memória do objeto como número.
- Testes: `numeric-lane.test.ts`, os três de "address", em ARM64 e x86-64, com e sem a pista.

## 796) Todo filtro da tela era refeito em cada quadro de rolagem · 2027-01-01 (CORRIGIDO)

- **Sintoma.** No Mac, uma lista com `filter` e `backdrop-filter` em cada cartão gastava de 7 a 11 ms de GPU por quadro e perdia quadros ao rolar, mesmo sem nada mudar.
- **Causa.** `QuadFilters` guarda a figura de cada filtro e a refaz quando a soma do conteúdo muda. A soma tinha a posição na tela e o número da região: rolar mudava as duas em todas.
- **Não é regressão.** É assim desde que os filtros existem; da 0.0.6 à 0.0.9 o tempo de GPU da cena é o mesmo.
- **Correção, no motor.** A soma conta as posições a partir do canto da região, tem 64 bits, e se procura entre todas as figuras do quadro anterior (`start`, em `quad-filters.ts`). O que está fora da região não conta,
  uma sombra conta até onde chega, e um recorte ou fundo que passa da região conta como se acabasse logo depois dela. A conta roda na pista numérica: os endereços das tabelas passam por `mem.addr`, porque um campo com o nome de outro
  que guarda um endereço de C tira da pista quem o lê.
- **Medido** (M1, a lista acima): GPU de 10,81 para 4,51 ms por quadro, processador de 3,18 para 1,73 ms, e de 13 para 3 quadros perdidos em 15 rodadas em janela. Com a página rolando e nada entrando, 5 filtros refeitos por quadro viraram 0. O programa cresce 0,5%.
- **Limite.** Um filtro cortado pela borda da tela é refeito enquanto está cortado, porque a região muda de tamanho a cada passo; é o que sobra de GPU na cena.
- Teste: `quad-kept.native.test.ts` conta os filtros refeitos em três cenas e compara cada quadro com o mesmo feito do zero: no máximo 1 nível de 255, em menos de 10 bytes de 30 quadros (arredondamento da GPU em outra
  posição). No código anterior ele falha: 5 refeitos em todo quadro.
## 815) Imagens demoravam a aparecer: fila, tamanho e novo download · 2027-01-01 (CORRIGIDO, falta o disco)

- **Sintoma.** As fotos entravam devagar ao abrir, ao rolar e ao voltar para uma tela, da rede e do próprio app.
- **Causas, medidas por etapa** (app de prova com servidor local, macOS):
  - No macOS e no iOS a imagem do app era decodificada inteira: duas de 24 megapixels levavam 470 ms e 600 MB de pico.
  - O próximo download esperava um quadro, e eram seis por vez no total, não por servidor. Numa grade de 60 fotos, mais da metade do tempo era fila.
  - A imagem pronta esperava a volta seguinte da tela para virar textura, uns 20 ms.
  - Uma foto da rede só era pedida depois de pintada: ao rolar, todas apareciam vazias primeiro.
  - A que perdia a textura era baixada de novo.
  - Muitas texturas prontas juntas subiam no mesmo quadro: até 198 ms parado.
- **Correção.** [TS_NATIVE_UI_IMAGE_FLOW.md](TS_NATIVE_UI_IMAGE_FLOW.md) §1: tamanho em que aparece, em degraus; seis por servidor, e o próximo sai quando um termina; pedida 1250 px
  antes de aparecer, com teto de 16 MB; até 8 MB de texels por quadro; os últimos 8 MB baixados ficam na memória.
- **Medido** (macOS arm64, `-O2`, mediana de três rodadas alternadas, servidor local com 50 ms de atraso e 200 Mbit/s; antes → depois):

  | Caso | Última imagem na tela | Outro número | Pico de memória |
  | --- | --- | --- | --- |
  | 60 fotos da rede à vista | 1601 → 1352 ms | primeira 293 → 186 ms | 200 → 173 MB |
  | 60 fotos de dois servidores | 1313 → 649 ms | | 204 → 183 MB |
  | 200 ícones da rede | 2784 → 2481 ms | | 103 → 104 MB |
  | Lista de 300 linhas, rolada devagar | | fotos vistas ainda vazias 55 → 7 | 139 → 148 MB |
  | A mesma, rolada depressa | | a tela onde parou completa em 1836 → 1455 ms | 157 → 157 MB |
  | Sair da tela e voltar | 1384 → 1254 ms | pedidos 78 → 60 | 221 → 178 MB |
  | Uma foto de 24 megapixels da rede | 808 → 754 ms | | 139 → 134 MB |
  | Duas de 24 megapixels do app | 470 → 175 ms | quadro mais lento 130 → 10 ms | 600 → 155 MB |
  | 40 fotos do app | 382 → 355 ms | primeira 112 → 76 ms; quadro mais lento 94 → 69 ms | 442 → 244 MB |
  | 12 que falham com 503 e depois vêm | 2390 → 2410 ms | | 125 → 118 MB |
  | Página parada, sem imagem | | tempo médio de quadro 0,5 → 0,5 ms | 72 → 75 MB, dentro do ruído |

  Da imagem pronta até a tela: 20 → 1 ms. Os tempos da rede variam uns 10% entre rodadas; os pedidos, as vistas vazias e a memória, não.
- **O que custa.** Rolar devagar guarda fotos que ninguém viu ainda: 9 MB a mais no pico (o teto é 16). Ao rolar depressa, as que já passaram cedem o lugar e demoram uns 7% a mais para chegar.
- **Por quadro.** A primeira versão custava em todo quadro, mesmo sem imagem nova. A pintura passou a guardar a caixa da última olhada e só olha de novo quando ela muda. Mil instruções por quadro
  (macOS arm64, `-O2`, mínimo de três; 300 imagens na página):

  | Cena | Antes | Primeira versão | Agora |
  | --- | --- | --- | --- |
  | Parada, da rede | 1394,6 | 1463,7 | 1197,2 |
  | Rolando, da rede | 236,8 | 237,5 | 231,9 |
  | Rolando, com a rede sem responder | 227,2 | 413,6 | 226,5 |
  | Parada, do app | 1199,9 | 1469,8 | 1197,3 |
  | Rolando, do app | 230,9 | 239,7 | 231,9 |
  | Com imagens chegando | 541,1 | 658,0 | 506,6 |

- **Tamanho.** Somado por símbolo, o app de prova, que mostra imagem da rede, cresceu 33,8 KB (41,5 KB no arquivo, de 12 MB); na primeira versão eram 97,6 KB no arquivo. Um app sem imagem da rede ficou 7,5 KB menor, também por símbolo:
  a fila e a busca antecipada (`far-line.ts`, `near.ts`) não entram nele. O que engordava: campo de objeto lido e somado várias vezes, e a mesma conta de distância escrita para cada eixo.
- **Descartado com número.** A conexão já era reaproveitada. A decodificação já usa os núcleos e não faz fila.
- **Mudou para o app.** O `onLoad` de uma foto pouco abaixo da tela sai antes de ela aparecer, como no navegador. A ordem e a quantidade de `onLoad` e `onError` são as mesmas.
- **Limites.** Nada vai para o disco: cada abertura baixa tudo de novo ([IMAGE_CACHE_PROPOSAL.md](IMAGE_CACHE_PROPOSAL.md)). Um 503 ainda espera 2 s para a primeira nova tentativa; o navegador
  nem tenta, e encurtar mudaria quantos `onError` o app ouve. Numa rede com HTTP/2 caberiam mais de seis pedidos por servidor; não foi medido. O que passou da tela e já foi pedido não é cancelado.
- **Provado** só no macOS. Para iOS e Windows só foi compilado até o assembly, sem rodar. Para Android o app de prova monta (APK arm64, release), mas não foi medido em aparelho: o Redmi 14C recusa instalar por cabo sem confirmação na tela (`INSTALL_FAILED_USER_RESTRICTED`). Para Linux o app de prova não compila: para em `apple:Foundation`, de `quad-surface.ts`, que não mudou.
- Testes: `packages/ts-native-ui-gpu/src/quad-pictures.test.ts`.

## 816) `captureWindow`: o que não sai na imagem · 2027-01-01 (LIMITE)

- **O que o sistema desenha** por cima da página não aparece: `nativeView` (mapa, vídeo, WebView), o teclado e a barra de título. No lugar fica o que a página tem atrás.
- **Só JPEG.** Sem transparência: onde a janela é aberta, sai branco.
- **Uma janela por chamada:** a que está trabalhando. Fora de um evento, de um timer ou de um efeito de outra janela, é a primeira.
- **Android x86_64 e ARMv7:** não compila, porque `native:threads` não existe ali.

## 817) Cálculo em thread rodava na versão lenta · 2027-01-01 (CORRIGIDO)

**Visto:** o mesmo `encodeJpeg` levava 153 ms na thread principal e 348 ms em `background`. Prioridade e núcleo da thread eram os mesmos; `sample` com
`--keep-symbols` mostrou `encodeBlock` na pista numérica de um lado e na versão geral do outro.
**Causa:** a entrada de uma função da pista espera `_ntsc_num_ready` contar todas as variáveis de módulo publicadas. A thread só refaz as declarações que lê,
então bastava o programa ter uma variável publicada que a tarefa não lê (todo app tem: a dos sinais do sistema, por exemplo) para a conta nunca fechar.
**Correção:** o início da thread conta de uma vez as que ela não refaz (`__ntsc_num_absent`). A que ela lê continua contada por quem a publica. Programa sem
threads não leva nada. Em `ts-native dev` (imagens) fica como era. Teste: `threads.test.ts`, "counts as ready the variables that a thread never makes".

## 818) `captureWindow` levava de 1,2 a 1,7 s · 2027-01-01 (CORRIGIDO)

Página de 2880×1740 para 1600×966, `-O2`, no Mac M1, as duas versões no mesmo programa, uma após a outra:

| | antes | agora |
|---|---|---|
| do pedido à imagem | 1199 a 1693 ms | 164 a 289 ms |
| na linha da tela | 12 a 32 ms | 5 a 16 ms |

- A redução era um laço por ponto da janela na CPU. Agora é o passe `fs_reduce` na GPU, sem shader novo, e só os pontos da imagem final voltam.
- `encodeJpeg` trabalha em memória direta, com os mesmos bytes na saída: 665 para 200 ms numa imagem cheia de detalhe.
- O JPEG em thread ganhou o §817.
- Na primeira captura da vida do app o sistema leva até 0,8 s compilando os programas da GPU: isso passou para quando a tela está parada.

Não provado ainda no Windows nem no Android com a versão nova. **Limite achado no caminho:** com `Int32Array` e índice no lugar de `native:mem`, o mesmo
codificador fica em 600 ms, e `tabela[i] ?? 0` tira a função inteira da pista numérica ("expression NullishCoalescing").

## 819) Trocar de classe deixava o elemento desenhado no lugar antigo · 2027-01-01 (CORRIGIDO)

**Visto:** um menu com `leaveClassName` abre para cima, `onLayout` diz o tamanho e, no mesmo quadro, ele passa a abrir para baixo. Aparecia em cima, fora do
lugar, e só depois embaixo.
**Causa:** quem decide quem saiu da árvore comparava também a classe. O menu com a classe nova era "outro", o antigo ganhava a animação de saída e ficava na tela
por cima do novo, que ainda entrava. A passagem de estado (rolagem, animação) já sabia que era o mesmo.
**Correção:** a saída usa a mesma resposta (`Tree.goesOn`): quem ficou no lugar, com o mesmo `leaveClassName`, e não estava ao lado antes, é o mesmo elemento.
Testes: `small-cases.test.ts` e a fixture `ts_native_ui_scene_leave_animation`.
