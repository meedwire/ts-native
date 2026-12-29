# ts-native-ui-query

O que um app importa de `@tanstack/react-query` 5: os hooks, sobre `native-query` (o cache) e `ts-native-ui-react` (os componentes). O guia, com o que é igual, o que
difere e o que ficou fora: [`documentation/guide/query.md`](../../documentation/guide/query.md).

```json
{ "dependencies": { "@tanstack/react-query": "npm:@meedwire/ts-native-ui-query" } }
```

| Arquivo | O que guarda |
| --- | --- |
| `client.ts` | `QueryClientProvider`, `useQueryClient`, e o foco ligado a `isAppVisible()` |
| `queries.ts` | `useQuery`, `useInfiniteQuery`, `useQueries`, `useIsFetching` |
| `mutations.ts` | `useMutation`, `useIsMutating` |

## Como se prova que é igual

`fixtures/checks/ts-native-ui/query_hooks/order.tsx` conta quantas vezes cada componente roda e o que mostra. `original/printed.txt` é o que a original imprimiu com
`original/page.ts` (react-dom sobre jsdom); `src/original.test.ts` compara, e com a pasta da original roda ela de novo:

```bash
REACT=<node_modules com @tanstack/react-query, react, react-dom e jsdom> bun run test ts-native-ui-query
```
