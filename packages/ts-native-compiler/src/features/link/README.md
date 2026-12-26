# `native:link`

Requisito de linker declarado no próprio `.ts`, ao lado do código que o cria.

```ts
import { framework, library, linkFlag } from "native:link";

framework("Security");        // -framework Security   (alvos Apple)
library("objc");              // -lobjc
linkFlag("-Wl,-init,_main");  // repassado literalmente
```

## Por que existe

Sem isto, um módulo que precisa de `-framework Security` tem que passar
`--no-link` e refazer à mão a invocação do clang que o CLI **já sabe montar**
(`cli.ts`, incluindo o prefixo `xcrun --sdk … clang -target …` para iOS), só
para acrescentar um argumento. O requisito acaba morando num arquivo de build —
na prática, copiado de outro projeto — longe do código que o criou. Foi o que
aconteceu no primeiro módulo de fora: o script de build dele saía do caminho do
compilador por causa de quatro flags.

## Seleção por plataforma sai de graça

A API **não** tem condicional de plataforma, e não precisa: a resolução por
sufixo (`pipeline/compiler-options.ts`) já escolhe o arquivo por alvo. Um
`vault.macos.ts` só é compilado em `--platform=darwin`, então o que ele declara
já é específico daquele alvo.

```
vault/
├── vault.ts            fallback: falha alto
├── vault.macos.ts      framework("Security")
├── vault.ios.ts        framework("Security")
└── vault.windows.ts    library("advapi32"); library("ole32")
```

## Contrato

- **Sem runtime.** A chamada não gera código: `transformStatements` a remove do
  programa. Declarar dentro de uma função é permitido (o requisito é do
  artefato, não do fluxo), mas o idiomático é no topo do arquivo.
- **Argumento tem que ser string literal** — o requisito é resolvido em tempo de
  compilação, porque sai no resultado da compilação.
- **Ordem canônica de emissão:** frameworks, depois bibliotecas, depois flags
  cruas. Duplicatas são descartadas preservando a primeira ocorrência.
- O resultado aparece em `CompileToAssemblyResult.linkRequirements`, achatado em
  argumentos de linker.

## Quem consome

`cli.ts` concatena em `clangArgs` quando ele mesmo linka (macOS, iOS, Linux).

**Android é a exceção que importa:** lá quem linka o `.s` é o `CMakeLists.txt`
do app, não o CLI. Para aquele alvo o requisito precisa sair em forma legível
por CMake — ainda não implementado; hoje o Android continua declarando suas
bibliotecas em `find_library`/`target_link_libraries`.
