import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene, NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT } from "@meedwire/ts-native-ui-test/scene-api";

// O que se DIGITA tem que APARECER.
//
// O nucleo de edicao ja e gateado sozinho (ts_native_ui_web_text_editing_core);
// esta cena fecha o outro lado: que o texto do buffer chega ao comando de desenho.
// Sem isto, o modelo de edicao pode estar perfeito e a tela nao mexer — que e
// exatamente o modo de falha que este projeto ja teve com scroll.
describeScene("SceneInputTyping", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 200, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: block; width: 300px; height: 200px; background-color: #050505; }
    #campo { display: block; width: 260px; height: 40px; padding: 0; border: 0; background-color: #ffffff;
             color: #101010; font-size: 14px; }
    /* Campo VAZIO e sem placeholder: nao emite comando de texto nenhum. E o
       estado mais comum de todos — o campo recem-clicado. */
    #vazio { display: block; width: 260px; height: 40px; padding: 0; border: 0; background-color: #fafafa;
             color: #202020; font-size: 14px; }
  `);

  scene.root(() => (
    <div id="root">
      <input id="campo" placeholder="digite aqui" />
      <input id="vazio" />
    </div>
  ));

  // Vazio: o campo mostra o placeholder, que participa do layout como o valor.
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#campo", text: "digite aqui" },
  ]);

  // Clicar no campo FOCA — caminho de dispatch real, o mesmo do toque no aparelho.
  scene.action("focar e digitar", action => {
    action.click("#campo");
    action.type("ola");
    // O texto digitado substitui o placeholder no comando de desenho.
    action.expectPaint().toContainCommands([
      { op: "drawText", selector: "#campo", text: "ola" },
    ]);
  });

  scene.action("apagar uma letra", action => {
    action.key(NTUI_INPUT_KEY_BACKSPACE);
    action.expectPaint().toContainCommands([
      { op: "drawText", selector: "#campo", text: "ol" },
    ]);
  });

  // O CURSOR tem que aparecer, e tem que ANDAR. Sem ele o campo aceita tecla e
  // nao mostra onde voce esta — nao da para saber se o foco pegou.
  scene.action("cursor anda com o texto", action => {
    // No fim de "ol" o cursor esta DEPOIS das duas letras. Exigir apenas "existe
    // um cursor" nao provaria nada: passaria tambem com o cursor grudado na
    // origem. O que prova e a AUSENCIA dele em x=0 aqui.
    action.expectPaint().toContainCommands([
      { op: "drawRect", width: 1, height: 19, color: "#101010" },
    ]);
    action.expectPaint().notToContainCommands([
      { op: "drawRect", x: 0, width: 1, height: 19, color: "#101010" },
    ]);

    action.key(NTUI_INPUT_KEY_HOME);
    // Em casa: encostado na borda esquerda do conteudo do campo.
    action.expectPaint().toContainCommands([
      { op: "drawRect", x: 0, width: 1, height: 19, color: "#101010" },
    ]);
  });

  // A SELECAO tem que APARECER. Sem realce o usuario seleciona e nao ve nada — e
  // nao ha como saber o que backspace vai apagar.
  scene.action("selecao aparece na tela", action => {
    action.click("#campo");
    action.type("ola");
    action.key(NTUI_INPUT_KEY_HOME);
    action.keyWithModifiers(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
    action.keyWithModifiers(NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_MOD_SHIFT);
    // Realce dos dois primeiros caracteres, na cor do texto com alfa (largura subpixel de "ol" = 11,484375, o 11,48 do Chrome).
    // e exigida: um realce de largura zero nao pinta nada, e sem esta exigencia a
    // assercao passaria com o retangulo colapsado do formato fixo.
    action.expectPaint().toContainCommands([
      { op: "drawRect", x: 0, width: 11.484375, color: "#3390ff59" },
    ]);
  });

  // Sem selecao NAO pode sobrar realce na tela.
  //
  // Todo <input> emite um bloco de QUATRO comandos de tamanho fixo (selecao,
  // texto, sublinhado do IME, cursor) — e o formato fixo que permite reescrever
  // uma tecla no lugar em vez de refazer a tela. Entao "o realce sumiu" nao e
  // "nao ha comando": e "o comando tem largura ZERO". Exigir a ausencia do
  // comando testaria o formato interno, nao o que aparece na tela.
  scene.action("realce some ao colapsar", action => {
    action.key(NTUI_INPUT_KEY_RIGHT);
    action.expectPaint().notToContainCommands([{ op: "drawRect", color: "#3390ff59" }]);
  });

  // CAMPO VAZIO focado: o cursor tem que existir mesmo sem nenhum texto.
  //
  // A ALTURA e exigida de proposito: o cursor acompanha o TEXTO (uma em,
  // apoiada na linha de base), NAO a caixa de linha. Com a caixa de linha ele
  // vira uma barra do tamanho do campo num campo alto com padding. O
  // desenho do cursor vive no bloco de emissao de TEXTO, que nao roda quando o
  // campo esta vazio — sem tratamento proprio, o campo recem-clicado fica sem
  // cursor e o usuario nao sabe se o foco pegou.
  scene.action("campo vazio focado tem cursor", action => {
    action.click("#vazio");
    action.expectPaint().toContainCommands([
      { op: "drawRect", x: 0, y: 51, width: 1, height: 19, color: "#202020" },
    ]);
  });
});

console.log("SCENE_INPUT_TYPING_DONE");
