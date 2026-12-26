import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Classe trocada por um sinal lido no CORPO do componente (`className={s.get() ? "on" : "off"}`) numa folha com movimento.
// Com qualquer regra de movimento (ate so um `@keyframes` sem uso) a cena de teste reaproveitava a arvore da primeira
// montagem e a classe nova nunca era aplicada (10 em vez de 30). A arvore retida so vale enquanto as dependencias lidas na
// montagem seguem frescas — a regra do host (`__ntui_retained_scene_usable`). Cada caso confere o layout logico
// (`expectLayoutToMatchBox`) e o comando empacotado (`expectPaint`) do mesmo elemento.
const BASE = ".v{display:flex;flex-direction:column} #b{height:10px;background-color:#ff0000} .off{width:10px} .on{width:30px} @keyframes s{from{opacity:0.2}to{opacity:1}}";

const sUnused = signal(false);
const sOther = signal(false);
const sSelf = signal(false);
const sTrans = signal(false);
const sBorn = signal(false);
const sTransSig = signal("off");

function expectWidth(a: { expectLayoutToMatchBox(s: string, b: { x: number; y: number; width: number; height: number }): void; expectPaintToContainCommands(c: { op: "drawRect"; selector: string; width: number }[]): void }, width: number, y: number = 0): void {
  a.expectLayoutToMatchBox("#b", { x: 0, y, width, height: 10 });
  a.expectPaintToContainCommands([{ op: "drawRect", selector: "#b", width }]);
}

function UnusedApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="b" className={sUnused.get() ? "on" : "off"} onClick={() => { sUnused.set(true); }} />
    </div>
  );
}
function OtherApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="o" />
      <div id="b" className={sOther.get() ? "on" : "off"} onClick={() => { sOther.set(true); }} />
    </div>
  );
}
function SelfApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="b" className={sSelf.get() ? "on" : "off"} onClick={() => { sSelf.set(true); }} />
    </div>
  );
}
function TransApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="b" className={sTrans.get() ? "on" : "off"} onClick={() => { sTrans.set(true); }} />
    </div>
  );
}
// Classe como SINAL (`className={sinal}`): o elemento e o mesmo antes e depois da troca, entao a transicao parte do valor antigo.
function TransSignalApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="b" className={sTransSig} onClick={() => { sTransSig.set("on"); }} />
    </div>
  );
}
// Componente em vez de `{s.get() ? <div id="spin" /> : null}`: tag intrinseca dentro do ternario de um filho reativo nao compila
// no nativo ("[emit] Unresolved identifier: div"), repro `.cache/coord/repro-uiclasse-compiler-jsx-ternary.tsx`.
function Spin(): UINode {
  return <div id="spin" />;
}
function BornApp(): UINode {
  return (
    <div id="app" className="v">
      <div id="b" className={sBorn.get() ? "on" : "off"} onClick={() => { sBorn.set(true); }} />
      {sBorn.get() ? <Spin /> : null}
    </div>
  );
}

function env(scene: { env(e: { platform: "macos"; viewport: { width: number; height: number }; backend: "software-reference" }): void }): void {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200 }, backend: "software-reference" });
}

describeScene("ReactiveClassKeyframesUnused", scene => {
  env(scene);
  scene.css(BASE);
  scene.root(() => <UnusedApp />);
  scene.action("antes", a => { expectWidth(a, 10); });
  scene.action("clique", a => {
    a.click("#b");
    expectWidth(a, 30);
    a.advanceTime(1000);
    expectWidth(a, 30);
  });
});

describeScene("ReactiveClassInfiniteOnOther", scene => {
  env(scene);
  scene.css(BASE + " #o{width:5px;height:5px;animation:s 1s linear infinite}");
  scene.root(() => <OtherApp />);
  scene.action("antes", a => { expectWidth(a, 10, 5); a.advanceTime(300); expectWidth(a, 10, 5); });
  scene.action("clique", a => {
    a.click("#b");
    expectWidth(a, 30, 5);
    a.advanceTime(300);
    expectWidth(a, 30, 5);
    a.advanceTime(2000);
    expectWidth(a, 30, 5);
  });
});

describeScene("ReactiveClassAnimationOnSelf", scene => {
  env(scene);
  scene.css(BASE + " #b{animation:s 1s linear infinite}");
  scene.root(() => <SelfApp />);
  scene.action("antes", a => { a.advanceTime(100); expectWidth(a, 10); });
  scene.action("clique", a => {
    a.click("#b");
    expectWidth(a, 30);
    a.advanceTime(300);
    expectWidth(a, 30);
  });
});

// Classe lida no corpo do componente: a arvore e refeita (elemento novo), entao NAO ha valor anterior de que partir e o valor
// final aparece de uma vez (CSS: a primeira resolucao de estilo de um elemento nao dispara transicao). Confere so o final.
describeScene("ReactiveClassTransitionBodyRead", scene => {
  env(scene);
  scene.css(BASE + " #b{transition:width 1000ms linear}");
  scene.root(() => <TransApp />);
  scene.action("antes", a => { expectWidth(a, 10); });
  scene.action("clique", a => {
    a.click("#b");
    a.advanceTime(1500);
    expectWidth(a, 30);
  });
});

// Classe como sinal: mesmo elemento, a transicao da propriedade trocada parte de 10, passa por 20 no meio e termina em 30.
describeScene("ReactiveClassTransitionSignal", scene => {
  env(scene);
  scene.css(BASE + " #b{transition:width 1000ms linear}");
  scene.root(() => <TransSignalApp />);
  scene.action("antes", a => { expectWidth(a, 10); });
  scene.action("clique inicia a transicao", a => {
    a.click("#b");
    expectWidth(a, 10);
    a.advanceTime(500);
    expectWidth(a, 20);
    a.advanceTime(1000);
    expectWidth(a, 30);
  });
});

describeScene("ReactiveClassWithElementBornAnimated", scene => {
  env(scene);
  scene.css(BASE + " #spin{width:8px;height:8px;animation:s 1s linear infinite}");
  scene.root(() => <BornApp />);
  scene.action("antes", a => { expectWidth(a, 10); a.expectLayoutToMatchBox("#app", { x: 0, y: 0, width: 200, height: 10 }); });
  scene.action("clique troca a classe e faz nascer o elemento animado", a => {
    a.click("#b");
    expectWidth(a, 30);
    a.expectLayoutToMatchBox("#spin", { x: 0, y: 10, width: 8, height: 8 });
    a.advanceTime(300);
    expectWidth(a, 30);
    a.expectLayoutToMatchBox("#spin", { x: 0, y: 10, width: 8, height: 8 });
  });
});

console.log("TS_NATIVE_UI_SCENE_MOTION_REACTIVE_CLASS_DONE");
