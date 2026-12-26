import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, ntuiInputCaret, ntuiInputFocusedKey, ntuiInputGetValue, ntuiInputHasSelection, ntuiInputSelectionEnd, ntuiInputSelectionStart } from "@meedwire/ts-native-ui-test/scene-api";

// PONTEIRO NO CAMPO DE TEXTO (press foca e posiciona, arrasto estende, shift+clique estende). O host entrega o ponteiro em
// press/arrasto/release; aqui os mesmos tres tempos chegam pelas funcoes que a ponte chama, depois de um quadro real (geometria).
describeScene("InputPointer", scene => {
  scene.env({ platform: "macos", viewport: { width: 320, height: 120 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 320px; height: 120px; background-color: #ffffff; }
    input { position: absolute; left: 20px; top: 10px; width: 200px; height: 28px; padding: 0 6px; background-color: #ffffff; color: #101010; font-size: 14px; border: 0; }
    #b { top: 60px; }
  `);
  scene.root(() => (
    <div id="tela">
      <input id="a" value="hello world" />
      <input id="b" />
    </div>
  ));

  scene.action("press foca e posiciona o cursor; arrasto estende; release encerra", action => {
    action.press({ x: 26, y: 24 });
    if (ntuiInputFocusedKey() !== "#a") throw new Error("press nao focou: '" + ntuiInputFocusedKey() + "'");
    if (ntuiInputCaret() !== 0) throw new Error("press no inicio: cursor " + ntuiInputCaret());
    action.release();
    action.drag({ x: 26, y: 24 }, { x: 200, y: 24 });
    if (ntuiInputSelectionStart() !== 0 || ntuiInputSelectionEnd() !== 11) {
      throw new Error("arrasto: selecao " + ntuiInputSelectionStart() + ".." + ntuiInputSelectionEnd());
    }
    if (!ntuiInputHasSelection()) throw new Error("release nao pode desfazer a selecao");
  });

  scene.action("colar e um passo de desfazer proprio: desfazer volta ao texto digitado, nao ao anterior", action => {
    action.click("#b");
    action.type("abc");
    action.paste("XY");
    if (ntuiInputGetValue("#b") !== "abcXY") throw new Error("colar: [" + ntuiInputGetValue("#b") + "]");
    action.undo();
    if (ntuiInputGetValue("#b") !== "abc") throw new Error("desfazer a colagem: [" + ntuiInputGetValue("#b") + "]");
  });
});

console.log("INPUT_POINTER_DONE");
