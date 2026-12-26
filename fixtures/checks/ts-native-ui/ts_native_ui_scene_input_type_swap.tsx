import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// TROCAR o <input type=password> por um <input type=text> (mesmo id) -- o "olho" de mostrar a senha -- tem que mostrar o campo NOVO no
// mesmo quadro do clique. Achado do app de pedidos (MIGRACAO.md, achado 14): a marca "e senha" da chave do campo era gravada DEPOIS de o
// texto mostrado ser derivado, entao o quadro de cada clique saia com o tipo do clique ANTERIOR (o icone trocava e o campo ficava um
// passo atras; so o clique seguinte o alcancava). Aqui o texto digitado "abc" tem de alternar entre os marcadores e o valor, sem atraso.
const visible = signal<boolean>(false);

function toggle(): void {
  visible.set(!visible.get());
}

function Masked(): UINode {
  return <input id="senha" className="campo" type="password" />;
}

function Plain(): UINode {
  return <input id="senha" className="campo" type="text" />;
}

describeScene("SceneInputTypeSwap", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    .campo { display: block; width: 260px; height: 40px; padding: 0; border: 0; background-color: #ffffff; color: #101010; font-size: 14px; }
    #olho { display: block; width: 40px; height: 40px; background-color: #336699; }
  `);
  scene.root(() => (
    <div id="root">
      {visible.get() ? <Plain /> : <Masked />}
      <div id="olho" onClick={toggle} />
    </div>
  ));

  scene.action("digitar com a senha mascarada", action => {
    action.click("#senha");
    action.type("abc");
    action.expectPaint().toContainCommands([{ op: "drawText", selector: "#senha", text: "•••" }]);
  });
  scene.action("1o clique no olho: o campo mostra o valor NO MESMO quadro", action => {
    action.click("#olho");
    action.expectPaint().toContainCommands([{ op: "drawText", selector: "#senha", text: "abc" }]);
  });
  scene.action("2o clique no olho: volta aos marcadores", action => {
    action.click("#olho");
    action.expectPaint().toContainCommands([{ op: "drawText", selector: "#senha", text: "•••" }]);
  });
  scene.action("3o clique no olho: mostra de novo", action => {
    action.click("#olho");
    action.expectPaint().toContainCommands([{ op: "drawText", selector: "#senha", text: "abc" }]);
  });
});

console.log("SCENE_INPUT_TYPE_SWAP_DONE");
