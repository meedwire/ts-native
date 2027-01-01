# WebGPU no ts-native

Dois pacotes, com uma fronteira:

- **`packages/native-webgpu`**: WebGPU em TypeScript, compilado pelo ts-native. Tradutor de WGSL e três backends. **Não conhece a UI**; serve a qualquer
  programa.
- **`packages/ts-native-ui-gpu`**: desenha a interface. Fala só com a API do primeiro.

Sem C, sem Dawn nem wgpu, sem OpenGL.

## 1. Quem escolhe o quê

| | macOS e iOS | Android | Windows |
| --- | --- | --- | --- |
| Backend (`src/platform.<sistema>.ts`) | `metal/` por `apple:Metal` | `vulkan/` | `d3d12/` |
| Programa da GPU | WGSL → MSL ao abrir | SPIR-V pronto (`ts-native-ui-gpu/src/generated/quad-spirv.ts`) | DXBC pronto (`ts-native-ui-gpu/src/generated/quad-dxbc.ts`); outro programa: WGSL → HLSL → `D3DCompile` ao abrir |
| Superfície | `CAMetalLayer` | `ANativeWindow` | `HWND` |
| Processador | arm64 | arm64 | x64 |

No Vulkan, um estágio de SPIR-V pronto é decodificado e criado uma vez por aparelho e serve a todos os programas que o usam
(`VulkanDevice.readyStages`). Prova: `ts-native-ui-gpu/tools/quad-stages.ts`.

A escolha é por sufixo de arquivo, na compilação. `index.ts` exporta só o que é neutro: `requestAdapter`, `createDeviceSync`, a API do W3C em subconjunto
e as constantes. `GPUDevice.createSurface(handle)` e `GPUSurface` são extensões.

ARMv7 fica sem desenho: o Vulkan usa deslocamentos de 64 bits. No Mac, o binário x86_64 desenha certo sob o Rosetta (`tools/triangle.ts`); num Mac Intel
não foi testado.

## 2. Como a interface usa a GPU

```text
paint.ts ─► tabelas do quadro (quads, recortes, matrizes, gradientes, grupos, imagens) em memória bruta
QuadRenderer.encode
  1. copia as tabelas para os buffers, como estão
  2. leva para a folha os glifos novos
  3. grupos translúcidos: desenha cada um numa textura
  4. um desenho por sequência de quads com o mesmo programa e a mesma imagem
presentQuads ─► submit ─► apresenta
```

- **Um registro só** (`QUAD`, 40 B) descreve retângulo, canto, borda, sombra, gradiente, glifo e imagem. `fs_main` sabe desenhar todos.
- **Programas baratos** (`quad-shader.ts`): PLAIN (retângulo), GLYPHS, BOXES (caixa comum), OPAQUE, LAYER (a imagem de um
  grupo translúcido) e SHADOW (só em volta da caixa: `vs_ring`, dez vértices, pula o miolo, onde a sombra não aparece). Foto e degradê grandes vão em dois
  desenhos: as pontas com canto pelo programa completo (EDGE) e o miolo por PICTURE, PHOTO (a imagem sem nenhum
  ponto translúcido, que não precisa ser misturada com o fundo), GRADIENT ou FADE (degradê que muda de opacidade), com `vs_core`, o buraco de `vs_ring`. O lado
  de uma borda de cores diferentes ocupa só a faixa dele, não a caixa inteira. Num celular simples o programa completo custa mais do
  dobro por pixel, então o que cobre a maior parte da tela tem o seu. `quad-shader.test.ts` exige que todos deem o mesmo resultado.
- **Quando cada programa é criado** (`quad-renderer.ts`): no primeiro quadro que desenha com ele (`pipeline`), ou com a página parada, um por vez
  (`warm`, chamado por `QuadWindow.rest`). Abrir o app não cria os 13. Teste: `quad-programs.native.test.ts` (compila; fora do `test:ui`).
- **Emoji** (tipo 11): textura RGBA própria (`colors`, criada quando `QuadFrame.colorHeight` deixa de ser 0; o tamanho do texel vai em
  `globals.colors`), com a cor já multiplicada pelo alfa. Não tem programa novo: usa o de LAYER, ou o completo quando há canto ou `transform`.
  Teste: `quad-emoji.native.test.ts` desenha dez cenas no Metal, e no Vulkan se há aparelho no `adb`, e compara os pixels com `raster.ts`.
- `raster.ts`, no motor, é o modelo desses programas usado pelos testes; `bun run test:ui-chrome --gpu` confere o modelo com a GPU de verdade.
- Mudou `quad-shader.ts`: rode `bun run scripts/generate/gen-quad-spirv.ts` e, com um PC, `gen-quad-dxbc.ts` (`quad-spirv.test.ts` e `quad-dxbc.test.ts` acusam o arquivo velho).

### Mais de uma janela

Cada janela tem a sua superfície (`QuadSurface`), e o dispositivo, os programas, a folha de letras e as imagens são um só (`quad-windows.ts`). Fechar solta a superfície.

### Vida das vistas e troca de tamanho da janela

A textura é dona das suas vistas (`createView`): a vista da textura inteira é sempre a mesma e todas são soltas no `destroy()` da textura.
A textura de uma superfície vence quando a próxima é pedida. No Direct3D 12 a vista não tem recurso próprio.

No Mac, enquanto a janela é arrastada o host liga `presentsWithTransaction` na camada, para o tamanho e o desenho mudarem juntos. Nesse modo
quem apresenta é o próprio desenhável, depois de `commit` e `waitUntilScheduled`; o `presentDrawable:` do command buffer não chega à tela
(`MetalQueue.submit`). O host decide o modo a cada quadro, e por isso ele acaba com o arraste.

A camada do Metal pode não ter imagem para dar. `getCurrentTexture()` lança; `MetalSurface.nextTexture()` responde `null`, e é o que `quad-surface.ts` usa: o quadro
fica para depois e `QuadWindow` o pede de novo (KNOWN_ISSUES §575).

## 3. O tradutor (`src/wgsl/`)

`lexer` → `parser` → `check` (tipos e validação) → emissores `msl`, `spirv`, `hlsl`; `reflect` dá os bindings. Cobre o subconjunto usado e cresce pela
especificação, nunca por nome de programa.

- Aceita e recusa como o Tint em 232 de 245 programas (`packages/native-webgpu/fixtures/wgsl/tint-verdicts.json`); os outros estão listados em `differential.test.ts`.
- Falta: `loop`/`continuing`, `override`, ponteiros, atômicos, storage buffer, compute, `const_assert`, `f16`, `@diagnostic`.
- `dpdx`/`dpdy`/`fwidth` saem na variante fina em todos: o mesmo programa dá os mesmos pixels em qualquer driver.

## 4. Vulkan no Android: o que se aprendeu

- **Uma submissão em voo.** `queue.submit` não espera. Quem for mexer em memória que a GPU ainda pode ler (escrever, mapear, destruir, recriar a
  superfície) chama antes `completePending`. No Android o quadro é gravado antes dessa espera (`acquireForEncoding`), para CPU e GPU andarem juntas.
- **Descritores**: o driver conta `UNIFORM_BUFFER` e `UNIFORM_BUFFER_DYNAMIC` em separado (Mali-G52); o pool reserva 4096 de cada tipo.
- **Tamanho da janela**: vale o que o host pede, se estiver entre o mínimo e o máximo da superfície; `currentExtent` pode ser o da janela anterior. Não há
  pré-rotação: a transformação pedida é a identidade.
- **Programas guardados** (`vulkan/pipeline-cache.ts`): compilar os 13 programas da UI leva 918 ms num Mali-G52, e 47 ms com o que o driver já
  tinha compilado. `keepPipelinesIn(arquivo)`, antes de criar o aparelho, diz onde fica; `device.pipelines.save()` grava só quando há programa novo,
  com outro nome e depois `rename`. A UI usa a `codeCacheDir` do app, que o Android esvazia quando troca o app ou o sistema. Dado de outro driver é
  ignorado por ele. No Metal quem guarda é o sistema; no Direct3D 12, ver a seção 6.
- **Reúso**: um command buffer e um framebuffer por imagem da swapchain.
- **Ponteiros com marca**: o Android marca ponteiros do heap; o manifesto fixa `allowNativeHeapPointerTagging="false"` e a memória de envio vem de `mmap`.
- **Metal**: cada chamada já devolve os próprios temporários; `presentQuads` põe o quadro todo num `autoreleasepool`, que custa menos.
- **Emulador**: o Vulkan por software (SwiftShader) difere em amostragem e é lento; use a GPU do Mac
  (`ANDROID_EMU_VK_ICD=moltenvk emulator -avd <avd> -gpu host`).

## 5. O emissor HLSL

`src/wgsl/hlsl.ts` (`writeHlsl(checked, entry, { bindings? })`) é o terceiro emissor, ao lado de `msl.ts` e `spirv.ts`, sobre o mesmo
parser/AST/validação. Um fonte por entry point (como o SPIR-V): `D3DCompile(fonte, "<entry>", "vs_5_1" | "ps_5_1")`; `result.profile`
traz o perfil. Escrito em TS Native Strong (sem `any`/`as`/`!`), compilado pelo ntsc (`tools/wgsl-to-hlsl.ts`: mesmo texto que o Bun
nos 147 entry points comparados) e sem nome de UI. Contrato:

- **Estágios.** A função WGSL vira `ntwg_fn_<nome>`; um wrapper chamado `<nome>` lê as entradas, chama e escreve as saídas. Semânticas:
  entradas de vértice, saídas de vértice e entradas de pixel = `TEXCOORD<location>` (o input layout do D3D12 chama o elemento de
  `"TEXCOORD"` com `SemanticIndex` = location); saídas de pixel `SV_Target<n>`; builtins `SV_Position`, `SV_VertexID`,
  `SV_InstanceID`, `SV_IsFrontFace`, `SV_SampleIndex`, `SV_Coverage`, `SV_Depth`. Os membros saem por location crescente e os
  builtins por último, iguais nos dois lados do estágio. `flat` = `nointerpolation` (inteiros sempre), `linear` = `noperspective`,
  `centroid`/`sample` como modificadores.
- **Recursos.** `register(b|t|s<binding>, space<group>)`: o root signature de um pipeline layout é o próprio bind group layout.
  `options.bindings` troca o número do register (o space continua o grupo). Uniform de struct = `ConstantBuffer<S>`; outro tipo
  = `cbuffer` embrulhado. Só entram os recursos que o entry point alcança.
- **Y e profundidade.** Identidade: NDC com y para cima, origem do framebuffer no canto superior esquerdo, z em 0..1, `SV_Position.w`
  = 1/w e origem de textura no topo são as convenções do WebGPU e do Metal; nada é invertido (diferente do Vulkan).
- **Matrizes.** `matCxR` é `floatCxR`: coluna WGSL = linha HLSL, então construtor e `m[i]` se leem igual; `*` entre matriz e vetor/matriz
  é `mul(b, a)`. Em uniform são `row_major` (um registro por coluna); com duas linhas (stride de coluna 8) vira um `float2` por coluna.
- **Layout de uniform.** O empacotamento do HLSL (registros de 16 bytes, sem atravessar registro) não é o do WGSL: o writer preenche
  com `float ntwg_padN` até cada offset do WGSL (medido pela reflexão: o membro depois de um struct entra logo atrás do último byte usado do struct, sem arredondar a 16) e RECUSA o que o empacotamento não alcança (array com stride menor que 16, matriz com
  duas linhas em array, struct fora de múltiplo de 16), no lugar do `static_assert` do MSL.
- **Semânticas que o HLSL não dá de graça** (helpers sob demanda): divisão/resto inteiros por zero e MIN/-1 (por `uint`, sem o aviso
  X3556), máscara de contagem de shift, índice dinâmico com clamp, escrita em componente de vetor por índice dinâmico, `select` de
  vetor, `textureDimensions`/`textureNumLevels` (`GetDimensions`), `asinh/acosh/atanh`, construtor de struct. `fma`=`mad`, `mix`=`lerp`,
  `fract`=`frac`, `sign` de float convertido (o do HLSL devolve `int`); `dpdx/dpdy/fwidth` simples saem `ddx_fine`/`ddy_fine` (`fwidth` = soma dos `abs`), como no SPIR-V e no MSL: a variante grossa mudaria a largura do anti-aliasing das bordas da UI. `discard` sai `clip(-1.0)` e `if (c) { …return } resto` sai
  `if/else`: o FXC falha com `internal error: argument pulled into unrelated predicate` (derivada depois de `discard` condicional) e dá X4000
  falso com o return antecipado; `continue` dentro de `switch` (proibido no FXC) vira flag + `break`.
- **Recusado com motivo (diagnóstico):** compute, f16, textura/buffer de storage, array de tamanho dinâmico, construtor de array fora de
  inicializador de declaração, função que devolve array, `&&`/`||` com chamada de função à direita (o HLSL não curto-circuita),
  escrita em matriz por índice dinâmico, atribuição a matriz de duas linhas dentro de struct de uniform.

**Prova.** `src/wgsl/hlsl.test.ts` no Mac (texto, corpus inteiro, Bun igual ao compilado). No PC, `tools/hlsl-check.c` passa cada fonte pelo
`D3DCompile` e compara os deslocamentos de uniform pela reflexão: 224 programas, 0 erros, 364 deslocamentos iguais.

## 6. O backend Direct3D 12

- **Estado.** `packages/native-webgpu/src/d3d12/` (`layout.ts` dados, `d3d.ts` FFI/COM, `format.ts`, `device.ts`) + `platform.windows.ts`: o mesmo
  `GPUDevice` de `src/api.ts` em TS, sem C no produto, escolhido pela resolução de sufixo `.windows.ts` (o código da aplicação é o mesmo).
  DXGI factory; adaptadores na ordem do sistema, cujo primeiro é o que tem a área de trabalho (KNOWN_ISSUES §559), e WARP por último;
  `NTWG_D3D12_ADAPTER=<índice|trecho do nome>` força um (`intel`, `nvidia`, `basic`), `NTWG_D3D12_DEBUG=1` liga a debug layer,
  `NTWG_D3D12_TRACE=1` imprime os passos de criação de pipeline. Root signature derivada dos layouts (por grupo: tabela CBV/SRV, tabela de
  samplers e um root CBV por uniform com offset dinâmico). PSO com blend/raster dos descritores; HLSL por `writeHlsl` + `D3DCompile` (cache
  pelo texto). Descritores escritos no draw num par de heaps visíveis ao shader por encoder, reciclado com o allocator quando o fence passa.
  Estados de recurso rastreados por textura (barreiras explícitas); superfície vai a PRESENT no `finish()`. Swapchain flip-model sobre HWND
  (`D3D12Surface`).
- **Programas prontos e guardados.** Compilar os 12 estágios da UI levava 3,1 a 3,6 s a cada abertura, quase tudo no `D3DCompile`. Eles vêm
  compilados na biblioteca (`ready-shader.ts`, o mesmo do Vulkan; o DXBC sai de `scripts/generate/gen-quad-dxbc.ts`, num PC), e um módulo com
  esse texto nem é lido. O que o driver faz com o DXBC fica num `ID3D12PipelineLibrary` (`d3d12/pipeline-library.ts`), em
  `%LOCALAPPDATA%\<id do app>\gpu-programs.bin`, gravado em repouso quando há programa novo. Os 13 programas, primeira e segunda abertura: Intel
  UHD 620 716 e 8 ms, NVIDIA MX130 22 e 20 ms, WARP 20 e 17 ms. Arquivo de outra placa, de outro driver ou estragado é recusado pelo Direct3D e
  refeito. Prova: `bun run scripts/windows/kept-programs-prove.ts`. Mudou `quad-shader.ts` ou o tradutor de HLSL: `quad-dxbc.test.ts` falha até
  gerar de novo.
- **Envio de texturas em lote.** `writeTexture` grava a cópia numa lista da fila, que segue com o próximo `submit`, antes dele, num
  `ExecuteCommandLists` só; nada espera a GPU. Os texels ficam em buffers de envio guardados (64 KB, dobrando até 2 MB; maior que isso é solto quando
  a GPU termina), e a cada 32 MB o lote segue sozinho. Destruir uma textura, `onSubmittedWorkDone` e fechar o aparelho mandam o que falta e esperam.
  Antes cada envio esperava a sua volta: 65 envios de 4 bytes foram de 33 ms para 1,5 ms (Intel), 41 para 0,3 (NVIDIA) e 12 para 0,5 (WARP); a letra
  nova de uma tela é um envio. O Vulkan faz o mesmo (`VulkanQueue.uploads`), e também o zero de uma textura nova vai no lote: no Redmi 14C os 65
  envios foram de 70 ms para 2 a 3 ms, e um quadro que traz foto ou letra nova não para mais à espera da GPU.
- **Prova (PC real, SSH sem desktop, fora da tela; `bun run scripts/windows/d3d12-prove.ts`, `NTSC_WINDOWS_SSH`/`NTSC_WINDOWS_DIR`).** Triângulo contra
  `packages/native-webgpu/fixtures/wgsl/chrome-triangle.json` (igualdade exata, a mesma do Vulkan), sondas de recurso (`tools/d3d12-features.ts`: uniform, offset
  dinâmico, vertex+index, blend, textura+sampler, A8, scissor, 4 bind groups com samplers diferentes num mesmo encoder, e o lote de envios) e o corpus de
  expressões (`tools/expr-run.ts`, regra de `expr-corpus.test.ts`). Intel UHD 620 e WARP IGUAIS em tudo. A NVIDIA MX130 difere em 4 sondas por 1 no canal (127 onde Chrome/Intel/WARP dão 128): arredondamento de 127,5 → unorm do
  hardware, não do backend (não afrouxado; o teste Bun usa `intel,basic` por padrão por isso). O `ssh` tem acesso às três GPUs. Corpus: 59 de
  63 iguais ao Chrome nas três; 3 `&&`/`||` com chamada à direita recusados pelo writer (limite declarado) e `builtins-trig` (sin/cos de
  argumento grande: MESMOS bits em NVIDIA e WARP, logo é o D3D/FXC, não o hardware). Tempos (QPC, uma execução): adaptador+device ~26 ms
  Intel, ~390 ms NVIDIA, ~16 ms WARP; "quadro" = criar buffer de readback + encoder + pass + cópia + submit + espera do fence + map, média de 20:
  ~1,5 ms Intel, ~1,4 ms NVIDIA, ~0,9 ms WARP.
- **Achados do FXC (corrigidos no writer HLSL, `hlsl.ts`).** `cbuffer.vetor[2]` (lane constante) e `cbuffer.vetor[i]` (lane dinâmica) saíam ERRADOS
  na Intel e na NVIDIA e a WARP perdia o device (0x887A0005) ao executar `matrix-add-transpose`/`vector-dynamic-index`: lane constante vira
  swizzle (`.z`) e leitura dinâmica passa por `ntwg_lane_<tipo>` (select em cadeia). Escrita (`v[i] = x`) mantém `ntwg_setlane_*`.
  Dois cuidados do backend: `Map` nova do READBACK em cada `mapAsync` (a WARP lia memória velha de um buffer reaproveitado) e `waitFor`
  confere `GetDeviceRemovedReason` mesmo quando o fence já "passou" (device removido sinaliza o fence com o máximo).
- **Superfície aberta (`alphaMode: "premultiplied"`).** A swapchain é de composição, num visual do DirectComposition por cima das janelas-filhas.
  `D3D12Surface.beforePresent` é para o que tem de aparecer junto: espera a GPU, espera o monitor começar um quadro (`IDXGIOutput::WaitForVBlank`),
  chama a função e apresenta com intervalo 0. Medido num PC a 60 Hz, janelas-filhas em rolagem: sem isso, 716 de 719 quadros fora de lugar; com
  isso, 0 a 2 de ~715. `DwmFlush` no lugar do vblank acerta o lugar mas cai para 30 por segundo (espera a composição aparecer, ~27 ms).
- **Janela.** Swapchain sobre HWND em uso pelo app no PC. Sem prova: debug layer, depth, DXIL/SM6, mais de um quadro em voo.

## 7. Provas

```bash
bun test --preload ./scripts/dev/bun-engine-preload.ts ./packages/native-webgpu ./packages/ts-native-ui-gpu
```

Os testes de Vulkan rodam com um aparelho ou emulador no `adb` e são pulados sem ele. Direct3D 12: `bun run scripts/windows/d3d12-prove.ts`, no PC. Referência comum: o
triângulo e o corpus de expressões renderizados pelo Chrome (`packages/native-webgpu/fixtures/wgsl/`).
