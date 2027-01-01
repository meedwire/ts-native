# Rotas

As páginas de um app são os arquivos de `app/`, com a organização e os nomes do Expo Router. Tudo vem de `ts-native-ui`:

```tsx
import { Link, Stack, router, useParams } from "@meedwire/ts-native-ui";
```

O projeto do `init` nasce com uma tela só, no `ui.tsx`. Para ter páginas, tire dele o componente e deixe o CSS:

```ts
// ui.tsx
import "./app.css";
```

e crie `app/index.tsx`. Enquanto o `ui.tsx` exportar um componente, ele é o app inteiro, e `app/` não entra.

## Os arquivos

| Arquivo | Endereço |
| --- | --- |
| `app/index.tsx` | `/`; obrigatório |
| `app/about.tsx` | `/about` |
| `app/orders/index.tsx` | `/orders` |
| `app/orders/[id].tsx` | `/orders/7`, com `useParams().id` igual a `"7"` |
| `app/orders/[id]/edit.tsx` | `/orders/7/edit` |
| `app/(app)/menu.tsx` | `/menu`: a pasta entre parênteses agrupa telas e não entra no endereço |
| `app/_layout.tsx` | nenhum: é o que fica em volta das páginas daquela pasta |
| `app/_not-found.tsx` | nenhum: aparece quando o endereço não é de página alguma |

- Cada página, e cada layout, é o `export default` do arquivo. Todo `.ts` ou `.tsx` dentro de `app/` é uma página, menos o que começa com `_`: os componentes ficam fora da pasta.
- Parte escrita vale mais que parte aberta, da esquerda para a direita: `/orders/new` abre `new.tsx`, e não `[id].tsx`.
- Dois arquivos com o mesmo endereço não compilam.
- Sem `_not-found.tsx`, um endereço que não existe mostra a primeira página, em geral a de `/`.
- `export const redirectTo = "/orders";` em `app/index.tsx` faz o app começar em outra página. O endereço vai escrito ali, sem parte aberta.
- A pasta também pode se chamar `routes/`. Se houver as duas, vale `routes/`.

## Ir de uma página a outra

| | |
| --- | --- |
| `push(endereço)`, `navigate(endereço)` | abre a página por cima. Ir para o endereço em que já está não faz nada |
| `replace(endereço)` | troca a página atual |
| `back()`, `canGoBack()` | volta; diz se há para onde |
| `dismissTo(endereço)` | volta até essa página se ela está atrás; se não está, fica no lugar da atual |
| `dismissAll()` | volta à primeira página e fecha os modais |
| `openPath(endereço, noLugar?)` | o mesmo que `push` (ou `replace`, com `true`), para um endereço que só se conhece com o app rodando |
| `preload(endereço)` | não faz nada: as páginas já estão no programa. Existe para quem vem do Expo |

Estão soltas, em `router` e no que `useRouter()` devolve, menos `navigate`, que só está nos dois últimos, e `openPath`, que só existe solta. Depois de um `await`, numa tela aberta em janela própria, use as de
`useRouter()`: elas ficam com a janela que as pediu.

Um endereço relativo parte da página à mostra, como na web: em `/orders/7`, `push("./8")` vai a `/orders/8`, `push("../menu")` a `/menu` e `push("?tab=notes")` fica na mesma página com outra consulta.

`<Link href="/orders/7">` faz o mesmo no toque; com `replace`, troca a página. Ele aceita `id`, `className`, `onPress` e `onClick`. **Um endereço de fora (`https:`, `mailto:`, `tel:`) não abre pelo `Link`:** só
os seus handlers rodam. Use `openLink`, de `native-app`.

O voltar do Android fecha o modal de cima ou volta uma página, e na primeira deixa o app. No computador, Esc fecha o modal. No iOS não há o gesto de arrastar da borda.

## Ler o endereço

| | |
| --- | --- |
| `useParams()`, `useLocalSearchParams()` | as partes abertas e a consulta, pelo nome, já decodificadas; com o mesmo nome nos dois, vale a parte aberta |
| `usePathname()` | o endereço, sem a consulta |
| `useSegments()` | as partes dele: `["orders", "7"]` |
| `useRouter()` | tudo isso (`pathname`, `params`, `segments`, `stack`) e os métodos de navegar |
| `getRouterState()` | o mesmo, sem os métodos, com `canGoBack` já respondido |

Todo parâmetro é `string | undefined`: o endereço pode vir de fora.

```tsx
import { useParams, type UINode } from "@meedwire/ts-native-ui";

export default function Order(): UINode {
  const { id = "", tab = "items" } = useParams();
  return <h1>Pedido {id}, {tab}</h1>;
}
```

## Layouts: `Slot` e `Stack`

Um `_layout.tsx` fica em volta das páginas da pasta dele e das pastas de dentro. Enquanto se anda entre elas, ele continua o mesmo, com o estado que tem. `<Slot />`, ou o `{children}` que o layout
recebe, é o lugar da página.

`<Stack>` é um `Slot` que sabe das telas: dá cabeçalho, guarda, modal, janela e animação.

```tsx
import { Stack, signal, type UINode } from "@meedwire/ts-native-ui";

export const signedIn = signal(false);

export default function Root(): UINode {
  return (
    <Stack screenOptions={{ headerShown: true, animation: "slide_from_right" }}>
      <Stack.Protected guard={signedIn.get()}>
        <Stack.Screen name="index" options={{ title: "Início" }} />
        <Stack.Screen name="orders/[id]" options={{ title: "Pedido" }} />
        <Stack.Screen name="filters" options={{ title: "Filtros", presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn.get()}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
```

`name` é o arquivo ou a pasta da tela, a partir da pasta do layout: `index`, `orders/[id]`, `(app)`. Se a pasta tem o seu `_layout.tsx`, o nome é o da pasta.

`screenOptions` vale para todas as telas, e `options` para uma:

| Opção | O que faz |
| --- | --- |
| `title` | o texto do cabeçalho, e o título da janela com `presentation: "window"`; sem ele, o nome da tela |
| `headerShown` | mostra o cabeçalho. **Diferente do Expo, o da `Stack` só aparece com `true`** |
| `headerLeft`, `headerRight` | funções que devolvem o que vai no lugar do voltar e na outra ponta; recebem `{ canGoBack }` |
| `presentation` | `"card"` (a página comum), `"modal"`, `"transparentModal"` (a página de trás continua à vista) ou `"window"` |
| `animation` | `"slide_from_right"`, `"slide_from_left"`, `"slide_from_bottom"`, `"fade"`, `"default"` ou `"none"`. Sem ela, a página troca sem movimento e o modal sobe de baixo |
| `contentStyle` | o estilo do que fica abaixo do cabeçalho, numa `Stack` com `animation` |
| `width`, `height` | a medida da janela, com `presentation: "window"` |

Dentro de uma página, `<Stack.Screen options={{ title: "Pedido 7" }} />`, sem `name`, vale para ela enquanto está à mostra. Ali só contam `title`, `headerShown`, `headerLeft` e `headerRight`.

**Escreva `presentation` e `animation` com o valor à vista** (`presentation: "modal"`), e não vindo de uma variável de outro lugar: é pelo texto do app que o compilador sabe se põe o modal, a janela e a animação no binário.

### Telas fechadas: `Stack.Protected`

- Uma tela com `guard` falso está fechada. Navegar até ela, também por um endereço de fora, leva à primeira tela aberta do mesmo `Stack` (`index` antes das outras), e a página fechada não chega a rodar.
- Quando a guarda fecha a tela atual, acontece o mesmo, e as fechadas saem do histórico.
- Mudar o estado e navegar no mesmo passo funciona: `signedIn.set(true); router.replace("/")` leva à página pedida.
- Uma tela que o `Stack` não lista está aberta.

### Modal e janela

- **Modal:** abre por cima da página, com histórico próprio. `back()` volta dentro dele e, na primeira tela, o fecha. `replace` para uma página comum fecha o modal e a abre.
- **Janela:** no macOS e no Windows, a tela abre noutra janela do sistema, também com histórico próprio, e um endereço que já tem janela a traz para a frente. No Android e no iOS abre como página.
- Para uma janela sem endereço, `openWindow((window) => <Tools />, { title, width, height, onClose })` devolve `{ isOpen, close(), focus() }`. No celular ela cobre a tela.

As janelas são do mesmo programa: um sinal que muda numa aparece em todas.

## Abas: `Tabs`

```tsx
import { Tabs, type UINode } from "@meedwire/ts-native-ui";

export default function Bar(): UINode {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: "#0a7" }} tabBarPosition="bottom" tabBarStyle={{ height: 56 }}>
      <Tabs.Screen name="index" options={{ title: "Início" }} />
      <Tabs.Screen name="orders" options={{ title: "Pedidos", tabBarBadge: 3, tabBarIcon: ({ color, size }) => <i style={{ color, fontSize: size }}>●</i> }} />
      <Tabs.Screen name="secret" options={{ href: null }} />
    </Tabs>
  );
}
```

- Cada aba fica como foi deixada, com a rolagem e as páginas que tinha. Tocar na aba à mostra volta à primeira página dela, e voltar passa pela primeira aba antes de sair.
- Uma aba só entra na tela na primeira vez que aparece, e a que não está à mostra não custa nada por quadro.
- Um arquivo que `Tabs` não lista também ganha aba. `href: null` a tira da barra, e a tela continua com endereço.
- `tabBarPosition`: `"bottom"`, `"top"`, `"left"` ou `"right"`.
- Além das opções da `Stack`: `tabBarIcon` (recebe `{ focused, color, size }`), `tabBarLabel`, `tabBarBadge`, `tabBarActiveTintColor`, `tabBarInactiveTintColor` e `href`.
- `Tabs.Protected` funciona como `Stack.Protected`.

## Gaveta: `Drawer`

`<Drawer>` tem a mesma forma, com a lista num lado da tela:

- `drawerType`: `"front"` (por cima, aberta pelo botão do cabeçalho) ou `"permanent"` (sempre ao lado da página). `drawerPosition`: `"left"` ou `"right"`. `drawerStyle` é o estilo da lista.
- O cabeçalho aparece por padrão. Com `headerShown: false`, abra a lista por `openDrawer()`, `closeDrawer()` e `toggleDrawer()`.
- Opções: `drawerIcon`, `drawerLabel`, `drawerActiveTintColor`, `drawerInactiveTintColor` e `href`. Há `Drawer.Screen` e `Drawer.Protected`.

## Endereços conferidos ao compilar

```bash
bunx ts-native types
```

Isto escreve `routes.d.ts` na raiz do projeto. Com ele, `push("/ordres")` é erro do compilador e do editor, e cada compilação o atualiza com as páginas de agora. Sem o arquivo, todo endereço é texto. Um endereço montado com o app
rodando vai por `openPath`.

## Endereços do sistema: `meuapp://`

Com `"scheme": "meuapp"` no `ts-native.json`, o sistema abre o app por `meuapp://orders/7`. Quem ouve é `native-app/links`, e levar à página é com o app, que decide o que aceita de fora:

```tsx
import { onLink } from "@meedwire/native-app/links";
import { openPath } from "@meedwire/ts-native-ui";

export function listen(): () => void {
  return onLink((address: string): void => openPath("/" + address.slice(address.indexOf("://") + 3)));
}
```

Chame `listen()` de um componente ou evento, não do topo de um módulo. O que cada sistema entrega, com o app aberto e fechado, está em [native-app](../../packages/native-app/README.md).

## Mudar a aparência

O CSS do app vem depois do nosso e vale mais. As classes: `ntui-stack-header`, `ntui-stack-back`, `ntui-stack-title`, `ntui-stack-right`, `ntui-stack-page`, `ntui-stack-modal`, `ntui-card`, `ntui-tab-bar`, `ntui-tab`, `ntui-tab-on`,
`ntui-tab-label`, `ntui-tab-badge`, `ntui-drawer-list`, `ntui-drawer-item`, `ntui-drawer-on`, `ntui-drawer-label` e `ntui-drawer-menu`.

Cada página que se move com `animation` tem fundo branco: mude-o em `.ntui-card`, senão uma página sem fundo fica branca num app escuro. Quem pede menos movimento ao sistema não vê as animações.

## O que não há

- Parte que pega o resto do endereço (`[...rest].tsx`): o arquivo é ignorado, sem aviso.
- Tipo dos parâmetros pela rota: `useParams()` diz só `string | undefined`.
- Busca de dados pela rota (`loader`), middleware, e o gesto de voltar do iOS.
- `Link` com `asChild`.
