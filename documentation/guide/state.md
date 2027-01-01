# Estado fora da tela: `native-store` e `ts-native-ui-store`

O `zustand` 5 em TypeScript, sem dependência: as mesmas funções, os mesmos tipos e a mesma ordem de avisos. São dois pacotes:

- `native-store` é o núcleo. Não conhece a UI, e serve a um programa de terminal ou a um servidor.
- `ts-native-ui-store` é o que um app importa de `zustand`: o núcleo e os hooks (`create`, `useStore`, `useShallow`), sobre os de `ts-native-ui-react`.

```ts
import { createStore } from "@meedwire/native-store";
import { persist } from "@meedwire/native-store/middleware";

interface Cart { items: string[]; add(item: string): void }

const cart = createStore<Cart>()(persist(
  (set) => ({ items: [], add: (item) => set((now) => ({ items: [...now.items, item] })) }),
  { name: "cart" }, // no `localStorage` do app; outro lugar: storage: createJSONStorage(() => disk), com getItem, setItem e removeItem de texto
));
const off = cart.subscribe((now, before) => { /* ... */ });
cart.getState().add("pão");
```

## Num app

```tsx
import { create } from "@meedwire/ts-native-ui-store";
import { useShallow } from "@meedwire/ts-native-ui-store/react/shallow";

const useCart = create<Cart>()((set) => ({ items: [], add: (item) => set((now) => ({ items: [...now.items, item] })) }));

function Total() { const total = useCart((cart) => cart.items.length); return <div>{total}</div>; }
function Names() { const names = useCart(useShallow((cart) => cart.items.map((item) => item.toUpperCase()))); return <div>{names.join(", ")}</div>; }
```

Um componente roda de novo só quando muda o que ele escolheu. Um app que já usa o zustand não muda o código, só a dependência:

```json
{ "dependencies": { "zustand": "npm:@meedwire/ts-native-ui-store", "react": "npm:@meedwire/ts-native-ui-react" } }
```

Os subcaminhos são os mesmos: `zustand/vanilla`, `zustand/middleware`, `zustand/shallow`, `zustand/react/shallow`, `zustand/vanilla/shallow` e `zustand/traditional`.

Um seletor que devolve um objeto ou uma lista nova a cada chamada precisa de `useShallow`, como no zustand 5: sem ele o componente rodaria para sempre, e o erro
é "Maximum update depth exceeded".

## O que há

| Peça | Situação |
| --- | --- |
| `createStore`: `getState`, `getInitialState`, `setState` (parcial, por função, `replace`), `subscribe` | igual |
| `subscribeWithSelector` (`equalityFn`, `fireImmediately`), `combine`, `redux` | igual |
| `persist` e `createJSONStorage`: `partialize`, `version`, `migrate`, `merge`, `skipHydration`, `onRehydrateStorage`, `replacer`, `reviver` e `store.persist.*`, com armazenamento síncrono ou de `Promise` | igual, menos o que está abaixo |
| `shallow` (`native-store/shallow`) em objeto, lista, `Map` e `Set` | igual, menos o que está abaixo |
| `create` com e sem seletor, `useStore`, `useShallow`, `createWithEqualityFn`, `useStoreWithEqualityFn` (`ts-native-ui-store`) | igual |

"Igual" é provado: o mesmo programa (`fixtures/checks/native-store/`) imprime o mesmo com o zustand 5.0.15 e com este pacote, no Bun e compilado em `-O0` e `-O2`.
Nos hooks, a cena `fixtures/checks/ts-native-ui/store_hooks` conta quantas vezes cada componente roda, e a conta é a mesma com o original sobre os mesmos hooks.

## O que é diferente

| Diferença | Por quê, e o que fazer |
| --- | --- |
| `persist` sem `storage` guarda no `localStorage` do app; num programa que não é app, ou no processo do segundo plano, avisa e segue na memória | o original faz o mesmo onde não há `localStorage`, sem dizer o motivo |
| `persist.rehydrate()` com armazenamento síncrono devolve `undefined` | o original devolve um objeto com `then` que não é uma `Promise`. `await` serve aos dois |
| `shallow` não olha a classe do objeto | dois objetos de classes diferentes com os mesmos campos são iguais; o Strong não dá o protótipo de um objeto |
| `set({ [id]: valor })` não compila | uma chave calculada não prova qual campo do tipo ela é. Guarde num `Map`, ou num campo `Record` próprio |
| o que foi gravado é conferido contra o tipo do estado | no original não é, e um campo com o tipo errado entra calado. Aqui ele é recusado (abaixo) |

Texto quebrado no armazenamento não derruba o programa: o estado inicial fica, e `onRehydrateStorage` recebe o erro.

### `persist` confere o que leu

No programa compilado, o que foi gravado é comparado com o tipo do estado antes de ser usado. Um texto onde o tipo diz número é recusado: o estado inicial fica, `onRehydrateStorage` recebe o
erro e o console avisa. Não é erro um campo novo que ainda não foi gravado, nem um que o estado não tem mais. Ação, `Map`, data e união de objetos não são conferidos.

Mudou o tipo de um campo? Mude `version` e escreva `migrate`: o que ele recebe é `unknown`, e a conferência é dele. O mesmo com um `merge` seu. No Bun (`test:ui`) nada é conferido. O programa
inteiro está em `fixtures/checks/native-store/persist_wrong_type.ts`.

## O que fica fora

| Peça | Por quê |
| --- | --- |
| `immer` | precisa de `Proxy` |
| `devtools`, `redux(...).dispatchFromDevtools` | falam com uma extensão do navegador |
| `unstable_ssrSafe` | não há desenho no servidor |

## Quanto custa

Mac arm64, `-O2`, a melhor de sete medições, com outras tarefas na máquina. Compare as linhas, não o valor. Para repetir: `bun benchmarks/native-store/measure.ts`.

| Programa | Binário |
| --- | ---: |
| um contador com `Set` de ouvintes e `{ ...estado, ...mudança }`, escrito à mão | 167 KB |
| o mesmo com `createStore` | 183 KB |
| com `createStore` e `persist` | 896 KB |

Dos 896 KB, 514 são o `localStorage` que o `persist` usa quando não recebe `storage`. Num app de tela o acréscimo é de 200 KB, e zero se ele já usa `localStorage` ou `createKv`.

Quem não importa `native-store/middleware` não leva `persist` nem JSON (`nm` não acha nenhum), e quem não importa o pacote não leva nada.

A última coluna é o zustand 5 no Node 22, no mesmo turno e com o mesmo programa. O estado tem 4 campos.

| Operação | `native-store` | zustand no Node |
| --- | ---: | ---: |
| `setState({ n })`, sem inscritos | 124 ns | 118 ns |
| `setState((s) => ({ n }))`, sem inscritos | 150 ns | 117 ns |
| `setState(estado inteiro, true)`, sem inscritos | 56 ns | 29 ns |
| `setState({ n })` com 1000 inscritos que leem um campo | 23 µs | 11 µs |
| `setState({ n })` com 1000 seletores que não mudam | 46 µs | 23 µs |
| `setState` que devolve o mesmo estado (ninguém é avisado) | 44 ns | 7 ns |
| inscrever e cancelar, com 1000 inscritos | 348 ns | 69 ns |
| `shallow` de um objeto de 4 campos | 0,50 µs | 0,78 µs |
| `shallow` de uma lista de 100 | 0,60 µs | 15 µs |
| memória depois de 300 mil `setState` com 1000 inscritos | 23 MB | 98 MB |

O `setState` não acumula: a memória é a mesma depois de 1 e de 20 milhões.

Medido em 29/12/2026, com o Mac livre. O binário cresce em páginas de 16 KB: a diferença entre as duas primeiras linhas é uma página.
