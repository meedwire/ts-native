---
name: ts-native-ui-css-migration
description: Fluxo obrigatório para mexer em CSS no TS Native UI, no pacote packages/ts-native-ui-css (parser, valores, seletores, folha, @media, padrões por tag) e no uso dele pelo motor (cascade.ts, styles.ts).
---

# CSS no TS Native UI

A regra é uma: **vale o que a especificação do W3C manda e o Chrome faz.** Diferença do motor é defeito a corrigir, nunca contrato a documentar.

## 1. Quem faz o quê

| Pasta de `packages/ts-native-ui-css/src/` | Papel |
| --- | --- |
| `stylesheet/` | texto → regras; expansão de atalhos; `@media`, `@supports`, `@keyframes` |
| `values/` | valores, cores, funções matemáticas, `var()`, registro de propriedades (`properties.ts`) |
| `selectors/` | seletor → árvore, casamento, bits de estado (`:hover`, `:focus`…) |
| `defaults/` | a folha de estilo do navegador, por tag |
| `utils/` | caracteres e cortes de texto, sem conhecer CSS |

Do lado do motor (`packages/ts-native-ui-engine/src/box-tree/`): `cascade.ts` escolhe a declaração que vence em cada elemento; `styles.ts` transforma o valor em número
na tabela `STYLE`; `layout.ts` e `paint.ts` leem a tabela. Quem não pergunta à tabela não vê a propriedade.

O pacote não conhece o motor: nada de `ntui` nele. A entrada pública é `src/index.ts`; mudou um nome ali, mude quem usa.

## 2. Propriedade ou valor novo

1. **Meça no Chrome.** Caso novo em `fixtures/screens/css-conformance/cases.ts` e `bun run scripts/generate/css-conformance-oracle.ts --write`; o diff de `expected.ts` só pode ter
   adições. Aparência (cor, borda, sombra) vai numa tela de `fixtures/screens/`, comparada por `bun run test:ui-chrome`.
2. Veja o caso falhar: `bun run test:ui -- css_conformance`.
3. Implemente na ordem: `values/properties.ts` e o parser do valor → atalho em `stylesheet/` → `styles.ts` → `layout.ts` ou `paint.ts`.
4. Diga em `styles.ts` o que a mudança do valor refaz: só pintura, ou layout também. É isso que mantém o custo proporcional.
5. Fixture em `fixtures/checks/ts-native-ui/` quando houver interação ou custo a prender.

## 3. Armadilhas já pagas

- Valor inválido descarta a declaração, e a anterior da cascata vale. Nunca vira palavra-chave que vence.
- Seletor inválido derruba a regra inteira, salvo dentro de `:is()` e `:where()`. At-rule desconhecida some sozinha.
- Comprimento de unidade `calc` guarda em `value` o **índice** do programa, não um número: confira `unit` antes de ler.
- `--x` distingue maiúsculas e herda. `var()` deixa a declaração pendente até o elemento; se falhar ali, vale o herdado ou o inicial, e a declaração anterior não volta.
- `flex: 1` é base `0%`, que numa coluna de altura indefinida vira o tamanho do conteúdo. Não é o `flex: N` do React Native (`N 1 0px`).
- Id e classe distinguem maiúsculas; tag e nome de atributo, não.
- Texto solto dentro de `flex` é um item anônimo.
- Regra que depende de posição (`:nth-child`, irmãos) não pode refazer a lista inteira quando entra uma linha.

## 4. Estilo do código

Uma fonte por informação: registro de propriedades, corte de seletor e leitura de texto têm um dono cada. Sem arquivo-ponte vazio, sem segundo parser, sem cast para
encobrir tipos que divergem.

## 5. Validar

```bash
bun run test:ui
```

```bash
bun test ./packages/ts-native-ui-css
```

```bash
bun run test:ui-chrome
```

No fim do marco, `bun run check:ui` e `bun run check:ai`. Documente em `FEATURE_MATRIX.md` e, se ficou lacuna, em `KNOWN_ISSUES.md`.
