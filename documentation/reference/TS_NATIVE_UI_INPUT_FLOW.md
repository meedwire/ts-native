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
     ─► syncFocused ─► Tree.showField ─► mede só o texto do campo
     ─► showCaret, antes de pintar: posição do cursor e rolagem do campo
```

O texto digitado mora no modelo, por campo. O elemento recebe só o que mostrar.

## 2. Valor

- Sem `value`: o campo guarda o que a pessoa escreveu. Com `value`: depois de cada evento o campo mostra o que o app disser; se o app recusar, o
  texto volta.
- `onInput` a cada mudança; `onChange` ao sair do campo ou no Enter, se o valor mudou; `onSubmit` no Enter.
- `<form onSubmit>` recebe o clique num botão que envia (sem `type`, ou `type="submit"`) e o Enter de um campo de texto: o Enter aperta o primeiro
  desses botões (desabilitado, nada acontece); sem nenhum, só um campo sozinho envia. O `onSubmit` do próprio campo vem antes.
- De fora do componente: `ntuiInputGetValue("#id")` e `ntuiInputSetValue("#id", texto)`.
- `maxLength` conta como o navegador; `readOnly` deixa selecionar e copiar; `disabled` não recebe foco nem toque, seja do campo ou de um `<fieldset disabled>` em volta (o estado vem da árvore: `statesIn` em `styles.ts`).
- `type="password"` mostra bolinhas e não copia.
- `text-align` vale para o valor e para a dica enquanto o texto cabe; o que não cabe começa no início e rola dali. O cursor e o clique partem da
  posição do texto.

## 3. Foco

- Recebem foco: `<input>`, `<a href>`, o `<summary>` de um `<details>` e qualquer elemento com `tabIndex`; `<button>` só com `tabIndex`. O que está desligado ou fora da tela, não.
- Tab segue `tabIndex` e depois a ordem da página (`-1` fica fora); `autoFocus` vale ao abrir. O clique dá o foco ao campo ou ao elemento com `tabIndex` mais próximo, sem
  `:focus-visible` (que o campo de texto tem sempre). Enter e espaço apertam só o que é controle: num `<div tabIndex={0}>` não fazem nada, como no navegador.
- `blur` e `focus` são avisados depois de tudo o que o clique faz, ou ao soltar o mouse quando não houve clique.
- Toque foca ao soltar, se não rolou. Mouse foca ao apertar, e arrastar seleciona. Dois cliques escolhem a palavra.
- `<label>` com `htmlFor` ou em volta do campo repassa o clique.

## 4. Edição

Letra é o que a pessoa vê como letra (acento combinado, emoji com ligação e bandeira contam uma). Movimento por palavra e por linha, com Shift
para selecionar. Colar é um passo próprio de desfazer.

## 5. Teclado do celular

`Screen.typing` diz ao host se mostra o teclado. O host devolve por `cover` a altura coberta, e a página sobe só o necessário para o campo em
foco continuar à vista (`setPan`), sem refazer o layout.

## 6. Caixa de marcar e escolha

O desenho é o do Chrome, em `styles.ts` (`controlRules`), com `accent-color`. O clique propõe o valor (`event.target.checked`); com `checked` dado pelo app, vale
o que ele responder.

## 7. O que falta

`<textarea>` e `<select>`; ponteiro de texto do mouse; leitor de tela; campo seguro do sistema no macOS.

## 8. Provas

`screen.test.ts`, as fixtures `ts_native_ui_web_text_editing_core`, `ts_native_ui_input_*`, `ts_native_ui_scene_input_*` e `ts_native_ui_scene_form_controls*`, e a página
Form Lab do exemplo pelo conferidor de tela alterada.
