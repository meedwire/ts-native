# Threads (`native:threads`)

Trabalho em outro núcleo, de verdade, escrito só em TypeScript. O que não pode ir para outra thread é erro de compilação, nunca corrida em silêncio.

## Tela: uma linha

```ts
import { background } from "native:threads";

const total = await background(() => contar(lista));
```

A tela não espera: `background` devolve uma promise. A tarefa leva uma **cópia** das variáveis que lê, tirada na hora da chamada. Para desistir:

```ts
const cancelar = new AbortController();
const total = await background(() => contar(lista), { signal: cancelar.signal });
```

Ao abortar, a promise rejeita na hora com o motivo do sinal. O que ainda não começou não é feito; a tarefa que já roda vai até o fim, e a resposta é jogada fora.

## Backend: listas e trabalho longo

```ts
import { Map } from "native:map";
import { parallel, worker } from "native:threads";

const resumos = await parallel(arquivos, (arquivo) => resumir(arquivo));            // todos os núcleos, na ordem dos itens
const poucos = await parallel(arquivos, resumir, { threads: 2 });                   // no máximo duas threads

const indice = worker(() => {                                                       // uma thread com estado próprio
  const palavras = new Map<string, number>();
  return (texto: string) => { palavras.set(texto, texto.length); return palavras.size; };
});
const quantas = await indice.send("olá");                                           // uma mensagem por vez, em ordem
indice.close();
```

`parallel` parte a lista em blocos. O primeiro erro rejeita a promise, e os blocos que não começaram não são feitos.

## O que atravessa

| Vai e volta por cópia | Não vai |
|---|---|
| números, strings, booleanos, `null`, `undefined` | funções e closures |
| objetos simples e listas, com referências repetidas e ciclos | instâncias de classe, `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer` |
| erros (`Error` e os da linguagem) | `Promise`, `AbortSignal`, sinais da tela |

Funções, classes e constantes **do módulo** não atravessam: elas existem em cada thread, e a tarefa as usa pelo nome.
Valem também as funções do sistema (`foreign.lib(…)` e o que se tira dela).

São erros de compilação, com o nome da variável, o motivo e o lugar:

- ler uma variável que não atravessa: `` `ages` cannot go to another thread: it is a Map… ``;
- escrever numa variável de fora: `` the task changes `total`, but it has only a copy of it ``. Devolva o valor;
- usar variável de módulo que muda: `` `seen` is a variable of the program's thread ``;
- tarefa `async`, `this`, e módulos que dependem do laço da thread principal (rede, timers, tela). Uma função com callback opcional, como `randomBytes`, vale na forma que
  devolve o valor; com o callback, num app com janela, a tarefa falha com o motivo;
- o que espera em `native:fs` (`readFile`, `createReadStream`…): numa tarefa, só o que termina em `Sync`, e pelo nome (`fs.readFileSync`), não com o módulo inteiro numa variável;
- valor sem tipo (`unknown`, `any`, `object`, genérico sem limite): dê o tipo do que ele guarda, como em `JSON.parse<Pedido>(texto)`.

Um erro dentro da tarefa chega como rejeição. O de uma classe do programa (`class Refused extends Error`) chega como `Error` com o `name` e a `message` dele: a classe
tem funções e não atravessa, então `instanceof Refused` é falso do outro lado e os campos que a classe declara se perdem. As chaves ganhas depois (`Object.assign(new Error("..."), { code })`) chegam: fixture `native_threads_error_fields`. Decida pelo `name`. Fixture `native_threads_own_error` (+`_o2`).

## Como funciona

- As threads são criadas no primeiro uso, uma por núcleo no máximo, e ficam: não há thread por tarefa. `worker` tem a sua.
- `parallel` e `background` dividem o mesmo grupo; `threads` cria um grupo com aquele limite.
- A resposta volta ao laço de eventos do programa. As threads não seguram o processo; a tarefa pendente segura.
- Cada thread tem o seu heap e o seu coletor, no app e no executável: ele lê a pilha e as variáveis da própria thread e não para as outras. Vale a mesma regra
  de memória do programa, por thread: até uns 12 MB antes da primeira coleta.
- Programa que não usa `native:threads` sai byte a byte igual.

| Sistema | Estado |
|---|---|
| macOS arm64 | fixtures e testes, com coleta forçada em cada thread |
| macOS x86_64 | provas rodadas pelo Rosetta |
| Android arm64 | `examples/threads` no emulador |
| Linux arm64 e x86_64 | fixtures rodadas (Docker com glibc; WSL com Ubuntu 24.04) |
| Windows x86_64 | fixtures rodadas num PC com Windows |
| iOS e simulador, arm64 | compila e monta; não rodado |
| ARMv7, Android x86_64 | erro de compilação |

### Medidas (2026-12-24)

Primos até 2.048.000 em 256 blocos, `-O2`, com o mesmo programa. "Teto" é o que cópias independentes do programa, abertas ao mesmo tempo, rendem na mesma máquina.

| PC com Windows, i7-8550U (4 núcleos, 8 threads), sem carga | tempo | ganho | teto |
|---|---|---|---|
| sem a lib | 2018 ms | | |
| 1 thread | 2025 ms | 1,0x | 1,0x |
| 2 threads | 1299 ms | 1,55x | 1,6x |
| 4 threads | 837 ms | 2,4x | 2,65x |
| 8 threads | 551 ms | 3,7x | 3,9x |

O PC é a medida que vale. O Mac (4 núcleos rápidos e 4 econômicos) estava com carga 26 a 40 de outras tarefas, e as rodadas variaram demais para dar um número:
de 1,1x a 2,3x com 2 threads, de 1,5x a 4,8x com 4 e de 2,3x a 7,1x com 8. O emulador do Android (4 núcleos), no mesmo Mac, deu de 1,9x a 2,8x com 4 threads.

| Custo de despachar uma tarefa | PC | Mac |
|---|---|---|
| entregar (`background` volta para a tela) | 15 µs | 5 µs |
| cada uma de 5000 tarefas, com a resposta | 17 µs | 7 µs |
| ida e volta de uma só, esperando | 29 µs | 46 a 130 µs |

Tarefa menor que uns 50 µs não compensa sozinha: junte várias com `parallel`, que já manda em blocos.

## Decisão: uma instância isolada do programa por thread

Medido e decidido em 2026-12-24, antes de mexer no compilador.

### O que foi comparado

| Desenho | O que permite | Custo | Risco |
|---|---|---|---|
| **a)** função que só calcula com números e memória crua, no mesmo heap | contas; sem string, objeto, array nem `JSON` | quase zero | baixo, mas serve a pouca coisa: o caso comum da tela (filtrar uma lista, ler um JSON) fica de fora |
| **b)** um heap por thread, mensagens copiadas (Worker, isolates do Dart, processos do Erlang) | TypeScript normal: strings, objetos, classes, exceções, `JSON` | copiar o que vai e o que volta; cópia do código alcançado | médio e localizado: o que a thread toca é dela |
| **c)** heap único com coletor de várias threads (Go, Java, OCaml 5) | tudo, com corrida de dados possível | barreira de escrita e trava em todo o programa, inclusive em quem não usa threads | alto: coletor, alocador, caches de propriedade, exceções e módulos do runtime mudam ao mesmo tempo |

O que as fontes dizem:

- **Dart**: cada isolate tem o seu heap e as suas variáveis globais; `SendPort.send` copia, `Isolate.run` é a forma de uma linha. Capturar algo que não pode ser enviado só falha ao rodar ([documentação](https://docs.flutter.dev/perf/isolates)). Aqui falha ao compilar.
- **Swift**: a checagem de quem pode cruzar threads é do compilador, por tipo e por região ([SE-0414](https://github.com/swiftlang/swift-evolution/blob/main/proposals/0414-region-based-isolation.md)). É o modelo dos nossos erros.
- **Web Workers**: cópia estruturada, sem funções; o que é grande se transfere ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm), [Chrome](https://developer.chrome.com/blog/transferable-objects-lightning-fast)).
- **Coletor por thread**: Domani e outros, [Thread-local heaps for Java](https://research.ibm.com/publications/thread-local-heaps-for-java); Marlow e Peyton Jones, [Multicore GC with local heaps](https://www.cs.tufts.edu/~nr/cs257/archive/simon-marlow/local-gc.pdf): coletar um heap sem parar os outros é o que dá pausa curta, e o preço do heap parcialmente compartilhado é a barreira.
- **OCaml 5**: levar um runtime de uma thread para várias com heap único custou anos e um coletor novo ([Retrofitting Parallelism onto OCaml](https://arxiv.org/pdf/2004.11663)).

**Escolha: (b).** A linha principal não muda uma instrução, a pausa do coletor da tela não cresce com o trabalho das outras threads, e a corrida de dados não existe porque não há o que compartilhar.

### Como, sem runtime novo

Num programa nativo o que separa duas threads são as variáveis globais: módulos, coletor, tratamento de exceções, caches de propriedade. Trocar todas por variável de thread (TLS) cobraria da linha principal. Em vez disso o compilador, só quando o programa usa `native:threads`, **copia o código que as tarefas alcançam** e, na cópia, cada variável global vira um deslocamento dentro da *instância* da thread. A instância mora na base da pilha da própria thread, que é alinhada: no arm64 o endereço sai de `sp` com uma máscara, sem chamada nem registrador reservado; no x86_64 sai de uma posição de TLS.

No programa de desenvolvimento (`ts-native dev`) a cópia pode ser refeita com o programa aberto: cada uma é uma *imagem*, cada thread é de uma só, e a tabela de `ntsc_threads_image()` termina com o endereço da imagem de antes. Ver [HOT_RELOAD.md](./HOT_RELOAD.md) §4.

### Protótipo

Passe de texto sobre o assembly, no Mac (4 núcleos rápidos e 4 econômicos), com a máquina carregada por outras sessões; objetos, strings, classes, closures, `JSON` e `try/catch` dentro da tarefa:

| Medida | Resultado |
|---|---|
| funções copiadas | 132 de 323 (executável), 163 de 427 (imagem com coletor) |
| instância por thread | ~67 KB, dos quais 64 KB são o cache de propriedades |
| custo da cópia em relação ao original, uma thread | ~2% de CPU |
| ganho com 4 threads | 3,4 a 3,6 vezes |
| ganho com 8 threads | 4,6 vezes |
| resultado certo com 1, 2, 4 e 8 threads, com coleta por thread | sim |
