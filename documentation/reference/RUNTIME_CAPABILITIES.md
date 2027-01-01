# Runtime Capabilities

## Objetivo
Registrar as capabilities canônicas usadas para slicing de runtime no compile pipeline.

## Manifesto atual
O compilador constrói um `RuntimeCapabilityManifest` em duas fases:
1. análise de uso por AST/import para módulos nativos;
2. análise de IR para capacidades dinâmicas observáveis.

## `native:test`
- Capabilities suportadas:
  - `describe`
  - `it`
  - `expect`
  - `summary`
- Regra:
  - o runtime injeta apenas funções/estado realmente necessários para os imports/uso do programa.

## `native:performance`
- Capabilities suportadas:
  - `now`
  - `timeOrigin`
  - `mark`
  - `measure`
  - `clearMarks`
  - `clearMeasures`
  - `getEntries`
  - `getEntriesByType`
  - `getEntriesByName`
  - `observer`
  - `fullObject` (fallback conservador quando o objeto `performance` escapa)
- Regra:
  - programa que usa apenas `performance.now()` não deve arrastar helpers de `mark/measure/entries/observer`.
  - `performance.now()` usa clock monotônico de alta resolução.
  - `performance.timeOrigin` é capturado uma vez em realtime no bootstrap do runtime.
  - `startTime`/`duration` do subset atual trafegam em número fracionário canônico.

## Contrato numérico transversal
- Features que produzem números fracionários devem preservar `HeapKind.Number` em aritmética, resto (`%`) e comparação JS de `number` até uma coerção explícita de linguagem ou ABI.
- Operadores bitwise/shift e FFI `i32`/`u32` devem passar por `Value -> ToInt32`/`ToUint32`, não por `normalize_int`.
- Esse contrato protege layout, probes e integrações host/native que escalam valores fracionários para inteiros.

## `native:map`
- Capabilities suportadas:
  - `constructor`
  - `size`
  - `set`
  - `get`
  - `has`
  - `delete`
  - `clear`
  - `keys`
  - `values`
  - `entries`
  - `forEach`
  - `iterator`
  - `fullObject`
- Regra:
  - o caminho canônico deve ser reescrito para `__ntsc_map_*`, evitando lookup dinâmico por nome para operações tipadas de `Map`.
  - `Map` e `Set` são tabelas de hash ordenadas (ordem de inserção, `set/get/has/delete` O(1) amortizado, SameValueZero; KNOWN_ISSUES §326); iteradores e `forEach` sobrevivem a rebuild durante a iteração.

## `native:set`
- Capabilities suportadas:
  - `constructor`
  - `size`
  - `add`
  - `has`
  - `delete`
  - `clear`
  - `keys`
  - `values`
  - `entries`
  - `forEach`
  - `iterator`
  - `fullObject`
- Regra:
  - o caminho canônico deve ser reescrito para `__ntsc_set_*`, evitando lookup dinâmico por nome para operações tipadas de `Set`.

## `native:string`
- Capabilities suportadas:
  - `enabled`
- Regra:
  - a feature atua como gate semântico para métodos/propriedade suportados em `string` primitiva;
  - o caminho canônico deve ser reescrito para `__ntsc_string_*`, evitando lookup dinâmico por nome nos casos suportados;
  - posições e `length` em unidades UTF-16, como no JavaScript (KNOWN_ISSUES §260 e §433); cobre a API de string do JavaScript, e as partes Unicode (maiúsculas, `normalize`, pontos de código) são capacidades próprias.

## `native:json`
- Capabilities suportadas:
  - `stringify`
  - `stringifyExtended`
  - `parse`
  - `parseTyped`
  - `parseReviver`
- Regra:
  - o caminho canônico deve ser reescrito para `__ntsc_json_*`, evitando lookup dinâmico por nome para `JSON.stringify` e `JSON.parse`;
  - `stringify` simples continua no hot path canônico; `stringifyExtended` cobre `replacer`/`space` no caminho estendido;
  - `parseTyped` cobre `JSON.parse<T>(text)` no caminho tipado nativo com layout canônico e fast path de acesso posterior;
  - `parseReviver` cobre `JSON.parse(text, reviver)` no caminho dinâmico;
  - o subset atual cobre `object/array/string/int/decimal/exponent/bool/null`, escapes canônicos e `\uXXXX` BMP estável.

## `native:ts`
- Capabilities suportadas:
  - nenhuma (`capability.mode = none`)
- Regra:
  - `native:ts` não injeta runtime por capability; ele atua como catálogo explícito de intrínsecos do compilador;
  - aliases importados de `native:ts` são normalizados para nomes canônicos antes da emissão;
  - a estabilidade de cada export é documentada em `documentation/reference/NATIVE_TS_API.md`.

## `native:async`
- Capabilities suportadas:
  - `hasAsync`
- Regra:
  - a feature é de linguagem, sem import; o agendador, os geradores e as microtarefas entram pelos `runtimeEntries` do contrato dela, cada um só para quem usa;
  - o manifest marca `hasAsync` quando a IR contém `__ntsc_async_alloc_frame`, `__ntsc_frame_load` ou `__ntsc_frame_store`;
  - a função vira um coroutine frame stackless, com `await` em qualquer ponto do corpo.

## `native:threads`
- Capabilities suportadas:
  - `used`
- Regra:
  - o runtime e a cópia do código para as threads entram só quando o programa chama `background`, `parallel` ou `worker`;
  - as tarefas rodam ao mesmo tempo, em threads do sistema; o que vai e o que volta é cópia, sem heap compartilhado;
  - não há mutex, atomics nem `pthread` na superfície pública;
  - ARMv7 e Android x86_64 são erro de compilação.

## `native:link`
- Superfície: `framework(name)`, `library(name)`, `linkFlag(flag)` — argumento obrigatoriamente string literal.
- **Sem capability e sem runtime**: a chamada não gera código; `transformStatements` a remove do programa.
- O requisito coletado sai em `CompileToAssemblyResult.linkRequirements`, achatado na ordem canônica frameworks → bibliotecas → flags cruas, com duplicatas descartadas preservando a primeira ocorrência.
- Consumo: `cli.ts` concatena em `clangArgs` quando ele mesmo linka. Quando **não** linka (Android, Windows, cross-compile), grava um manifesto `<saída>.link.json` ao lado do `.s` com `linkRequirements`, `nativeRuntimeSources` e `linkPthread`, para quem linka ler. No Android ele traz também `androidPermissions`: as permissões de que o programa precisa no manifesto do app, ditas por cada feature (`FeatureModule.androidPermissions`; hoje só as de rede, com `INTERNET`) ou por `whenExtended`.
- `whenExtended(Classe, { androidPermissions, androidServices, infoPlist })`: do que precisa o app que tem uma classe que **herda** de `Classe`. Só literais, também sem código. Com `{ campo: "valor" }` no meio, vale só para as que escrevem aquele valor no campo estático. Sai no mesmo `.link.json` (`androidPermissions`, `androidServices`, `infoPlist`), e quem monta o app o põe no manifesto ou no `Info.plist`.
- A seleção por plataforma não é responsabilidade desta API: a resolução por sufixo (`.macos.ts`/`.android.ts`) já garante que a declaração só entra no alvo correspondente.
- Detalhes e motivação: `packages/ts-native-compiler/src/features/link/README.md`.

## `native:mem` + `abi.c` + `foreign.addressOf`/`symbolAddress` (subset de sistemas)
- `native:mem` expõe load/store cru sobre ponteiro (`mem.read/write{U8,I8,U16,I16,U32,I32,F64,Usize}`, `mem.copy`, `mem.fill`), rebaixado inline para load/store dimensionado (sem símbolo de runtime C). **Unsafe por contrato: sem bounds check.** Leituras inteiras boxam para tagged-int (alloc-free, faixa de 61 bits com sinal — cobre ponteiros ≤48 bits, tamanhos e timestamps de ns monotônico); `readUsize` acima de 2^61 é lossy.
- `abi.c(fn)` logo após uma função top-level a exporta com C ABI: escalares crus nos registradores de argumento (sem ponteiro de env TS), nome mantido literal como símbolo. Params/retorno = escalares FFI + ponteiros; **string/array são proibidos** (exigem env JNI). Reusa o wrapper de entrada raw-JNI (`emitRawJniEntryWrapper`) sem prepend de env.
- `foreign.addressOf(fn)` devolve o endereço de uma função registrada com `abi.c` como usize (tagged-int, alloc-free); `foreign.symbolAddress("nome")` devolve o endereço de um símbolo compilado na mesma imagem. **Limitação:** externs de dylib (ex. `malloc`) precisam de endereçamento via GOT que `loadGlobalAddress` ainda não emite — só símbolos in-image resolvem.
- **Disciplina thread×GC:** uma função `abi.c` usada como entry de thread estrangeira (ex. `pthread_create`) NÃO pode alocar heap TS nem reter Values TS no loop. O GC só coleta na thread que aloca e escaneia só a stack de `pthread_self()`, então uma thread estrangeira que não aloca é invisível-e-segura. O boxing de parâmetro na ENTRADA (jopaque→handle) aloca uma vez; é seguro só porque nenhum coletor roda concorrentemente (a thread principal está bloqueada em `pthread_join` no spawn). Enforcement estático (`@noalloc`) fica para A3.

## `native:timers`
- Capabilities suportadas:
  - `enabled`
  - `handle`
  - `timeout`
  - `interval`
- Regra:
  - a feature só é ativada por import explícito de `native:timers`; `setTimeout`/`setInterval` globais continuam fora do contrato e falham na compilação sem import;
  - a presença da feature injeta o runtime TS de callbacks, escrito em TS (`packages/ts-native-compiler/src/features/timers/runtime/`);
  - a API pública V1 é `NativeTimeout`, `setTimeout`, `clearTimeout`, `setInterval` e `clearInterval`;
  - o kernel nativo usa TimerThread interna POSIX/Darwin/Android, mutex, condvar, `CLOCK_REALTIME` e min-heap por deadline; essa thread não armazena closures TS, não aloca heap TS e nunca chama callback TS;
  - callbacks ficam em tabela TS por `id` e são drenados somente no runtime thread: `__ntsc_timers_run_until_idle()` no executável de terminal, `__ntsc_timers_drain_turn()` no tique do host (até 8 ms por tique; o resto fica na fila e acorda o host de novo, `KNOWN_ISSUES` §557);
  - executáveis mantêm o processo vivo até não haver timers ativos; artifacts `shared`/UI não bloqueiam o construtor e dependem do host waiter para acordar `ntui_tick`;
  - `reserve` e `arm` são intrínsecos separados para impedir corrida de `delay=0` antes de o callback entrar na tabela TS.

## `native:globals`, `native:process`, `native:assert`, `native:http`, `native:objects` (2026-10-01/02)
- `nativeGlobals.used`: uma fonte chama `Number()`/`parseInt`/`parseFloat`/`isNaN`/`isFinite`/`Number.*`/`Math.abs|round|trunc|sign`.
- `nativeProcess.used`: import de `native:process` ou um runtime que usa o laço; `nativeProcess.tcp`: um runtime importa a camada TCP (`runtime/tcp.ts` só então é tecido).
- `nativeAssert.used` / `nativeHttp.used`: import do módulo.
- `nativeObjects.expando`: uma fonte (do programa ou de runtime) escreve por receptor com assinatura de índice; `nativeObjects.executable`: o build é executável. O runtime de propriedade acrescentada só é tecido com os dois.
- Regra: no executável, `native:process` termina o `main` com o laço (no lugar do `__ntsc_timers_run_until_idle()`) e depois o `exit`; em `shared` nada é inserido.
- `nativeGlobals.numberFormat`: um fonte do programa pode produzir double (literal fracionário/exponencial ou >= 10^15, `/`, `**`, `Math.*`, `JSON.parse`, `parseFloat`/`Number`, relógios, views de float) e um fonte converte valores em texto (template, `console.*`, `+` com string, `String()`, `toString/join/toFixed`, `JSON.stringify`, ou import de `native:assert`/`native:test`/`native:util`); então `runtime/number-format.ts` (Number::toString com dígitos mínimos de ida e volta, só intrínsecos de `native:ts`) é tecido e o emitter o chama para doubles e inteiros >= 10^15. Fora disso fica o "%.15g" do core (exato para inteiros abaixo de 10^15). `nativeGlobals.used` também liga com `**` e `Math.sqrt/log/exp/log2/log10/pow`.
- `nativeDgram.used`: um fonte importa `native:dgram` (ou um runtime importa dele); tece `features/dgram/runtime/index.ts` (com `udp.ts` e o `udp-os` da plataforma). Quem não importa não paga nada: o tamanho de `console.log("oi")` não muda. O UDP usa o laço do `native:process` (o mesmo do TCP; liga `nativeProcess.tcp` pelos validadores de IP que importa).
- `nativeWeb.pieces`: os globais de rede que o programa usa (`fetch`, `WebSocket`, `ReadableStream`...); cada um tece só o seu arquivo de `features/web/runtime/`, e o que ele importa. Nenhum global, nenhum byte. Liga também `nativeUrl`, `nativeTimers` e o `AbortSignal` de `nativeEvents` quando a peça precisa (`WEB_NETWORK.md`).
- `nativeUrl.used`: import de `native:url` (ou de um runtime); tece `features/url/runtime/index.ts`.
- `nativeCrypto.nodeApi`: import da API do Node em `native:crypto` (default, namespace ou nome que não seja o singleton `crypto`; ou de um runtime); tece `features/crypto/runtime/index.ts`. Só `{ crypto }` (kernels) não tece nada.
- `nativeCrypto.scrypt`: `scryptSync` importado pelo nome, ou o namespace; tece `features/crypto/runtime/scrypt.ts`.
- `nativeCrypto.defaultObject`: import default (ou namespace) de `native:crypto`; tece `features/crypto/runtime/default.ts`, o objeto que aponta para todos os nomes. Import só por nome não o carrega.
- `nativeRegExp.used`: um fonte tem literal de regex, nomeia `RegExp` ou chama `match/matchAll/search` em string; tece `features/regexp/runtime/index.ts`.
- `nativeGlobals.numberMethods` / `nativeGlobals.valueText`: chamada de `toString(radix)/toFixed/toPrecision/toExponential` (tece `number-methods.ts`, que inclui `number-format.ts`) / conversão de valor de tipo objeto para texto (tece `value-text.ts`).
- `nativeGlobals.mathAngles`: chamada de `Math.sin/cos/tan/asin/acos/atan/atan2/cbrt/hypot/imul/clz32`; tece `features/globals/runtime/math.ts`.
- `nativeTypedArray.used`: um fonte (programa ou runtime) nomeia `ArrayBuffer`, um typed array ou `DataView` da biblioteca padrão; tece `features/typedarray/runtime/index.ts`.
- `nativeTimers.immediate`: uma fonte (ou runtime) importa `setImmediate`/`clearImmediate` de `native:timers`; só então `features/timers/runtime/immediate.ts` é tecido, sobre a fila de imediatos do `native:process` (fase check, depois do poll). O laço do `native:process` drena os timers por fase (`__ntsc_timers_phase_begin`/`__ntsc_timers_phase_next`): timer criado durante a fase fica para a volta seguinte e nextTick/promises rodam depois de cada callback, como no Node. A drenagem do host (`__ntsc_timers_drain_ready`) não muda.

## Capacidades dinâmicas de IR
- `objectLiteral`
- `arrayLiteral`
- `closure`
- `errorObject`
- `memberAccess`
- `optionalChain`

## Capabilities finas do runtime core
- `heapCore`
- `shapeDescriptors`
- `propertyRead`
- `indexRead`
- `closureObject`
- `errorObject`

## Regras do runtime core canônico
- Programa sem `ObjectLiteral/ArrayLiteral/Closure/NewError/MemberAccess/OptionalChain` não deve arrastar helpers do heap core.
- `ntsc_get_property` e `ntsc_get_index` só devem ser emitidos quando o fallback dinâmico for realmente necessário.
- Descritores de shape devem ser emitidos uma vez por layout estável observado no programa.

## Regras de manutenção
- Runtime novo ou helper novo deve declarar capability explícita.
- Injeção integral de runtime por presença de import é proibida quando o slicing puder decidir com segurança.
- Qualquer capability nova precisa de:
  - fixture,
  - entrada na matriz de features,
  - atualização deste documento.
