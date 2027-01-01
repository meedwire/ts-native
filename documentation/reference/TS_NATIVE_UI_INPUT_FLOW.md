# TS Native UI: campos e foco

Visão geral em [TS_NATIVE_UI_API_FLOW.md](TS_NATIVE_UI_API_FLOW.md). `input/text-editing.ts` é o modelo de edição, sem tela e sem sistema; `box-tree/screen.ts`
liga o modelo ao campo que está na página.

## 1. O caminho de uma tecla

```text
host ─► Screen.insert("a")            texto pronto
        Screen.compose("´") / commit  texto em composição (acento, teclado do celular)
        Screen.key(código, mods)      setas, apagar, Enter, Tab, Esc
     ─► text-editing                  valor, cursor, seleção, desfazer
     ─► edited ─► onInput do app ─► sinais
     ─► syncFocused ─► Tree.showField ─► mede só o texto do campo (no <textarea>, só os parágrafos que mudaram)
     ─► showCaret, antes de pintar: posição do cursor e rolagem do campo
```

O texto digitado mora no modelo, por campo. O elemento recebe só o que mostrar.

### Teclas do app: `onKey`

`onKey(ouvir, camada = 0)` ouve as teclas até o componente (ou efeito) que chamou sair, ou até chamar o que ela devolve. É o `keydown` da página:
`Screen.key` e `Screen.insert` perguntam ao app antes de a tecla fazer o que faz sozinha, e quem responde `true` fica com ela.

- `key` tem o nome da web (`ArrowLeft`, `Escape`, `Enter`, `Tab`…) ou o caractere; `shift`, `ctrl`, `alt` e `meta` dizem o que está apertado.
- Sem campo de texto em foco chegam também os caracteres (`"/"`, `"a"`). Num campo, o que se escreve é dele; as outras teclas chegam com `typing: true`.
- Letra com ⌘, Ctrl ou Alt chega como a letra, em minúscula (`Screen.key` com o caractere, de 32 para cima). Ctrl só no Windows, Alt nos dois.
- A camada mais alta ouve primeiro (um painel sobre a página); na mesma camada, quem chegou por último.
- Não chegam: o que está em composição (acento), o que se cola, e os comandos do sistema (⌘/Ctrl + A, C, V, X, Z; ⌘Q e ⌘W; Ctrl+Y).

## 2. Valor

- Sem `value`: o campo guarda o que a pessoa escreveu. Com `value`: depois de cada evento o campo mostra o que o app disser; se o app recusar, o
  texto volta.
- `onInput` a cada mudança; `onChange` ao sair do campo ou no Enter, se o valor mudou; `onSubmit` no Enter.
- O evento desses três é `UIFieldEvent`, feito por `fieldEvent` (`nodes.ts`), também o de `<select>`, data e hora: `event.target.value` e `event.value` dizem o mesmo. `target` é um objeto comum, com
  os campos do elemento e o texto daquele momento, e não um getter: um tratador com tipo próprio (`{ target: { value: string } }`) lê campos, e o compilador recusa getter ali. Custa 60 ns e um objeto
  por evento, contra 22 µs de uma tecla. `onFocus`, `onBlur` e o `onSubmit` do `<form>` não trazem valor.
- `<form onSubmit>` recebe o clique num botão que envia (sem `type`, ou `type="submit"`) e o Enter de um campo de texto: o Enter aperta o primeiro
  desses botões (desabilitado, nada acontece); sem nenhum, só um campo sozinho envia. O `onSubmit` do próprio campo vem antes.
- Num `<input list>` a lista do `<datalist>` vem antes do campo (`select.ts`): as setas para cima e para baixo a abrem e andam nela, Enter leva a sugestão acesa (sem uma, é o Enter do campo), Esc e Tab a fecham.
- De fora do componente: `ntuiInputGetValue("#id")` e `ntuiInputSetValue("#id", texto)`.
- `maxLength` conta como o navegador; `readOnly` deixa selecionar e copiar; `disabled` não recebe foco nem toque, seja do campo ou de um `<fieldset disabled>` em volta (o estado vem da árvore: `statesIn` em `styles.ts`).
- `type="password"` mostra bolinhas e não copia.
- `type="number"`: para cima e para baixo andam de `step` em `step` a partir de `min` (ou zero), sem passar de `min` e `max`, e disparam `input` e `change`
  (`Screen.stepField`). Só com teclado de teclas.
- `text-align` vale para o valor e para a dica enquanto o texto cabe; o que não cabe começa no início e rola dali. O cursor e o clique partem da
  posição do texto.

### `<textarea>`

É o mesmo campo, com várias linhas. O elemento é a caixa que rola, e cada parágrafo (o que há entre dois Enter) é um nó de texto em bloco, filho dela e em
sequência; um parágrafo vazio mostra um espaço, para ter altura. `Tree.showLines` compara o começo e o fim com o que já estava e só mede o que mudou;
parágrafo novo ou removido desloca os nós seguintes. Quebra pela largura, placeholder e `text-align` são os do texto comum.

- Valor inicial: `value`, `defaultValue` ou o texto escrito dentro. Quebras coladas viram `\n`; num `<input>` viram espaço.
- Enter insere uma quebra (e `onInput`), não envia o formulário. `onChange` só ao sair do campo.
- Tamanho: `cols` (20) e `rows` (2), como o Chrome, com a largura da barra de rolagem quando pode rolar; `width`/`height` do CSS vencem. Com
  `field-sizing: content` o tamanho é o do que está escrito (`rows`/`cols` não contam).
- Setas para cima e para baixo (`NTUI_INPUT_KEY_UP`/`DOWN`) mantêm a coluna, inclusive atravessando linha curta; Home/End vão ao começo e ao fim da linha
  vista; com Ctrl/Cmd, ao começo e ao fim do texto. No campo de uma linha, para cima é Home e para baixo é End, menos no de número.
- A rolagem segue o cursor quando ele, o valor ou o tamanho mudam; a roda não é desfeita.
- `box-tree/field-lines.ts` diz onde começa e acaba cada linha vista; `paint.ts` pinta seleção, sublinhado do IME e cursor como uma barra por linha.

`<TextInput multiline>` do pacote `ts-native-ui-react-native` é um `<textarea>`: sem `numberOfLines` cresce com o texto; com ele, tem essa altura.

### `<input type="date">` e `type="time"`

Não são campos de texto (`setSegmented`): não abrem teclado de texto nem têm cursor. O valor é o da norma HTML, `AAAA-MM-DD` e `HH:MM`, em `value`, `defaultValue`, `min`, `max`
e `event.value`; o que não é um valor desses vira campo vazio. O que se vê segue o idioma: a ordem de dia, mês e ano, o separador, 24 h ou AM/PM, os nomes de mês e de dia e o
primeiro dia da semana, todos do `Intl` do programa. O idioma é o do sistema entre os que o app cita; sem nenhum citado, entre os cinco que o `Intl` traz.

- Teclado: algarismos escrevem a parte que tem o foco e passam para a seguinte; esquerda e direita trocam de parte; cima e baixo somam e subtraem; Backspace apaga; A e P, a
  metade do dia. `onInput` e `onChange` saem quando as partes formam um valor, ou deixam de formar.
- Clique ou Enter abre o calendário (data) ou as colunas de hora e minuto (hora), na mesma lista do `<select>`: fica por cima de tudo, vira para cima quando não cabe, fecha
  fora e funciona dentro de `<dialog>`. As colunas andam com o dedo e com a roda, sem levar a página, e ficam onde estavam quando o app escreve a tela de novo. No calendário as setas andam por dia e por semana, Home e End por mês, Enter escolhe e Esc fecha. Dias e horas fora de `min`/`max`
  ficam desligados; `max` menor que `min` numa hora é um intervalo que passa da meia-noite.
- `disabled` não recebe foco; `readOnly` recebe e não muda. Campo com `value` mostra o que o app responder.

## 3. Foco

- Recebem foco: `<input>`, `<textarea>`, `<a href>`, o `<summary>` de um `<details>` e qualquer elemento com `tabIndex`; `<button>` só com `tabIndex` ou `autoFocus`. O que está desligado ou fora da tela, não.
- Tab segue `tabIndex` e depois a ordem da página (`-1` fica fora); `autoFocus` vale ao abrir. O clique dá o foco ao campo ou ao elemento com `tabIndex` mais próximo, sem
  `:focus-visible` (que o campo de texto tem sempre). Enter e espaço apertam só o que é controle: num `<div tabIndex={0}>` não fazem nada, como no navegador.
- Ao soltar, `blur` e `focus` são avisados antes do clique, como no navegador, e o clique já encontra a tela com o que eles escreveram: um campo que guarda o valor no `onBlur` e um "Salvar" pedem um toque só. Se o aviso tirou da tela o elemento tocado, não há clique.
- Toque foca ao soltar, se não rolou. Fora de um campo ele tira o foco, também sobre o que não ouve nada (texto, espaço da página), e o teclado do celular se fecha. Mouse foca ao apertar, e arrastar seleciona. Dois cliques no mesmo lugar (até 4 px) escolhem a palavra.
- `focusOn("#id")` dá o foco de fora, como `focus()` no navegador; vale para um elemento que só agora entra na página. Quem não está nela ou não
  recebe foco não muda nada. Não rola até o elemento.
- Modal (`<dialog open modal>`): ao abrir, quem tinha o foco o perde (`blur`), e o recebe de volta quando ele fecha; Tab e `focusOn` ficam dentro dele. Só `autoFocus` recebe o foco ao abrir.
  Esc: primeiro `onKey`, depois o modal (`onClose`), depois o campo.
- `<label>` com `htmlFor` ou em volta do campo repassa o clique.

## 4. Edição

Letra é o que a pessoa vê como letra (acento combinado, emoji com ligação e bandeira contam uma). Movimento por palavra e por linha, com Shift
para selecionar. Palavra e linha param na quebra. Colar é um passo próprio de desfazer.

## 5. Teclado do celular

`Screen.typing` diz ao host se mostra o teclado. O host devolve por `cover` a altura coberta, e a página sobe só o necessário para o campo em
foco continuar à vista (`setPan`), sem refazer o layout.

No iOS quem escreve é o sistema de texto (`UITextInput`), que pergunta e muda o campo por índice. As respostas são de `box-tree/text-input.ts` e o host é
`ts-native-ui-ios/src/keyboard.ts`: uma `UIView` por cima da página, que não mostra nada e deixa o toque passar. Composição entra por `Screen.compose`/`commit`, e a
tecla Enter por `Screen.key`, como nos outros. Quando o app ou um toque muda o texto ou a seleção, `followText` avisa o teclado, depois do evento e de cada quadro; sem campo em
foco ele sai na primeira linha. Fechar o teclado tira o foco do campo.

O campo diz o que quer do teclado por `type`, `inputMode`, `enterKeyHint`, `autoCapitalize`, `autoComplete`, `autoCorrect` e `spellCheck` (só o iOS lê, KNOWN_ISSUES 546).

## 6. Caixa de marcar e escolha

O desenho é o do Chrome, em `styles.ts` (`controlRules`), com `accent-color`. O clique propõe o valor (`event.target.checked`); com `checked` dado pelo app, vale
o que ele responder.

## 7. Ponteiro (Pointer Events) e `touch-action`

`onPointerDown`, `onPointerMove`, `onPointerUp` e `onPointerCancel` recebem `UIPointerInputEvent` e borbulham até `stopPropagation`. O código é
`box-tree/pointers.ts`; `Screen.pointer` entrega a ele cada ponto do host, de todos os dedos, antes do que a página faz com o primeiro.

| Regra | Como é |
| --- | --- |
| Captura | O dedo fica preso onde tocou. O mouse não: vai para o que está embaixo, também sem botão. `setPointerCapture`/`releasePointerCapture` são chamados no evento e valem para o `currentTarget`, do próximo evento em diante. Com o mouse capturado, o clique é de quem o capturou |
| Números | `pointerId` 1 é o mouse; cada dedo ganha o seguinte. `isPrimary` só o primeiro dedo de um gesto. `clientX`/`clientY` em px da janela; 0 no `pointercancel` |
| Rolagem | Passados 8 px num eixo que `touch-action` deixa, todos os dedos recebem `pointercancel` e mais nada, mesmo que nada role naquele sentido (o Chrome faz assim) |
| `touch-action` | `none`, `pan-x`, `pan-y`, `auto`, `manipulation`. Vale a interseção do elemento e dos de fora até a primeira caixa que rola; numa caixa de linha não vale; não herda. Lido ao tocar, antes de o app ouvir o `pointerdown`: esconder o elemento ali não devolve a rolagem. Roda e trackpad não olham |
| Um por quadro | Os `pointermove` entre dois quadros viram um, com a última posição, entregue antes do quadro e sempre antes do `pointerup`, do `pointercancel` e de outro `pointerdown`. `pointerdown`, `pointerup` e `pointercancel` saem na hora |
| `preventDefault` | No `pointerdown`, o campo não ganha foco, o cursor não anda e o mouse não seleciona texto. O clique continua. A rolagem só se impede com `touch-action` |

Quem não usa não paga: sem nenhum `onPointer*` na tela (`Tree.hears`), `Screen.pointer` testa um campo e segue; sem `touch-action` no CSS
(`anyTouchAction`), o toque não sobe a árvore. O elemento que só tem `onPointer*` ganha `Place`. O código entra no binário de todo app de UI
(87 KB, 1%, medidos em `ts_native_ui_textarea_lines` arm64 `-O2`). Nas cenas, `finger("down" | "move" | "up" | "cancel", alvo, id)` é um dedo;
`press`, `drag`, `hover` e `release` são o mouse. Limites em [KNOWN_ISSUES.md](KNOWN_ISSUES.md) 590.

## 8. O que falta

No iOS: alças para arrastar as pontas da seleção (segurar e arrastar a estende), lupa, desfazer por gesto, e o menu de copiar e colar antes do iOS 16.

Em data e hora: `step`, `datetime-local`, `month`, `week`, segundos e o seletor do sistema (KNOWN_ISSUES §716). Ponteiro de texto do mouse; puxador de `resize` do `<textarea>`, PageUp/PageDown e Shift+clique (os hosts não mandam modificadores com o ponteiro); leitor de tela; campo seguro do sistema no macOS.

## 9. Provas

`dates.test.ts`, `calendar.test.ts`, `ts_native_ui_scene_date` (também compilada), a tela `fixtures/screens/html-date` contra o Chrome, `text-input.test.ts`, `keys.test.ts`, `ts_native_ui_keys` (também compilada), `pointers.test.ts`, `ts_native_ui_pointer_events` (também compilada), `screen.test.ts`, `textarea.test.ts`, `ts_native_ui_textarea_lines` (também compilada), a tela `fixtures/screens/textarea` contra o Chrome, as fixtures `ts_native_ui_web_text_editing_core`, `ts_native_ui_input_*`, `ts_native_ui_scene_input_*` e `ts_native_ui_scene_form_controls*`, e a página
Form Lab do exemplo pelo conferidor de tela alterada.
