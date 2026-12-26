import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Coluna que encolhe ao conteudo (item de linha flex) com filho flex ROW de altura explicita e largura auto:
// a largura da coluna e o max-content do filho (icone 18 + gap 6 + texto + gap 6 + icone 18 + padding 24 + borda 2), nunca os 26 dos insets.
const CSS = ".v{display:flex;flex-direction:column;align-items:stretch;flex-shrink:0;position:relative;min-width:0;min-height:0}.w{flex-direction:row;gap:8px;align-items:center;width:600px}.ww{flex-wrap:wrap}.p{height:44px;padding:0 12px;border:1px solid #ccc;flex-direction:row;align-items:center;gap:6px}.i{width:18px;height:18px;background-color:#f00}.o{width:50px;height:30px;background-color:#00f}";

function repro(name: string, wrap: boolean, rel: boolean): void {
  describeScene("FlexShrinkColumnRowChild" + name, scene => {
    scene.env({ platform: "macos", viewport: { width: 1366, height: 768, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.05 });
    scene.css(CSS);
    scene.root(() => (
      <div className={wrap ? "v w ww" : "v w"}>
        <div className={rel ? "v rel" : "v"}>
          <div id="p" className="v p"><div className="v i" /><div className="v i" /><div className="v i" /></div>
        </div>
        <div className="v o" />
      </div>
    ));
    scene.action("mede", action => {
      action.expectLayoutToMatchBox("#p", { x: 0, y: 0, width: 92, height: 46 });
    });
  });
}
repro("Plain", false, false);
repro("Rel", false, true);
repro("Wrap", true, false);
console.log("FLEX_SHRINK_COLUMN_ROW_CHILD_DONE");
