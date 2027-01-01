# Arquitetura do Native TS Compiler

## Objetivo
Compilar um subconjunto de TypeScript para binário nativo com geração de assembly, mantendo o núcleo de linguagem independente de arquitetura.

### Tipos como contrato de compilação

O Program TypeScript usa `strict` (incluindo `strictNullChecks`) antes do lowering.
Erros semânticos nas fontes compiladas, inclusive dependências, interrompem a
compilação antes de produzir assembly. Declarações ambientes descrevem a ABI e
não são executadas. Imports `.ts` são aceitos com `noEmit` e
`allowImportingTsExtensions`: a emissão é responsabilidade do backend nativo.

`@abi("value")` em função é uma extensão sintática do dialeto nativo; export da
ABI C é o statement `abi.c(fn)` (o `@abi("c")` foi removido). Antes da fronteira
TypeScript, um validador compartilhado com o lowering prova o import de
`native:ffi`, target, modo e flags e registra o nó exato; o mesmo coletor roda
sobre os módulos de runtime das features, que têm programa TS próprio. Somente
esse nó recebe o tratamento nativo de placement; decorators locais/desconhecidos
e erros de tipos no corpo continuam bloqueantes. Não há exceção por código para
comparações disjuntas ou atribuições inválidas. Ver `abi_annotation_*`.

`const name = "Fernanda"` mantém o tipo literal; `let name = "Fernanda"` infere
`string` e aceita outra string, mas rejeita number. `const` impede reatribuir o
binding, sem congelar os campos de um objeto. Retornos de funções são inferidos
pelo checker; um campo `age?: number` permanece `number | undefined` e presença
não se confunde com o valor zero.
O lowering consulta a assinatura no checker de cada programa (incluindo módulos
de runtime) e transporta o hint de retorno até o caller. O backend não presume
number quando um LoadField perdeu informação local; uniões heterogêneas mantêm
o caminho Value. O canário concatena o resultado string inferido com um número.

Facts e layouts derivados desses tipos guiam a IR e o assembly: interfaces com
layout provado usam offsets e bits de presença, e strings literais usam dados
estáticos. Não se deduz layout de classes por nome de campo. O canário
`typed_inference_core` e `pipeline/typed-contract.test.ts` verificam execução,
inferência e ausência de lookup/alocação nos getters em ARM64 e x86_64.
O operador `in` usa o mesmo descritor de shape, com metadados opcionais para
bits de presença, e consulta a existência do campo sem ler seu valor. O helper
é incluído somente quando o operador aparece; o descritor reserva uma palavra
para o ponteiro opcional de metadados. Arrays usam o tamanho e índices canônicos.

Interoperabilidade: [NATIVE_INTEROP.md](NATIVE_INTEROP.md) detalha JSI/TurboModules,
o host Swift por ABI C/Value e o caminho JNI direto Java/Kotlin sem adaptador
C++, com smoke executável e limites de validação.

## Direção de Produto
- A direção de produto do projeto é canônica em `documentation/reference/PRODUCT_DIRECTION.md`.
- O compilador e o runtime core não devem ser tratados como framework de UI.
- UI, TSX, janela, GPU e renderização nativa pertencem à camada de features/bibliotecas instaláveis, não ao contrato mínimo do core.
- O suporte do core a TSX intrínseco deve permanecer genérico: identificadores JSX minúsculos baixam para strings, sem conhecimento específico de HTML/UI.
- O projeto deve permanecer neutro o suficiente para backend e frontend.
- Direções futuras de tipos físicos/layout controlado também devem respeitar portabilidade mínima para JavaScript quando esse for um objetivo explícito do produto.
- O core não define política de rasterização, telemetria visual ou fallback de viewport/pixel; essas decisões ficam fora do contrato mínimo e são tratadas no host/runtime Android.
- A direção atual para UI é:
  - surface React-like;
  - reatividade granular por definição;
  - multithread por arquitetura;
  - renderização nativa desacoplada do core.
- A trilha web de UI deve permanecer em bibliotecas workspace externas:
  - `ts-native-ui`: componentes, sinais, router e JSX; `ts-native-ui-css`: parser, valores e seletores; `ts-native-ui-engine`: o motor
    (`src/box-tree/`: estilo, layout, pintura, rolagem, entrada) e o provider de compilação; `ts-native-ui-gpu`: o desenho;
    `ts-native-ui-engine-{android,macos,windows}`: a janela de cada sistema; `ts-native-ui-test`: a cena de teste;
  - a cadeia de execução está em `documentation/reference/TS_NATIVE_UI_API_FLOW.md`, o papel de cada arquivo em
    `TS_NATIVE_UI_MODULE_MAP.md` e as funções que o host chama em `ABI_SYMBOLS.md` ("Exports do app de interface");
  - o app usa a convenção do React (`export default function App()` + `import "./app.css"`) ou páginas em `app/`; o provider escreve o resto;
  - o fluxo de roteamento `tsNativeAppRouter` está na camada de biblioteca instalada e no modo V1 cobre:
  - descoberta de rotas file-based em `app/` (estáticas, dinâmicas `[param]`, grupos `(grupo)`, layouts `_layout.tsx`) via `packages/ts-native-compiler/src/features/router/routeDiscovery.ts`;
  - validação de compilação de manifestos de rotas estáticas (`"/"`, `"/about"`) e dinâmicas (`"/users/[id]"`) por fixture;
  - runtime de navegação in-memory com stack exposto para app code pela surface pública de `ts-native-ui` (`useRouter`, `usePathname`, `useParams`, `push`, `replace`, `back`, `preload`);
  - `native:router` permanece como identificador interno da feature do compilador e em diagnósticos; código de aplicação deve preferir imports de router a partir de `ts-native-ui`;
  - o exemplo `examples/ts-native-ui-example/app/` demonstra rotas file-based com `index.tsx`, `_layout.tsx` e `notes/[id].tsx`;
  - não há ainda promessa de middleware, deep links nativos, tab bars, cache/SSR, prefetch de dados ou animações de transição nesta fase; `preload()` é apenas uma dica conservadora de aquecimento/normalização de rota.
  - a surface JNI é acelerada pelo gerador `scripts/generate/generate-jni-bindings.ts` e pelo catálogo `packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts`, que mantêm a surface JNI em metadata TS em vez de helpers nativos ad hoc.

## Pipeline

1. `cli.ts` recebe `entry.ts` e caminho de saída, chama `compile(...)`.
2. `packages/ts-native-compiler/src/index.ts` cria `ts.Program`, detecta imports nativos e constrói `LoweringContext`.
  - Os `lib.*.d.ts` do pacote `typescript` são parseados (e bindados) uma vez por processo e compartilhados por todos os `ts.Program`: o principal, os de `typecheck-sources`/`parseFile` e o de cada módulo de runtime de feature (`pipeline/lib-source-cache.ts`). A chave inclui as opções que mudam parse/bind; fonte do projeto e do runtime não entra no cache. Sem ele, cada Program reparseava a lib (66 Programs e 4.225 parses no `test-http-outgoing-finish`, contra 195 com o cache). Contrato de custo: teste "lib.*.d.ts do TypeScript é parseado uma vez…" em `tests/compiler.test.ts`.
  - O ponto fixo de `prepareFeatureRuntimeModules` (`pipeline/features.ts`) reaproveita o módulo de runtime de uma feature (o mesmo `Program`) quando as entradas `[entryPath, includeInTypedLayoutPass]` e a plataforma são as da iteração anterior. Antes, cada iteração recriava o Program de toda feature: 66 Programs no `test-http-outgoing-finish` contra 22 agora, e 26 contra 9 no `buffer_basic`. Contrato de custo: teste "o ponto fixo dos runtimes de feature cria cada Program uma vez…" em `tests/compiler.test.ts`.
  - Os Programs de runtime de uma compilação compartilham um host (`createRuntimeModulesHost` em `pipeline/features.ts`) com as consultas ao disco memorizadas (`fileExists`, `readFile`, `directoryExists`, `realpath`): o disco não muda durante a compilação, e cada Program refazia as mesmas consultas ao resolver imports. O texto é compartilhado, mas cada Program parseia o seu próprio SourceFile.
  - `createNativeTsCompilerOptions` usa `libReplacement: false`: a lib é sempre a embutida no `typescript` que o compilador carrega. Ligado (o padrão no TS 5.x), cada `/// <reference lib>` procurava `@typescript/lib-*` subindo todos os `node_modules` a partir do `process.cwd()`: 7.812 de 8.365 consultas ao disco numa compilação do `buffer_basic`, e a lib dependia de onde o CLI era chamado.
  - Orquestra features nativas exclusivamente por `packages/ts-native-compiler/src/features/registry.ts` (ordem fixa base: `native:gc` inicializa antes dos runtimes que alocam globals, depois `native:test`, `native:performance`, `native:map`, `native:set`, `native:time`, `native:string`, `native:json`, `native:ts`; bindings auxiliares: `native:console`, `native:objects`, `native:threads`, `native:timers`; `native:async` roda por ultimo para transformar corpos ja reescritos pelos outros passes).
   - Carrega features externas instaláveis a partir de `dependencies/devDependencies` via metadado `nativeCompiler` do pacote (`featureId`, `entry`, `types`, `abiVersion`).
   - Feature externa carregada pelo compilador declara `typescript` com o mesmo range do `packages/ts-native-compiler` para resolver a MESMA cópia. Duas versões no processo custavam ~110 ms por compilação (avaliar o segundo `typescript.js`) e são armadilha: `SyntaxKind` coincide entre 5.9 e 6.0, mas `TypeFlags` não (String 4 vs 32), então `type.flags & ts.TypeFlags.X` com o `ts` da feature sobre um tipo do checker do compilador erraria em silêncio.
   - Usa orquestradores de pipeline em `packages/ts-native-compiler/src/pipeline/*` para diagnóstico, feature composition e lowering.
   - Cada feature declara dependências (`requiresFeatures`) e runtime compilável (`runtimeEntries`) no contrato canônico.
   - Cada feature injeta runtime por `runtimeModules(...)` e aplica transformações de IR por seu módulo `features/<name>/index.ts`.
   - Antes do lowering, monta `RuntimeCapabilityManifest` e facts do `TypeChecker` para slicing de runtime e otimização tipada.
   - Antes do lowering, prepara módulos locais com ordenação determinística por dependência e prelude de bindings de import (`runtime/module-p1.ts`, escopo P2). O nome que é só tipo sai aqui, com ou sem a palavra `type` (`runtime/erased-names.ts`, KNOWN_ISSUES §747).
   - Nesse grafo runtime, `import { type X }` e `export { type X } from` com apenas bindings de tipo continuam visíveis ao checker, mas não carregam o módulo na emissão; imports mistos preservam a dependência de valor e `import "./m"` preserva efeitos colaterais (`module_type_only_graph`).
   - Executa validação `TS Native Strong` (fail-fast) para restringir semântica dinâmica incompatível com layout previsível.
   - Diagnósticos sintáticos de TS no código do projeto falham a compilação com mensagem `[compile] [ts] ...`; diagnósticos semânticos selecionados (ex.: `TS2678`) são reportados como hint.
3. `packages/ts-native-compiler/src/parser/lower.ts` converte AST TypeScript em IR.
4. `packages/ts-native-compiler/src/features/map/resolve-pass.ts`, `packages/ts-native-compiler/src/features/set/resolve-pass.ts`, `packages/ts-native-compiler/src/features/string/resolve-pass.ts`, `packages/ts-native-compiler/src/features/json/resolve-pass.ts` e `packages/ts-native-compiler/src/features/ts/resolve-pass.ts` reescrevem formas canônicas de `native:map`/`native:set`/`native:string`/`native:json` e aliases de `native:ts` para intrínsecos (`__ntsc_map_*` / `__ntsc_set_*` / `__ntsc_string_*` / `__ntsc_json_*`).
5. `packages/ts-native-compiler/src/optimizer/lower-async-pass.ts` transforma `async/await` suportado em coroutine frame stackless (`HeapKind.AsyncFrame`) com intrínsecos `__ntsc_async_alloc_frame`, `__ntsc_frame_load` e `__ntsc_frame_store`.
6. `packages/ts-native-compiler/src/optimizer/resolve-typed-layout-pass.ts` reescreve acesso tipado (`MemberAccess`/`Assignment`/`delete` suportados) para nós de campo/presença com layout fixo. Como o TypeScript é estrutural, o acesso leva o shape do layout e o emitter o confere em runtime (`cmpHeapShape`), caindo no acesso por nome quando o objeto tem outro layout (KNOWN_ISSUES §178). O passe dispensa o guarda quando a origem do objeto é exata (literal com o layout, `const` iniciado por um, função cujos `return` são todos um) e para tipos reservados do runtime (`__Ntsc*` declarados em `features/*/runtime/`, nominais: só o runtime cria esses objetos, e `assertInternalLayoutFlows` barra em compilação um valor de outro layout entrando neles). Para saber se um valor é um objeto de um desses tipos, o runtime usa `__ntsc_layout_is_native<T>(v)` (identidade de shape), não leitura por nome. A chave do layout e a do descritor de shape codificam cada nome com o seu tamanho (§181). Antes de tudo isso, `optimizer/raw-module-names-pass.ts` troca as constantes inteiras de um módulo `"use raw"` pelo seu número nos módulos que não são crus, onde a palavra de máquina seria lida como `Value` (KNOWN_ISSUES §350).
7. `packages/ts-native-compiler/src/optimizer/*` executa pipeline de otimização por nível:
   - `O0`: sem otimização;
   - `O1`: canonicalização/const-prop/dce/cfg-simplify (subset atual);
   - `O2`: inclui detecção de loops contados com validação MIR+SSA, `TypedMIR` e escape analysis conservadora (fail-fast).
8. `packages/ts-native-compiler/src/llvm/emit.ts` converte IR em assembly textual usando `AssemblyBuilder`.
9. `packages/ts-native-asm/src/index.ts` delega instruções para backend (`arm64`/`x86_64`) e aplica LIR+linear-scan no caminho de loop otimizado.
10. `cli.ts` chama `clang` para montar/linkar o binário final no target do host.
  - O andamento sai de `src/progress.ts` (exportado como `ts-native-compiler/progress`): cada etapa chama `progress?.step(...)` e, onde há o que contar, `count`. Só `ntsc` o liga, num terminal, com `NTSC_PROGRESS=lines` ou com `--live`; ele não entra no programa gerado.
  - `.s` acima de 2 MB é montado em partes, em paralelo, e o link recebe os `.o`; `NTSC_ASM_JOBS=1` volta ao caminho original (o `.s` inteiro, sem divisão nem remoção). O número de partes é a menor potência de dois que as deixa com até ~2 MB, e só depende do programa; quantas montam ao mesmo tempo são os núcleos livres (`núcleos - loadavg`, até 8) e nunca menos que metade deles (`assemblyJobs`), ou `NTSC_ASM_JOBS`: numa máquina ocupada, uma por vez levava o dobro. O módulo de Swift (`--module`) é compilado enquanto as partes são montadas. O `.o` de cada parte fica no cache da máquina (`pipeline/assemble.ts`; tipo `object`): a chave é o texto da parte mais o que o próprio driver diz que vai rodar (`-###`: assembler com caminho e versão, alvo, SDK e flags). Para uma mudança só mexer na parte dela, a função vai para a parte que o seu nome escolhe, o rótulo que atravessa partes tem o nome do que ele guarda (não o número global do emissor) e os outros são contados dentro da parte. No app de pedidos (`.s` de 111 MB, 64 partes), mudar uma tela ou o CSS monta 2 partes. O Android não passa por aqui: o CMake monta o `.s` inteiro. A divisão (`packages/ts-native-asm/src/parallel-assemble.ts`) mantém função inteira por parte e junta quem cai na seguinte ou usa desvio condicional; referência entre partes só por forma relocável (`bl`/`b`, `adrp`+`@PAGEOFF`/`:lo12:`, `.quad`). Rótulo local usado por outra parte vira global oculto (`.private_extern`/`.hidden`, fora dos exports), dado fica na parte 0 e literal coalescível do Mach-O vai para cada parte. Diretiva desconhecida ou falha numa parte volta ao `.s` inteiro. Medido no `test-http-outgoing-finish` (`.s` de 32 MB): `clang -c` de 6,25 s para 1,47 s; exports da dylib e símbolos externos iguais. Em executável sem fonte C linkada, a divisão também deixa de fora a função que nada alcança a partir de `_start`/`_main` (ou `main` no ELF) e do dado: nenhum `bl`, `adrp`, `.quad` nem queda de função viva cita o rótulo dela. No http isso tira 184 funções (8% do `.s`), e o binário cai de 9,7 MB para 8,9 MB. Abaixo de 2 MB a remoção vale sozinha (uma parte, o link recebe um `.s` menor): nos fixtures de 0,5 a 7 MB, de 40% a 84% do `.s` era runtime tecido e nunca chamado (`constructor_overload_native`: binário de 226 KB para 70 KB). Biblioteca não passa raízes: o host procura símbolos por nome.
  - `--artifact=shared` pode receber `--platform=darwin|linux|android|ios|ios-simulator` e `--format=macho|elf`.
  - iOS ARM64 shared usa `--platform=ios|ios-simulator --ios-deployment-target=15.1` (default 15.1). O backend emite `.build_version` específico; no macOS o CLI usa `xcrun`, SDK iphoneos/iphonesimulator e triple correspondente para link real. `--no-link` preserva o assembly para integrar em outra biblioteca/host. O host chama `main` uma vez para inicializar módulos antes dos exports C.
  - Para targets não-host sem linker integrado (ex.: `--platform=android`), o CLI escreve o `.s` no formato solicitado e encerra sem link local; o link final fica a cargo do host/toolchain externo (ex.: Gradle/CMake + NDK).

## Moldes de literais (array/objeto) — `runtime-core.ts`

Array literal com ≥ 6 elementos constantes e objeto literal com ≥ 4 propriedades constantes (inteiro taggeado, fracionário/grande, string, booleano, null, undefined) não gravam campo a campo no `_main`/na função: o emissor cria um molde imutável (`.L_ntsc_array_mold_N`, `.L_ntsc_object_mold_N`) por `addConstData` (seção fora do intervalo de raízes do GC), faz `memcpy` para o buffer/objeto recém-alocado e grava só os campos dinâmicos. É copy-on-init, não objeto estático: identidade, mutação e reavaliação (laço, `main` reentrante) não mudam. Raw lane (`"use raw"`) e objeto tipado com campo opcional ficam no caminho antigo. Contrato verificado por `codegen_array_literal_mold` e `codegen_object_literal_mold`. Medição e motivos de não usar objeto imortal: `KNOWN_ISSUES.md` §331.

## Acesso ao frame no arm64

Ao fechar o frame, o builder analisa a pilha no grafo de controle e elimina
salvamentos mortos. Com a profundidade final comprovada, acessos longos
relativos a x29 podem usar o deslocamento equivalente a partir de SP.
O layout do frame e a ABI permanecem iguais. As condições e chaves de
diagnóstico estão em `packages/ts-native-asm/src/post/README.md`.

## Acessos por largura no arm64

Para cargas e escritas de 1, 2, 4 e 8 bytes, `emitSizedAccess` incorpora o
deslocamento à instrução. LDR/STR aceitam de 0 a 4095 unidades da largura
do acesso. LDUR/STUR aceitam de −256 a 255 bytes, inclusive sem alinhamento.
A largura e a extensão de sinal da carga são preservadas. Fora desses limites
ou com base SP e deslocamento diferente de zero, o backend calcula o endereço
em x16, usando x17 para constantes grandes. Assim evita introduzir uma nova
verificação de alinhamento de SP. Os limites e aliases são cobertos em
`packages/ts-native-asm/src/arch/arm64-sized-address.test.ts`.

## Desvio sobre comparação no arm64 (`fuseFlagBranch`)

Onde o builder SABE que o flag booleano morre no desvio (hoje só `emitTruthyValueFlag`), `branchOnDeadFlag` chama `ArchBackend.fuseFlagBranch` (opcional; só o arm64 implementa) e `cmp; cset R, cc; cbnz R, L` vira `cmp; b.cc L`. Não existe análise de vida geral: chamar `fuseFlagBranch` com o flag ainda vivo é bug. x86_64/armv7 seguem com `setcc`/`test`.

## Cadeia de quadros ARM64

Em `enterFrame`, os cinco pares x19–x28 são salvos antes do par x29/x30.
O novo x29 aponta para o x29 do chamador e o endereço de retorno fica em
[x29 + 8]. Assim um perfilador pode seguir a cadeia de quadros sem conhecer
os registradores salvos pelo compilador. O bloco continua com 96 bytes.
Os locais ficam abaixo de x29 e o primeiro argumento de pilha permanece em
[x29 + 96]. `leaveFrame` restaura os pares em ordem inversa. Rotinas com
prólogo manual têm convenções próprias e precisam de validação separada.

## Nome ou membro da biblioteca que o runtime não tem

As tabelas dizem o que **funciona**; o que TypeScript declara e não está nelas é recusado antes de baixar a árvore, com a alternativa. Assim nenhum nome chega ao emissor sem existir.

- `strict/library-values.ts`: cada valor global (`Promise`, `Math`, `parseInt`) e o que se pode fazer com ele.
- `strict/lib-members.ts`: de que interface da biblioteca vem cada membro lido. Antes o programa compilava e lia `undefined`.
- `strict/unknown-names.ts`: troca o erro do TypeScript sobre um nome do navegador, do Node ou de um módulo `native:` não importado.

Quem implementa um método novo o registra na tabela da feature, e a recusa some sozinha. `strict/library.test.ts` passa a biblioteca inteira pelo compilador.

## Pacote do npm que não compila

Uma dependência não afrouxa o TS Native Strong. Quando um import de valor cai num pacote sem código em TypeScript, `runtime/module-p1.ts` junta todos os casos
do programa (`MissingCodeError`) e `strict/package-report.ts` lê o JavaScript que rodaria, com as dependências dele, **só para julgar**: nada dele entra no
programa, e nada disso roda quando a compilação dá certo. Sai um aviso por tipo de incompatibilidade, com o primeiro lugar e a contagem (`@ts-nocheck`, `any` no
JSDoc, módulo do Node e o `native:` equivalente, CommonJS, as regras de `strict/native-strong.ts` e os erros do TypeScript), e um erro por pacote, com os passos
do fork. Um pacote que já traz TypeScript e é recusado recebe a mesma orientação depois dos seus erros.

O fork é um pacote do projeto (`workspaces`) com o mesmo nome: `pipeline/workspace-modules.ts` o põe no lugar do instalado, então o import não muda. Só vale
para pacote do próprio projeto; os do compilador continuam sendo só o último recurso.

## Registradores (arm64 e x86_64)

O emissor pede registradores virtuais; a alocação por função é feita em `ts-native-asm/src/post/register-allocation.ts`, depois que a função fecha.
Contratos e chaves (`NTSC_ASM_ALLOC`, `NTSC_ASM_ALLOC_CHECK`) em `packages/ts-native-asm/src/post/README.md`.

## Pós-passe sobre o texto asm (`packages/ts-native-asm/src/post/`)

`leaveFrame()` (builder, `index.ts`) chama `runFramePostPass(arch, lines, frame.prologueStart)` sobre a função recém-fechada. Só o arm64 tem passe (x86_64 e ARMv7 ficam byte-idênticos). O parser (`arm64-parse.ts`) modela cada linha (registradores lidos/escritos, fluxo, efeito na pilha) e REJEITA o que não conhece: a função inteira fica intacta (`[sp,x,lsl]`, frames de helper asm, `svc`, diretivas). `cfg-liveness.ts` monta CFG + vivacidade para trás; `save-elim.ts` remove os pares `str xR,[sp,#-16]!` / `ldr xR,[sp],#16` (R em x9..x15) com R morto depois do restore: o emissor salva os 7 temporários caller-saved em todo `bl`, vivos ou não (18% das instruções do app de pedidos). As condições de segurança (pilha abstrata, vivacidade em todos os caminhos, acesso `[sp,#imm]`, regra I2 do GC para ponteiro derivado, setjmp) e a auditoria de ABI dos helpers asm estão em `post/README.md`. Chaves: `NTSC_ASM_POST=0` desliga tudo, `NTSC_ASM_SAVE_ELIM=0` a fase, `NTSC_ASM_POISON_DEAD=1` grava `0xdead<<48` nos registradores dados como mortos (os testes pegam vivacidade errada). Invariante de contrato: o comprimento de `lines` não muda (o builder nomeia rótulos por `lines.length`); a linha removida vira `""` e `emit()` a descarta. `NTSC_GC_STRESS=N` (compilação, só arm64 + GC self-hosted): o shim `ntsc_alloc_heap/raw` coleta a cada N alocações; desligado não emite nenhuma instrução. Medição: `bun run scripts/dev/asm-traffic.ts <.s> [--audit]`.

## Código morto em biblioteca (`--artifact=shared`)

O link de uma biblioteca passa ao `partitionAssembly` como raízes todo `.globl` que não é função interna mangled (`__ntsc_fn_*`); dado e literal ficam vivos e levam o que citam. Função interna que nenhuma raiz ou dado alcança não vai ao montador (467 funções / 5,3% das instruções no app de pedidos). `--keep-dead` / `NTSC_KEEP_DEAD=1` desliga; o `.s` em disco segue inteiro. Símbolos locais: `-Wl,-x` (Mach-O), `--keep-symbols` preserva (KNOWN_ISSUES §331).

## Módulos Virtuais de Aplicação (provider genérico)
O compilador não conhece nenhum framework de UI. Bridges de app e hosts de
plataforma entram como **módulos virtuais** descobertos nas dependências do
projeto, pelo mesmo mecanismo das features externas:

1. o pacote declara `nativeCompiler.virtualModuleProvider` + `virtualModuleAbiVersion` no `package.json`;
2. `packages/ts-native-compiler/src/pipeline/virtual-modules.ts` descobre, carrega e chama `createVirtualModules(context)`;
3. o provider devolve módulos declarativos:

```ts
{ virtualPath, source, excludeFromJniMetadata?, providesSyntheticJniHost? }
```

O compilador injeta `source` em `virtualPath`, adiciona o path aos `rootNames` e
lê apenas as duas flags:
- `excludeFromJniMetadata`: o módulo não entra na coleta de metadata JNI do source do usuário;
- `providesSyntheticJniHost`: o módulo instala host JNI sintético (não pode coexistir com ABI JNI declarada no source).

`context` é genérico: `entryPath`, `compilerOptions`, `projectRoot`, `artifactMode`,
`platform`, `format`, e `live` quando o programa é de desenvolvimento. Nenhum nome de framework aparece no compilador.

A UI implementa esse contrato em `packages/ts-native-ui-app/`: um módulo só, com as páginas, o CSS, as
fontes e os SVG do app, e as funções que o host de cada sistema chama. Um app de terminal que não declara a dependência não recebe
módulo virtual algum.

### Programa que muda enquanto roda (`--live`)

`ntsc compile … --live=<pasta>` emite o programa com uma porta em cada função dos arquivos do projeto e continua vivo: a cada lista de arquivos mudados devolve uma biblioteca (no Mac, uma imagem) só
com o que mudou, os erros, ou o motivo para recomeçar. Vale para macOS e Android em arm64. O compilador só faz a biblioteca: quem a leva ao processo e a carrega é o provider, que recebe o canal em
`context.live`. `src/live/` decide e corta; `llvm/emitter/live.ts` guarda o que o emissor sabia do programa. Sem `--live` o `.s` é o mesmo de antes. Ver `HOT_RELOAD.md`.

### Não fazer de novo o que já está feito (`src/reuse/`)

Quem compila (o app da UI, a CLI, o check) pode guardar, ao lado do que foi feito, **de que** aquilo foi feito: `traceBuild` roda o compilador com o rastreador e devolve cada arquivo lido, nome
procurado e pasta listada; `record.ts` escreve isso com a chave do pedido, e `currentRecord` só o devolve se tudo continua igual. O compilador não decide nada: `ts-native-compiler/reuse` é uma
biblioteca. Na dúvida (algo mudou durante a compilação, um arquivo feito foi mexido) não há registro. Com `--live`, `NTSC_LIVE_HAS=<resumo do .s>` diz que programa já está feito: se é o mesmo,
o compilador fica vivo sem montar nem ligar.

### Módulos do sistema (`apple:`, `android:`, `c:`)

Uma feature que declara `systemModules` (`features/contracts.ts`) escreve o TypeScript de `<esquema>:<nome>` a partir do que o SDK publica.
`pipeline/system-modules.ts` lê o programa uma vez para saber quais módulos ele importa e que nomes ele escreve, pede às features os arquivos e o lê de novo
com eles; um programa sem esses módulos é lido uma vez só. A mesma feature é dona de uma extensão (`.swift`, `.kt`): um import relativo dela entra pelo mesmo
caminho, e o que se compilou vai ao link (`native:link`) ou, no Android, a `<saída>.classes.jar`. `pipeline/system-types.ts` pede o mesmo sem corpos, para o editor (`ts-native types`). Os objetos
que atravessam são classes de `features/native-object`. `apple:` e `c:` leem cabeçalhos pelo mesmo `pipeline/clang-tree.ts`, que chama o `clang` e guarda o
índice; o que cada um aproveita da árvore fica na feature.
Depois da checagem, `pipeline/unreached-members.ts` tira da compilação o que o programa não alcança nos arquivos que só declaram (`declaring`, hoje os de `apple:`).

`android:extends/<classe>` escreve em Kotlin a subclasse que só o Android cria (`JobService`, `Service`), e `android:context` é o `Context` do processo, com ou sem Activity. O que o app precisa por
causa de uma classe (permissão, serviço, chave do `Info.plist`) é dito por `whenExtended`, de `native:link`, e sai em `<saída>.link.json`.

O que se guarda deles entre compilações, e os objetos de Swift e Kotlin, fica no cache da máquina (`pipeline/cache-root.ts`): conteúdo com nome
por digest, um teto só e descarte pelo uso. Regras em `CHECKS.md`, "Cache e saídas".

### Módulo do programa (`--module`)

O caminho contrário. `features/exports` lê, no programa já tipado, o que a entrada exporta, e devolve um módulo a mais em TypeScript (`finish`, em
`pipeline/system-modules.ts`) com uma função de C por função exportada: para o resto da compilação ele é um módulo virtual como os outros. Depois do emissor,
`cli.ts` pede à feature o módulo de Swift, antes do link, ou o objeto de Kotlin. O que um pacote registra com `abi.c` num módulo virtual também aparece no
módulo de Swift: o host da UI usa isso, e o compilador não sabe o nome dela.

## Fronteiras e Ownership
- Feature modules (`packages/ts-native-compiler/src/features/*`):
  - Fachada de orquestração por feature para reduzir acoplamento de `index.ts`.
  - Registry canônico: `features/registry.ts`.
  - Contrato canônico por feature: `features/<slug>/feature.contract.json`.
    - Campos estruturais obrigatórios:
      - `requiresFeatures`
      - `runtimeEntries`
      - `capability`
      - `docs`
      - `fixtures`
      - `matrixIds`
      - `tests`
  - Scaffold canônico para feature nova: `bun run feature:new --id ... --slug ... --capability ...`.
  - Features nativas atuais do core: `test`, `performance`, `map`, `set`, `time`, `string`, `json`, `ts`, `console`, `objects`, `array`, `ffi`, `mem`, `u32`, `jni`, `router`, `threads`, `timers`, `async`.
  - Features externas (ex.: `native:date`) entram via pacote instalável com contrato `nativeCompiler` no `package.json`.
  - Hooks canônicos por feature:
    - `collectRuntimeCapabilities`
    - `collectRuntimeCapabilitiesFromRuntimeImports` (opcional; para capabilities exigidas por imports no runtime de outra feature). Recebe também os `bindings` da própria feature: uma feature sem chave no manifesto (externa, como o `native:date`) marca ali que um runtime a usa (KNOWN_ISSUES §159).
    - Peças de erro que vários runtimes usam ficam numa feature interna, `native:errors` (sem d.ts), e não copiadas em cada runtime. O núcleo TLS (`features/tls/runtime/core`) é a única cópia (KNOWN_ISSUES §174, §175, §355).
    - `importsLoweredBySymbol` (opcional, declarativo): nomes que a feature reescreve em cada uso pelo símbolo do import (singletons `crypto`, `u32`); o prelúdio de alias de um runtime não cria `const` para eles.
    - Passes que resolvem usos pelo checker (`resolveNativeSingletonPass`, o do `native:date`) usam `checkerByFile` para as ASTs de runtime: cada módulo de runtime tem o próprio programa.
    - `runtimeCapabilitiesFromManifest`
    - `validatePrerequisites` (opcional)
    - `runtimeModules`
  - Não substituem runtime/optimizer/emitter; apenas compõem fluxos por domínio.
- Parser/Lowering (`parser/lower.ts`):
  - Único responsável por transformar AST TS em IR.
  - Não conhece instruções de arquitetura.
  - O plano de colisões de topo em `pipeline/diagnostics.ts` usa símbolos do checker: declarações importadas mantêm o nome que o prelúdio de alias espera; homônimos privados recebem nomes por módulo. Se duas declarações homônimas forem importadas, a colisão é recusada em vez de gerar labels ambíguos.
  - Bindings de import nativo (`import x from "native:m"` vira `const x = <runtime>;`) são baixados para todos os módulos antes de qualquer corpo de módulo (`lowerProgramSourceStatements`, `hoistedAliasSourceByFile`), como o ES liga todo import antes de avaliar. O plano de colisões conta esses bindings: o mesmo nome para o mesmo export é inofensivo; uma declaração homônima noutro módulo é renomeada; o mesmo nome para exports diferentes é recusado (KNOWN_ISSUES §155). Os bindings de import de módulo do usuário que viram `const` no prelúdio (alias `g as f`, default, namespace) não são içados: o prelúdio roda no começo do corpo do próprio módulo. Por isso o mesmo nome em dois módulos colide mesmo com o mesmo alvo, e esses bindings são renomeados por módulo (`common__<módulo>`): as referências que resolvem para o símbolo do binding (o alias, antes de seguir para o alvo) e o prelúdio regerado usam o nome novo (KNOWN_ISSUES §162, §198).
  - Os runtimes de feature são programas à parte no mesmo escopo plano (`planRuntimeTopLevelRenames`): um nome de topo de runtime que colide com o programa ou com outro runtime é renomeado dentro dos runtimes (`<nome>__rt_<módulo>`), inclusive o que um arquivo interno exporta para outro; só não mudam os nomes que um `import` de `native:x` alcança (`exportNames`), os de prefixo de ABI e os alcançados por string. O rename é por arquivo + nome, para o arquivo compartilhado por dois runtimes (tecido uma vez) e quem o importa concordarem, e os prelúdios de alias dos runtimes são refeitos com os nomes novos (KNOWN_ISSUES §211). O inverso vale para os nomes reservados de runtime (o que um `native:x` alcança e os bindings dos imports nativos de um runtime): quem cede é a declaração do programa, renomeada pelo mesmo plano de colisão do usuário, antes da captura de variáveis (KNOWN_ISSUES §218).
- IR (`ir/nodes.ts`):
  - Contrato semântico intermediário.
  - Deve permanecer estável para permitir evolução incremental do backend.
  - `AwaitExpression` representa o ponto semântico de suspensão antes do lowering final de `native:async`.
- Emitter (`llvm/emit.ts`):
  - Mapeia IR para operações do `AssemblyBuilder`.
  - Regras de runtime de alto nível (console, exceções, closures) vivem aqui.
  - `Value Core V1` é o contrato efetivo para `int/bool/null/undefined/ref`; `String` já é ref canônica de heap.
  - O subset heap migrado (`ObjectLiteral`, `ArrayLiteral`, `Closure`, `NewError`, `MemberAccess`, `OptionalChain`) deve passar por `llvm/emitter/runtime-core.ts`, não por layout manual em `expr.ts`.
  - No caminho `TS Native Strong`, `LoadField`/`StoreField`/`CheckPresence`/`SetPresence`/`ClearPresence` usam acesso direto por offset + bitmap de presença (sem lookup por nome).
  - `obj[k]` com união literal fechada no caminho tipado é emitido como dispatch estático por campo (sem `_ntsc_get_property/_ntsc_get_index`).
  - Em modo `native:test`, o fallback dedicado de `expect(...).toBe(...)` pode ser desativado para privilegiar o runtime canônico.
  - Em modo `native:performance`, o emitter injeta `__ntsc_performance_tick()` após statements para despacho deferido de observer.
  - Uma condição que só decide para onde ir vira desvio direto (`llvm/emitter/conditions.ts`), sem criar o booleano.
  - Cada lugar que lê ou escreve um nome constante lembra a forma vista (`reservePropertySite`), e o método que só usa `this` recebe o receptor no lugar de um registro (`receiver-members.ts`).
  - Decisões de `truthy/nullish` são centralizadas em `llvm/emitter/value-tags.ts` para manter semântica consistente entre `if/while`, `&&/||`, `?:`, `?.` e `??`.
  - Slots de frame locais/parâmetros são namespaced por função para evitar colisão em `varTypes`, shape hints e caches de otimização.
  - Em `O2`, loops contados anotados pelo optimizer podem usar fast-path dedicado sem cadeia genérica de comparação.
- Optimizer (`optimizer/*`):
  - Mantém ordem determinística de passes por nível.
  - Gera/valida MIR em CFG+SSA para caminhos otimizados.
  - Gera `TypedMIR` resumido para regiões tipadas (`loop`, `switch`, `member-access`) com facts vindos do checker.
  - Aplica scalar replacement conservadora para objeto local simples quando o valor não escapa.
  - Falha em compilação com diagnóstico `[opt:<stage>]` quando invariantes de otimização não são atendidas.
- Features (`features/<nome>/`): uma feature `native:*` é a sua pasta inteira. `index.ts` (o que ela liga no pipeline), `bindings.ts` (quais nomes o programa importou), `resolve-pass.ts` (reescrita para intrínsecos), `runtime/` (a implementação em TypeScript), `feature.contract.json`, `README.md` e testes. De fora só se importa o `index.ts` e os vocabulários publicados (`ts/catalog.ts`, `ffi/jni-table.ts`...); `check:architecture` cobra. O registro (`registry.ts`) é a única lista.
- Runtime (`runtime/*`):
  - É responsável por capabilities, slicing e helpers do core.
  - `features/ts/catalog.ts` é o catálogo canônico de intrínsecos do compilador consumido por features, passes e emitter.
  - Runtime de feature entra como módulos TS reais (`runtimeEntries`), não por builder de string.
  - Runtime de feature pode importar outro módulo `native:*` pela API pública; o pipeline resolve named imports do runtime injetado antes do lowering.
  - O grafo de features é explícito:
    - core em ordem estável do registry;
    - externas em ordem topológica por `requiresFeatures`;
    - dependência ausente, conflito de `featureId` e ciclo são fail-fast.
  - `runtime/core-types.ts`, `runtime/core-shapes.ts` e `runtime/core-heap.ts` definem o contrato canônico do subset heap migrado.
  - `runtime/value-core.ts` e `runtime/string-core.ts` definem as constantes e helpers do `Value` low-tagged e da `String` canônica.
  - `HeapKind.AsyncFrame = 7` representa o frame heap do lowering de `async/await`.
- Runtime de memória (GC escrito em TS, `packages/ts-native-compiler/src/runtime/gc/kernel.ts`, o mesmo em executável e `shared`):
  - O tracking de alocação não usa hash table global. Como todo payload é `header + sizeof(NtscAllocationHeader)`, `ntsc_allocation_lookup` recupera o header em O(1) (`payload - sizeof(header)` + validação de `magic`); uma tabela página→chunk (endereçamento aberto, chave `endereço >> 12`, uma entrada por página de 4 KiB de cada chunk; `ntsc_find_chunk` é O(1), uma sondagem) fornece o containment seguro entre mmaps (substituiu o vetor ordenado com busca binária, 2026-12-12). O laço de `ntsc_gc_mark_slots` faz tag, faixa, tabela e teste de marca inline. Não há rebuild de índice por collect; o sweep zera `magic` dos headers liberados. `collected`/`ntsc_gc_collected_bytes` contam `allocation_size` (consistente com `live_bytes`).
  - Coerência do GC (P1.B): o sweep libera alocações não marcadas em **ciclo único** (gate `NTSC_GC_DEFERRED_FREE`; removido o two-phase `reserved`). Closures **não** são mais pinados como root permanente (gate `NTSC_GC_FUNCTIONS_ARE_ROOTS 0`): são coletados quando inalcançáveis das roots reais — BSS estático (`ntsc_gc_roots_start..end`), stack+registradores (setjmp + spill do shim de alloc) e ranges explícitos. Auto-GC é agendado por live-bytes no caminho de alloc e por churn (`>= 12MiB` desde a última coleta) nas fronteiras de frame, sem backoff de no-progress. Chunks de 32KiB vazios vão para um freelist (cap 512 = 16MiB) com reuso antes de `mmap` e devolução ao OS acima do cap. Values mantidos em memória C fora do BSS escaneado podem ser registrados como roots via `ntsc_gc_register_root_range`/`ntsc_gc_unregister_root_range` (hoje nenhum caso: a tabela de timers guarda só IDs; o callback vive no BSS do TS). Resultado: footprint do probe macOS loop-tap 200 caiu de ~22GB para ~0,65GB. Detalhe e resíduo em `documentation/reference/KNOWN_ISSUES.md` §1.3.
  - O GC self-hosted oferece pacing cooperativo opt-in, sem dependência de framework: `ntsc_gc_set_cooperative(1)` converte triggers do allocator/frame em request-only; `ntsc_gc_request`, `ntsc_gc_pending`, `ntsc_gc_phase` e `ntsc_gc_step(maxWork)` formam o ponto de extensão genérico. Com `ntsc_gc_step` o mark é atômico e sweep, release e rebuild são resumíveis; `ntsc_gc_step_still(maxWork, entries)` também divide o mark, enquanto ninguém entra no programa entre dois pedaços (`_ntsc_host_entries`), e o recomeça se alguém entrar. `ntsc_gc_collect` continua sendo drain síncrono e o modo default (`0`) preserva a ABI/semântica legacy. A fronteira de segurança, telemetria ARMv7 e o inventário exigido antes de mark incremental estão em `documentation/reference/GC_COOPERATIVE_COLLECTION.md`.
  - O marcador do kernel compartilhado examina faixas de raízes e slots de objetos no mesmo laço. O início da faixa sobe para o próximo endereço alinhado a oito bytes e só palavras completas entram no cálculo. Faixas curtas ou invertidas mantêm a normalização anterior. Antes de descer aos filhos, somar o comprimento a MARK_VALUES e a apenas um dos contadores ROOT_WORDS ou MARK_SLOTS, conforme a origem. Preservar o modo de busca da faixa e restaurá-lo ao sair. A marcação segue atômica e não aloca.
  - No kernel compartilhado, a primeira fronteira de quadro limita o limiar herdado a 24 MiB. Depois de uma coleta de quadro, a agenda usa o maior entre 64 MiB e o volume vivo mais 16 MiB. Toda fronteira também verifica se foram alocados 12 MiB desde a marcação. O contrato e a prova de memória estão em [GC cooperativo](GC_COOPERATIVE_COLLECTION.md#frame-pacing-and-memory-bounds).
- ASM Builder (`ts-native-asm`):
  - Encapsula diferenças de instrução, registradores e convenção por arquitetura.
  - Encapsula LIR + regalloc linear-scan para o caminho otimizado de loops.
  - Contrato de símbolos/alinhamento é documentado em `documentation/reference/ABI_SYMBOLS.md`.

## Invariantes de Implementação
- IR é architecture-agnostic.
- Diferenças entre `arm64` e `x86_64` devem ficar no backend ASM sempre que possível.
- `packages/ts-native-compiler/src/**` não deve usar `emitRaw`; variação por arquitetura deve passar por API tipada do `ts-native-asm`.
- Labels locais devem usar `.L.*`; símbolos globais devem seguir contrato de `documentation/reference/ABI_SYMBOLS.md`.
- `native:test` exige `native:console` para garantir saída do runner.
- `native:performance` requer import explícito; o identificador global `performance` sem import falha em compilação.
- `native:map` requer import explícito; `Map` global sem `import { Map } from "native:map"` falha em compilação.
- `native:map` exige `Map<K, V>` explícito; `K` e `V` não podem ser `any`/`unknown`.
- Para `map?.get(k)` e `map?.has(k)`, o lowering usa o tipo do receptor no checker do arquivo para identificar `native:map` antes de perder o acesso opcional ao método. A chamada segue pelo passe de mapa com o intrínseco do catálogo e uma guarda sobre o receptor inteiro. Métodos homônimos de outros tipos continuam no caminho de chamada comum.
- `native:set` requer import explícito; `Set` global sem `import { Set } from "native:set"` falha em compilação.
- `native:set` exige `Set<T>` explícito; `T` não pode ser `any`/`unknown`.
- `native:string` requer import explícito de ativação; métodos/propriedade suportados de `string` falham em compilação sem `import "native:string"` ou `import {} from "native:string"`.
- `native:string` nesta fase cobre apenas o subset canônico (`length`, `charCodeAt`, `charAt`, `slice`, `substring`, `indexOf`, `lastIndexOf`, `startsWith`, `endsWith`, `includes`) em corpus ASCII.
- `native:json` requer import explícito; `JSON` global sem `import { JSON } from "native:json"` falha em compilação.
- Globais do Node que não pertencem a módulo nenhum do Node (`queueMicrotask`, `EventTarget`, `Event`, `CustomEvent`, `DOMException`, `AbortSignal`, `AbortController`) não têm import: o ts-native-types os declara no escopo global, o lowering troca o identificador livre pelo nome do runtime (`__ntsc_queue_microtask`, `EVENT_TARGET_GLOBALS`) e a feature dona tece o runtime só quando o programa os nomeia (KNOWN_ISSUES §182, §201). Um import `native:x` para eles não existiria no Node (o oráculo mapeia `native:x` para `node:x`).
- `native:json` nesta fase cobre `JSON.stringify(value, replacer?, space?)`, `JSON.parse(text, reviver?)` e `JSON.parse<T>(text)` no subset canônico do projeto; o hot path forte continua reservado para `JSON.stringify(value)` sem extras e `JSON.parse<T>(text)` sem `reviver`.
- o hot path atual de `JSON.parse<T>` fechado passa por `__ntsc_json_parse_typed_native(text, schemaBlob)` que anota o último `(schema, texto)`: só quando o mesmo texto volta a leitura vira modelo, e daí em diante cada resposta é uma cópia dele; `JSON.parse(text)` sem generic fechado continua no caminho dinâmico.
- `native:ts` é o catálogo avançado e documentado de intrínsecos do compilador; app code pode importá-lo, mas a surface recomendada continua sendo a das features públicas de mais alto nível.
  - `native:ffi` é uma feature built-in orientada a interop outbound e bridges TS-first:
  - o app declara bindings TS-like via `import { foreign } from "native:ffi"`;
  - o compilador reescreve wrappers top-level `foreign.lib(...).fn<T>(...)`, `foreign.table("jni", ...).fn<T>(...)` e `foreign.indirect<T>()` em funções IR com metadata FFI; o invocador indireto recebe o endereço em cada chamada e usa o mesmo marshaling, sem criar closure ou dependência de framework;
  - o emitter gera wrapper ABI `ts-native -> C/JNI` sem expor callbacks ou layout heap de objetos TS como struct C no V1.
  - `foreign.table("jni", { receiver })` resolve slots canônicos de `JNIEnv*` via `packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts`.
  - `scripts/generate/generate-jni-bindings.ts` existe para extrair `jni.h` em artifact TS/JSON e acelerar a migração do catálogo JNI para uma fonte de verdade TS-first.
  - o core já baixa o subset aprovado de classes como objetos de classe com `constructor`/`prototype`/`static` e metadata `__classMeta`; esse substrato cobre top-level/class expression, `new`, campos/métodos de instância e estáticos, `extends` simples, `super(...)`, `super.method()`, `this`, export/import; fora desse contrato ficam `instanceof`, `.prototype` observável e decorators fora de `native:jni`.
  - overloads de `constructor` passam pelo checker como contratos de chamada; o lowering ignora assinaturas sem corpo e emite somente a implementação, preservando um único símbolo de construtor e os inicializadores de campo. O canário `constructor_overload_native` compila e executa em ARM64/x86_64.
  - `native:jni` já existe no core com aliases/brands JVM (`JNIEnv`, `ObjectRef`, `StringRef`, `JInt`, etc.) e surface decorator-first `@jni.class(fqcn)` + `@jni.method(...)`, sem adicionar runtime próprio nem `__decorate`.
  - o lowering de `@jni.class`/`@jni.method` sintetiza exports `Java_*` com ABI explícita, em modo `implicit` ou `explicit`, preservando o contrato raw JNI do artifact compartilhado.
  - no Android, a prova funcional atual do path decorator-first fica concentrada nas fixtures e na suíte de `native:jni`, sem depender de scaffolds específicos de UI.
  - `JavaVM*`, `JNIEnv*`, `jobject`, `jclass` e `jstring` entram no V1 como ponteiros/handles opacos; ownership de refs locais/globais e de buffers UTF-8 continua explícito no código que usa JNI.
  - retorno FFI tipado como `utf8` copia `char*` para `String` TS; para APIs JNI que exigem `ReleaseStringUTFChars`, o contrato seguro é manter ponteiro bruto e liberar manualmente.
  - o planner de layout FFI e o registry/selftest de callback já existem de forma isolada/preparatória, mas ainda não abrem suporte de runtime para arrays automáticos, `.var<T>(...)`, layouts foreign ou callbacks retidos.
- `JSON.parse<T>` com shape fechado suportado segue um caminho tipado:
  - `features/json/resolve-pass.ts` gera helpers de parse por schema diretamente sobre o texto de entrada;
  - o helper tipado materializa o objeto final com `typedLayout` canônico e valida mismatch estrutural em runtime, sem passar pela árvore dinâmica intermediária;
  - acessos posteriores reentram no fast-path de typed-layout no caminho tipado.
- `JSON.parse(text)` sem generic fechado continua no caminho dinâmico deliberado; com segundo argumento `reviver`, o valor é parseado dinamicamente e percorrido em pós-ordem no runtime.
- `T` aceita objetos fechados, listas, escalares, uniões de escalares e objeto ou lista que pode ser `null` (união escolhida pelo primeiro caractere). `T` com leitura por posição fixa que não cabe nisso é erro `[strict]` de compilação: antes caía em silêncio no parse dinâmico e o código lia posições que o objeto não tinha
- `JSON.parse<T>(text, reviver)` continua fora do subset forte e falha cedo em `TS Native Strong`.
- `native:async` é uma feature de linguagem sem import, mas o subset estável atual aceita `await` apenas como statement top-level de função async (`const x = await ...`, `await ...`, `return await ...`); formas fora desse subconjunto falham cedo em `TS Native Strong`.
- `native:threads` roda em threads do sistema, cada uma com uma instância isolada do programa. `features/threads/plan.ts` decide na AST o que cada tarefa leva por cópia e recusa o resto como erro de compilação; o emitter entrega ao `ts-native-asm` (`thread-instance.ts`) o assembly pronto, e ele acrescenta a cópia (`…__thread`) do código que as tarefas alcançam, com cada variável global virando um deslocamento na instância da thread. A linha principal não muda, e programa sem `native:threads` sai byte a byte igual. Ver `documentation/reference/THREADS.md`.
- `native:timers` requer import explícito e não define globals; `setTimeout`/`setInterval` sem `import { ... } from "native:timers"` continuam erro de identificador não resolvido.
- `native:timers` usa uma TimerThread interna apenas como fonte de deadlines monotônicos. Essa thread não executa código TS, não toca closures, e não aloca heap TS. Um timer com `unref()` não segura o processo.
- Em executáveis, `native:timers` drena callbacks no runtime thread até não haver timers ativos; em artifacts `shared`/UI, o construtor não bloqueia e o host acorda `ntui_tick` por waiter nativo quando há timer pronto.
- `native:date` (feature externa) requer import explícito e pacote instalado; `Date` global sem `import { Date } from "native:date"` falha em compilação.
- `native:performance` usa slicing por capability; `performance.now()` isolado não deve arrastar `mark/measure/entries/observer`.
- `native:performance` usa duas bases temporais distintas:
  - `performance.now()` = clock monotônico com resolução sub-ms real;
  - `performance.timeOrigin` = realtime capturado uma vez no bootstrap.
- Caminhos fracionários de `native:performance` usam `Number` boxeado canônico (`HeapKind.Number`) sem alterar o fast-path inteiro do restante da linguagem.
- O modo `TS Native Strong` é bloqueante por padrão e impõe subset previsível:
  - `any`, index signature aberta, `eval`, `with`, `__proto__` e `Object.setPrototypeOf` falham em compilação;
  - acesso dinâmico por chave em objetos só é aceito com chave literal (ou união literal fechada);
  - `delete` só é aceito em campo opcional. Em executável, chama `__ntsc_object_delete` (`features/objects/runtime/expando.ts`): a chave acrescentada sai do descritor próprio, e o campo de layout tipado perde o bit de presença. No build compartilhado, vira limpeza (`assign undefined`), sem mutação estrutural (KNOWN_ISSUES §114).
- Guardrail hard de Value Core:
  - decisões de nullish/truthy não podem usar sentinela `value == 0`;
  - uso low-level de `emitTruthyValueFlag/isNullishValue` fora do funil canônico deve permanecer em allowlist técnica explícita.
- `_ntsc_exception_value` é o único slot canônico de exceção no runtime atual.
- `optLevel` default é `O0`; `O1/O2` são opt-in via CLI/API.
- Erro interno de optimizer é sempre fail-fast (sem fallback automático para `O0`).
- Baseline canônica do optimizer é versionada em `scripts/compiler/optimizer-baseline.json` e validada por `check:optimizer:baseline` no fluxo full.
- Módulos locais:
  - Suporte canônico atual: named import/export (+ alias), default import/export para função nomeada, namespace import e re-export named com `from`.
  - Fail-fast explícito: ciclos de import, `export * from`, `export default <expressão>`.

## Fontes de Verdade
- Contrato de IR: `documentation/reference/IR_SPEC.md`
- Contrato de valor/heap: `documentation/reference/VALUE_ABI.md`
- Manifesto de runtime: `documentation/reference/RUNTIME_CAPABILITIES.md`
- Símbolos e ABI: `documentation/reference/ABI_SYMBOLS.md`
- Status de features e fixtures de validação: `feature-matrix.json` e `documentation/reference/FEATURE_MATRIX.md`
- Problemas ativos: `documentation/reference/KNOWN_ISSUES.md`

## Contrato de Validação Visual Atual
- UI: `documentation/reference/SCENE_TEST_API.md` (cena sem janela, comparação com o Chrome, `check:ui`).
- API de testes canônica: `native:test` (tipos em `packages/ts-native-types/index.d.ts`)
- Baseline de performance/tamanho do optimizer: `scripts/compiler/optimizer-baseline.json`

## ts-native nao pode saber que ts-native-ui existe

O `ts-native` (`packages/ts-native-compiler`, `packages/ts-native-asm`) e um compilador de
TypeScript para nativo e nada mais. O `ts-native-ui` USA o `ts-native`; o
contrario nao vale. Quem pega o compilador para escrever um programa de terminal
tem que poder usa-lo sem nunca ouvir falar do framework de UI.

### Globais que um pacote dá

Um nome que a web tem como global (`BroadcastChannel`, `navigator.locks`) pode vir de um pacote. O compilador não conhece nenhum deles: o `package.json` do pacote diz o
nome e o módulo que o exporta, pela última palavra do nome.

```json
{ "nativeCompiler": { "globals": { "BroadcastChannel": "./src/broadcast-channel.ts", "navigator.locks": "./src/locks.ts" } } }
```

- Vale no arquivo cujo `package.json` mais próximo depende do pacote. O arquivo que usa o nome, e não declara nada com ele, ganha o `import` depois da última linha
  (`pipeline/package-globals.ts`), como já acontece com o runtime do JSX: nenhuma posição muda, e quem não usa o nome sai igual.
- `navigator` é um objeto só com os membros que o arquivo cita; `"locks" in navigator` conta como citar. O que ninguém cita não entra no programa.
- `declare const self: …` e `/// <reference lib="webworker" />`, como se escreve num arquivo da web, cedem o lugar ao global do pacote.
- `new URL("./worker.ts", import.meta.url)` é o endereço de um arquivo do programa (`app:///src/worker.ts`). O arquivo entra no programa e roda uma vez, antes de quem o cita. Outro
  uso de `import.meta.url` continua recusado.

A regra e verificada por `bun run check:architecture`, que falha quando aparece
qualquer mencao a `ntui`/`ts-native-ui` em codigo de `ts-native`.

### Pontos de extensao criados para isso

Quando o compilador precisava de uma informacao que so o projeto compilado tem, a
resposta foi um REGISTRO, nao um nome escrito no compilador:

| o que o compilador precisava saber | ponto de extensao |
| --- | --- |
| quais simbolos ficam visiveis num `.so`/`.dylib` | `registerExportedSymbolPrefix(prefix)` em `packages/ts-native-asm/src/exported-symbols.ts` |
| qual funcao e o tique do laco de quadros do host (onde drenar timers) | `registerHostTickFunction(tick, invalidate, failed?)`, em que `invalidate(count)` recebe quantos timers rodaram e `failed(error)` recebe o que um timer lança e os outros seguem; em `packages/ts-native-compiler/src/features/timers/index.ts` |
| qual funcao o host chama no fim de cada evento (onde roda o que ficou depois de um `await`) | `registerHostJobsFunction(jobs, rejected?)` em `packages/ts-native-compiler/src/features/async/index.ts`; `rejected(error, place)` recebe a promise que ninguém tratou |
| quais aliases de tipo viajam como ponteiro na fronteira FFI | `registerFfiPointerTypeAlias(name)` em `packages/ts-native-compiler/src/features/ffi/index.ts` |

Sockets não precisam de outro: num programa que um host roda, a volta do laço de E/S é o callback de um timer, e quem serve timers já os serve
(`packages/ts-native-compiler/src/features/process/runtime/host-loop.ts`).

Quem chama é o provider do projeto. Em qualquer caso novo o padrão é o mesmo: o compilador expõe a CAPACIDADE, o projeto declara o
VALOR. `TS_NATIVE_UI_DEBT`, em `scripts/check-architecture.ts`, está vazio e assim fica.

### Seleção de módulos por plataforma

A resolução usa `moduleSuffixes` antes do arquivo genérico, inclusive nos exports de
pacotes workspace: Darwin procura `.macos.ts`, Android `.android.ts`, Windows
`.windows.ts`, iOS `.ios.ts`; simulator procura `.ios-simulator.ts`, depois `.ios.ts`.
O arquivo sem sufixo permanece fallback. O contrato é verificado por
`packages/ts-native-compiler/src/pipeline/platform-modules.test.ts` para import relativo,
extensão explícita e pacote workspace. `--export-prefix=<prefix>` registra símbolos
públicos de bibliotecas sem inserir nomes de produto no compilador.

### Variantes de módulo (2026-10-03)

Uma variante é uma escolha de compilação que não é plataforma: `--variant=<nome>[,<nome>]` no CLI, `variants` em
`compileToAssembly` ou `NTSC_VARIANTS=<a,b>` no ambiente (somados, sem repetição, nomes `[a-z][a-z0-9-]*`). Cada
variante entra na frente dos sufixos de plataforma: com `--variant=alt` numa compilação Android, `x.alt.ts` vence
`x.android.ts`, que vence `x.ts` (a lista é `moduleSuffixes` do TypeScript: `[".alt", ".android", ""]`). O compilador não
sabe o que cada variante significa; quem a declara é o pacote que traz os arquivos. Nenhum pacote usa variante hoje: a
primeira, `webgpu` (renderer do Android), deixou de existir quando o WebGPU virou o único renderer. O mecanismo fica, coberto por `platform-modules.test.ts`.

Os módulos de runtime das features e o programa de runtime não usam variantes (só o programa do usuário e seus
pacotes). Teste: `packages/ts-native-compiler/src/pipeline/platform-modules.test.ts`. Não há fixture contra o Node: a escolha de
arquivo é da compilação, não de comportamento do programa.

### Autoria de módulos React Native

O fluxo `create-rn-module` e seu ABI de transporte privado pertencem ao tooling,
não ao compilador. O contrato, a integração por plataforma e as fronteiras de
validação estão em [RN_MODULES.md](RN_MODULES.md).

## Rede do navegador (2026-12-23)

`packages/ts-native-compiler/src/features/web/` dá `fetch`, `ReadableStream`, `WebSocket` e `EventSource` como globais. HTTP e TLS são do sistema
(`NSURLSession`, `HttpURLConnection`/`SSLSocket`, WinHTTP), em threads que não tocam no heap: deixam bytes numa caixa fora dele e acordam o
programa por um timer (`features/timers/runtime/signal.ts`), que todo laço e todo host já esperam. No Linux o cliente é do programa (`runtime/own-*.ts`, sobre
`native:net` e `native:tls`): roda na thread dele e usa a mesma caixa. Decisão, tamanhos e limites: `WEB_NETWORK.md`.
As DLLs que um runtime chama entram em `importLibraries` junto com as do programa.

## `native:http2` (2026-10-04)

`packages/ts-native-compiler/src/features/http2/` é o `http2` do Node em três camadas:
`runtime/core/` (quadros, HPACK, Huffman e o motor de conexão — o papel do
nghttp2 —, sem I/O e sem API do Node), `runtime/session.ts`/`compat.ts`/`index.ts`
(o porte do `lib/internal/http2/core.js`, `compat.js` e do papel do
`node_http2.cc`: escrita agendada num immediate, ticks esvaziados ao fim de cada
callback do motor que vem do laço) e `runtime/util.ts` (listas de cabeçalhos,
settings, erros). Roda sobre o `native:net` (h2c) e o `native:tls` (ALPN `h2`).

**Núcleo HTTP/2 único.** Quadros, HPACK e Huffman moram em
`features/http2/runtime/core/`.

**Bytes como os do nghttp2.** O motor do `native:http2` escreve o que o
nghttp2 do Node escreve: o `HpackEncoder` (`core/hpack.ts`) segue o deflater do
`nghttp2_hd.c` (tabela dinâmica, Huffman quando encurta, as mesmas escolhas de
indexação), HEADERS e DATA têm no máximo 16384 bytes de payload, o DATA junta as
escritas na fila até as janelas, e a estratégia de padding (`paddingStrategy`) é
a do `OnSelectPadding`. A saída de `takeOutput()` vem cortada nos buffers que o
`node_http2.cc` entrega ao socket (`pieces`); um stream que não é socket de libuv
recebe uma escrita por buffer, como no `JSStreamSocket` (KNOWN_ISSUES §212).

**Arquivo de runtime compartilhado entre features.** Um arquivo que dois
runtimes importam por caminho (o `tls/runtime/core/bytes.ts` pelo TLS e pelo
motor do http2) entra nos dois programas de runtime; `prepareFeatureRuntimeModules`
o deixa só no primeiro módulo, na ordem do registro (`dedupeSharedRuntimeSources`),
e ele é tecido uma vez (KNOWN_ISSUES §209).

## Só o front-end: `diagnosticsOnly`

`compileToAssembly({ diagnosticsOnly: true })` roda o front-end inteiro (Strong, anotações,
TypeScript) e devolve todos os erros juntos, sem lowering; o caminho normal para no primeiro
grupo. Serve a `scripts/dev/type-backlog.ts`, que mede, nos testes portados do Node, quantos
testes cada causa de erro bloqueia e de quem é o conserto.

## Kernels de hardware para cifra e hash (`native:crypto`)

AES, GHASH e SHA-256 dependem de instruções que TypeScript não expressa
(`aese`/`pmull`/`sha256h`, AES-NI/`pclmulqdq`). Elas entram como feature própria do
compilador, no mesmo molde do `native:u32`: o singleton importado é reescrito para
intrínsecos planos por um passe genérico (`optimizer/resolve-singleton-pass.ts`,
compartilhado com o `u32`), o emissor passa operandos crus e o backend acrescenta os
helpers locais (`arch/arm64-crypto.ts`, `arch/x86_64-crypto.ts`, stubs no ARMv7). A
biblioteca decide o motor em tempo de execução e mantém a implementação em TS como
fallback; `NTSC_CRYPTO_SOFTWARE` força o fallback (papel do `OPENSSL_armcap`) para
que o mesmo binário teste os dois caminhos. Aritmética de inteiros grandes (RSA,
X25519) continua em TS: aí o limite é a qualidade do código gerado, não a falta de
instrução.

O mesmo módulo expõe a API `crypto` do Node (`createHash`, `createHmac`, `randomBytes`,
`randomUUID`, `randomInt`, `timingSafeEqual`...) num runtime TS (`features/crypto/runtime`)
tecido só quando um fonte importa algo além do singleton `crypto`
(`manifest.nativeCrypto.nodeApi`). Ele não copia o núcleo do TLS: SHA-256 e a fonte
aleatória são os de `tls/runtime/core` (deduplicados entre runtimes por
`dedupeSharedRuntimeSources`); só MD5, SHA-1 e SHA-384/512 são novos (`digests.ts`).

## Correlação tipada e números nos módulos de rede

A prova de tipo deve seguir o receiver real após chamadas: `this.indexed().name`
tem membros com SourceLoc coincidente, mas o callee não pode virar LoadField do
resultado. O pass tipado armazena os candidatos AST e cruza profundidade, nome,
computed e categoria do receiver. Sem correspondência, preserva acesso genérico.
`.length` usa heap-size somente com prova de array; classes leem seu campo.

Math.floor e negação são operações Number genéricas. Signed zero sobrevive ao
lowering/literal, from_f64, normalização e emissão. Negação de inteiro mantém
fast path; zero produz -0 estático, e boxed Number usa inversão de sinal IEEE.
Infinity/NaN globais respeitam bindings locais. Canários nativos O2 executam ambos
os backends de 64 bits, inclusive com lane inteira desligada.

Receiver proof `array` remains in the IR after field resolution so class-owned
arrays retain their length operations. Splice lowering belongs to the generic
array pass/runtime, not HTTP cleanup. Protocols call ordinary typed array APIs.

Os transforms Array/String recebem todas as fontes runtime preparadas e o
checker por arquivo correspondente à primeira fonte incluída pelo dedup. Layouts
fixos mantêm o opt-in existente; ampliar o grafo de operações primitivas não
libera esses layouts. A preparação de runtime chega a um ponto fixo também pelas
capabilities encontradas nas fontes runtime. String ativa somente por membros
canônicos cujo receiver é string comprovada, não pelo nome length isolado.
Parâmetros opcionais recebem o tipo do checker proprietário, incluindo undefined.

A descoberta em fontes runtime é opt-in por
`collectRuntimeCapabilitiesFromRuntimeSources`, com checker proprietário obrigatório.
Não reutilizar o collector de uso do programa usuário para varrer a implementação
do próprio runtime: isso habilita membros não usados, como mark/measure em um
programa que só chama performance.now(). String declara o hook; o pipeline continua
sem conhecer nomes de features. Imports e collectors do programa mantêm o contrato.

A pré-análise de closures usa o símbolo do TypeScript checker proprietário de
cada fonte para identificar o binding declarado. O nome textual de um `i` no
`for` de uma arrow interna não captura o `i` homônimo do `for` externo. O
lowering só aloca ambiente para bindings efetivamente capturados; loops locais
mantêm frame/registrador. O prepass visita a AST uma vez, com consulta ao checker
por identificador, sem custo adicional no binário para bindings locais.

### Filhos reativos em componentes TSX

O runtime do JSX vem do import do arquivo ou, sem ele, de `jsxImportSource` no `tsconfig.json` mais próximo (com `extends`): `pipeline/jsx-runtime-import.ts` acrescenta ao arquivo só `import "<fonte>/jsx-runtime"`, e as tags baixam para os nomes internos `__ntsc_jsx_runtime_*` (`pipeline/tsx.ts`). Uma declaração do programa chamada `jsx` ou `Fragment` não colide com eles, e `optimizer/distinct-locals-pass.ts` os troca por chamadas diretas. Sem nenhuma das duas fontes, o arquivo é recusado.

Pacotes podem declarar em `package.json` o campo `nativeCompiler.jsxReactiveChildren`, um mapa de subcaminho público para nomes exportados, por exemplo `{"./base":["Container"]}`. Em imports nomeados, inclusive com alias, o compilador envolve expressões filhas que leem `.get()` no mesmo `reactive` do runtime JSX usado para tags intrínsecas. Atributos e componentes sem essa declaração preservam a avaliação anterior. A descoberta do import do runtime, a baixa e o runner do Bun compartilham o reconhecimento.

## Pista numérica do emissor

Entre a otimização e a emissão, `planNumericLane` escolhe as funções que só lidam com números, memória crua e bytes de texto. Elas são
geradas com registradores alocados e sem Values; o resto do programa as chama por uma entrada que confere os argumentos. O tipo `number`
não muda: o que não é provado inteiro é double. Contratos em `packages/ts-native-compiler/src/llvm/emitter/README.md`.
