# Como funciona

O ts-native lê TypeScript e escreve o assembly da máquina. O programa que sai não leva um motor de JavaScript: não há V8, nem JavaScriptCore, nem interpretador, nem JIT.

```text
programa.ts ─► verificador do TypeScript ─► modo Strong ─► IR ─► otimizador ─► assembly ─► clang monta e liga ─► binário
```

O TypeScript oficial faz a leitura e a checagem de tipos. Daí em diante o código é deste repositório, escrito em TypeScript.

## Só entra o que você importa

Um programa comum em JavaScript carrega o motor inteiro, use ou não. Aqui não há motor, e o que seria "a biblioteca padrão" é um conjunto de módulos em TypeScript,
compilados junto com o seu programa quando ele os importa:

```ts
import { JSON } from "native:json";     // o leitor e o escritor de JSON entram
import { Map } from "native:map";       // a tabela ordenada entra
import { parallel } from "native:threads"; // o grupo de threads e a cópia entre elas entram
```

São duas peneiras:

1. **Pelo import.** Cada módulo `native:*` declara de que outros precisa. Sem o import, o código dele nem é compilado. Um programa sem `native:threads` sai igual,
   byte a byte, ao que sairia se as threads não existissem.
2. **Pelo alcance.** Num executável do macOS ou do Linux, o compilador ainda segue quem chama quem a partir do início do programa e tira do assembly as funções que nada alcança. É o que a
   linha `codigo morto fora do binario: 269 funcoes, 1.7 MB de assembly` diz ao compilar.

Medido num Mac arm64, `-O2` ([programas e como medir](../../benchmarks/binary-size/README.md)):

| O programa usa | Binário |
| --- | ---: |
| só `console.log` | 68 KB |
| `Map` | 85 KB |
| JSON | 102 KB |
| temporizadores | 134 KB |
| threads | 234 KB |
| `fetch` com HTTPS | 796 KB |
| arquivos | 1,4 MB |
| servidor HTTP | 2,7 MB |

O mesmo `console.log`, com o motor junto (`bun build --compile`), tem 139,5 MB.

O que isso melhora:

- **Início.** Não há motor para ligar nem código para interpretar: o sistema mapeia um arquivo pequeno e começa. 4 ms do início ao fim, contra 18 ms do executável do
  Bun e 70 ms do Node, na mesma máquina.
- **Memória.** 1,4 MB no programa mínimo, contra 8,4 MB e 41 MB.
- **Menos superfície.** Código que não está no binário não tem defeito para explorar. O programa que só lê JSON não contém nenhuma função de HTTP; dá para conferir com `nm`.
- **Custo visível.** Cada import tem um preço que se mede. Se o binário cresceu, foi uma linha sua.

O import é obrigatório de propósito. `JSON` sem `import { JSON } from "native:json"` é erro de compilação, com a linha a escrever.

## O modo Strong

TypeScript comum deixa passar o que só dá erro ao rodar. Aqui, o tipo decide onde cada campo mora na memória; se ele mentir, o programa lê o lugar errado. Por isso o
compilador recusa o que não dá para prever:

```text
[compile] [strict] uso de `any` é proibido no modo TS Native Strong
[compile] [strict] `eval` é proibido no modo TS Native Strong
```

Não é preciso anotar tudo: a inferência do TypeScript vale. Um objeto de tipo conhecido vira um bloco com cabeçalho e um lugar fixo por campo, e ler `pedido.total` é
ler um endereço. O valor segue o tipo estrutural: um objeto com mais campos do que o tipo diz continua com eles.

## Memória

Há um coletor de lixo, em TypeScript, dentro do binário. Ele não move objetos e trabalha em pedaços, para não parar um quadro da tela. Cada thread tem o seu heap e o
seu coletor; uma não espera a outra.

## Threads

```ts
import { background } from "native:threads";

const resumo = await background(() => resumir(pedidos));
```

A tarefa roda em outro núcleo com uma **cópia** do que ela lê. Nada é dividido, então não existe corrida. O que não pode atravessar é erro ao compilar, com nome e motivo:

```text
[compile] [threads] `ages` cannot go to another thread: it is a Map, and only plain objects, arrays, strings, numbers, booleans and errors can go
[compile] [threads] the task changes `total`, but it has only a copy of it: the program would never see the change. Return the new value, …
```

Contrato e medidas: [THREADS.md](../reference/THREADS.md).

## O sistema, sem ponte escrita à mão

```ts
import { MKMapView } from "apple:MapKit";
import { CalendarView } from "android:android.widget";
import { kIOPSCurrentCapacityKey } from "apple:IOKit/ps/IOPSKeys";
```

As classes da Apple e do Android são importadas com os tipos lidos do SDK, e `c:` faz o mesmo com cabeçalhos de C. Você escreve só TypeScript: não há arquivo de ponte,
gerador para rodar nem JSON no meio. Exemplos: `examples/battery` e `examples/native-view`. Quem já tem código em Swift ou Kotlin pode importar o arquivo, mas isso é
uma opção, não o caminho.

## A tela

`ts-native-ui` usa TSX, sinais e CSS. O mesmo código abre no macOS, no Windows, no Android e no iOS (por ora, no simulador).

- **A tela mora em tabelas de números, fora do heap.** Uma caixa ocupa 64 bytes, e estilos iguais são divididos. Não há objeto por elemento, então não há lixo por
  quadro, e o custo de uma mudança é o do que mudou.
- **Não há WebView nem DOM.** O layout segue o CSS do W3C e é comparado com o Chrome, tela a tela, elemento a elemento.
- **O desenho é WebGPU, em TypeScript.** O pacote `native-webgpu` traduz WGSL para a linguagem de cada sistema e fala direto com Metal, Vulkan e Direct3D 12. Sem Dawn,
  sem wgpu, sem OpenGL. Ele não conhece a UI e serve a qualquer programa.
- **A letra é desenhada no tamanho em que aparece.** O app leva o contorno de cada letra, uns 20 KB por fonte, e não imagens dela. Quando um texto surge, cada letra é
  desenhada uma vez, no tamanho exato em pixels da tela, e fica numa textura que a GPU copia. O texto sai nítido em qualquer tamanho e densidade.
  Ícones de fonte seguem o mesmo caminho, e do arquivo só entram os que o app cita.
- **Componentes do sistema entram na página.** `nativeView` põe um mapa ou um calendário de verdade entre os elementos. [Como se faz](native.md#componentes-nativos-na-tela).

Num Redmi de entrada (MT6769), a mesma lista, medida em 22/12/2026, medianas:

| | ts-native-ui | Compose | RecyclerView |
| --- | ---: | ---: | ---: |
| CPU da rolagem, linhas inéditas (ms) | 2260 | 3990 | 6405 |
| Quadros perdidos (%) | 0,6 | 1,7 | 0,1 |
| Memória, PSS (MB) | 48 | 57 | 46 |
| Abertura (ms) | 915 | 675 | 630 |

Menos CPU que os dois, atrás do RecyclerView em quadros perdidos e atrás dos dois na abertura. Como se mediu: [native-parity](../../benchmarks/native-parity/README.md).

## Salvar e ver

`ts-native dev` compila só o que mudou para uma biblioteca pequena e a carrega no app aberto, sem perder a rota, a rolagem, o que foi digitado nem os sinais. É código
nativo do mesmo compilador, não um interpretador de desenvolvimento. [HOT_RELOAD.md](../reference/HOT_RELOAD.md).
