import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, NTUI_INPUT_KEY_HOME } from "@meedwire/ts-native-ui-test/scene-api";

// COMPORTAMENTO PADRAO de um campo de texto quando o conteudo passa da largura.
//
// Um campo NAO cresce. Duas coisas tem que acontecer, e nenhuma acontecia:
//
// [1] O conteudo e RECORTADO no proprio campo. Sem isso o texto transborda por
//     cima do que estiver ao lado — num formulario, por cima do campo vizinho.
//
// [2] O campo ROLA para manter o CURSOR visivel. Sem isso o cursor sai da caixa e
//     a pessoa digita as cegas: media-se um campo de 120px e o cursor ia parar em
//     x=201.
describeScene("SceneInputOverflow", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    #campo { display: block; width: 120px; height: 32px; padding: 0; border: 0; background-color: #ffffff;
             color: #101010; font-size: 14px; }
  `);

  scene.root(() => (
    <div id="root">
      <input id="campo" />
    </div>
  ));

  scene.action("digitar alem da largura", action => {
    action.click("#campo");
    action.type("abcdefghijklmnopqrstuvwxyz0123456789");

    // [1] O conteudo do campo vive dentro de um recorte da largura do campo.
    action.expectPaint().toContainCommands([
      { op: "clipPushRect", x: 0, y: 0, width: 120, height: 32 },
    ]);

    // [2] O CURSOR fica dentro do campo, nao em x=201. Um pixel a menos que a
    // borda direita: o teto de rolagem inclui a largura do proprio cursor, senao
    // ele cai EM CIMA da borda e o recorte o corta — justo na posicao mais comum,
    // que e o fim do texto.
    action.expectPaint().toContainCommands([
      { op: "drawRect", x: 119, width: 1, height: 19, color: "#101010" },
    ]);

    // E o texto foi ROLADO para a esquerda para caber o fim.
    //
    // Sem `selector`: a assercao por seletor exige o comando DENTRO da caixa do
    // elemento, e um texto rolado comeca fora por definicao. A identidade aqui
    // vem do proprio conteudo.
    action.expectPaint().toContainCommands([
      { op: "drawText", text: "abcdefghijklmnopqrstuvwxyz0123456789", x: -143.453125 },
    ]);
  });

  // Voltar ao inicio traz o texto de volta: a rolagem acompanha o cursor nos DOIS
  // sentidos, nao so para frente.
  scene.action("home traz o texto de volta", action => {
    action.key(NTUI_INPUT_KEY_HOME);
    action.expectPaint().toContainCommands([
      { op: "drawText", text: "abcdefghijklmnopqrstuvwxyz0123456789", x: 0 },
      { op: "drawRect", x: 0, width: 1, height: 19, color: "#101010" },
    ]);
  });
});

console.log("SCENE_INPUT_OVERFLOW_DONE");
