# native-query

O cache de dados de servidor do `@tanstack/query-core` 5, escrito de novo em TypeScript para o ts-native: a mesma API e o mesmo comportamento, sem janela e sem rede.
O guia, com o que é igual, o que difere e o que ficou fora: [`documentation/guide/query.md`](../../documentation/guide/query.md).

```ts
import { console } from "native:console";
import { QueryClient, queryOptions, QueryObserver } from "@meedwire/native-query";

const client = new QueryClient();
const orders = (store: number) => queryOptions({ queryKey: ["orders", store], queryFn: () => readOrders(store), staleTime: 30_000 });

const stop = new QueryObserver(client, orders(1)).subscribe((result) => {
  if (result.isSuccess) console.log(result.data.length);
});
client.setQueryData(orders(1).queryKey, (old) => old?.filter((order) => order.open));
```

## Como se prova que é igual

`fixtures/checks/npm/native-query.ts` é um roteiro de 24 cenas com relógio controlado. O que ele espera foi impresso pela original:

```bash
QUERY_CORE=<pasta do @tanstack/query-core 5.103.1> node --experimental-transform-types --no-warnings --import ./benchmarks/native-query/original.mjs fixtures/checks/npm/native-query.ts
```

`original.mjs` só troca o nome `native-query` pelo pacote do npm. Custo e tamanho: `benchmarks/native-query`.

## Os arquivos

| Arquivo | O que guarda |
| --- | --- |
| `key.ts` | o texto de uma `queryKey`, o começo de uma chave, e o tipo que ela leva |
| `share.ts` | o compartilhamento do que não mudou |
| `query.ts`, `query-cache.ts` | uma consulta e todas elas; `trustedQuery` é o único lugar em que o tipo é palavra de quem escreveu (`KNOWN_ISSUES.md` §620) |
| `observer.ts`, `infinite.ts`, `queries-observer.ts`, `result.ts` | quem olha, e o que vê |
| `mutation.ts`, `mutation-cache.ts`, `mutation-observer.ts` | as mutações |
| `retryer.ts`, `removable.ts`, `timers.ts`, `notify.ts`, `environment.ts` | repetir, limpar, o relógio, os avisos juntos, e foco e rede |
| `config.ts`, `options.ts`, `types.ts`, `filters.ts`, `client.ts` | as opções, os filtros e o cliente |
