# Router public surface

File-based router V1 para apps ts-native-ui.

## Imports de aplicação

```ts
import { back, dismissAll, dismissTo, preload, push, replace, router, Stack, useParams, usePathname, useRouter } from "@meedwire/ts-native-ui";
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
- `dismissTo(pathname)` - volta até essa página se ela está atrás; se não está, fica no lugar da atual
- `dismissAll()` - volta à primeira página
- `router.navigate(pathname)` - o mesmo que `push`
- `preload(pathname)` - dica de aquecimento da rota; no Android V1 invalida o cache de navegação e força a geração antecipada possível dentro do perfil atual, sem promessa de busca de dados

## Layouts: `Stack`, `Stack.Screen` e `Stack.Protected`

```tsx
export default function Root() {
  return (
    <Stack screenOptions={{ headerShown: true }}>
      <Stack.Protected guard={signedIn.get()}>
        <Stack.Screen name="(app)" options={{ title: "Pedidos" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn.get()}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
```

- `<Stack />` e `<Slot />` sem filhos mostram a página do endereço. Com `{children}` (o que o layout recebe) o resultado é o mesmo.
- `name` é o arquivo ou a pasta da tela, a partir da pasta do layout, como no Expo Router: `index`, `orders/[id]`, `(app)`.
- Uma tela em `Stack.Protected` com `guard` falso está fechada: navegar até ela leva à primeira tela aberta do mesmo `Stack` (`index` antes das outras), e a página fechada
  não chega a rodar. Quando o `guard` fecha a tela atual acontece o mesmo, e as páginas fechadas saem do histórico. Tela que o `Stack` não lista está aberta.
- O `guard` vale do momento em que o layout roda. `signedIn.set(true)` seguido de `push("/orders")` no mesmo evento ainda encontra a tela fechada: mude o estado e deixe a guarda levar.
- `options`: `title` e `headerShown`. Sem `name`, dentro de uma página, `<Stack.Screen options={...} />` vale para ela enquanto está à mostra.
- Diferença do Expo: o cabeçalho só aparece com `headerShown: true`. As classes `ntui-stack-header`, `ntui-stack-back` e `ntui-stack-title` servem para o CSS do app.

## Limitações V1

- Parâmetros dinâmicos limitados ao match file-based atual
- `Stack.Screen` só tem `title` e `headerShown`: sem `presentation` (modal), animação de troca nem botões no cabeçalho
- `href` é texto: um endereço que não existe não é recusado pelo compilador
- `Link` cobre navegação interna renderizando um nó clicável compatível com o renderer nativo; links externos continuam sem fallback nativo nesta fase
- Sem middleware, deep links, tab bars, cache/SSR, prefetch de dados ou animações
