# Padrões do repositório

`bun run check:structure` (parte do `check:ai`) cobra o que está aqui. Se uma regra não serve mais, muda-se a regra e o check no mesmo commit.

## Pastas

| Pasta | O que mora ali | O que não mora |
| --- | --- | --- |
| `packages/<nome>/` | um pacote instalável; a pasta tem o nome do pacote e o código fica em `src/` | código que só o repositório usa |
| `examples/<nome>/` | um app que ensina um recurso; no máximo 8, todos na tabela de `examples/README.md` | caso de teste, sonda, reprodução de defeito |
| `fixtures/checks/<assunto>/` | programa pequeno com saída conhecida, registrado em `feature-matrix.json` | programa que ninguém roda |
| `fixtures/screens/<nome>/` | tela que só existe para ser comparada ao Chrome (`screens.json`) e a régua de CSS | app para ler e copiar |
| `fixtures/labs/<assunto>/` | programa rodado à mão ou por um script próprio (aparelho, medição, arquitetura) | o que cabe na matriz |
| `fixtures/assets/`, `fixtures/helpers/` | fontes e dados que várias fixtures dividem | |
| `tests/` | o teste do compilador inteiro (`compiler.test.ts`) e os testes portados do Node (`node/`) | teste de um arquivo só |
| `benchmarks/<nome>/` | medição contra outro sistema, com o modo de repetir | número sem o programa que o mediu |
| `scripts/` | os comandos do `package.json` na raiz da pasta; o resto por assunto, e o que é de vários em `lib/` | código de que um pacote depende |
| `documentation/guide/` | para quem usa | detalhe interno |
| `documentation/reference/` | os contratos técnicos: um assunto, um arquivo | plano e diário |
| `documentation/governance/` | regras do repositório | |
| `documentation/history/` | registro do que foi feito, que não se atualiza | contrato em vigor |

Na raiz só ficam os arquivos que uma ferramenta procura ali, mais `cli.ts` e `feature-matrix.json`. Pasta nova na raiz é uma decisão: entra neste
quadro e em `scripts/check-structure.ts`. O que uma ferramenta gera (`out/`, `artifacts/`, `.cache/`) não entra no git.

## Só TypeScript

O que fala com o sistema é escrito em TypeScript (`apple:`, `android:`, `native:ffi`). Swift e Kotlin são uma opção de quem usa o framework, não o nosso caminho:
`check:structure` recusa um `.swift` ou `.kt` novo fora das fixtures que provam essa opção. Os que ainda existem estão em `OTHER_LANGUAGE_DEBT`, em
`scripts/check-structure.ts`, e a lista só diminui.

## Testes

Um teste se chama `<nome>.test.ts` e mora ao lado do que testa. Um arquivo fora destes lugares não tem quem o rode, e o check recusa.

| O que se testa | Onde | Quem roda |
| --- | --- | --- |
| uma função ou um arquivo | ao lado, em `packages/*/src/` ou `scripts/` | `bun run test [trecho do caminho]` |
| o que a linguagem promete | `fixtures/checks/` e a matriz | `bun run check:compiler` |
| a UI, sem janela e sem compilar | `packages/ts-native-ui*/src/`, `fixtures/checks/ts-native-ui/` | `bun run test:ui` |
| a UI contra o Chrome | `screens.json` de um exemplo ou de `fixtures/screens/` | `bun run test:ui-chrome [nome[/tela]]` |
| o que compila um programa de UI | `*.native.test.ts` | `bun run check:ui` |
| o uso de um app | `examples/<app>/tests/` | `bun run test:ui` |
| o que uma pessoa instala | `scripts/check-install.ts` | `bun run check:install` |

- Defeito começa por um teste que falha, no lugar mais barato da tabela em que ele aparece.
- Certo no Bun e errado compilado é defeito do compilador, e o teste é uma fixture.
- Um teste que não roda nesta máquina (falta aparelho ou ferramenta) se pula dizendo por quê, nunca em silêncio.

## Nomes

- Arquivos e pastas em minúsculas com hífen (`box-tree`); fixtures com sublinhado, começando pelo assunto (`language_object_spread.ts`).
- O nome de um pacote diz a família: `ts-native-*` é a linguagem e as ferramentas, `ts-native-ui*` é a UI, `native-*` é uma biblioteca para qualquer programa. Um pacote do npm trazido para TypeScript mantém o nome de lá.
- Arquivo de um sistema só: `<nome>.macos.ts`, `<nome>.windows.ts`, `<nome>.android.ts`, com a mesma forma de `<nome>.ts`.

## Um pacote novo

1. `packages/<nome>/package.json` com `name`, `description`, `version`, `exports` e `files`.
2. Uma linha em `packages/README.md`: o que é.
3. Dependências pelo nome; `bun run check:architecture` recusa caminho relativo entre pacotes e ciclo.
4. `bun run check:install` empacota e instala fora do repositório.

## Um exemplo novo

Só se nenhum dos que existem puder mostrar o recurso. Entra na tabela de `examples/README.md` e tem `ui.tsx` ou `main.tsx`; o `test:ui` confere os
tipos sozinho. Para provar um defeito, use uma fixture.
