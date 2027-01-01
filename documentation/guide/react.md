# Trazer um app React ou React Native

O código dos componentes continua como está: `useState`, `useEffect`, `memo` e os imports de `react` e `react-native`. O que muda é a dependência.
Um app inteiro escrito assim está em [`examples/react`](../../examples/react/ui.tsx).

## Começar

`package.json`: o nome que o app importa aponta para o pacote.

```json
{
  "dependencies": {
    "react": "npm:@meedwire/ts-native-ui-react",
    "react-native": "npm:@meedwire/ts-native-ui-react-native"
  }
}
```

`tsconfig.json`: o JSX vem de `react`.

```json
{ "extends": "@meedwire/ts-native-ui/app.tsconfig.json", "compilerOptions": { "jsxImportSource": "react" } }
```

O arquivo principal exporta o componente por padrão (`export default function App()`): não há `createRoot` nem `AppRegistry`. Com `react-native`, importe também o
`ts-native-ui-react-native/style.css`, uma vez.

## O que funciona

| | |
| --- | --- |
| Estado | `useState`, `useReducer`, `useRef`, `useId` |
| Efeitos | `useEffect`, `useLayoutEffect` |
| Contas guardadas | `useMemo`, `useCallback`, `memo` |
| Contexto | `createContext`, `Provider`, `Consumer`, `useContext` |
| Loja de fora | `useSyncExternalStore` |
| Elementos | `Fragment`, `createElement`, `isValidElement`, `createRef`, `key` |
| Erro | `ErrorBoundary`, com as props de `react-error-boundary` |
| Tipos | `ReactNode`, `ReactElement`, `FC`, `ComponentType`, `ComponentProps`, `PropsWithChildren`, `Dispatch`, `SetStateAction`, `Reducer`, `RefObject`, `Context`, `Key` |
| JSX | `{...props}` no componente e no elemento |
| Modal | `Modal` do React Native: `visible`, `transparent`, `animationType`, `onRequestClose`, `onShow`, `onDismiss` |
| Estilo | `StyleSheet.create`, `flatten`, `compose`, `absoluteFill`, `hairlineWidth` e `style` em lista, com `cond && styles.x` |

`import { useState } from "react"` e `import React from "react"` dão no mesmo. Os tipos saem sozinhos, como no React.

A ordem é a do React: vários `setState` juntos dão uma atualização, o valor igual não roda nada, as limpezas vêm antes dos efeitos, os de dentro antes dos de
fora, e `useLayoutEffect` termina antes de a tela aparecer. Um mesmo roteiro roda no React 19.3 e aqui e imprime as mesmas linhas
(`packages/ts-native-ui-react/src/original.test.ts`). Chamar um hook dentro de um `if` lança um erro com o nome dele.

## O que é diferente

| O que | No React | Aqui |
| --- | --- | --- |
| Filho que recebe as mesmas props | roda de novo, sem `memo` | não roda: é como se tudo tivesse `memo` |
| Mudar um contexto em volta de outro | roda quem lê o de dentro também | roda só quem lê o que mudou |
| Voltar ao valor que estava, depois de mudar | às vezes roda o corpo uma vez à toa | não roda |
| `useEffect` | logo depois de a tela aparecer | no começo do quadro seguinte |
| Mudar o tamanho da janela | não roda nada | roda os corpos; o estado e os efeitos continuam |
| `<Tema value={…}>` | vale no React 19 | escreva `<Tema.Provider value={…}>` |
| `StrictMode` | roda tudo duas vezes no desenvolvimento | não existe; tire do código |
| Barreira de erro | uma classe | o componente `ErrorBoundary` |
| `onChange` de um `<input>` | a cada letra | ao sair do campo, como no HTML; a cada letra é `onInput`, ou `onChangeText` no `TextInput` |
| `event.target.value` | o campo na hora em que se lê | o texto do momento do evento, só para ler; para mudar o campo, mude o `value` dele |

## O que fica de fora

O compilador recusa o import, com o nome do que falta; nada é aceito para depois não fazer nada.

| Fora | No lugar |
| --- | --- |
| Classes (`Component`, `PureComponent`) | função com hooks; `ErrorBoundary` para erros |
| `ref` em elemento, `forwardRef`, `useImperativeHandle` | `id` no elemento; uma função nas props |
| `Suspense`, `lazy`, `use` | um estado de carregando; tudo já vem no binário |
| `startTransition`, `useTransition`, `useDeferredValue` | nada: a atualização é uma só |
| `useOptimistic`, `useActionState`, Server Components | `useState` com volta, como em `examples/react/data/use-tasks.ts` |
| `cloneElement`, `Children` | passar o dado e montar o elemento onde ele é usado |
| `useInsertionEffect`, `useDebugValue`, `Profiler` | nada |

## Quanto custa

A mesma página, com 1.000 componentes de cinco hooks (`benchmarks/ui-hooks`; macOS arm64, `-O2`, a melhor de sete rodadas com a máquina ocupada). O React é o 19 com `react-dom` no
Bun, em modo de produção, sobre um documento sem layout nem desenho; nas outras colunas o tempo vai até o quadro pronto.

| | Hooks do React | `signal` lido no corpo | `signal` lido no JSX | React original |
| --- | ---: | ---: | ---: | ---: |
| Montar um componente | 11 µs | 5 µs | 7 µs | 42 µs |
| Mudar um | 19 µs | 13 µs | 8 µs | 132 µs |
| Mudar os 1.000, cada um | 13 µs | 8 µs | 3 µs | 2,4 µs |
| Memória máxima do programa | 20,1 MB | 19,1 MB | 22,5 MB | 105 MB |
| Binário | 9,18 MB | 8,97 MB | 8,97 MB | – |

Mudar tudo de uma vez é o caso em que o original ganha: ele não arruma nem desenha a página nessa conta. Trazer o React soma uns 0,21 MB ao binário. Onde muita coisa muda a cada
quadro, um `signal` lido no JSX muda só o texto, sem rodar o componente. Os dois convivem no mesmo app.
