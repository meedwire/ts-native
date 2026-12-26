import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Transitions 1 contra o Chrome, pelo relogio da cena (sem sleep): o valor em tempos fixos vem da FORMULA da curva (CSS Easing 1),
// nao do que o motor devolve. Cobre: `transition` que so aparece no `:hover` (o Chrome usa o `transition` do estilo DEPOIS da mudanca:
// anima na entrada, e na saida, sem `transition`, volta de uma vez), ease, ease-in-out e cubic-bezier proprios, steps(jump-start),
// varias propriedades com duracoes diferentes (shorthand de lista) e a transicao nao disparar na montagem.
// Formula: x(t) = 3(1-t)^2 t x1 + 3(1-t) t^2 x2 + t^3, y igual com y1/y2; progresso = y(t) com x(t) = tempo/duracao.
//   ease (.25,.1,.25,1) em 50%: 0.8024 -> 255 - 238 * 0.8024 = 64 = #404040
//   ease-in-out (.42,0,.58,1) em 25%: 0.1292 -> 224 = #e0e0e0
//   cubic-bezier(.17,.67,.83,.67) em 50%: 0.6275 -> 106 = #6a6a6a
//   steps(2, jump-start) em 25%: 0.5 -> 136 = #888888
describeScene("MotionFidelityScene", scene => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 400, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #tela { width: 300px; height: 400px; background-color: #f1f0ee; }
    .caixa { width: 100px; height: 40px; background-color: #ffffff; }
    .caixa:hover { background-color: #111111; }
    #so-hover:hover { transition: background-color 1000ms linear; }
    #ease { transition: background-color 1000ms ease; }
    #eio { transition: background-color 1000ms ease-in-out; }
    #cb { transition: background-color 1000ms cubic-bezier(0.17, 0.67, 0.83, 0.67); }
    #st { transition: background-color 1000ms steps(2, jump-start); }
    #multi { transition: background-color 1000ms linear, width 2000ms linear; }
    #multi:hover { width: 200px; }
    #sem { transition: background-color 1000ms linear 500ms; }
  `);

  scene.root(() => (
    <div id="tela">
      <div id="so-hover" className="caixa" />
      <div id="ease" className="caixa" />
      <div id="eio" className="caixa" />
      <div id="cb" className="caixa" />
      <div id="st" className="caixa" />
      <div id="multi" className="caixa" />
      <div id="sem" className="caixa" />
    </div>
  ));

  scene.action("montar nao dispara transicao", action => {
    action.expectMoving(false);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#ease", color: "#ffffff" }]);
  });

  scene.action("transition so no :hover anima na entrada", action => {
    action.hover("#so-hover");
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#so-hover", color: "#ffffff" }]);
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#so-hover", color: "#888888" }]);
  });
  scene.action("...e na saida (sem transition no estilo novo) volta de uma vez", action => {
    action.pointerLeave();
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#so-hover", color: "#ffffff" }]);
    action.expectMoving(false);
  });
  scene.action("ease em 50%", action => {
    action.hover("#ease");
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#ease", color: "#404040" }]);
    action.pointerLeave();
    action.advanceTime(5000);
  });
  scene.action("ease-in-out em 25%", action => {
    action.hover("#eio");
    action.advanceTime(250);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#eio", color: "#e0e0e0" }]);
    action.pointerLeave();
    action.advanceTime(5000);
  });
  scene.action("cubic-bezier proprio em 50%", action => {
    action.hover("#cb");
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#cb", color: "#6a6a6a" }]);
    action.pointerLeave();
    action.advanceTime(5000);
  });
  scene.action("steps(2, jump-start) em 25%", action => {
    action.hover("#st");
    action.advanceTime(250);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#st", color: "#888888" }]);
    action.pointerLeave();
    action.advanceTime(5000);
  });
  scene.action("lista: cor em 1 s e largura em 2 s, cada uma no seu relogio", action => {
    action.hover("#multi");
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#multi", color: "#888888", width: 125 }]);
    action.advanceTime(500);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#multi", color: "#111111", width: 150 }]);
    action.advanceTime(1000);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#multi", color: "#111111", width: 200 }]);
    action.pointerLeave();
    action.advanceTime(5000);
  });
  scene.action("delay: nada ate 500 ms, depois a curva", action => {
    action.hover("#sem");
    action.advanceTime(400);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#sem", color: "#ffffff" }]);
    action.advanceTime(600);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#sem", color: "#888888" }]);
    action.advanceTime(2000);
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#sem", color: "#111111" }]);
    action.expectMoving(false);
  });
});

console.log("TS_NATIVE_UI_SCENE_MOTION_FIDELITY_DONE");
