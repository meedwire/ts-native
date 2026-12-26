import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, ntuiInputFocusedKey, ntuiInputGetValue, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_TAB, NTUI_INPUT_MOD_SHIFT } from "@meedwire/ts-native-ui-test/scene-api";

// FOCO (KNOWN_ISSUES 332, fatia B restante): onFocus/onBlur, autoFocus, <label for> e clique em label focando campo de texto,
// Tab/Shift+Tab na ordem do documento + tabIndex pulando disabled, Enter -> onSubmit. Tudo pelo caminho real (clique/tecla da
// API de cena), sem chamar handler a mao.
const events: string[] = [];
const submitted: string[] = [];

function expectEvents(expected: string): void {
  const got = events.join(",");
  if (got !== expected) throw new Error("eventos de foco: esperado [" + expected + "] veio [" + got + "]");
  while (events.length > 0) events.pop();
}

describeScene("InputFocusEvents", scene => {
  scene.env({ platform: "macos", viewport: { width: 320, height: 360 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 320px; height: 360px; background-color: #ffffff; }
    input { position: absolute; left: 20px; width: 160px; height: 28px; padding: 0 6px; background-color: #ffffff; color: #101010; font-size: 14px; border: 0; }
    #a { top: 10px; }
    #b { top: 50px; }
    #c { top: 90px; }
    #d { top: 130px; }
    #e { top: 170px; }
    label { position: absolute; left: 200px; width: 100px; height: 28px; font-size: 14px; color: #101010; }
    #rotulo { top: 10px; }
    #rotulo2 { top: 50px; }
    #caixa { position: absolute; left: 20px; top: 210px; width: 16px; height: 16px; }
    #auto { top: 250px; }
  `);
  scene.root(() => (
    <div id="tela">
      <input id="a" onFocus={() => events.push("focus:a")} onBlur={() => events.push("blur:a")} />
      <input id="b" onFocus={() => events.push("focus:b")} onBlur={() => events.push("blur:b")} />
      <input id="c" tabIndex={-1} onFocus={() => events.push("focus:c")} onBlur={() => events.push("blur:c")} />
      <input id="d" disabled={true} onFocus={() => events.push("focus:d")} />
      <input id="e" tabIndex={1} onFocus={() => events.push("focus:e")} onBlur={() => events.push("blur:e")}
        onSubmit={() => submitted.push(ntuiInputGetValue("#e"))} />
      <label id="rotulo" htmlFor="b">campo b</label>
      <label id="rotulo2">
        outro
        <input id="aninhado" />
      </label>
      <input id="caixa" type="checkbox" onFocus={() => events.push("focus:caixa")} onBlur={() => events.push("blur:caixa")} />
      <input id="auto" autoFocus={true} onFocus={() => events.push("focus:auto")} />
    </div>
  ));

  scene.action("autoFocus: o campo marcado ganha o foco no primeiro quadro, com onFocus", action => {
    action.renderPixels();
    if (ntuiInputFocusedKey() !== "#auto") throw new Error("autoFocus nao focou #auto: '" + ntuiInputFocusedKey() + "'");
    expectEvents("focus:auto");
  });

  scene.action("clicar em outro campo: blur do antigo, depois focus do novo", action => {
    action.click("#a");
    expectEvents("focus:a");
    action.click("#b");
    expectEvents("blur:a,focus:b");
    action.click("#b");
    expectEvents("");
  });

  scene.action("clicar fora de qualquer campo: blur", action => {
    action.click({ x: 300, y: 340 });
    expectEvents("blur:b");
    if (ntuiInputFocusedKey() !== "") throw new Error("clique fora devia tirar o foco");
  });

  scene.action("<label for> de campo de texto: o clique no rotulo FOCA o campo", action => {
    action.click("#rotulo");
    if (ntuiInputFocusedKey() !== "#b") throw new Error("label for=b nao focou #b: '" + ntuiInputFocusedKey() + "'");
    expectEvents("focus:b");
    // rotulo do campo JA focado: nada de blur/focus espurio
    action.click("#rotulo");
    expectEvents("");
  });

  scene.action("<label> com campo aninhado: o clique no texto do rotulo foca o campo de dentro", action => {
    action.click("#a");
    expectEvents("blur:b,focus:a");
    action.click("#rotulo2");
    if (ntuiInputFocusedKey() !== "#aninhado") throw new Error("label aninhado nao focou: '" + ntuiInputFocusedKey() + "'");
    expectEvents("blur:a");
  });

  scene.action("Tab segue tabIndex (>=1 primeiro), depois o documento, pulando disabled e tabIndex negativo", action => {
    action.click({ x: 300, y: 340 });
    expectEvents("");
    // sem foco: Tab entra em #e (tabIndex 1), depois a ordem do documento: a, b, (c pulado: -1), (d pulado: disabled), caixa, auto
    action.key(NTUI_INPUT_KEY_TAB);
    if (ntuiInputFocusedKey() !== "#e") throw new Error("1o Tab devia ir a #e (tabIndex=1): '" + ntuiInputFocusedKey() + "'");
    expectEvents("focus:e");
    action.key(NTUI_INPUT_KEY_TAB);
    if (ntuiInputFocusedKey() !== "#a") throw new Error("2o Tab devia ir a #a: '" + ntuiInputFocusedKey() + "'");
    expectEvents("blur:e,focus:a");
    action.key(NTUI_INPUT_KEY_TAB);
    if (ntuiInputFocusedKey() !== "#b") throw new Error("3o Tab devia ir a #b (pulando nada): '" + ntuiInputFocusedKey() + "'");
    expectEvents("blur:a,focus:b");
    action.key(NTUI_INPUT_KEY_TAB);
    // #c (tabIndex -1) e #d (disabled) pulados; o rotulo aninhado vem antes da caixa no documento
    if (ntuiInputFocusedKey() !== "#aninhado") throw new Error("4o Tab devia ir a #aninhado (pulando c e d): '" + ntuiInputFocusedKey() + "'");
    expectEvents("blur:b");
    action.key(NTUI_INPUT_KEY_TAB);
    expectEvents("focus:caixa");
    action.keyWithModifiers(NTUI_INPUT_KEY_TAB, NTUI_INPUT_MOD_SHIFT);
    if (ntuiInputFocusedKey() !== "#aninhado") throw new Error("Shift+Tab devia voltar a #aninhado: '" + ntuiInputFocusedKey() + "'");
    expectEvents("blur:caixa");
  });

  scene.action("tabIndex negativo ainda foca por clique", action => {
    action.click("#c");
    if (ntuiInputFocusedKey() !== "#c") throw new Error("clique em #c (tabIndex -1) devia focar");
    expectEvents("focus:c");
  });

  scene.action("Enter num campo dispara onSubmit com o valor", action => {
    action.click("#e");
    expectEvents("blur:c,focus:e");
    action.type("pedido 42");
    action.key(NTUI_INPUT_KEY_ENTER);
    if (submitted.join("|") !== "pedido 42") throw new Error("onSubmit esperado [pedido 42] veio [" + submitted.join("|") + "]");
    if (ntuiInputFocusedKey() !== "#e") throw new Error("Enter nao pode tirar o foco");
  });
});

console.log("INPUT_FOCUS_EVENTS_DONE");
