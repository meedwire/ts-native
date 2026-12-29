# Bibliotecas dos apps React: decisões

Como um app React ou React Native que já existe usa `react`, `axios`, `zustand` e `@tanstack/react-query` compilado pelo ts-native, mudando o mínimo de código.

- **Objetivo:** os hooks do React com a ordem de execução do React, provada contra o React de verdade, sem trocar os imports do app.
- **Não-objetivo:** classes, Suspense, `use`, Server Components, recursos concorrentes, `ref` em elemento; copiar o código das originais.
- **Arquivos:** `packages/ts-native-ui-react`, o ponto de extensão em `ts-native-ui` e em `ts-native-ui-engine/src/box-tree`, fixtures, exemplo e documentação.
- **Validação:** cenas `react_hooks` no Bun e compiladas, testes do motor, `test:ui`, `test:ui-native`, `check:ai`, tamanho e memória medidos.

`axios`, `zustand` e `query` têm pacotes próprios, sem UI, e só a ligação com componentes depende deste.
O do `zustand` é `native-store`, e a ligação é `ts-native-ui-store` ([guia](../guide/state.md)).

## 1. Onde o estado de um componente mora

No `ts-native-ui` o corpo do componente roda de novo quando muda um sinal que ele leu, e nada ficava guardado por componente. Faltava um ponto de
extensão, que é genérico: o motor não conhece React.

- `OwnerScope.state` guarda um valor qualquer com o componente que está na tela (`ComponentState`).
- `box-tree/instances.ts` tem uma `Tree` e um `Composer` derivados, que dizem **qual componente continua** quando quem está em volta é escrito de novo.
  Só `ts-native-ui-react` importa esse arquivo, então ele não entra no app que não usa React.
- Um hook é um objeto numa lista do componente, na ordem das chamadas. Ordem, tipo ou quantidade diferente lança erro com o nome do hook.

Um componente continua quando é a mesma função, no mesmo lugar e com a mesma `key`. O lugar conta como no React: a posição entre os irmãos (o que
não aparece também conta), a `key` no lugar da posição, e listas e fragmentos dentro de outros como um nível a mais.

## 2. Quando cada coisa roda

| Momento | O que roda |
| --- | --- |
| Início do quadro | `useEffect` do quadro anterior: primeiro todas as limpezas, depois os efeitos, os de dentro antes |
| Atualização | O corpo dos componentes que mudaram, uma vez, com todos os `setState` juntos |
| Depois do layout, antes de desenhar | `useLayoutEffect`; o que ele muda sai no mesmo quadro |

Sem mudança não há trabalho: a página só pede mais um quadro enquanto há efeito esperando.

## 3. Import sem reescrever o app

O app troca a dependência, não o código:

```json
{ "dependencies": { "react": "npm:@meedwire/ts-native-ui-react" } }
```

Dentro do repositório é `"react": "workspace:ts-native-ui-react@*"`. Com `jsxImportSource: "react"` no `tsconfig.json`, `import { useState } from "react"`,
`import React from "react"` e `React.FC` compilam. O compilador não sabe o nome de nenhuma biblioteca. Faltava nele só `export default` de um
`import * as` (KNOWN_ISSUES §595).

Uma biblioteca que usa os hooks (`ts-native-ui-store`, `ts-native-ui-query`) também os pede por `react`, com o mesmo apelido no `package.json`. Por outro nome a instalação traria
uma segunda cópia, e duas versões diferentes teriam cada uma os seus hooks. `check:install` recusa isso.

## 4. Diferenças assumidas

| O que | No React | Aqui | Por quê |
| --- | --- | --- | --- |
| Filho com hook que recebe as mesmas props | Roda de novo, sem `memo` | Não roda | É a regra do motor; é como se tudo tivesse `memo` |
| `useEffect` | Logo depois da tela | No começo do quadro seguinte | Não há quem avise antes |
| Mudar o tamanho da janela | Não roda nada | Roda os corpos; o estado continua | O motor refaz a página |
| Linha de lista que sai da janela | `FlatList` também desmonta | Perde o estado | Só existe o que aparece |
| Mudar um contexto em volta de outro | Roda quem lê o de dentro também | Só quem lê o que mudou | O leitor escuta o seu provedor |
| Voltar ao valor de antes | Às vezes roda o corpo à toa | Não roda | O valor é comparado antes de escrever a tela |
| `<Contexto value>` | React 19 aceita | Use `<Contexto.Provider value>` | Contexto é um objeto, não um componente |

A prova é um roteiro só (`fixtures/checks/ts-native-ui/react_hooks/order.tsx`): o React 19.3 com `react-dom` e o nosso, no Bun e compilado, imprimem as mesmas
47 linhas. `REACT=<node_modules> bun run test ts-native-ui-react` roda o original de novo.

## 5. Quanto custa

A tabela contra `signal` e contra o React original está em `documentation/guide/react.md`; `benchmarks/ui-hooks` refaz as medidas. Cada peça, compilada em `-O2`:

| Peça | Medido | O que pesa |
| --- | ---: | --- |
| `setState` numa de 1.000 linhas | 8 µs (12 a 20 com a máquina ocupada) | rodar o corpo e trocar a linha, sem os irmãos (KNOWN_ISSUES §599); mais 1 µs para desenhar |
| Quadro sem mudança | 0,07 µs | nada roda |
| `useRef` sem mudança | 25 ns | |
| `useMemo` sem mudança | 45 ns, e 50 do componente | a lista de dependências, que o componente cria antes de chamar |
| `useCallback` sem mudança | 22 ns, e 130 do componente | a lista e a função, idem |
| Memória de um componente | 1.515 bytes com `signal`, 2.160 com `useState`, 3.230 com cinco hooks | ver abaixo |
| Página que fecha | não deixa nada | 24 páginas de 5.000 componentes, uma depois da outra |
| Binário | 214 KB | ver abaixo |

**Hooks.** A chamada inteira de `useMemo` leva uns 95 ns e a de `useCallback` uns 150. O hook é a parte menor: o resto é criar a lista e a função a cada execução, que é da API do React.

**Memória.** Cada objeto tem 88 bytes de cabeçalho antes do primeiro campo. Dono, instância, estado e função somam 352 bytes vazios: por isso 645 a mais que o mesmo com `signal`.

**Binário.** Dos 214 KB, 65 são a `Tree` e o `Composer` que sabem qual componente continua (`box-tree/instances.ts`), 41 a abertura do programa, que cria um objeto por método de
classe, 27 dados, e o resto os hooks e o que eles usam.

**Quem não importa `react`** não tem nenhum símbolo de `ts-native-ui-react` nem de `box-tree/instances.ts`. Contra o commit de onde esta frente partiu, o app de UI do orçamento
(`check:budget --ui`) tem 15,9 KB e 2,9% de instruções a menos. O motor ganhou uns 14 KB com os pontos em que aceita uma `Tree` derivada, e perdeu mais que isso no §602.

## 6. O que os apps usam e estas bibliotecas não cobrem

O app de referência importa `@tanstack/react-db` em 62 arquivos. Ele não faz parte de nenhuma das quatro bibliotecas e precisa de uma decisão à parte.
