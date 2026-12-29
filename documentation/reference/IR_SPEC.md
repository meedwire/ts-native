# Especificação de IR

## Objetivo

Bindings FFI podem usar `kind: "indirect"`. Nesse caso `paramTypes[0]` é o
ponteiro da função e os demais tipos descrevem os argumentos da chamada nativa.
A emissão remove somente esse primeiro argumento antes de distribuir os
argumentos entre registradores e pilha; o marshaling e o retorno são os mesmos
dos bindings `lib` e `table`.
Definir o contrato da IR usada entre lowering e emissão de assembly.

## Invariantes de tipagem e atualização de propriedade

O lowering recebe fontes aprovadas pela checagem semântica estrita. Retorno de
campo opcional preserva a união com undefined; o lowering tipado usa
`CheckPresence` e `LoadField`, mantendo zero presente distinto de ausência.
`CheckPresence` responde apenas à operação de presença (`in`); comparação
`field === undefined` ou `field !== undefined` lê o `LoadField`, pois uma
propriedade presente também pode guardar explicitamente `undefined`. O canário
`optional_field_explicit_undefined` valida igualdade e short-circuit nativos.
O caminho tipado mantém offset fixo e compara o sentinel `undefined` após ler o
slot quando presente; não chama lookup genérico nem aloca no guard.
`IRFunctionDeclaration.returnTypeSource: "checker"` identifica o hint derivado
da assinatura do programa original, mesmo sem anotação. Uniões heterogêneas usam
`unknown` no hint simples e continuam na Value ABI; o emitter não pode substituí-las
por number nem descartar um retorno implícito undefined ao inspecionar o corpo.
String inferida governa concatenação no caller mesmo após o getter virar LoadField.
Fallthrough e `return;` produzem o Value undefined, não um registrador residual.
Retornos explícitos pulam a atribuição do fallthrough; finally preserva também
o retorno sem expressão. Canário: `function_implicit_undefined_return`.

`PrefixIncDec` e `PostfixIncDec` sobre propriedades preservam a avaliação única
do receiver/chave e o dispatch existente. O emitter lê o valor, aplica a
semântica Number canônica e escreve no mesmo alvo; prefixo devolve o novo valor,
pós-fixo devolve `ToNumber(anterior)`, inclusive NaN para uma leitura ausente.
O caminho inteiro inline não chama helpers nem aloca. Classes cujo receiver foi capturado em `_env.this`
seguem esse contrato sem reescrever o AST para contornar o emissor. Sem prova de
layout, continuam no caminho genérico. Ver `class_property_updates` e
`features/objects/property-updates.test.ts`.

Em `{ body }` dentro de arrow, o identificador da propriedade aponta para o
símbolo da propriedade no checker. A análise de captura consulta o símbolo do
**valor** do shorthand e marca o binding lexical; o lowering do valor usa o mesmo
caminho de identificador que qualquer outra leitura, inclusive `_env`. O canário
`closure_shorthand_object_capture` executa esse contrato nos backends nativos.
Uma arrow intermediária sem capturas locais não cria `_env_local_N`: seu corpo
lê o ambiente herdado por `_env` e repassa esse mesmo ambiente à closure
aninhada. O mesmo canário cobre `outer(() => inner(() => ({ body })))`.

Em módulo `"use raw"`, `IRBinary.rawCompareSigned` marca apenas comparação
relacional cujos operandos derivam de `i32`/`isize` sem proveniência de
`ptr`/`usize` ou outro alias unsigned. O lowering acompanha inicializadores
locais como `let i = length - 1` quando `length: i32`; o emitter usa ordem
assinada nessa expressão. Sem a marca, mantém a ordem unsigned legada,
necessária para endereços ARM32 no kernel do GC. Mistura com ponteiro/unsigned
tem precedência unsigned. O canário `abi_raw_signed_comparison` exercita o loop
nos dois backends nativos de 64 bits e inspeciona os condition codes ARMv7.
`+=`, `-=`, `*=` e `/=` sobre identificadores no mesmo lane baixam para o
operador binário raw correspondente, com leitura do valor antigo antes do RHS,
uma escrita no slot e resultado cru da atribuição. O canário
`abi_raw_compound_arithmetic` verifica execução e ausência de helper numérico.

## Estrutura Geral
- Definições em `packages/ts-native-compiler/src/ir/nodes.ts`.
- A IR é composta por:
  - `IRNode` para expressões.
  - `TopLevelStmt` para statements de programa/função.
  - `SourceLoc` agora carrega `file` opcional além de linha/coluna para facts multi-arquivo.
  - `IRTypeHint` para hints simples de parâmetro usados por emitter/optimizer.

## Nós de Expressão (IRNode)
- Literais: `Literal`, `StringLiteral`, `BooleanLiteral`, `NullLiteral`, `UndefinedLiteral`.
- Acesso e referência: `Identifier`, `MemberAccess`, `OptionalChain`.
  - Em `Call` intrínseco com `guardOptionalReceiver` e sem `thisArg`, o primeiro argumento é um `OptionalChain`. O emissor avalia sua base uma vez e a guarda em um slot do frame. Base nula ou indefinida produz `undefined` antes de ler a propriedade e os argumentos restantes. O passe de `native:map` usa essa guarda para métodos e tamanho de um campo de base opcional.
  - Em `map?.get(k)` e `map?.has(k)`, `guardOptionalReceiver` com `thisArg` guarda o próprio mapa. O emissor avalia `thisArg` uma vez, inclusive em `obj?.map?.get(k)`, e só insere o receptor como primeiro argumento do intrínseco e avalia a chave se o valor estiver presente.
  - Em `Call` com `callee: OptionalChain` e `thisArg`, a emissão avalia o receiver uma vez; receiver nulo produz `undefined` sem avaliar argumentos, e receiver presente mantém o vínculo de `this` durante a chamada. `finally` não altera essa regra.
  - `Call.optionalCall` representa `fn?.(args)` ou `obj.fn?.(args)`. Na chamada de closure o alvo já resolvido é testado antes do vínculo e dos argumentos. Ausência retorna `undefined`. Pode coexistir com `callee: OptionalChain` em `obj?.fn?.(args)`.
- Acesso tipado por layout: `LoadField`, `StoreField`, `CheckPresence`, `SetPresence`, `ClearPresence`. Um `LoadField`/`StoreField` resolvido de um tipo estrutural (interface, literal de tipo) leva `shapeKeys`/`shapePresence`, o shape do layout: o emitter só usa o offset fixo quando o shape do objeto é esse, e senão acessa por nome (KNOWN_ISSUES §178). Sem esses campos (JSON nativo), o offset é usado direto. O passe não põe os campos quando o objeto tem origem exata (literal com o layout, `const` iniciado por um, função cujos `return` são todos um) ou quando o tipo é reservado do runtime (`__Ntsc*` de `features/*/runtime/`, salvo num cast). `Call` de `__ntsc_layout_is_native<T>(v)` leva `layoutShape` (`keys`/`presence` do layout de `T`), posto pelo passe; o emitter compara o shape de `v` (só se for referência do heap) e devolve um booleano.
  - `MemberAccess`/`OptionalChain` podem carregar `typedDispatch` para `obj[k]` com chave em união literal fechada.
  - `localClass?: string`, em `ObjectLiteral` (o literal da classe), `Identifier` e `MemberAccess`: a chave da classe que não está no topo do módulo. Quem a nomeia (`new L()`, `extends L`) leva a mesma chave, e o emitter acha a classe por ela (`llvm/emitter/local-classes.ts`), sem depender da ordem em que as funções saem.
  - `MemberAccess.capturedBinding?: string`: a leitura de uma variável CAPTURADA (slot do registro de ambiente, `_env.0`) carrega o nome da variável; o nó representa o identificador, não um acesso a propriedade, e os passes que correlacionam um uso com a expressão do fonte (tipo do receptor de `features/*/resolve-pass.ts`, import singleton de `native:assert`) procuram um identificador desse nome no `loc` (`native-typed-receiver.ts`, `optimizer/resolve-singleton-pass.ts`). Sem a marca, `assert.strictEqual(...)` e `iter.next()` dentro de uma closure viravam chamada de uma propriedade do registro (`TypeError: _env.0.strictEqual is not a function`, KNOWN_ISSUES §266).
- Operadores: `Binary`, `Unary`, `Assignment`, `PrefixIncDec`, `PostfixIncDec`, `NullishCoalescing`, `Conditional`.
- Dobra de literais no lowering (`parser/lower.ts`, `foldNumericBinary`): `-lit`, `+lit`, `~lit` e `!lit` viram `Literal`/`BooleanLiteral`; `lit op lit` com `+ - * / % & | ^ << >> >>>` vira um `Literal` (avaliado pelo próprio JS: IEEE-754 e ToInt32/ToUint32 do ECMAScript). Não dobra: resultado NaN/Infinity (segue em tempo de execução), `**` (é `Call`), módulo `"use raw"`, comparação e `&&`/`||`. `-0` continua `Literal(-0)` (ver "signed zero" abaixo). Fixture: `codegen_literal_constant_folding`.
- Templates: `TemplateLiteral`, `TaggedTemplate`.
- Chamada e função: `Call`, `Closure`.
  - JSX intrínseco minúsculo (`<div>`, `<span>`, ...) baixa para `Call` de `jsx`/`jsxs` do pacote de JSX do projeto, com `type` como `StringLiteral`; expressão reativa de filho ou atributo vira `reactive(() => ...)`.
  - `native:map` canônico é reescrito para `Call` em intrínsecos `__ntsc_map_*`.
  - `native:set` canônico é reescrito para `Call` em intrínsecos `__ntsc_set_*`.
  - `native:string` canônico é reescrito para `Call` em helpers/intrínsecos `__ntsc_string_*`.
  - `native:json` canônico é reescrito para `Call` em helpers/intrínsecos `__ntsc_json_*`.
  - `JSON.stringify(value, replacer?, space?)` baixa para `__ntsc_json_stringify_extended_api(...)` fora do fast path simples.
  - `JSON.parse(text, reviver?)` baixa para `__ntsc_json_parse_api(text)` ou `__ntsc_json_parse_reviver_api(text, reviver)` no caminho dinâmico.
  - `JSON.parse<T>` fechado baixa para `__ntsc_json_parse_typed_native(text, schemaBlob)`; o caminho nativo pode emitir helpers frios `__ntsc_json_parse_schema_*` / `__ntsc_json_clone_schema_*` para o schema canônico, mantendo o acesso posterior no fast-path tipado.
  - aliases de `native:ts` são normalizados para os nomes canônicos do catálogo antes da emissão.
- Estruturas: `ObjectLiteral`, `ArrayLiteral`.
- `tsNativeAppRouter` V1 não introduz nós novos no IR canônico; os manifests de rotas estáticas e dinâmicas são representados com `ObjectLiteral`/`ArrayLiteral` já existentes, mantendo o contrato de linguagem estável.
- Subset suportado de classes: baixa para `ObjectLiteral` com `__classKind`, `constructor`, `prototype`, `static` e `__classMeta`; o emitter usa a metadata para contexto de classe, e `IRThisExpression`/`IRSuperExpression` preservam o vínculo semântico com a classe atual. Esse subset cobre top-level/class expression, `new`, campos/métodos de instância e estáticos, `extends` simples, `super(...)`, `super.method()`, `this`, export/import; `instanceof`, `.prototype` observável e decorators fora de `native:jni` ficam fora do contrato.
- Nome privado (`#x`): é um membro comum cuja chave é `__ntsc_#x@<classe>` (`parser/private-name.ts`), resolvida pela classe mais interna que o declara. Não há nó próprio na IR: leitura, escrita, método e acessor são os de um membro `private`, com o mesmo custo; `#x in v` é o `in` dessa chave.
- `get b()`/`set b(v)` de um `ObjectLiteral` são duas propriedades vizinhas, `__ntsc_get_b` e `__ntsc_set_b` (`UndefinedLiteral` na que falta), no lugar da primeira escrita. `o.b` continua um `MemberAccess` por nome, e o runtime acha o par (ABI_SYMBOLS); só quando `o` é uma constante feita por aquele literal é que o lowering chama a função direto. Um literal desses não recebe `typedLayout`.
- `__instanceMembers` e `__staticMembers` são só do compilador: o objeto da classe no binário tem os dois lugares, vazios. Em `__instanceMembers` um campo não tem função de valor inicial: quem o escreve é o construtor.
- Passos da criação de uma classe: `__staticMembers` guarda, na ordem do fonte, os campos estáticos e os blocos `static { }` (`kind: "block"`, sem nome). Cada um é uma função que o emitter chama depois de criar os métodos, com a classe em `this`; a de um bloco não guarda nada. `__self`, só quando o corpo da classe usa o próprio nome e algum passo roda código, é a variável que recebe a classe antes do primeiro passo (numa classe local capturada, um primeiro passo faz isso no registro).
- Exceções: `NewError`.

## Statements de Topo (TopLevelStmt)
- `expr`, `decl` (`numberTyped`/`booleanTyped`/`stringTyped`: o checker diz que a variável só guarda número, só booleano ou só texto; é o que o emissor sabe de uma variável reatribuída)
- Fluxo: `if`, `for`, `forIn`, `forOf`, `while`, `doWhile`, `switch`
- Controle: `break`, `continue`
- Exceções: `try`, `throw`
- Funções: `function`, `return`
  - `function` pode carregar `paramTypes` quando o lowering consegue preservar hints simples de tipo.
  - `rawLane: true` pertence ao arquivo de origem que declarou a função, inclusive quando ele é importado por um entrypoint Value. Dentro da função, a marca da declaração governa todos os statements, incluindo loops sintetizados que não carregam a marca; top-level troca de lane por statement. Com `rawAbi: "c"`, parâmetros e retorno inteiros/ponteiros atravessam o wrapper como palavras cruas; o lowering rejeita chamadas TS diretas ao export C para impedir passagem de env/Values ao protocolo C.
  - Um statement TS válido `abi.c(fn);` de topo em módulo `"use raw"` é validado por identidade de símbolo e consumido antes do IR; a função `fn` recebe `rawAbi: "c"` sem nó de registro/runtime no programa emitido.
  - `function` pode carregar `ffi` quando a declaração foi sintetizada pelo pass de `native:ffi`; nesse caso o corpo IR é vazio e o emitter usa metadata do binding externo (`lib/table`, símbolo, receiver e assinatura FFI).
  - classes decoradas com `@jni.class(fqcn)` sintetizam `IRFunctionDeclaration` com `rawAbi: "jni"` para cada `@jni.method(...)`; o contrato ABI é explícito via `rawJniParamAbiKinds`/`rawJniReturnAbiKind`, preserva os exports `Java_*` e continua válido como ABI emitida pelo compilador no caminho TS-first do exemplo Android principal.

### Metadados de otimização
- `for` e `while` podem carregar `optHintId` (opcional), definido pelo pipeline de optimizer.
- `optHintId` não altera semântica por si só; apenas habilita caminho de emissão otimizado quando válido.
- O optimizer também usa facts externos do `TypeChecker` por `SourceLoc` e gera `TypedMIR` resumido para regiões tipadas.
  - Regiões tipadas relevantes no estado atual:
    - `member-access`
    - `optional-chain`
    - `object-literal`
    - `array-literal`
    - `closure`
    - `error`
- Dobra de constantes (`optimizer/index.ts`): o valor dobrado SUBSTITUI a expressão,
  então segue a aritmética ECMAScript exata (`7 / 2` é 3.5, `1 / 0` é Infinity,
  `x % 0` é NaN); o ambiente numérico guarda o literal exato, e a análise de loop
  contado só aceita início, fim e passo inteiros exatos (sem -0).
- Facts de tipo literal numérico (`optimizer/facts.ts`) são exatos, exceto o literal
  `0`: é também o tipo de `-0` e de `x` depois de `x === 0`, e -0 === 0 em runtime.

## Invariantes
- `switch` compara cada `case` pela emissão de `Binary strictEq`: o discriminante é
  avaliado uma vez num slot e cada teste usa os mesmos caminhos rápidos e o helper
  de runtime do `===`. Nunca comparação de palavra de máquina fora da lane raw.
- Colisão de símbolo de topo entre módulos (`pipeline/diagnostics.ts`): funções,
  `const` (também os nomes tirados de `{ a }` ou `[a]`) e classes homônimas são renomeadas por módulo (`nome__<modulo>`),
  inclusive as importadas; os prelúdios de alias de import são regerados a partir
  dos nomes finais (`buildImportAliasPreludes`). Só fica colisão o que é alcançado
  por string ou ABI.
- Lowering não deve retornar nós TypeScript (`ts.Node`) após a transformação.
- `Call` representa tanto chamadas diretas quanto indiretas; resolução final é do emitter.
- `Closure` sempre carrega `functionName` + `environment`.
- `try`/`throw` na IR são semânticos; detalhes de `setjmp/longjmp` ficam no emitter.
- `throw` no corpo de `catch`, inclusive vindo de callee, executa o `finally`
  correspondente uma vez antes de propagar ao handler externo; `throw` no
  próprio `finally` substitui a exceção pendente. O canário
  `try_catch_rethrow_finally` verifica isso nas duas arquiteturas.
  `break`/`continue` que atravessam blocos `try`/`catch` executam os
  `finally` dos frames abandonados de dentro para fora; saltos que permanecem
  no `catch` não antecipam seu `finally`. Um salto dentro do próprio `finally`
  substitui um `return` pendente. Ver `try_catch_jump_finally` e
  `try_finally_return_jump`.
- Labels de loop/switch (`label`) são opcionais e resolvidos no emitter.
- Decisões de `truthy/nullish` são de responsabilidade do emitter (`value-tags.ts`), não da IR.
- O emitter assume `Value` canônico low-tagged para primitivas/refs; a IR permanece agnóstica a layout físico.
- O IR do core não transporta contrato de métricas específicas de plataforma (`boxWidth`/fallback de viewport/pixel, snapshot Android ou raster metadata). Esses valores pertencem ao contrato de comando da camada UI/host e não alteram a IR canônica.
- contracts preparatórios de layout FFI e de callback retido ainda não participam da IR ativa; continuam isolados até a integração real de `.var<T>(...)`, arrays/layout foreign e callbacks.
- Em `TS Native Strong`, o pass pós-lowering `resolve-typed-layout-pass` reescreve acesso tipado (`obj.prop`) para nós de campo com `layoutId`/`fieldOffset`/metadados de presença.
- `ObjectLiteral` tipado pode carregar `typedLayout` com ordem canônica de campos, offsets e presença inicial para alocação previsível no emitter. As `properties` ficam nessa ordem; os valores rodam na ordem de `writtenOrder` (a do texto), que se lê por `ir/object-literal.ts`. Passagem nova que separa ou emite os valores usa `writtenOrder`.
- Em `O1/O2`, o optimizer pode reescrever/normalizar nós mantendo equivalência semântica.
- Escape analysis conservadora pode reescrever objeto local simples em escalares (`scalar replacement`) quando o valor não escapa.

## Mapeamento de Pipeline
1. AST TS -> pré-processamento de módulos locais (ordem + bindings de import)
2. AST TS -> IR (`lowerExpression` / `lowerStatement`)
3. IR -> transforms por feature (ex.: `features/map/resolve-pass.ts`, `features/set/resolve-pass.ts`, `features/string/resolve-pass.ts`, `features/json/resolve-pass.ts`, `features/ts/resolve-pass.ts` no core e passes externos como `native:date`)
4. IR -> lowering tardio de `async/await` (`lower-async-pass`) para coroutine frame stackless no subset suportado
5. IR -> pass de resolução de layout tipado (`resolve-typed-layout-pass`)
6. IR -> optimizer (`O0/O1/O2`, com MIR+SSA para caminhos otimizados e `TypedMIR` para regiões tipadas)
7. IR otimizada -> assembly (`emitProgram`, `emitExpr`, `emitStatement`)
8. assembly -> binário (clang)

## Critério de Evolução
- Novas features de linguagem devem:
  1. Introduzir/ajustar nó de IR quando necessário.
  2. Incluir lowering + emissão.
  3. Ser registradas em `feature-matrix.json` com fixture e asserções.

## Prefixo fixo de FFI variádica e receivers sintéticos

`IRFfiBinding.variadicFixedArity?: number` só descreve bindings `lib` diretos.
O literal é validado no collector: 1 até a aridade da assinatura, parâmetros
integer/pointer/utf8/bool; parâmetros float e targets não LP64 POSIX são rejeitados.
O wrapper TS permanece de aridade fixa; somente sua chamada outbound é variádica.
O builder expõe `cVariadicStackOnly` e `supportsIntegerVariadicCalls` para o emitter;
Apple ARM64 coloca a cauda na pilha, AMD64 comunica zero argumentos vetoriais em AL.

Os registros léxicos (`_env`, `_env_local_N`, `__env_block_N`, `__env_loop_N`)
e as cadeias `.outer` até eles também são receivers sintéticos: `rec.0.length`
de uma variável capturada é `item.length` da fonte (`optimizer/member-source.ts`).

`export default <expressão>` é um `decl` do binding `__ntsc_default_<arquivo>_<hash>`
na ordem do módulo; `export default nome` não emite nada (o export é o binding).

`_env.this`, `_env.super` e `_env.outer` são hops sintéticos do lowering de classes.
Não contam na profundidade que correlaciona MemberAccess com AST para fixed layouts;
`this.items[i].name` deve preservar o acesso ao elemento antes do campo. A escrita
dinâmica preserva RHS ao avaliar um receiver aninhado e o valor da expressão após
helpers de propriedade. Canário: `class_nested_assignment`.

`Assignment.op` representa `=`, `+=`, `-=`, `*=`, `/=`, `&=`, `|=`, `^=`,
`<<=`, `>>=` e `>>>=`. Para `MemberAccess` composto, o emissor avalia receiver
e chave uma vez, lê o valor antigo antes do RHS, calcula o novo valor e escreve
pela referência preservada. O resultado da expressão é o valor escrito. O
canário `indexed_compound_bitwise` verifica essa ordem e a avaliação única.

`Assignment.text` é posto por `optimizer/text-append-pass.ts`, a última passada antes do emissor, num texto local que um laço monta. `append`: o `+=` pode escrever
no fim do texto, no lugar (`ntsc_string_append`). `seal`: um `texto = texto` antes do comando que entrega o texto a outro (argumento, `return`, lista, outra
variável); daí em diante ele é um texto como os outros (`ntsc_string_settle`). Só olhar (`texto.length`, comparação, `if (texto)`) não pede `seal`. A passada desiste
da variável capturada, da que é lida na condição ou no passo de um laço de um jeito que a entrega, e da que tem outra com o mesmo nome dentro do seu trecho; não
entra em função `async`, geradora ou crua, nem no topo do módulo. Nenhuma passada pode rodar depois dela.

`Binary.op = "in"` preserva chave e RHS em slots antes de consultar presença no
runtime. Para objetos, a chave na shape conta mesmo quando o valor é `undefined`;
campos opcionais tipados consultam o bit de presença. Arrays densos reconhecem
`length` e índices decimais canônicos dentro do tamanho. O subset atual não
possui cadeia de protótipos nem holes de array, portanto não promete membros
herdados. O checker TS strict rejeita RHS primitivo; o helper emite TypeError e
encerra com código não-zero se receber um valor inválido em runtime. Canário:
`in_operator_basic`.

A emissão de Call dinâmico marca `dynamic.heapCore` porque referencia
`ntsc_trap_not_function` mesmo sem propriedades ou exceções na fonte. O canário
`native_string_public_alias_no_throw` impede dependência implícita de outro runtime.

O trap NUNCA retorna: lança `TypeError` (`"<callee> is not a function"`) para o handler vivo; sem handler, `ntsc_trap_uncaught_exception`;
sem nenhum `try/throw` no programa, escreve em stderr e `exit(1)`. Canário: `call_non_function_throws`.

## Acessos separados por Call e signed zero

SourceLoc não identifica sozinho o membro AST. Em `this.indexed(i).name`, Call
separa duas cadeias; resolver o callee exige o nome `.indexed` e receiver `this`,
resolver o resultado exige `.name` e receiver Call. Preservar hops sintéticos de
closure fora da profundidade AST. `.length` não implica array: somente prova do
receiver autoriza leitura do tamanho no header de heap.

Literal(-0) mantém o sinal: não é tagged integer zero. Unary minus de +0 retorna
-0 e de -0 retorna +0. NaN/Infinity globais são Number somente sem binding local.
O IR não contém nomes HTTP para obter esses comportamentos.

Native string and typed-layout passes share member-source correlation. A computed
index cannot inherit an outer string method/byteLength solely because SourceLoc
collides. Canaries include `entries[i].name.byteLength` and repeated field names.

`MemberAccess.receiverType?: "array"` and OptionalChain carry a checker-owned
receiver proof after exact source correlation. This keeps array length reads and
writes inline for class fields without misclassifying classes with a length field.
No name-based guess or ABI-specific module exception supplies this proof.

ArrayLiteral stages its constructed array in one frame slot before evaluating
elements. Nested constructors may spill/reuse var registers; a push/pop of the
receiver register alone does not preserve allocator spill state. This adds one
frame word and no extra heap allocations; the frame planner budgets it explicitly.

Receiver facts from the generic Array pass survive later layout passes when the
source is intentionally excluded from fixed object layouts. Runtime module ASTs
use their owning checker; a user-program checker cannot type another program
reliably. Array/string operations share graph provenance without enabling
fixed-layout rewrites for runtimes that have opted out of those layouts.

Optional parameter facts come from the parameter's owning checker, including
undefined when there is no default initializer. An optional callable cannot
be constant-folded as typeof function; the call remains guarded by its runtime
Value. String/array passes receive the complete prepared runtime source graph
and a per-file checker map while fixed object layouts keep their existing opt-out.

Array.splice stages receiver and arguments once, then copies removed Values,
shifts the overlapping tail and inserts Values inline. Array.length assignment
uses six staged frame words for validation, capacity growth and interval filling;
static computed ['length'] requires the same array proof as dotted access.

Runtime primitive capability discovery uses the opt-in feature hook
collectRuntimeCapabilitiesFromRuntimeSources. It receives the source/checker graph
during preparation's fixed point and cannot reuse whole-user API usage collectors.
The minimal performance.now canary checks that mark/measure/observer and String API
helpers remain absent on both 64-bit backends.

Signed-zero preservation extends to remainder: a zero result has the dividend
sign. Number-to-string coercion canonicalizes -0 to "0", while direct console
formatting retains -0. The direct-console TemplateLiteral optimization must
select string coercion for each embedded number, just like materialized templates.
Generic property getters preserve live operands across their ABI call; reading
a class-owned length field cannot destroy the left side of a comparison.

Native string slice stages its three operands once in call slots. Bounded
indices use an inline tagged-integer path or the canonical target-word numeric
conversion for boxed Number, including -0. A Number type never proves an integer
tag. The TS slice API applies ToIntegerOrInfinity before relative-index clamping
and canonicalizes zero at this index conversion, without changing Number Values.

Closure capture facts are keyed by the declaration resolved by the owning TS
checker. A same-spelled declaration inside a nested function must not mark an
outer binding captured. Otherwise a `For` initializer can remain a local `decl`
while its condition/update become `MemberAccess(_env, slot)`, reading undefined
and skipping the loop. The `closure_loop_shadow` fixture checks both the local
loop path and a true captured update; the prepass unit checks the exact keys.
### `native:u32` intrinsic lowering

The `native:u32` feature resolves calls on the actual imported `u32` symbol by
TypeChecker identity and source location. A shadowed object with the same name
remains an ordinary call. The pass rewrites methods to flat intrinsics; no new IR
node or runtime module is introduced. `load8/load16/load` and the matching
stores share `native:mem`'s inline sized access. Narrow loads zero-extend to u32.
Arithmetic takes tagged integer Values at the ordinary TS boundary,
uses machine words for the operation, truncates to 32 bits and returns a tagged
integer Value. `from` checks the numeric range at the API boundary, including
boxed inputs; hot operations never invoke the dynamic Number runtime.


O receptor que o lowering reescreveu (`String(x)` → `Binary`) não bate com o
tipo do receptor do AST (`Call`). O `findMemberSource` aceita então o candidato
**único** da posição com mesma profundidade, forma e propriedade (KNOWN_ISSUES §105).

## `new Error(expr)` com mensagem não-literal (2026-09-28)

`new Error("literal")` continua `NewError { message }`. Com mensagem não-literal o
lowering emite `Call(Identifier("__ntsc_error_with_message_native"), [expr])`: uma
chamada comum, que todo passe de IR percorre (strings, arrays, intrínsecos de
singleton) e que o otimizador trata como tendo efeito colateral. O emissor avalia a
expressão uma vez, converte para string (`String(expr)`), guarda num slot do frame
e monta o objeto `Error`; o tipo inferido é `error`. Antes, a expressão era
descartada e a mensagem virava `"Error"`.

## `AwaitExpression`, blocos soltos e rótulos (2026-10-01)

`AwaitExpression` só existe dentro de funções `isAsync` até o pass
`lower-async-pass`, que reescreve cada uma em construtor + step function e não
deixa `AwaitExpression` na IR seguinte. A semântica é a do JavaScript: corpo
síncrono até o primeiro await, continuação sempre pela fila de microtarefas,
rejeição propagada como exceção no ponto do await. O pass aceita o await em
qualquer posição de expressão ou statement; `for...in` com await no corpo é
recusado na compilação. `for await...of` sobre um `ReadableStream` vira um laço sobre o leitor, que cancela o stream ao sair
antes do fim; sobre o resto, ver "Geradores".

### Geradores (2026-12-26)

`function*` passa pela mesma máquina de estados (`IRFunctionDeclaration.generator`, com `isAsync`, que quer dizer "o corpo para e continua"). `yield v` é um
`AwaitExpression` com `yields: "value"`, e o que vale para `await` no meio de expressão, laço, `switch` e `try/finally` vale para ele. Muda só a borda (`Border`, no pass):

- o construtor guarda os parâmetros e o `_env` no quadro, não roda o corpo e devolve um objeto de `features/async/runtime/generator.ts` (`next`, `return`, `throw`,
  `[Symbol.iterator]`). Se um parâmetro avalia algo (padrão, desestruturação), o lowering põe um `yields: "start"` depois dele, e o construtor roda até ali;
- `yield` salva o quadro e o passo devolve o valor a quem chamou, sem fila. O quadro diz em `[1]` se parou, terminou, está rodando ou está num `yield*`;
- `isError` tem um terceiro valor, 2 = `return(v)`: vai para o `finally` que cerca o estado parado (conclusão RETURN) ou termina;
- a exceção que sai do corpo marca o quadro como terminado e sobe para quem chamou `next()`;
- `yield*` (`yields: "delegate"`) guarda em `[3]` o iterador de dentro, e o runtime repassa `next`/`throw`/`return` até ele terminar.

`for...of` sobre um valor de tipo `Generator` retoma o quadro direto, sem fazer `{ value, done }` (`lowerIteratorLoop`); os outros percursos usam o protocolo de
`parser/own-iterator.ts`. A fila de promessas só entra no binário se o programa tem `async`.

`async function*` (`generator: "async"`) é a terceira borda, sobre a mesma máquina e a mesma fila:

- `await` é o de uma função `async`. O operando de `yield` e o de `return` são esperados antes, na mesma fila;
- `next`/`return`/`throw` devolvem uma promessa cada. A que o corpo atende fica em `[2]`; as outras esperam a vez num anel (`[4]`);
- `yield` cumpre a promessa atual e passa ao próximo pedido; o fim e a exceção também. O valor de `return(v)` é esperado antes de o corpo saber dele;
- `yield*` pede ao iterador de dentro (assíncrono ou não) e espera cada resposta (`features/async/runtime/async-generator.ts`).

`for await` é o laço do protocolo com um `await` em `next()` e outro em `return()` (`lowerIteratorLoop`, `waits`). O que sempre tem `[Symbol.asyncIterator]`, pelo tipo, é
percorrido direto; lista, `Map`, `Set`, iterador simples e o que pode ser um ou outro passam por `__ntsc_async_generator_walk`, o mesmo de `yield*`. `ReadableStream`
continua no laço sobre o leitor.

Um bloco solto (`{ ... }`, `case 1: { ... }`) é rebaixado como
`if (true) { ... }`: o ramo é um escopo no emitter e é transparente a
`break`/`continue`. `break label`/`continue label` carregam o rótulo no IR
(antes ele era descartado no lowering e o salto agia no laço mais interno).
O optimizer, ao dobrar um `if` de condição constante, só emenda o ramo
escolhido no bloco pai quando ele não declara nada (`decl`/`function`); senão o
ramo fica como `if (true)`, para as declarações não fazerem sombra depois dele
(`language_scope_shadowing_o2`).

Uma `Call` cujo callee é um `Identifier` vai direto à função de topo de mesmo
nome só quando nenhum binding em escopo (local, parâmetro, capturado) tem esse
nome, como na leitura do identificador.

`for (k in v)` chega ao IR como `forIn` só quando `v` é um `ObjectLiteral` ou
o `getObject()` de native:objects (chaves estáticas). Em qualquer outro caso, o
lowering emite um `forOf` sobre `__ntsc_object_for_in_keys(v)`, que lista as
chaves próprias em tempo de execução (native:globals). Uma variável externa
recebe cada chave por um local do laço.

Um literal de objeto com spread (`{ a, ...x, b }`) chega ao IR como
`Call __ntsc_object_put(Call __ntsc_object_spread(ObjectLiteral{a}, x), "b", b)`: as
propriedades antes do primeiro spread formam o objeto novo; cada spread é copiado
nele e cada propriedade depois é posta nele, em ordem (native:globals).

`+x` e `-x` cujo operando não é número para o checker chegam ao IR como
`Call __ntsc_to_number(x)` (e `Unary neg` dele, no caso do `-`): ToNumber do
native:globals, como `Number(x)`.

`forOf` sobre array é um laço indexado em tempo de execução sobre o conteúdo
corrente (`items[i]`, `i < items.length`), com alvos de break/continue e rótulo.
Sobre um array tipado, ou um valor que pode ser de mais de um tipo (`Set<T> | T[]`,
`string | string[]`), `for...of` vira um `for` que pergunta ao valor a cada volta
(`parser/live-loop.ts`).


### `await` fora de função (2026-12-26)

`pipeline/module-await.ts` escolhe os módulos que esperam: os que têm um `await` fora de função e os que os importam. Cada um vira `__ntsc_module_N_body` (`isAsync` só com
`await` próprio), chamado por `__ntsc_module_N_start`. O que declara fica no topo: funções, constantes e as listas, objetos e classes só de constantes como são, e o resto com `UndefinedLiteral`,
atribuído no corpo (`late`, que a tarefa de uma thread não pode ler). Quem não
espera ninguém começa no seu lugar da lista; quem espera começa em `__ntsc_modules_run_ready`, chamada quando um módulo termina, na ordem dos imports. A classe de um módulo
desses leva `localClass`, como a de uma função. `__ntsc_modules_end`, no fim de `main`, sai com 13 se o módulo de entrada não terminou.

### Percurso pelo protocolo do iterador (2026-12-26)

`for...of` sobre um tipo do programa com `[Symbol.iterator]` não vira `forOf`: `parser/own-iterator.ts` escreve o laço com `while`, `next()` e, quando o iterador pode ter
`return()`, um `try/finally` com a marca de percurso aberto. A chave é `ITERATOR_KEY` (`ir/private-key.ts`), que nenhuma lista de chaves mostra. `Iterable<T>` abre com
`__ntsc_iterator_open`, que dá `null` para uma lista, andada por índice; onde se toma uma lista entra `__ntsc_iterator_take(valor, quantos)`. Só em programa que escreve um iterador.

### `using` e `await using` (2026-12-26)

Não há nó novo. `parser/using.ts` põe o resto do bloco num `try`: `open = true; try { resto } catch (e) { open = false; try { libera } catch (s) { throw SuppressedError(s, e) }
throw e } finally { if (open) libera }`. Cada declaração segura o que vem depois dela, e a ordem inversa sai daí. O tipo decide o que se testa ao rodar: só o que pode ser `null` ganha
teste, e só o `await using` de quem pode ter um ou outro método procura o assíncrono. As chaves são `DISPOSE_KEY` e `ASYNC_DISPOSE_KEY` (`ir/private-key.ts`), que nenhuma lista de
chaves mostra. O `SuppressedError` é a classe do prelúdio de erros (`parser/builtin-errors.ts`).

## `this`, parâmetro rest, spread e `apply` (2026-10-01)

`IRFunctionDeclaration.bindsThis`: a função (declaração, expressão de função ou
método de objeto literal — nunca membro de classe nem arrow) lê o `this` da
chamada. O lowering insere como primeiro statement
`decl __ntsc_this_N = __ntsc_call_this()`; todo `this` do corpo e das arrows
aninhadas vira o identificador `__ntsc_this_N`, capturado pelo mecanismo comum
de closure. No topo do módulo `this` é `UndefinedLiteral`. O parâmetro
`this: T` do TypeScript é só tipo e não entra em `params`.

`IRFunctionDeclaration.machineParams`: presente quando todo parâmetro foi declarado com um tipo numérico de
`native:ffi`; diz, para cada um, se é palavra de máquina (`word`: `usize`, `isize`, `i8` a `u32`) ou double (`real`:
`f64`). `ptr` não conta: pode ser um objeto. A pista numérica usa isso para não gerar a versão geral das
funções do runtime (`llvm/emitter/README.md`).

`IRFunctionDeclaration.restIndex`: o parâmetro nesse índice é `...nome`. Ele
continua em `params` (o pass async e a captura o tratam como parâmetro); o
prólogo do emitter troca o valor por um array com exatamente os argumentos da
chamada a partir desse índice.

`IRCall.explicitThis`: `args[0]` é o `this` de `fn.call(t, ...)` /
`fn.apply(t, lista)` e é avaliado antes dos argumentos. `IRCall.spreadArgs`: o
último elemento de `args` é um array com todos os argumentos (`f(...xs)`,
`fn.apply`). Os dois ficam em `args` para que todo pass que visita argumentos
visite também o `this` e a lista. `[a, ...xs, b]` e listas de spread são
montados com `__ntsc_array_append(alvo, origem)` (runtime de array), da esquerda
para a direita.
`new C(...xs)` carrega `spreadArgs` como a chamada. `Math.max/min(...xs)` vira
`__ntsc_math_max_list(lista)` / `__ntsc_math_min_list(lista)` (runtime de array: a
intrínseca de `Math.max` só enxerga uma lista fixa de argumentos), `String.fromCharCode(...xs)`
chama o runtime com `spreadArgs`, e `console.log(...xs)` escreve a lista elemento a
elemento (`emitSpreadOutput`, `llvm/emitter/runtime-console.ts`). `for (const ch of s)` sobre
`string` vira um `for` inline sobre `byteLength`/`byteAt`/`slice` (`lowerStringCodePointLoop`,
sem array e sem runtime); `[...s]`, `const [a] = s`, `new Set(s)` e `Array.from(s)` seguem por
`__ntsc_string_code_points`. `xs.entries()/keys()/values()` de array são chamadas de
`__ntsc_array_entries/keys/values` (instantâneo, não visão viva). `new Array<T>(n).fill(v)` chega como `__ntsc_array_filled(n, v)`, e `new Array<T>(a, b)` como
`ArrayLiteral`.

Intrínsecos gerados pelo compilador (não importáveis): `__ntsc_call_this()`,
`__ntsc_call_argc()` e `__ntsc_call_stack_arg(i)` (prólogo do rest), e
`__ntsc_array_is_array(v)` (`Array.isArray`). Os métodos de `Array.prototype`
viram chamadas `__ntsc_array_<método>(xs, ...)` no `features/array/resolve-pass.ts`
quando o receptor tem tipo array.

## Ambientes léxicos das closures (2026-10-01)

A conversão de closures segue os ambientes do JavaScript
(`parser/lexical-scopes.ts`). Cada escopo — função (parâmetros, `var`,
declarações do topo do corpo, o `this` de `bindsThis`), bloco, cabeçalho de
`for (let ...)`, variável de `for-of`/`for-in`, variável de `catch`, bloco de
casos do `switch` — lista os nomes que declara. Uma binding que uma closure lê
de outra função é **capturada** e vive num registro: um `ObjectLiteral` com um
slot por binding (`"0"`, `"1"`, ...) e o slot `outer`, que aponta para o
registro em volta. O registro é criado na entrada do escopo: uma vez por chamada
na função, a cada entrada no bloco, a cada iteração no laço. Bindings não
capturadas continuam locais; como todo escopo lista seus nomes, uma declaração
interna sombreia a de fora.

Acesso a uma binding capturada: pelo nome do registro, se ele pertence à função
corrente; senão a partir de `_env` (o ambiente da closure), com um `.outer` por
registro no caminho. Um membro de classe roda com o ambiente ligado
`{ this, super, outer }`: `this`/`super` são bindings desse registro e os
escopos em volta da classe ficam em `_env.outer`.

`for (let i ...)` com `i` capturado: o registro do cabeçalho é copiado no fim de
cada iteração, antes do update — o update vira `__ntsc_seq(cópia, update)`
(`__ntsc_seq(a, b)` avalia em ordem e devolve o último). Com closure no próprio
inicializador, há também uma cópia logo após ele.

## Accessors de classe e construtor implícito (2026-10-02)

- `get x()` / `set x(v)` de classe são baixados como métodos de chave
  `__ntsc_get_x` / `__ntsc_set_x` (símbolo `__class_method_<Classe>[_static]_<chave>_<id>`),
  na metadata com `kind: "method"`. Um `PropertyAccess` cujo símbolo é accessor
  declarado fora da lib padrão vira `Call{callee: MemberAccess(obj, "__ntsc_get_x"),
  thisArg: obj}`; escrita, `op=` e `++/--` viram a chamada do setter (com o getter
  para ler; como expressão, `__ntsc_seq(set, get)`).
- O construtor sintetizado de classe derivada tem um parâmetro rest
  (`restIndex: 0`) e chama `super` com `spreadArgs: true` sobre ele.
- Um método estático e um de instância de mesmo nome têm símbolos distintos
  (`..._static_<nome>_<id>`).

## Assinatura de sobrecarga não gera IR (2026-10-02)

`FunctionDeclaration` sem corpo e sem `declare` (assinatura de sobrecarga) é descartada pelo lowering. Só a implementação vira `function` (KNOWN_ISSUES §103).

## Classe fora do topo é binding como função local (2026-10-02)

Uma `ClassDeclaration` dentro de função, bloco ou laço é baixada por `bindingDeclaration`:
- capturada por closure: `Assignment(<registro>.<slot>, <classe>)`;
- não capturada: `decl <nome> = <classe>`.

Só a classe de topo do arquivo é sempre `decl`. Antes, ela era sempre `decl`, e as leituras capturadas viam o slot do registro vazio (KNOWN_ISSUES §98).

## Métodos por classe e `super` pela casa do método (2026-10-02)

- As closures dos métodos (`__prototype`) são criadas **uma vez**, quando o
  objeto da classe é avaliado, e o objeto da classe guarda `__methods`: a
  tabela de todos os métodos de instância (os da base primeiro, na ordem de
  `collectMethodKeys`, e os próprios por cima). `new` copia as referências dessa
  tabela para a instância (`a.m === b.m` entre instâncias da mesma classe, como
  no JS) e usa o `__constructor` guardado no objeto de cada classe da cadeia.
  A instância não tem mais `__super`.
- Objeto-função de método (`FunctionHeapFlags.ClassMethod`) tem 3 slots:
  código, ambiente e a casa (`CLASS_METHOD_HOME_SLOT`): para método de
  instância, a tabela `__methods` da base; para estático, o objeto da classe
  base (`undefined` sem base). A ligação de uma chamada (`obj.m()`, `m.call(t)`,
  `super.m()`) monta `{ this, super, outer }` com o `super` dessa casa.
- Na chamada por receptor, o emissor preserva a função selecionada e o
  ambiente em slots de frame separados antes de avaliar argumentos. O
  ambiente do método permanece no heap para capturas que sobrevivam à
  chamada. A função original fornece o código também com argumentos spread.
  Uma propriedade com função comum conserva seu ambiente original.
- `super.m(...)` (`Call` cujo `thisArg` é `<registro>.super`, com `<registro>` =
  `_env` ou `_env.outer...`) liga o método achado na casa ao `this` do mesmo
  registro, não ao objeto `super`. O `__super` do objeto da classe (usado por
  inicializadores estáticos) é o objeto da classe base.
- `new` de uma classe derivada cujo construtor só entrega os parâmetros ao `super`, na ordem (também o implícito), chama direto o construtor da base que
  usa apenas o `this` (`receiver-members.ts`, `passingConstructors`), sem criar os registros das duas pontas do `super`. Outro número de argumentos, spread
  ou base desconhecida seguem pela cadeia de sempre (KNOWN_ISSUES §361).

## `delete` (2026-10-02)

`delete o.k` / `delete o[k]` vira `Call(__ntsc_object_delete, [o, "k" | k])` quando o runtime de `native:objects` (`expando.ts`) está tecido, e a exportação aparece em `ctx.nativeExports`. Sem esse runtime (build compartilhado), vira `Assignment(o.k, UndefinedLiteral)`. Esse `Assignment` o passe de layout tipado converte em `ClearPresence` quando o campo é opcional. Ver KNOWN_ISSUES §114.

## Spread em literal de objeto (2026-10-02, refeito em 2026-12-25)

`{ a, ...x, b }` vira `Call(__ntsc_object_put, [Call(__ntsc_object_spread, [ObjectLiteral{a}, x]), "b", b])`. O `ObjectLiteral` é o objeto novo e recebe o tipo do literal no passe de layout tipado. Cada chamada devolve esse objeto, que é o primeiro argumento da seguinte: os valores são calculados da esquerda para a direita e nada mais é alocado. Entre objetos de formas compiladas a cópia é por posição (KNOWN_ISSUES §435).

`{ a, ...rest }` (declaração, parâmetro, atribuição) vira `Call(__ntsc_object_rest, [ObjectLiteral{} objectRest, x, "\u0001a\u0001"])`. O `ObjectLiteral` com `objectRest: true` tem o layout do tipo de `rest` (`loc` é o nome de `rest`) e nasce sem nenhum campo; o runtime põe nele o que `x` tem, menos as chaves do texto. O texto é uma constante, e o endereço dele faz parte da chave da tabela de pares de formas. Com chave calculada (`{ [k]: v, ...rest }`) o texto é montado a cada vez e a chamada é `__ntsc_object_rest_by_name`.

Um literal que é ele mesmo espalhado (`...{ k: v }`, `...(c ? { k } : {})`, também em atributos de JSX) recebe o tipo dele, nunca o que o lugar espera: o TypeScript responde com o tipo do objeto inteiro (KNOWN_ISSUES §436).

## Expressão de função nomeada: `Closure.selfSlot` (2026-10-02)

`function f() { … f … }` como expressão, quando o corpo lê o próprio nome, vira `Closure{ environment: ObjectLiteral{ "0": undefined, outer: <registro ao redor> }, selfSlot: true }`. O nome `f` dentro da função é a binding do slot `"0"` desse registro, lida como `_env.0`. O emitter grava a closure nesse slot logo depois de criá-la. Cada avaliação cria o seu registro, então numa repetição cada closure vê a si mesma. Sem leitura do próprio nome, o `Closure` fica como antes (KNOWN_ISSUES §116).

## `C.prototype` de uma classe (2026-10-02)

`C.prototype`, quando `C` nomeia uma classe (símbolo com `SymbolFlags.Class`, inclusive por import), vira `MemberAccess(C, "__methods")`: a tabela de métodos que o `new` copia. Ler e escrever um método por ela (`C.prototype.m = f`, `C.prototype.m.call(x)`) vai por nome nessa tabela (KNOWN_ISSUES §118).

## `new` de classe guardada como valor: `__construct` (2026-10-04)

- Uma `ClassDeclaration` de topo de módulo ganha, no literal da classe, a
  propriedade `__construct`: `Closure` de uma função `__class_construct_<Nome>_<id>(args)`
  cujo corpo é `return Call{ callee: <Nome>, args: [args], isNew: true, spreadArgs: true }`.
  O emitter constrói essa instância estaticamente e põe a lista de argumentos em
  tempo de execução (`ntsc_apply_call`). No objeto da classe, `__construct` é o
  **último** slot, depois de `__methods`: os índices fixos (`classMethodsSlotIndex`,
  estáticos, `__super`) não mudam.
- `Call{ isNew: true }` cujo alvo não resolve para um literal de classe
  (`getClassLiteralForNode`) vira, no emitter, um despacho: o alvo vai a um slot
  do frame; se `alvo.__classKind === "class"`, chama `alvo.__construct([...args])`
  (ou a lista de `spreadArgs`); senão, a mesma chamada com `dynamicNew: true`, que
  segue o caminho de chamada comum (um `new f()` de função, como antes).
- O lowering aceita qualquer alvo de `new` (`new ns.Foo()`, `new opts["X"]!()`,
  `new (pick())()`), além dos casos especiais de antes (erro embutido, `Promise`,
  classe de módulo nativo).
- O lowering marca com `dynamicTarget` o `new` cujo alvo não é nome de classe
  (o símbolo, seguido o alias, não tem `SymbolFlags.Class`). Sem nenhum no
  programa inteiro, `stripUnusedClassConstructs` (`pipeline/class-construct.ts`)
  remove as funções `__class_construct_*` e os slots `__construct` antes dos
  passes e do emitter; aí o `new` não resolvido segue o caminho antigo.
- O planejador de frame reserva `args.length + 6` slots a mais por `new`.

## `x.constructor` (2026-10-02)

`x.constructor`, quando o símbolo da propriedade é o da lib (`Object.prototype.constructor`), vira `Call(__ntsc_constructor_of, [x])`. A função vem do prelúdio de erros, gerado quando algum fonte faz essa leitura (KNOWN_ISSUES §119). Uma propriedade `constructor` declarada pelos tipos do programa continua `MemberAccess`.

## `fn.bind(t, ...a)` (2026-10-02)

O `bind` do `Function` da lib (detectado como `call`/`apply` por `functionPrototypeMethod`) vira `Call(__ntsc_function_bind, [fn, t, ArrayLiteral(a)])`, ou uma lista com spread montada por `lowerSpreadList`. O helper vem do runtime de globals (KNOWN_ISSUES §120).

## Intrínsecos de array para runtimes (2026-10-04)

`__ntsc_array_at_native(arr, i)` e `__ntsc_array_set_native(arr, i, v)` (native:ts) são `Call`
com callee `Identifier`, expandidos inline pelo emissor (`emitNativeArrayAt`/`emitNativeArraySet`):
índice inteiro tagueado em `[0, size)`, e fora disso leitura `undefined` e escrita nenhuma. O
receptor é confiado como array. Não passam pelos helpers dinâmicos (KNOWN_ISSUES §224).

## Elementos de array tipado inteiro e atribuições compostas (2026-12-27)

- `Call.typedElement?: "i8"|"u8"|"u8c"|"i16"|"u16"|"i32"|"u32"|"any"`: posto pelo lowering nas chamadas `__ntsc_typed_{get,set,update,incdec}[_f32|_f64]`, com o tipo de elemento que o tipo estático prova (união de tipos diferentes e floats dão `any`). `llvm/emitter/typed-element.ts` faz `get`/`set` em linha quando o tipo é inteiro, e expande `update`/`incdec` (sem sufixo de float) em `get`, operação e `set`; o runtime não tem mais `__ntsc_typed_update`/`__ntsc_typed_incdec` genéricos.
- Códigos de `update`: `+ - * / % & | ^ << >> >>>` = 0..10, `**` = 11, `??=` = 12, `||=` = 13, `&&=` = 14.
- `__ntsc_logical_member(objeto, chave, código, valor)`: `??=`/`||=`/`&&=` em propriedade ou elemento cujo receptor ou chave não pode ser avaliado duas vezes (`llvm/emitter/logical-member.ts`). Uma `StringLiteral` como chave é acesso a campo.
- `Assignment.op` ganhou `modAssign` e `powAssign`; `ir/operation.ts` (`operationNode`) faz o nó da operação, que para `**` é a chamada `__ntsc_math_pow`.

## Elementos de array tipado e `number[]` para a lane de double (2026-12-12)

- `MemberAccess.numberElement?: true`: prova do checker, posta pelo lowering em `a[i]` com `a: number[]` e `i: number`. O valor é `number` ou `undefined` (fora do array). Só `number-lane.ts` lê o campo (operando em registrador FP; NaN no lugar de `undefined` em `+ - * /`, `< <= > >=`, `Math.*`; igualdade não aceita este operando).
- `a[i]`, `a[i] = v`, `a[i] op= v` (`+ - * /`) e `a[i]++/--` com `a` de tipo estático EXATAMENTE `Float64Array` ou `Float32Array` viram `Call` de `__ntsc_typed_{get,set,update,incdec}_{f64,f32}` (mesma assinatura das funções genéricas `__ntsc_typed_*`; união ou outro tipo continua nas genéricas). O corpo TS delas é o caminho completo (ARMv7); no arm64/x86_64 o emitter não chama a função: pede o endereço a `__ntsc_typed_element_address(array, index)` (0 = fora do array) e lê/grava o double direto.
