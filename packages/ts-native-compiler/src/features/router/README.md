# Router public surface

File-based router V1 para apps ts-native-ui.

## Imports de aplicação

```ts
import { back, preload, push, replace, useParams, usePathname, useRouter } from "@meedwire/ts-native-ui";
```

`native:router` permanece como identificador interno da feature do compilador e pode aparecer em diagnósticos. Código de aplicação deve importar APIs de navegação por `ts-native-ui`.

## Descoberta de rotas

Quem monta o app (`ts-native-ui-app`) escaneia `app/` por arquivos `.ts`/`.tsx`, e recusa uma estrutura errada (sem `app/index.tsx`, dois arquivos com o mesmo
endereço). Num programa que não é da UI, uma pasta `app/` ou `routes/` é uma pasta como outra:

- `app/index.tsx` - rota raiz `/`
- `app/_layout.tsx` - layout (não gera rota)
- `app/about.tsx` - rota estática `/about`
- `app/notes/[id].tsx` - rota dinâmica `/notes/[id]`
- `app/(grupo)/login.tsx` - grupo sem participar do caminho -> `/login`

## Runtime

Stack in-memory com:

- `useRouter()` - estado + métodos de navegação
- `usePathname()` - pathname atual
- `useParams()` - parâmetros do match file-based atual
- `push(pathname)` - navegar para pathname
- `replace(pathname)` - substituir pathname atual
- `back()` - voltar na stack
- `preload(pathname)` - dica de aquecimento da rota; no Android V1 invalida o cache de navegação e força a geração antecipada possível dentro do perfil atual, sem promessa de busca de dados

## Limitações V1

- Parâmetros dinâmicos limitados ao match file-based atual
- Layouts `_layout.tsx` são aplicados na cadeia da rota descoberta, mas ainda sem opções de `Stack.Screen`
- `Link` cobre navegação interna renderizando um nó clicável compatível com o renderer nativo; links externos continuam sem fallback nativo nesta fase
- Sem middleware, deep links, tab bars, cache/SSR, prefetch de dados ou animações
