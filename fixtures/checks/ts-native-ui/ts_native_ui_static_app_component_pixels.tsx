import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { type UINode } from "@meedwire/ts-native-ui";

// App ESTATICO (nenhum signal lido) com componentes de funcao: o filho renderizado por `<Caixa />` pinta.
function CaixaVerde(): UINode {
  return <div id="verde" />;
}

describeScene("StaticAppComponent", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 120, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #tela { width: 240px; height: 120px; background-color: #ff0000; }
    #verde { width: 50px; height: 50px; background-color: #00ff00; }
  `);
  scene.root(() => (
    <div id="tela">
      <CaixaVerde />
    </div>
  ));
  scene.script("estatico", `
    size 240 120
    frame
    expect pixel 10 10 #00ff00ff
    expect pixel 100 100 #ff0000ff
    expect painted #verde
  `);
});
console.log("STATIC_APP_COMPONENT_DONE");
