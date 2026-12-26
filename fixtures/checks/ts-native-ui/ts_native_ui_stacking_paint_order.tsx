import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS 2.1 Apendice E: ordem de pintura dentro de um contexto de empilhamento.
// z negativo -> fluxo -> posicionados (z:auto/0 na ordem da arvore) -> z positivo.
// O hit-test e a ordem inversa da pintura: o de cima recebe o toque.

// `relative` (mesmo com z-index:auto) pinta ACIMA do irmao em fluxo que vem depois.
describeScene("StackingRelativeAboveLaterFlowSibling", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="a"></div><div id="b"></div>`);
  scene.css(`
    #a { position: relative; width: 100px; height: 100px; background-color: #ff0000; }
    #b { margin-top: -50px; width: 100px; height: 100px; background-color: #0000ff; }
  `);
  // A ocupa o seu lugar no fluxo (0..100) e B sobe 50 (50..150).
  scene.expectLayout("#a").toMatchBox({ x: 0, y: 0, width: 100, height: 100 });
  scene.expectLayout("#b").toMatchBox({ x: 0, y: 50, width: 100, height: 100 });
  scene.expectHitTest({ x: 50, y: 75 }).toBe("#a");
  scene.expectHitTest({ x: 50, y: 125 }).toBe("#b");
});

describeScene("StackingRelativeZIndexAboveLaterFlowSibling", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="a"></div><div id="b"></div>`);
  scene.css(`
    #a { position: relative; z-index: 1; width: 100px; height: 100px; background-color: #ff0000; }
    #b { margin-top: -50px; width: 100px; height: 100px; background-color: #0000ff; }
  `);
  scene.expectLayout("#b").toMatchBox({ x: 0, y: 50, width: 100, height: 100 });
  scene.expectHitTest({ x: 50, y: 75 }).toBe("#a");
});

// Absoluto neto de pai ESTATICO: o bloco contenedor e o ancestral posicionado, e ele
// pinta na camada dos posicionados desse contexto, ACIMA do irmao em fluxo do pai.
describeScene("StackingAbsoluteGrandchildOfStaticParent", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="root"><div id="p1"><div id="abs1"></div></div><div id="p2"></div></div>`);
  scene.css(`
    #root { position: relative; width: 200px; height: 200px; }
    #p1 { height: 50px; background-color: #00ff00; }
    #abs1 { position: absolute; top: 0; left: 0; width: 100px; height: 100px; background-color: #ff0000; }
    #p2 { height: 100px; background-color: #0000ff; }
  `);
  scene.expectLayout("#p2").toMatchBox({ x: 0, y: 50, width: 200, height: 100 });
  scene.expectHitTest({ x: 50, y: 75 }).toBe("#abs1");
  scene.expectHitTest({ x: 150, y: 75 }).toBe("#p2");
});

// Empate (z:auto) entre posicionados irmaos: ordem da ARVORE (Apendice E), nao a de registro.
// r1 < abs < r2 na arvore e os tres cobrem o mesmo retangulo: quem recebe o toque e r2; tirando r2, o abs.
describeScene("StackingTieIsTreeOrder", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="root"><div id="r1"></div><div id="abs"></div><div id="r2"></div></div>`);
  scene.css(`
    #root { position: relative; width: 200px; height: 100px; }
    #r1 { position: relative; height: 20px; background-color: #ff0000; }
    #abs { position: absolute; top: 0; left: 0; width: 20px; height: 20px; background-color: #00ff00; }
    #r2 { position: relative; top: -20px; width: 20px; height: 20px; background-color: #0000ff; }
  `);
  scene.expectHitTest({ x: 10, y: 10 }).toBe("#r2");
  scene.expectHitTest({ x: 100, y: 10 }).toBe("#r1");
});

// Um contexto de empilhamento e atomico: o `z-index:100` de #deep vale DENTRO de #c1 (z:1); #c2 (z:2) fica por cima.
describeScene("StackingContextIsAtomic", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="c2"></div><div id="c1"><div id="deep"></div></div>`);
  scene.css(`
    #c2 { position: relative; z-index: 2; width: 100px; height: 100px; background-color: #0000ff; }
    #c1 { position: relative; z-index: 1; margin-top: -100px; width: 100px; height: 100px; background-color: #00ff00; }
    #deep { position: absolute; z-index: 100; top: 0; left: 0; width: 100px; height: 100px; background-color: #ff0000; }
  `);
  scene.expectLayout("#c1").toMatchBox({ x: 0, y: 0, width: 100, height: 100 });
  scene.expectHitTest({ x: 50, y: 50 }).toBe("#c2");
});

// `opacity < 1` pinta como posicionado z:0 (e cria contexto): fica por cima do irmao em fluxo seguinte.
describeScene("StackingOpacityPaintsAsPositioned", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="o"></div><div id="n"></div>`);
  scene.css(`
    #o { opacity: 0.5; width: 100px; height: 100px; background-color: #ff0000; }
    #n { margin-top: -50px; width: 100px; height: 100px; background-color: #0000ff; }
  `);
  scene.expectHitTest({ x: 50, y: 75 }).toBe("#o");
  scene.expectHitTest({ x: 50, y: 125 }).toBe("#n");
});

// O diferido mantem o PAI do hit-test: o toque num absoluto neto borbulha ate o ancestral
// do DOM (#wrap), nao para a raiz do contexto.
const stackingClicked = signal<string>("none");

describeScene("StackingDeferredKeepsHitParent", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference" });
  scene.root(() => (
    <div id="root">
      <div id="wrap" onClick={() => stackingClicked.set("wrap")}>
        <div id="host">
          <div id="ab" />
        </div>
      </div>
      <div id="later" />
    </div>
  ));
  scene.css(`
    #root { position: relative; width: 200px; height: 200px; }
    #wrap { height: 40px; background-color: #00ff00; }
    #ab { position: absolute; top: 0; left: 0; width: 100px; height: 100px; background-color: #ff0000; }
    #later { height: 100px; background-color: #0000ff; }
  `);
  scene.expectHitTest({ x: 50, y: 70 }).toBe("#ab");
  scene.action("clique-no-diferido", action => {
    action.click({ x: 50, y: 70 });
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#ab", currentTarget: "#wrap" });
  });
});

console.log("TS_NATIVE_UI_STACKING_PAINT_ORDER_DONE");
