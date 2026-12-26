import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// `<img>` absoluto com `width: auto` usa a largura intrinseca (CSS 2.1 10.3.8 -> 10.3.2, elemento substituido): com `height`
// definido a largura e a altura * a proporcao (100x150 em 300 de altura = 200), e `right: 0` a coloca em x = 100. Sem `height`,
// a largura e a intrinseca (100). Com `width` explicito nada muda. Medido no Chrome (KNOWN_ISSUES 328, item 2).
function layoutScene(platform: "macos" | "android"): void {
  describeScene("LayoutAbsImgIntrinsicWidth-" + platform, scene => {
    scene.env({ platform, viewport: { width: 300, height: 300, density: 1 }, backend: "software-reference", inset: 0 });
    scene.css(`
      .box { position: relative; width: 300px; height: 300px; overflow: hidden; }
      #a { position: absolute; top: 0px; right: 0px; bottom: 0px; height: 100%; }
      #b { position: absolute; top: 10px; left: 10px; }
      #c { position: absolute; top: 0px; right: 0px; width: 40px; }
      #d { position: absolute; top: 0px; left: 0px; height: 60px; }
    `);
    scene.assets({ "a.png": fixture.image({ width: 100, height: 150, fill: "#808080" }) });
    scene.root(() => (
      <div id="box" className="box">
        <img id="a" src="a.png" alt="" />
        <img id="b" src="a.png" alt="" />
        <img id="c" src="a.png" alt="" />
        <img id="d" src="a.png" alt="" />
      </div>
    ));
    scene.expectLayoutToMatchBox("#a", { x: 100, y: 0, width: 200, height: 300 });
    scene.expectLayoutToMatchBox("#b", { x: 10, y: 10, width: 100, height: 150 });
    scene.expectLayoutToMatchBox("#c", { x: 260, y: 0, width: 40, height: 60 });
    scene.expectLayoutToMatchBox("#d", { x: 0, y: 0, width: 40, height: 60 });
  });
}

layoutScene("macos");
layoutScene("android");
console.log("LAYOUT_ABS_IMG_INTRINSIC_WIDTH_DONE");
