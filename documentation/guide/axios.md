# axios

`native-axios` é a API do axios 1 escrita em TypeScript sobre o `fetch` do ts-native. Um app que já usa axios troca o pacote e muda pouca coisa.

## Pôr no app

No `package.json` do app, com o nome de sempre, para nenhum `import` mudar (o pacote ainda não está no npm; até lá, só dentro deste repositório, como `native-axios`):

```json
{ "dependencies": { "axios": "npm:@meedwire/native-axios@^0.0.4-beta" } }
```

```ts
import axios, { isAxiosError } from "axios";

interface User { id: number; name: string }

const api = axios.create({ baseURL: "https://api.exemplo.com", timeout: 10_000 });
api.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

try {
  const { data } = await api.get<User>("/me");   // data: User, conferido
} catch (error) {
  if (isAxiosError(error)) console.log(error.code, error.status, error.message);
}
```

Quem não importa o pacote não leva nada dele no binário.

## O corpo tem a forma do `T`

No axios, o `T` de `get<T>` é uma promessa que ninguém confere. Aqui o JSON é lido na forma do `T`:

| O que veio | `get<User>` dá |
| --- | --- |
| JSON com a forma de `User`; os campos que `User` não cita são ignorados e não ficam em `data` | `data: User` |
| JSON de outra forma, texto que não é JSON, corpo vazio | `AxiosError` com código `ERR_BAD_RESPONSE`; `error.cause` diz o que faltou e `error.response` tem a resposta |

- Sem `T`, `data` é `unknown` (na original, `any`), e ninguém confere nada.
- `get<string>` recebe um texto que não é JSON; `delete<void>` aceita corpo vazio.
- `responseType` `"arraybuffer"`, `"blob"`, `"text"`, `"formdata"` e `"stream"` já dizem o tipo de `data`, sem `T`.
- A conferência vem **depois** dos interceptadores e do `transformResponse`: eles veem `unknown` e podem trocar `response.data` (tirar um envelope, por exemplo).
- `isAxiosError<Problem>(error)` também confere o corpo do erro: é `false` se ele não tem a forma de `Problem`. Sem `T`, só pergunta se é um erro do axios.
- Uma função sua que embrulha o axios e é genérica repassa o leitor do `T` de quem a chama. Quem a chama não escreve nada a mais; o compilador preenche:

```ts
import type { JsonReader } from "native:json";

async function load<T>(path: string, read?: JsonReader<T>): Promise<T> {
  return (await api.get(path, {}, read)).data;
}
const user = await load<User>("/me");
```

## Quanto custa

Medido num Mac arm64, em `-O2`, em 2026-12-29. O que falta melhorar e como repetir: `benchmarks/native-axios/ACHADOS.md`. As instruções são do processo inteiro e não dependem de quanto a máquina está ocupada; aqui, 9 mil delas são perto de 1 µs.

| | `fetch` e `JSON.parse<T>` | axios |
| --- | --- | --- |
| Binário de um programa que faz um pedido e lê o JSON | 0,88 MB | 1,71 MB |
| Instruções da biblioteca por `get`, sem a rede | 10 mil | 29 mil |
| Instruções por `get`, contra um servidor na mesma máquina | 2,08 milhões | 2,11 milhões |
| Tempo por `get`, contra um servidor na mesma máquina | 509 a 525 µs | 520 a 533 µs |
| Memória no começo e no fim de 10 mil pedidos seguidos | 34,5 e 34,6 MB | 34,6 e 34,7 MB |

- **Interceptador de pedido:** 8 mil instruções no primeiro, 2,5 mil em cada um dos outros.
- **Interceptador de resposta:** 42 mil instruções (uns 5 µs) no primeiro, com a resposta pequena da medida, e 2,2 mil em cada um dos outros. O primeiro pode mudar `data`, então o JSON é lido sem
  tipo para ele, volta a texto e é conferido contra o `T`; o custo cresce com o tamanho da resposta. Sem interceptador de resposta, o JSON é lido uma vez só, direto no `T`.
- **Binário:** do 0,83 MB a mais, parte são peças da plataforma que o axios usa e um `fetch` simples não (cancelamento, cookies, formulários, corpos em pedaços), e um app que já as usa não as paga
  de novo. O resto é a biblioteca.

## O que é igual

Conferido com o mesmo programa rodando a original (1.20.0, adaptador `fetch`, no Node) e a nossa, compilada: `fixtures/checks/npm/axios.ts`.

| Parte | O quê |
| --- | --- |
| Chamar | `axios(config)`, `axios(url, config)`, `request`, `get`, `delete`, `head`, `options`, `post`, `put`, `patch`, `query`, `postForm`, `putForm`, `patchForm`, `create`, `getUri`, `all` |
| Config | `url`, `method`, `baseURL`, `allowAbsoluteUrls`, `params`, `paramsSerializer`, `headers`, `data`, `auth`, `timeout`, `timeoutErrorMessage`, `signal`, `responseType`, `validateStatus`, `transformRequest`, `transformResponse`, `formSerializer`, `onDownloadProgress`, `withCredentials`, `maxRedirects: 0`, `adapter` (função) |
| Padrões | `defaults`, com cabeçalhos por método e `common`; a precedência é pacote, instância, pedido |
| Interceptadores | `use`, `eject`, `clear`, `runWhen`, `synchronous`; pedido do último para o primeiro, resposta na ordem |
| Corpo | objeto e lista viram JSON; `URLSearchParams`, `FormData`, `Blob`, `ArrayBuffer` e bytes vão como são; objeto vira formulário se o `Content-Type` pede |
| Erros | `AxiosError`, `CanceledError`, `isAxiosError`, `isCancel`, e os códigos `ETIMEDOUT`, `ERR_NETWORK`, `ERR_CANCELED`, `ERR_BAD_REQUEST`, `ERR_BAD_RESPONSE`, `ERR_INVALID_URL` |
| Soltos | `AxiosError`, `CanceledError`, `AxiosHeaders`, `HttpStatusCode`, `mergeConfig`, `toFormData` |

## O que é diferente

| Assunto | Na original | Aqui |
| --- | --- | --- |
| `data` | é o `T` que se disser | é conferido (acima) |
| `error` num interceptador | `any` | `unknown`: comece por `isAxiosError(error)` |
| Interceptador de resposta | pode devolver qualquer coisa (`(r) => r.data`) | devolve a resposta; quem quer só o corpo usa uma função própria |
| Cabeçalho por nome | `headers["X-Outro"]` lê qualquer um | os comuns por propriedade (`Authorization`, `Accept`, `Content-Type`...); os outros por `headers.get("X-Outro")` e `headers.set(...)` |
| Quebra de linha num cabeçalho | é retirada | é erro (`ERR_BAD_OPTION_VALUE`), e nada é enviado |
| Pedaço de um buffer (`bytes.subarray(2, 4)`) | manda o buffer inteiro | manda só o pedaço |
| Cancelar com uma razão | `message` é a razão, em alguns casos | `message` é sempre `canceled`, e a razão está em `cause` |
| `error.toJSON()` | leva a config inteira, com cabeçalhos e corpo | só código, mensagem, status, método, endereço sem o que vem depois do `?`, `baseURL` e `timeout` |
| `error.request`, `response.request` | o pedido do Node ou o XHR | `{ method, url, responseURL }` |
| `FormData` com `Content-Type: application/json` | vira JSON, sem os arquivos | é erro (`ERR_NOT_SUPPORT`) |
| `ECONNABORTED` | o tempo esgotado, por padrão, no Node e no navegador | o tempo esgotado é sempre `ETIMEDOUT`; o nome existe |
| `axios.AxiosError`, `axios.AxiosHeaders`, `axios.HttpStatusCode`... | estão também no objeto padrão | só pelo nome: `import { AxiosError } from "axios"` (no objeto ficam `isAxiosError`, `isCancel`, `all`) |
| `data` num `get` ou `head` | o Node manda, o navegador descarta calado | é erro (`ERR_BAD_REQUEST`), e nada é enviado |
| Transformadores | recebem `this` | recebem a config como último parâmetro |

`Authorization`, `Proxy-Authorization` e `Cookie` não seguem um redirecionamento para outra origem. Nada do pacote escreve em log.

## O que fica de fora

Uma opção que não faria nada não existe aqui: escrevê-la é erro de compilação.

| Fora | No lugar |
| --- | --- |
| `CancelToken`, `cancelToken` (obsoleto na original) | `AbortController` e `signal` |
| `onUploadProgress`, `maxBodyLength`, `maxContentLength`, `maxRate` | nada: o corpo sai de uma vez pelo cliente do sistema |
| `maxRedirects` maior que 0, `beforeRedirect` | `maxRedirects: 0` e seguir o `location` |
| `xsrfCookieName`, `xsrfHeaderName`, `withXSRFToken` | não há página que outra origem possa imitar |
| `proxy`, `httpAgent`, `httpsAgent`, `socketPath`, `lookup`, `family`, `http2Options`, `decompress` | são do Node; o cliente do sistema usa o proxy do sistema e descomprime |
| `transitional`, `responseEncoding`, `parseReviver`, `fetchOptions`, `insecureHTTPParser` | `transformResponse` para ler de outro jeito |
| `adapter: "xhr"`, `"http"`, `"fetch"` e `env` | `adapter` recebe uma função, para testes |
| `spread`, `formToJSON`, `getAdapter`, `VERSION`, a classe `Axios` | `const [a, b] = await Promise.all(...)`; `axios.create` |
| Os genéricos `R` e `D` de `get<T, R, D>` | `T` basta |

Dependência que importa o axios em JavaScript continua sem entrar: o compilador só lê TypeScript ([como usar](using.md)).
