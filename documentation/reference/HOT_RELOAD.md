# Troca com o programa aberto (hot reload)

Salvar um arquivo e ver a tela mudar no aplicativo que já está aberto, sem perder a rota, a rolagem, o que foi digitado nem os `signal`s.

```
ts-native dev [--platform macos|android|ios]                                         # num projeto do molde app
bun run scripts/run-example.ts --example=<nome> [--platform=android|ios] --live          # num exemplo do repositório
```

## 1. Escopo

- **Objetivo verificável:** editar um texto, um CSS e um handler de um exemplo e ver cada mudança no aplicativo aberto, com o estado mantido e o tempo medido; quando a troca não é segura o aplicativo recomeça na mesma rota e diz por quê.
- **Não objetivo:** trocar código em produção; trocar o próprio compilador, o runtime ou o motor sem recomeçar; iPhone de verdade (não aceita código novo sem assinatura).
- **Arquivos:** `packages/ts-native-compiler/src/live/`, `llvm/emitter/live.ts` e as ligações em `index.ts`, `llvm/emitter/program.ts`, `parser/lower.ts`, `pipeline/system-modules.ts`, `runtime/module-p1.ts`; para as threads, `features/threads/` e `RunningThreads` em `ts-native-asm/src/thread-instance.ts`; `packages/ts-native`; `packages/ts-native-ui-app/src/live/`; o host do Android só no `build.gradle.kts`, no `CMakeLists.txt` e em `src/live/`.
- **Validação:** `bun test packages/ts-native-compiler/src/live packages/ts-native-ui-app/src/live`, `bun scripts/dev/typecheck-diff.ts`, `bun run check:ai`, `bun run check:architecture`.

## 2. Onde vai o tempo

Só `ntsc compile`, do programa à biblioteca, num Mac M1 de 8 núcleos sem mais nada pesado rodando. O executável do aplicativo, o pacote e a assinatura vêm depois:

| etapa | app do molde, `-O0` | exemplo grande, `-O2` |
|---|---|---|
| até o `.s` (ler, tipos, Strong, IR, otimizar, emitir) | 22,8 s | 33,5 s |
| montar as partes do `.s` (`clang`, em paralelo) | 8,4 s | 15,3 s |
| o resto de `ntsc compile`: módulo Swift e ligar | ~1,4 s | ~16 s |
| **total** | **32,6 s** | **64,9 s** |

Dentro do primeiro trecho nada domina: no molde, emissão 6,8 s, Strong com os tipos que ele pede 5,6 s, IR 1,8 s, tipos do sistema 1,3 s. No exemplo em `-O2`, análise numérica 7,6 s, Strong 4,4 s, registradores
4,3 s, `optimizeProgram` 2,7 s, dividir o `.s` 2,6 s. O módulo Swift leva de 0,7 a 2,5 s, ou 9 s quando o cache do próprio Swift está vazio; ele e a montagem agora correm juntos (na tabela, ainda um depois do outro). O executável do aplicativo (`main.swift`, de 3,6 a 6,9 s) é o mesmo
para todos os apps, e fica no cache da máquina (`mac-host`).

O `.s` tem de 57 MB (molde) a 120 MB (app de pedidos). Nenhuma compilação inteira escapa desse caminho: por isso uma troca não o percorre (§4), e a segunda abertura também não (§5).

**Uma troca de código**, só no computador, pelo perfil de 12 trocas do app de pedidos (texto e handler, a primeira incluída, com a máquina cheia: valem as proporções):

| etapa | parte |
|---|---|
| TypeScript: ler de novo o arquivo e fazer outro verificador (`take`) | 21% |
| Strong, com os tipos que ele pede | 19% |
| erros de tipo, nomes e ligações do lote | 16% |
| abaixar e passes | 18% |
| emissão | 20% |
| montador (um processo) | 5% |

Do Strong, 83% estão em `entersAsyncIterable`: é a primeira pergunta de tipos ao verificador novo, e quem pergunta primeiro paga pelos outros. Quanto sobraria sem ela não foi medido. Os passes que ainda andam pelo programa
inteiro (nomes locais, nomes de módulo, contexto da emissão, tabela do que roda) somam uns 20%.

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
4. No Mac, `imageOf` (`live/image.ts`) liga o `.o` do trecho sem o `ld` e entrega uma **imagem**; o programa a copia para a memória (`live/load-image.ts`). No Android o trecho é uma
   biblioteca, que o sistema carrega de um arquivo. Ao carregar, o endereço das funções mudadas entra nas portas. Quem já tinha a função (um timer, uma lista de ouvintes) chama o endereço de sempre e chega ao código novo.
5. O programa chama `__ntsc_live_applied`, que dá valor às variáveis de módulo que mudaram. As outras ficam como estavam: são o estado.

Prova num programa de console de dois módulos (macOS arm64), o mesmo processo do começo ao fim, com contador e lista mantidos: 40 a 55 ms de compilação, 40 a 55 ms para montar e 35 a 55 ms para ligar.

### A imagem, no Mac

O sistema relê uma biblioteca inteira antes de carregá-la pela primeira vez: de 180 a 355 ms por arquivo novo, assinado ou não, copiado ou não (medido com uma biblioteca de duas
instruções; o mesmo arquivo de novo leva 0,5 ms). Por isso o trecho não passa por arquivo. O programa pede memória ao sistema (`mmap`), copia o código, preenche os endereços e só então
torna as páginas de código executáveis (`mprotect`); uma página nunca é escrita e executável ao mesmo tempo. É o que faz qualquer programa que gera o próprio código. Nenhuma proteção do
sistema muda: a assinatura do aplicativo é a mesma, sem `entitlement` novo, e o build comum não tem nada disso.

- A imagem traz o código em páginas próprias, os dados, uma tabela de endereços e quatro listas: o que aponta para ela mesma, o que é do programa (achado por nome, com `dlsym`), as portas e
  os nomes que as próximas imagens podem pedir. A forma está no começo de `live/image.ts`; quem escreve e quem lê mudam juntos.
- **Tudo ou nada:** nada do programa muda antes de todos os nomes serem achados. Se falta um, o aplicativo diz qual e o servidor recomeça.
- **Referência que `imageOf` não conhece** é erro, e o programa recomeça; nunca é código errado.
- O montador é chamado sem o driver do `clang` (`assemblerOf`, `live/serve.ts`), que leva uns 20 ms a mais por vez só para achar a si mesmo.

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
| `kept.ts` | no computador | o que fica para o próximo `dev`: o aplicativo, as trocas e os arquivos de que vieram |
| `client.ts` | no aplicativo | conecta, confere a chave, carrega o código ou a folha de estilo e refaz a página (`screen.again()`, que leva rolagem, foco e campos) |
| `wire.ts`, `wire.android.ts` | no aplicativo | o que se pede ao sistema: conexão e carregar o código |

- **O compilador não sabe da UI.** `ntsc compile … --live=<pasta>` fica vivo depois do build: lê `{"changed": [...]}` na entrada e responde `@live {...}` na saída. Enquanto compila o
  programa inteiro, escreve ali também linhas `@progress {...}` (abaixo). O
  canal chega por `NTSC_LIVE_CHANNEL` (porta e chaves no Android, o arquivo que as tem no Mac e no simulador do iOS) e é entregue ao provider em `VirtualModuleContext.live`; quem escreve o cliente no programa é o provider.
- **CSS** não passa pelo compilador: o servidor escreve as tabelas da folha e o aplicativo as troca. Página nova, fonte, desenho ou arquivo de entrada mudam o próprio
  programa: compila tudo e reabre. Imagem de `assets/` só reabre.
- **Erro** aparece numa faixa vermelha embaixo da página e some no próximo arquivo certo. O aplicativo continua respondendo.
- **Recomeço**: a faixa azul diz o motivo, e o aplicativo novo abre na mesma pilha de rotas. Os `signal`s voltam ao valor inicial.
- **Conexão perdida**: ao voltar, o aplicativo diz quantas mudanças já tem e recebe as que faltam.

### A segunda abertura

No Mac e no simulador do iOS, `ts-native dev` guarda em `dist/<sistema>-dev/.kept/` o que pôs na tela e **tudo de que isso veio**: cada arquivo que a compilação leu, cada nome que ela procurou e não achou, cada pasta que
listou, o próprio compilador, as ferramentas do sistema e o que o aplicativo pediu (nome, ícone, imagens). A lista é medida, não escrita à mão: a compilação roda com o rastreador de
`packages/ts-native-compiler/src/reuse/` (o mesmo do cache do check, [CHECKS.md](./CHECKS.md)). Se nada disso mudou, o próximo `dev` abre o mesmo aplicativo, sem compilar, montar nem assinar.

- **Com as mudanças de ontem.** Cada troca aceita fica guardada junto, com o arquivo de que veio. O aplicativo abre e recebe as mesmas trocas, na mesma ordem.
- **O compilador se prepara atrás**, depois que o aplicativo apareceu. O CSS já troca nessa hora; uma mudança de código espera por ele, e uma faixa azul diz isso.
- **Se o programa recompilado é o mesmo** (o resumo do `.s` confere), nada é montado nem ligado de novo, e a primeira mudança entra no aplicativo aberto. Se havia trocas guardadas, o programa novo já as tem
  dentro: ele fica pronto ao lado e só abre na primeira mudança de código, na mesma rota, porque uma troca só serve ao programa para o qual foi feita. Essa primeira mudança recomeça o estado.
- **Na dúvida, compila.** Um arquivo salvo enquanto a compilação lia, um erro de tipo pendente, um arquivo do aplicativo mexido por outro: não há registro, e o próximo `dev` faz tudo.

`ts-native build` e `run` usam o mesmo registro em dois passos: a biblioteca (`library.json`) e o pacote do aplicativo (`bundle.json`). Mudou só uma imagem ou o ícone: só o pacote é refeito.
O registro está em `reuse/record.ts`; quem o usa são `hosts.ts` e `live/kept.ts`. Apagar `dist/` apaga tudo.

### O andamento da compilação

Uma compilação inteira diz em que etapa está, quanto já foi e há quanto tempo: no `dev`, na primeira vez, no "compila tudo de novo" e enquanto o compilador se prepara atrás do app aberto; em `build`,
`run` e `ntsc compile`, sempre. Uma troca rápida não mostra nada. O código está em `packages/ts-native-compiler/src/progress.ts`.

```
[ts-native dev] gerando o código · 62% · 1204 de 5014 funções · 41 s
```

- **Num terminal** é uma linha só, reescrita no máximo dez vezes por segundo. Ela se apaga antes de qualquer aviso ou erro, e o que o montador e o ligador dizem sai inteiro quando eles terminam. No fim fica a linha do total.
- **Fora de um terminal** (arquivo, CI) `ts-native` escreve uma linha por etapa em stderr, sem `\r`; `NTSC_PROGRESS=lines` pede o mesmo ao `ntsc`, que sozinho não diz nada: a saída dele é lida por programas.
- **A porcentagem** é o tempo que cada etapa levou na última compilação igual (mesma entrada, sistema, nível e modo; `progress-times.ts`, no cache da máquina) e, dentro da etapa, o que já foi feito do total. Nunca volta e para em 99%
  até acabar. Sem uma última vez não há porcentagem: só a etapa, a contagem e o tempo.
- **O protocolo**: `ntsc compile --live` escreve no stdout, entre as respostas, `@progress {"step":"emit","percent":62,"done":1204,"total":5014}`; só `step` vem sempre. Quem só lê `@live ` não percebe. O tempo é de quem mostra:
  o compilador ocupa o processo inteiro, e o relógio do `dev` corre no servidor. Em `build` e `run` o relógio só anda quando o trabalho avança (KNOWN_ISSUES §746).

### Segurança

O servidor só escuta em 127.0.0.1; o telefone chega pelo `adb reverse`, por cabo ou por depuração sem fio. A chave é gerada em cada sessão, em duas metades de 128 bits: o aplicativo diz uma e só lê
qualquer coisa depois de ouvir a outra. No Mac e no simulador a chave não está no programa, que é o mesmo de uma sessão para outra: está em `.kept/channel`, que só o próprio usuário lê (modo 0600), escrito a cada sessão e
apagado no fim. Quem não diz a metade certa é desligado sem resposta. O build comum não tem nada disso: nem porta, nem cliente, nem chave, nem a
permissão de rede do Android (`src/live/AndroidManifest.xml` só entra com `ntuiProgram`; um app que usa a rede tem a sua, `TS_NATIVE_CLI.md`). O `.s` de produção do `ts-native-ui-example` em O2 é igual, byte a byte, ao de antes.

### Simulador do iOS

O programa do simulador é um processo deste Mac: a conexão e a imagem são as do macOS (`wire.ts`, `load-image.ts`), e a imagem não diz de que sistema é. O que muda é o começo:
o compilador entrega o `.s` e `developIosApp` o liga com `--keep-dead`, que deixa todas as funções no executável e com nome, porque a mudança acha cada uma por `dlsym`.
Medido num iPhone 17 Pro simulado, com o molde `app`: código na tela em 411 ms, estilo em 48 ms, segunda abertura em 3,6 s com as mudanças de antes.
Num iPhone o sistema não deixa rodar memória escrita pelo app: `--live` recusa `--platform=ios` do compilador.

### Android

O `.s` com portas é compilado antes e passado ao Gradle (`-PntuiProgram`). Os nomes saem `.protected` (o código do próprio programa liga sem tabela, e o trecho ainda os vê), e a
biblioteca é ligada com `-z global`, que é como um trecho carregado depois acha os nomes dela.

## 6. Tempos medidos

2026-12-26, Mac M1 de 8 núcleos e 16 GB, macOS. **Antes** é o commit anterior a este trabalho e **depois** é este, alternados na mesma máquina, com o mesmo método: `ts-native dev` num processo novo, o arquivo é salvo por um script, e o
tempo é o que o próprio aplicativo diz ao pôr o quadro na tela. Cada célula é a mediana, com o menor e o maior entre colchetes. A máquina estava dividida com outros programas (carga de 5 a 170), e isso
domina o maior valor dos dois lados; o menor é o que se vê com ela livre. O app de pedidos é uma cópia do app no commit `04c1361`, com os pacotes deste repositório.

**Do arquivo salvo à tela (ms)**, sem contar a primeira troca de cada sessão:

| mudança | molde | exemplo grande | autenticador | app de pedidos |
|---|---|---|---|---|
| texto no JSX, antes | 1421 [426-3907] | 2379 [890-3785] | 1514 [667-3792] | 1738 [1132-3590] |
| texto no JSX, depois | **324** [113-582] | **721** [237-1590] | **635** [287-1347] | **531** [357-607] |
| handler, antes | 1169 [428-1906] | 2466 [833-4589] | 938 [596-5026] | 3202 [1859-6596] |
| handler, depois | **268** [118-1438] | **590** [267-1229] | **536** [238-1051] | **1126** [380-1712] |
| função usada por 7 arquivos, antes | | | 1083 [587-1829] | |
| função usada por 7 arquivos, depois | | | **417** [234-1017] | |
| CSS, antes | 35 [18-248] | 84 [43-333] | 47 [31-79] | 307 [148-548] |
| CSS, depois | 35 [20-100] | 90 [56-264] | 52 [35-68] | 214 [128-674] |
| trocas medidas de cada lado | 18 | 15 | 12 | 6 |

Dentro do aplicativo (carregar o código e refazer a página), uma troca de código custava de 420 a 780 ms e custa de 12 a 39 ms: era sobretudo o sistema conferindo a biblioteca nova. O CSS não mudou, e não era o caso.
Na única volta com a máquina quase livre (carga de 5 a 12), o molde deu 113 a 171 ms no texto e 134 a 188 ms no handler, contra 441 a 3506 ms antes.

**Do comando à primeira janela (s)**:

| `ts-native dev` | molde | exemplo grande | autenticador | app de pedidos |
|---|---|---|---|---|
| primeira vez, cache vazio, antes | 96,1 [79,5-165,2] | 138,6 | 123,7 e 114,4 | 149,6 |
| primeira vez, cache vazio, depois | 56,7 [52,2-137,4] | 109,2 | 126,7 e 73,8 | 104,4 |
| outra vez, nada mudou, antes | 35,4 [34,8-255,2] | 59,4 | 86,3 e 47,0 | 72,4 |
| outra vez, nada mudou, depois | **0,99** [0,91-3,8] | **1,6** | **2,1 e 0,65** | **0,82** |

Três voltas no molde, duas no autenticador e uma nos outros. O maior valor do molde é de uma volta com outro programa ocupando a máquina. A primeira vez continua sendo compilar tudo.

**`ts-native build`, em `-O2` (s)**:

| | molde, limpo | molde, de novo | exemplo, limpo | exemplo, de novo |
|---|---|---|---|---|
| antes | 92,0 e 141,7 | 32,9 e 39,0 | 259,9 | 92,7 |
| depois | 72,7 e 102,9 | **0,23 e 0,30** | 224,6 | 56,0 e 58,3 |

O exemplo declara três plataformas, e o tempo é das três. No "de novo", o Mac não faz nada; o que sobra é o Windows, que é compilado sempre, e o Gradle, que confere o Android. No exemplo o `.s` é o mesmo, byte a byte, antes e depois, e a biblioteca tem o mesmo tamanho nos dois apps.

`bun run macos` (o exemplo grande do repositório, só macOS, em `-O2`), de novo sem nada mudar: 93,5 s antes, **0,21 s** depois, uma vez de cada. Limpo, a máquina estava cheia demais para comparar.

**Do processo à primeira janela:** abrir de novo um aplicativo pronto leva de 400 a 505 ms; pelo `dev`, de 0,5 a 1,1 s, com o servidor começando ao mesmo tempo. Logo depois de compilar é mais (0,7 a 6 s): o sistema confere a biblioteca nova, de
10 a 21 MB, e a máquina ainda está ocupada.

No Android nada disso foi medido de novo. De antes, com outras compilações na máquina: no Redmi, código em 352 a 848 ms e CSS em 94 ms. Num Honor BRP-NX1 com Android 16, por depuração sem fio e com o Mac livre (carga 3), código em 338 e 364 ms
(868 ms a primeira troca), CSS em 432, 208 e 154 ms, build de desenvolvimento em 57 s. Do CSS, de 134 a 411 ms são o próprio aplicativo refazendo a página, mais que os 70 ms do Redmi; a causa não foi medida.

**O que ainda passa da meta.** A meta de uma troca é 100 ms. O CSS cumpre, menos no app de pedidos. Texto no JSX e handler são código e não cumprem: com a máquina livre, o melhor caso vai de 113 ms no molde a 357 ms no app de pedidos, quase tudo
no compilador, dividido entre cinco etapas parecidas (§2). A primeira troca de uma sessão custa mais (0,2 a 2,6 s), porque o verificador de tipos ainda não olhou os arquivos.

### O que foi tentado e não ficou

- **Guardar por tipo a busca do iterador próprio:** 110,8 contra 110,9 bilhões de instruções. Sem ganho.
- **Guardar o resultado do Strong por arquivo:** pular a checagem inteira tira 10,7% das instruções da compilação. Pouco para o risco de um erro deixar de aparecer.
- **Escrever as instruções já codificadas (`.inst`)** para o montador não as ler: uns 2,5 s de 32, e um codificador novo que pode errar em silêncio.

## 7. O que falta

- **Windows.** (1) `outside` e `opener` de `live/assembly.ts` não têm a forma x86_64 (as portas já têm); (2) uma DLL não liga com nome em aberto: o `.exe` de desenvolvimento tem de
  exportar as funções e variáveis (o limite é de 65 535 nomes) ou o servidor tem de resolver os endereços; (3) `wire.windows.ts` com `ws2_32` e `LoadLibraryW`; (4) um
  `developWindowsApp`, com o servidor rodando no próprio PC, porque a chave só vale em 127.0.0.1.
- **Mac com Intel e Android de 32 bits:** a mesma falta (1). `--live` recusa com uma mensagem.
- **App com `.kt` próprio no Android:** o `.s` é feito antes do Gradle, que é quem entrega o compilador de Kotlin; precisa de `NATIVE_KOTLIN_COMPILER` no ambiente.
- **`ts-native build` do Windows** compila sempre: só o Mac tem o registro do §5, e o Gradle faz esse papel no Android.
- **Texto no JSX como dado:** é o caminho que falta para uma troca de texto custar o mesmo que o CSS; hoje o texto é uma constante do código.
- **iPhone:** só o simulador; no aparelho o sistema não carrega código sem assinatura.
