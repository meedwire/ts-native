import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Filho absoluto de contêiner flex sem `top`/`bottom` (ou `left`/`right`): a posicao estatica e a do filho como se fosse o UNICO
// item flex (CSS Flexbox 4.1): `align-items` (e `align-self` do proprio filho) no eixo transversal, `justify-content` no principal.
// Antes ficava no canto de inicio (y = 0). Valores = os do Chrome (KNOWN_ISSUES 328, item 3).
function layoutScene(platform: "macos" | "android"): void {
  describeScene("LayoutAbsFlexStaticPosition-" + platform, scene => {
    scene.env({ platform, viewport: { width: 300, height: 800, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      .f { position: relative; display: flex; width: 200px; height: 100px; }
      .k { position: absolute; width: 12px; height: 12px; }
      #r1 { flex-direction: row; align-items: center; }
      #k1 { right: 0px; }
      #r2 { flex-direction: row; align-items: flex-end; }
      #k2 { left: 0px; }
      #r3 { flex-direction: column; align-items: center; }
      #k3 { top: 0px; }
      #r4 { flex-direction: row; justify-content: center; }
      #k4 { top: 0px; }
      #r5 { flex-direction: row; justify-content: flex-end; align-items: center; }
      #r6 { flex-direction: row; align-items: center; }
      #k6 { left: 0px; align-self: flex-end; }
      #r7 { flex-direction: row; align-items: center; }
      #r8 { flex-direction: row-reverse; }
      #k8 { top: 0px; }
      #k7 { top: 5px; right: 0px; }
    `);
    scene.root(() => (
      <div id="tela">
        <div id="r1" className="f"><div id="k1" className="k" /></div>
        <div id="r2" className="f"><div id="k2" className="k" /></div>
        <div id="r3" className="f"><div id="k3" className="k" /></div>
        <div id="r4" className="f"><div id="k4" className="k" /></div>
        <div id="r5" className="f"><div id="k5" className="k" /></div>
        <div id="r6" className="f"><div id="k6" className="k" /></div>
        <div id="r7" className="f"><div id="k7" className="k" /></div>
        <div id="r8" className="f"><div id="k8" className="k" /></div>
      </div>
    ));
    scene.expectLayoutToMatchBox("#k1", { x: 188, y: 44, width: 12, height: 12 });
    scene.expectLayoutToMatchBox("#k2", { x: 0, y: 188, width: 12, height: 12 });
    scene.expectLayoutToMatchBox("#k3", { x: 94, y: 200, width: 12, height: 12 });
    scene.expectLayoutToMatchBox("#k4", { x: 94, y: 300, width: 12, height: 12 });
    scene.expectLayoutToMatchBox("#k5", { x: 188, y: 444, width: 12, height: 12 });
    scene.expectLayoutToMatchBox("#k6", { x: 0, y: 588, width: 12, height: 12 });
    // `top` dado: so o eixo que ficou sem inset usa a posicao estatica
    scene.expectLayoutToMatchBox("#k7", { x: 188, y: 605, width: 12, height: 12 });
    // `row-reverse`: o inicio do eixo principal e a direita
    scene.expectLayoutToMatchBox("#k8", { x: 188, y: 700, width: 12, height: 12 });
  });
}

layoutScene("macos");
layoutScene("android");
console.log("LAYOUT_ABS_FLEX_STATIC_POSITION_DONE");
