# Dados do servidor: a API do TanStack Query

`native-query` é o `@tanstack/query-core` 5 escrito em TypeScript para o ts-native: guarda o que veio do servidor, junta pedidos iguais, repete, atualiza e limpa sozinho.
Serve em qualquer programa. `ts-native-ui-query` é o `@tanstack/react-query`: os hooks, e tudo do `native-query` com eles.

```ts
import { QueryClient, queryOptions } from "@meedwire/native-query";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
const user = (id: number) => queryOptions({ queryKey: ["user", id], queryFn: ({ signal }) => readUser(id, signal) });

const one = await client.fetchQuery(user(7));             // User, sem dizer o tipo
client.getQueryData(user(7).queryKey)?.name;              // string | undefined: a chave leva o tipo
client.setQueryData(user(7).queryKey, (old) => old && { ...old, name: "Ana" });
await client.invalidateQueries({ queryKey: ["user"] });
```

O pacote não sabe de janela nem de rede. Quem sabe avisa: `focusManager.setFocused(true)` e `onlineManager.setOnline(false)`.

## Num app que já usa `@tanstack/react-query`

O app troca a dependência, não o código. Precisa do `react` daqui também (`documentation/reference/REACT_LIBRARIES.md`):

```json
{
  "dependencies": {
    "react": "npm:@meedwire/ts-native-ui-react",
    "@tanstack/react-query": "npm:@meedwire/ts-native-ui-query"
  }
}
```

```tsx
import { keepPreviousData, QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const client = new QueryClient();
export function App() { return <QueryClientProvider client={client}><Orders store={1} /></QueryClientProvider>; }

function Orders({ store }: { store: number }) {
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery({ queryKey: ["orders", store], queryFn: () => readOrders(store), staleTime: 30_000, placeholderData: keepPreviousData });
  const close = useMutation({ mutationFn: closeOrder, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }) });
  if (isPending) return <p>…</p>;
  return <ul>{data?.map((order) => <li key={order.id} onClick={() => close.mutate(order.id)}>{order.client}</li>)}</ul>;
}
```

O componente só roda de novo quando muda algo que ele leu do resultado. O foco é a pessoa poder ver o app: escondido, coberto ou minimizado ele não pede nada, e ao voltar
pede o que ficou velho. A rede quem diz é o app, com `onlineManager.setOnline(...)`.

## Suportado, diferente, fora

**Suportado, igual à versão 5.103.1 do npm.** O mesmo roteiro, com relógio controlado, imprime as mesmas 824 linhas nas duas.
Os hooks têm o seu, sobre o React 19.3 e o react-dom: cada componente mostra as mesmas coisas na mesma ordem, e nunca roda mais vezes aqui.

| Assunto | O que há |
| --- | --- |
| `QueryClient` | `fetchQuery`, `prefetchQuery`, `ensureQueryData` (e as três infinitas), `getQueryData`, `setQueryData`, `getQueryState`, `getQueriesData`, `invalidateQueries`, `refetchQueries`, `cancelQueries`, `removeQueries`, `resetQueries`, `isFetching`, `isMutating`, `setDefaultOptions`, `setQueryDefaults`, `setMutationDefaults`, `resumePausedMutations`, `clear`, `mount`, `unmount` |
| Caches e observadores | `QueryCache`, `MutationCache`, `QueryObserver`, `InfiniteQueryObserver`, `QueriesObserver` (com `combine`), `MutationObserver` |
| Consultas | `staleTime` (número, função, `"static"`), `gcTime`, `enabled`, `skipToken`, `retry`, `retryDelay`, `retryOnMount`, `refetchInterval`, `refetchIntervalInBackground`, `refetchOnMount`, `refetchOnWindowFocus`, `refetchOnReconnect`, `networkMode`, `select`, `placeholderData`, `keepPreviousData`, `initialData`, `initialDataUpdatedAt`, `structuralSharing`, `notifyOnChangeProps`, `meta`, cancelamento por `signal` |
| Mutações | `mutate`, os quatro avisos na ordem oficial, contexto para desfazer, `scope`, `retry`, `networkMode`, `gcTime` |
| Filtros | começo de chave, `exact`, `type`, `stale`, `fetchStatus`, `predicate`; nas mutações, `status` |
| Hooks | `QueryClientProvider`, `useQueryClient`, `useQuery`, `useInfiniteQuery`, `useQueries` (com `combine`), `useMutation`, `useIsFetching`, `useIsMutating`; `queryOptions`, `infiniteQueryOptions`, `mutationOptions`; `subscribed`, `notifyOnChangeProps` |
| Pontos de extensão | `focusManager`, `onlineManager`, `notifyManager`, `timeoutManager` |

**Diferente, e por quê.** O detalhe está em `KNOWN_ISSUES.md` §620 e §621.

| Na original | Aqui | Motivo |
| --- | --- | --- |
| `getQueryData<User>(["user", 7])` | a chave de `queryOptions` já leva o tipo; com outra chave a resposta é `unknown` | o tipo escrito na leitura não é conferido por ninguém, e em código nativo um tipo errado encerra o programa |
| `setQueryData(["user", 7], valor)` | só com a chave de `queryOptions` | o mesmo |
| `const { data, ...rest } = useQuery(...)`, `{ ...result }` | recusado pelo compilador; leia `result.data` ou `const { data, isPending } = result` | `isPending`, `isStale` e os outros são calculados na leitura |
| `combine: contar`, com `contar(lista: { isSuccess: boolean }[])` | recusado; deixe o tipo ser inferido, use `QueryObserverResult` ou escreva `get isSuccess(): boolean` | o mesmo |
| `throw "texto"` numa busca | `error` é sempre um `Error`; o que não era vem em `error.cause` | `result.error.message` vale sempre |
| `useMutation<void, MeuErro, Dados>` | o tipo do erro é aceito no mesmo lugar e não conta: `error` é `Error` | nada garante o que uma busca lança; confira com `instanceof` |
| Consulta que termina com alguém olhando | não marca a hora da limpeza | um temporizador a menos |
| Mutação apagada por `clear()` | o temporizador dela sai junto | a original deixa um solto por até `gcTime` |
| `observerOptionsUpdated` | avisado a cada `setOptions` | a original compara as opções uma a uma |
| O React desenha duas vezes a mesma coisa, ou entre duas mudanças do mesmo instante | uma vez por quadro, com tudo o que mudou | é a regra do motor da UI |
| O temporizador da limpeza | não segura um programa que já acabou | um programa de terminal não espera cinco minutos |

**Fora.**

| O quê | No lugar |
| --- | --- |
| `setQueriesData` | `getQueriesData` e um `setQueryData` por chave conhecida |
| `queryFn` e `mutationFn` padrão para todas as chaves | uma função que faz as `queryOptions` |
| `client.query()`, `client.infiniteQuery()` | `fetchQuery` e o resultado |
| `persister`, `hydrate`, `dehydrate`, SSR | — |
| Suspense (`useSuspenseQuery` e os outros, `QueryErrorResetBoundary`), `throwOnError` do observador, `fetchOptimistic` | `isPending` e `isError` |
| `useMutationState`, `usePrefetchQuery`, `usePrefetchInfiniteQuery` | `useIsMutating`; `client.prefetchQuery` num `useEffect` |
| Devtools | `queryCache.subscribe(...)` conta tudo o que acontece |

## O que custa

| | |
| --- | --- |
| Ler do cache | 0,84 µs com objeto na chave; menos da metade das instruções quando a chave só tem textos e números |
| Uma consulta na tela | 6,8 KB, devolvidos depois do `gcTime` |
| Um componente com `useQuery` | 34 a 45 µs para abrir; com `useState`, 5 µs |
| Binário | 1,0 MB a mais num programa de terminal; nada em quem não importa |

Medidas, a original ao lado e o porquê: [`benchmarks/native-query`](../../benchmarks/native-query/README.md).

Não mude uma chave depois de usá-la: o cache guarda o que leu dela.
