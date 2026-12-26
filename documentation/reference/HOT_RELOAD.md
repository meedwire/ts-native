# Troca com o programa aberto (hot reload)

Salvar um arquivo e ver a tela mudar no aplicativo que já está aberto, sem perder a rota, a rolagem, o que foi digitado nem os `signal`s.

```
ts-native dev [--platform macos|android]                                             # num projeto do molde app
bun run scripts/run-example.ts --example=<nome> [--platform=android] --live          # num exemplo do repositório
```

## 1. Escopo

- **Objetivo verificável:** editar um texto, um CSS e um handler de um exemplo e ver cada mudança no aplicativo aberto, com o estado mantido e o tempo medido; quando a troca não é segura o aplicativo recomeça na mesma rota e diz por quê.
- **Não objetivo:** trocar código em produção; trocar o próprio compilador, o runtime ou o motor sem recomeçar; iPhone de verdade (não aceita código novo sem assinatura).
- **Arquivos:** `packages/ts-native-compiler/src/live/`, `llvm/emitter/live.ts` e as ligações em `index.ts`, `llvm/emitter/program.ts`, `parser/lower.ts`, `pipeline/system-modules.ts`, `runtime/module-p1.ts`; para as threads, `features/threads/` e `RunningThreads` em `ts-native-asm/src/thread-instance.ts`; `packages/ts-native`; `packages/ts-native-ui-app/src/live/`; o host do Android só no `build.gradle.kts`, no `CMakeLists.txt` e em `src/live/`.
- **Validação:** `bun test packages/ts-native-compiler/src/live packages/ts-native-ui-app/src/live`, `bun scripts/dev/typecheck-diff.ts`, `bun run check:ai`, `bun run check:architecture`.

## 2. Onde vai o tempo hoje

Medido num Mac de 8 núcleos com a carga entre 29 e 78, então os tempos absolutos estão inflados; as proporções valem.

| etapa | exemplo pequeno, O0 | O2 | app de pedidos, O0 (CPU) |
|---|---|---|---|
| ler e ligar os módulos | 0,87 s | 0,87 s | 4,3 s |
| checagens (Strong, tipos, nomes) | 2,8 s | 4,0 s | 16,3 s |
| abaixar para o IR | 1,2 s | 1,0 s | 4,1 s |
| passes depois do IR | 1,8 s | 6,8 s | 8,4 s |
| emissão | 12,1 s | 38,4 s | 35,6 s |
| **total até o `.s`** | **20,7 s** | **52,9 s** | **76,2 s** |

O `.s` tem 56 MB no exemplo e 111 MB no app de pedidos; montar, ligar, empacotar e assinar vem depois. Nenhuma mudança, nem a de uma letra, escapa desse caminho.

Peças de uma troca, medidas separadas: TypeScript incremental com um arquivo mudado, cerca de 40 ms; ler o CSS e escrever as tabelas, 25 a 60 ms no exemplo (57 KB) e 90 a 200 ms no app de pedidos (253 KB); montar um trecho pequeno, 40 a 60 ms; ligar com o `ld` direto, 35 a 55 ms.

## 3. As formas comparadas

| forma | tempo | estado | fidelidade | limite |
|---|---|---|---|---|
| (a) o que mudou vira uma biblioteca pequena, carregada no processo vivo | 0,15 s (provado, §4) | fica | código nativo do mesmo compilador | iPhone de verdade não carrega; Android só em build de desenvolvimento |
| (b) CSS trocado como dado | < 0,1 s | fica | é a mesma tabela que o build produz | só o que é dado |
| (c) processo novo que retoma o estado salvo | o build inteiro | só o que se sabe gravar: `signal` com função, objeto com recurso nativo e conexão aberta não voltam | total | cai no tempo da §2 |
| (d) motor no Bun com janela nativa | < 0,1 s | fica | **outra**: `native:ffi`, `native:mem`, threads, tempo e memória (`scripts/dev/bun-engine-native-only.json`) | quem desenvolve vê um programa que não é o que entrega |

**Decisão: (a) para código e (b) para CSS, com (c) como saída quando a troca não é segura.** (d) fica de fora: esconde justamente os defeitos que só o programa compilado tem.

## 4. Como a troca funciona

1. **O programa de desenvolvimento** é compilado uma vez, em O0. Cada função do projeto começa por uma **porta**: uma palavra de memória que é zero até alguém pôr ali o endereço da função que a substitui. Runtime, motor e pacotes não têm porta.
2. **`LiveSession.update(arquivos)`** (`live/session.ts`) lê de novo só o que mudou, confere tipos e Strong desses arquivos, e abaixa e emite só eles contra o que está rodando.
3. **`cutPatch`** (`live/assembly.ts`) tira do `.s` o que o programa já tem. Sobram as funções mudadas, as novas e as constantes delas. O que é do programa é alcançado pela tabela do carregador.
4. Ao carregar a biblioteca, o endereço das funções mudadas entra nas portas. Quem já tinha a função (um timer, uma lista de ouvintes) chama o endereço de sempre e chega ao código novo.
5. O programa chama `__ntsc_live_applied`, que dá valor às variáveis de módulo que mudaram. As outras ficam como estavam: são o estado.

Prova num programa de console de dois módulos (macOS arm64), o mesmo processo do começo ao fim, com contador e lista mantidos: 40 a 55 ms de compilação, 40 a 55 ms para montar e 35 a 55 ms para ligar.

### O que é trocado e o que não é

- **Função com nome:** sempre. **Função sem nome** (o handler de um botão): recebe o número da antiga quando está no mesmo lugar, com os mesmos parâmetros e as mesmas variáveis em volta, com os mesmos tipos (`live/functions.ts`). Senão é uma função nova, e quem tinha a antiga segue com o código antigo até a tela ser refeita.
- **Variável de módulo:** fica, a menos que o texto do valor inicial tenha mudado (fora das funções dentro dele), ou algo que ele lê ao começar (`live/bindings.ts`).
- **Função ou variável de outro tipo:** é outra, com outro nome. Os arquivos que a usam entram na mesma troca.
- **Variável nova:** mora num espaço de 64 KB que o programa de desenvolvimento reserva entre as raízes do coletor.

### Threads

As threads rodam uma cópia do código que as tarefas alcançam ([THREADS.md](./THREADS.md)). A troca que chega a esse código leva uma cópia **inteira** e nova, a
*imagem*, no mesmo trecho; a que não chega não leva nada, e as threads seguem como estão.

- **Uma thread é de uma imagem só, do começo ao fim.** Ela lê de quem é a função da próxima mensagem; se é de outra imagem, deixa a mensagem na frente da fila, abre no
  seu lugar uma thread da imagem certa e termina. O número de threads não muda.
- **Conta em andamento:** termina com o código de antes, inclusive os blocos do mesmo `parallel` que ainda estavam na fila. O que é pedido depois da troca roda todo com o código
  novo. Nunca há duas versões na mesma conta, e a troca não espera a conta acabar.
- **`worker`** guarda o que o código dele fez, então a thread fica. Mudou o código que ele alcança, ou uma constante que ele lê: o programa recomeça, e o motivo cita o `worker`. Outra
  mudança no mesmo arquivo é trocada normalmente.
- **Constante de módulo** que a tarefa lê: a imagem nova a refaz com o valor novo.
- **Tarefa que passou a ler uma variável do programa** é erro de compilação, como no build comum: o programa segue com o código de antes.

Só existe no programa de desenvolvimento: `runtime/image.live.ts` entra no lugar de `image.ts`, que é vazio, e o `.s` comum não muda. Cada thread que sai deixa reservado o bloco de
endereços da pilha (8 MB, com poucas páginas usadas) até o aplicativo fechar.

### Quando o programa recomeça

Forma de `interface`, `type`, `enum` ou classe mudada (o que está na memória foi feito com a antiga); efeito novo ou mudado no topo do módulo; importação de `native:` mudada; arquivo fora do projeto; função com mais parâmetros do que qualquer uma do programa, ou que passou a usar `this` ou resto; função do sistema que o programa não liga; espaço das variáveis novas cheio; código de um `worker` mudado; `native:threads` num programa que não tinha tarefa nenhuma. O motivo vai junto e a troca nunca é feita pela metade: a sessão só avança quando o `.s` do trecho está pronto.

Erro de tipo ou de compilação não é recomeço: o programa segue com o código de antes e o erro é mostrado.

### Limite conhecido

O valor que um `computed` já calculou é refeito quando algo que ele lê muda, não quando uma função que ele chama muda. A troca refaz os componentes, então isso só aparece em `computed` no topo de um módulo.

Um `signal` criado **dentro** de um componente nasce de novo a cada troca, porque a página é composta outra vez. Os de topo de módulo ficam.

## 5. Do arquivo salvo à tela

`packages/ts-native-ui-app/src/live/`:

| arquivo | onde roda | o que faz |
|---|---|---|
| `server.ts` | no computador | olha a pasta, pede o trecho ao `ntsc compile --live`, leva ao aplicativo e abre outro quando a troca não é segura |
| `client.ts` | no aplicativo | conecta, confere a chave, carrega o código ou a folha de estilo e refaz a página (`screen.again()`, que leva rolagem, foco e campos) |
| `wire.ts`, `wire.android.ts` | no aplicativo | o que se pede ao sistema: conexão e carregar biblioteca |

- **O compilador não sabe da UI.** `ntsc compile … --live=<pasta>` fica vivo depois do build: lê `{"changed": [...]}` na entrada e responde `@live {...}` na saída. O
  canal chega por `NTSC_LIVE_CHANNEL` e é entregue ao provider em `VirtualModuleContext.live`; quem escreve o cliente no programa é o provider.
- **CSS** não passa pelo compilador: o servidor escreve as tabelas da folha e o aplicativo as troca. Página nova, fonte, desenho ou arquivo de entrada mudam o próprio
  programa: compila tudo e reabre. Imagem de `assets/` só reabre.
- **Erro** aparece numa faixa vermelha embaixo da página e some no próximo arquivo certo. O aplicativo continua respondendo.
- **Recomeço**: a faixa azul diz o motivo, e o aplicativo novo abre na mesma pilha de rotas. Os `signal`s voltam ao valor inicial.
- **Conexão perdida**: ao voltar, o aplicativo diz quantas mudanças já tem e recebe as que faltam.

### Segurança

O servidor só escuta em 127.0.0.1; o telefone chega pelo `adb reverse`, por cabo ou por depuração sem fio. A chave é gerada em cada sessão, em duas metades de 128 bits: o aplicativo diz uma e só lê
qualquer coisa depois de ouvir a outra. Quem não diz a metade certa é desligado sem resposta. O build comum não tem nada disso: nem porta, nem cliente, nem chave, nem a
permissão de rede do Android (`src/live/AndroidManifest.xml` só entra com `ntuiProgram`; um app que usa a rede tem a sua, `TS_NATIVE_CLI.md`). O `.s` de produção do `ts-native-ui-example` em O2 é igual, byte a byte, ao de antes.

### Android

O `.s` com portas é compilado antes e passado ao Gradle (`-PntuiProgram`). Os nomes saem `.protected` (o código do próprio programa liga sem tabela, e o trecho ainda os vê), e a
biblioteca é ligada com `-z global`, que é como um trecho carregado depois acha os nomes dela.

## 6. Tempos medidos

Do arquivo salvo à tela, com outras compilações rodando na máquina (carga de 5 a 25).

| mudança | meta | exemplo, macOS | exemplo, Redmi | app de pedidos, macOS |
|---|---|---|---|---|
| CSS | 100 ms | 32 a 72 ms | 94 ms | 123 a 180 ms |
| código (texto ou handler) | 500 ms; app de pedidos 1 s | 358 a 754 ms, a primeira até 1,1 s | 352 a 848 ms, a primeira 1,1 s | 0,76 a 1,6 s |
| recomeço (tudo) | | 30 a 50 s | 40 a 65 s | 44 a 80 s |

Num Honor BRP-NX1 com Android 16, por depuração sem fio e com o Mac livre (carga 3): código em 338 e 364 ms (868 ms a primeira troca), CSS em 432, 208 e 154 ms, build de desenvolvimento em 57 s. Do
CSS, de 134 a 411 ms são o próprio aplicativo refazendo a página, mais que os 70 ms do Redmi; a causa não foi medida.

Com threads, no exemplo no macOS com outras compilações na máquina: a troca que não chega às tarefas compila em 0,4 a 1,8 s (3,2 s a primeira), e a que leva uma imagem nova (870 KB de `.s`,
contra 154 KB) em 0,46 a 1,5 s, com 0,4 a 0,7 s para montar e ligar. A carga da máquina domina esses números.

**O que ainda passa da meta.** Um texto dentro do JSX é código, então custa o mesmo que um handler, e não os 100 ms do CSS. No macOS, de 260 a 300 ms de cada troca são o
sistema conferindo a biblioteca nova no `dlopen` (medido com uma biblioteca de duas instruções); no Android o aplicativo inteiro leva de 36 a 41 ms. O caminho é o aplicativo receber o
trecho já ligado, numa memória `MAP_JIT`, sem arquivo. Não foi feito.

## 7. O que falta

- **Windows.** (1) `outside` e `opener` de `live/assembly.ts` não têm a forma x86_64 (as portas já têm); (2) uma DLL não liga com nome em aberto: o `.exe` de desenvolvimento tem de
  exportar as funções e variáveis (o limite é de 65 535 nomes) ou o servidor tem de resolver os endereços; (3) `wire.windows.ts` com `ws2_32` e `LoadLibraryW`; (4) um
  `developWindowsApp`, com o servidor rodando no próprio PC, porque a chave só vale em 127.0.0.1.
- **Mac com Intel e Android de 32 bits:** a mesma falta (1). `--live` recusa com uma mensagem.
- **App com `.kt` próprio no Android:** o `.s` é feito antes do Gradle, que é quem entrega o compilador de Kotlin; precisa de `NATIVE_KOTLIN_COMPILER` no ambiente.
- **iPhone:** o simulador poderia usar o caminho do Mac; no aparelho o sistema não carrega código sem assinatura.
