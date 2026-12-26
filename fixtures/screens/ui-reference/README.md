# ui-reference

App pequeno e exigente, escrito como um dev web escreveria (HTML/CSS normais, sem contornar limitação do motor), feito para
**provar que um app de verdade fica bom**: navegar entre telas, digitar, lista longa, modal, texto, layout responsivo, tema, efeitos.
Os exemplos antigos são vitrines estáticas; os bugs sérios recentes vieram de USO.

| Tela (rota) | O que exercita |
| --- | --- |
| `/` formulário | `input` com digitação, validação (erro aparece/some), checkbox, radio, botão "off" -> ativo, envio que troca de tela (`/form/ok`) |
| `/lista` (300) e `/lista-100` | lista longa gerada, rolagem, avatar/título/subtítulo/selo, toque abre o detalhe, voltar preserva a rolagem |
| `/lista-alturas` | 96 chamados de manutenção com descrição e equipe opcionais. Role até o meio e volte para conferir as alturas e o alinhamento |
| `/lista-grupos` | 12 blocos com oito chamados cada. Confira o cabeçalho e a primeira linha de cada bloco nas duas orientações |
| `/lista-expandir` | Toque em um chamado para abrir a vistoria. Toque em outro para trocar a seleção e novamente para recolher |
| `/rich` e `/rich-1000` Projetos | Alterne entre 100 e 1000 cartões com iniciais, status e progresso, FlatList com seleção da linha e rolagem |
| `/modal` | abas que trocam conteúdo; diálogo com fundo escurecido; fecha por botão e por toque fora |
| `/texto` | `h1`-`h3`, parágrafo com `strong`/`em`/`span` no meio da linha, reticências, `text-align` |
| `/layout` | `flex-wrap`, `min/max-width`, `grid`, `@media` em 360x640, 768x1024 e 1280x800 |
| `/tema`, `/estatica` | tema claro/escuro por classe na raiz, contador com signal; tela 100% estática |
| `/efeitos` | gradiente, sombra, borda arredondada com recorte, `opacity`, `transform`, `z-index` |

Arquivos: `ui.tsx` (App + rota), uma tela por arquivo `*-screen.tsx`, `app.css`, `screens.json` (telas e passos).

Em **Lista** ou **Lista 100**, abra **Mais listas**. As três abas usam os mesmos 96 chamados e chaves estáveis. Cada uma tem um identificador de rolagem próprio. A estimativa de altura serve ao FlatList durante a montagem. O conteúdo determina a altura final.

## Como abrir

```bash
bun run scripts/run-example.ts --example=ui-reference --platform=android   # ou macos, windows
```

## Como é testado (sem janela)

```bash
bun run test:ui-chrome ui-reference            # todas as telas; ui-reference/<tela> roda uma
bun run check:ui                               # gate do marco
```

`screens.json` diz o que fazer em cada tela (`tap`, `type`, `scroll`...) e o que a pessoa precisa ver (`see`, `no`). O mesmo TSX e o mesmo CSS rodam
no motor e no Chrome, e as caixas e o texto dos dois são comparados. Diferença conhecida fica em `scripts/ui-chrome.known.json`, com o motivo. Não ajuste
o app para passar: ajuste o motor. O formato está em `documentation/reference/SCENE_TEST_API.md`.
