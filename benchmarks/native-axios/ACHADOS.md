# native-axios: o que foi medido e ainda custa

Mac arm64, `-O2`, 2026-12-28 e 29, com a máquina carregada: valem as instruções e os bytes; os tempos são só ordem de grandeza. Compilação pesada usa a fila combinada.

## Como repetir

```bash
bun run cli.ts compile benchmarks/native-axios/library.ts -o out/library -O2
```

- **Só a biblioteca** (`library.ts`): instruções por pedido = (`/usr/bin/time -l out/library get 0 101000` − o mesmo com `1000`) / 100000. O segundo argumento é o número de interceptadores;
  `answer` usa os de resposta.
- **Com servidor** (`server.ts`): `server 47831` num processo; `fetch 47831 10000` e `axios 47831 10000` em outro. Para saber onde o tempo está: `sample <pid> 60 1`.
- **Tamanho** (`size-fetch.ts`, `size-axios.ts`): `stat -f %z`, e `size -m` para a seção `__text`. O arquivo arredonda por página de 16 KB e esconde diferença menor que isso.

## Estado

| | `fetch` + `JSON.parse<T>` | axios |
| --- | --- | --- |
| Instruções por `get`, sem rede | 10 mil | 29 mil |
| Instruções por `get`, com servidor (média de 5; as rodadas variam ±2%) | 2,08 milhões | 2,11 milhões |
| Memória no começo e no fim de 10 mil pedidos | 34,5 e 34,6 MB | 34,6 e 34,7 MB |
| Binário | 878.872 bytes | 1.705.928 bytes |

**Tempo por pedido com rede: uns 8 µs a mais que o `fetch` (média), menos de 2% do pedido; a meta era 5 µs.** Medido em 29/12 com o Mac livre, cinco rodadas alternadas de 10 mil pedidos: `fetch` 516, 523, 509, 511 e 525 µs;
axios 526, 533, 523, 522 e 520 µs. As 27 mil instruções a mais, no ritmo do pedido inteiro (umas 4 por ns), dão perto de 7 µs: é o trabalho da biblioteca, e não espera.

A tabela de estado é de 29/12, com as últimas otimizações; as linhas de achados abaixo são de antes delas.

## Achados

| O que | Quanto | Onde | Causa |
| --- | --- | --- | --- |
| Primeiro interceptador de resposta | +54 mil instruções; cada um dos outros, 2,2 mil | `packages/native-axios/src/read.ts`, `conform` | Provada: o JSON é lido sem tipo (23 mil), volta a texto e é lido no `T`; ida e volta, 45 mil (`library open` e `round`) |
| Configuração por pedido | a maior peça da biblioteca: 18 de cada 49 µs da amostra fora do `fetch`; `AxiosHeaders.set` é 11 deles | `config.ts`, `requestConfig`; `headers.ts`, `set` | Provado onde; hipótese do porquê: a cópia da tabela de métodos em cada `new AxiosHeaders`. Montar as partes fixas uma vez por instância não foi tentado |
| POST completo (corpo, timeout, interceptadores) | 3,40 milhões de instruções; o mesmo POST com `fetch`, 3,20 | `axios.ts`, `dispatch` | Provada em parte: 54 mil são o interceptador de resposta; o resto não foi separado |
| Cancelamento e timer | +198 KB sobre o `fetch` | `AbortController`, `native:timers` | Provado o tamanho. O `process` que vinha junto já saiu (`ad10e3ab`, KNOWN_ISSUES §613) |
| Cookies | +127 KB | `native:web`, usado por `adapter.ts` | Provado o tamanho |
| `FormData` e `Blob` | +105 KB | `form.ts`, `transform.ts` | Provado o tamanho |
| JSON sem tipo e `Date` | +78 KB | `transform.ts` | Provado o tamanho |
| Streams | +21 KB | `adapter.ts`, `readTelling` | Provado o tamanho |
| As peças da plataforma juntas | +630 KB | | Provado; o que passa da soma vem do que elas trazem em conjunto |
| Biblioteca e utilitários que ela puxa | +457 KB | `packages/native-axios/src` | Provado por diferença |
| RegExp | já não entra | | A biblioteca deixou de usar (`e3056a4d`); o ganho não foi medido em separado |
| `dlsym` a cada `fetch` | cerca de 1/3 da thread principal (1.020 de 2.995 amostras) | `features/web/runtime/transport.macos.ts`, `__ntsc_web_symbol` | Provada: procura o símbolo a cada uso, sem guardar |
| Leitura de JSON com tipo | 20,7 mil instruções para 45 bytes | `features/json/runtime/parse.ts` e `_ntsc_json_parse_schema_*` | **Resolvido** em 2026-12-29 (KNOWN_ISSUES §654): 17,2 -> 9,3 mil. A hipótese estava certa em parte: além do cursor, cada chave virava um texto e cada resposta era copiada inteira |
| Metadados de classe montados no `main` | +93 KB no `main`; 1.852 alocações ao abrir contra 831 | `parser/lower.ts` | Provado o custo; hipótese: vira dado estático |

As peças da plataforma foram medidas uma a uma, num programa que faz o `fetch` e usa só aquela peça; esses programas não ficaram guardados.

## Propriedade em função (`3b11d888`, KNOWN_ISSUES §610)

Compilador de `e5688794` contra esta branch, nos programas de `benchmarks/budget` e `benchmarks/binary-size`: +256 a +292 bytes em `__text`, arquivo +0 ou +16 bytes, −0,21% a +0,09% de instruções. Com 500 mil
funções vivas, +0,42%. Seis fixtures deram a mesma saída em arm64 e x86_64, em O0 e O2. `check:budget` não foi repetido depois desse commit.
