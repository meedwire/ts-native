import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// FOCAR UM <input> TEM DE MUDAR O QUADRO: sem cursor e sem anel de foco a pessoa nao tem como saber que o campo esta ativo ("os inputs nao estao clicaveis").
function darkPixels(frame: { image: { channel(x: number, y: number, c: number): number } }, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (frame.image.channel(x, y, 0) < 100 && frame.image.channel(x, y, 1) < 100 && frame.image.channel(x, y, 2) < 100) n += 1;
    }
  }
  return n;
}

describeScene("InputFocusFeedback", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 240px; height: 120px; background-color: #ffffff; }
    #campo { position: absolute; left: 20px; top: 20px; width: 200px; height: 32px; padding: 0 8px; background-color: #ffffff; color: #101010; font-size: 14px; border: 0; }
  `);
  scene.root(() => (
    <div id="tela">
      <input id="campo" placeholder="E-mail" />
    </div>
  ));

  scene.action("clicar no campo vazio: o quadro muda (cursor)", action => {
    const before = action.renderPixels();
    action.click("#campo");
    const after = action.renderPixels();
    // o cursor e uma barra escura de ~1-2 px na altura do texto, no inicio da area de conteudo (x ~ 28)
    const barBefore = darkPixels(before, 26, 20, 32, 52);
    const barAfter = darkPixels(after, 26, 20, 32, 52);
    if (barAfter <= barBefore + 6) throw new Error("focar nao desenhou cursor: pixels escuros " + barBefore + " -> " + barAfter);
  });
});

console.log("INPUT_FOCUS_FEEDBACK_DONE");
