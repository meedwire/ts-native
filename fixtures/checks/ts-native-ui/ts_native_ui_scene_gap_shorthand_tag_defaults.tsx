import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// REGRESSAO: o shorthand `gap` sumia em toda tag SEM entrada em tag-defaults.
//
// `getDefaultParsedValues` devolvia duas FORMAS de objeto diferentes da mesma funcao:
// o proprio `baseDefaultValues` (literal estatico) quando a tag nao tinha defaults, e o
// objeto montado por `mergeDefaultValues` quando tinha. O acesso `defaults.gap` no
// renderer lia entao um slot pela forma errada, e o shorthand `gap` virava 0 em
// <section>, <main> e qualquer outra tag fora de div/span/h1-h6/input — enquanto
// `row-gap`/`column-gap` (que nao passam pelo mesmo caminho) funcionavam.
//
// Sintoma no app: lista de cartoes com `gap: 10px` renderizando os cartoes colados.
// Esta cena cobre as duas tags E as duas formas de declarar, para o proximo refactor
// dos defaults nao reintroduzir a divergencia de forma.
describeScene("SceneGapShorthandTagDefaults", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 200, height: 240, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0.5,
  });

  scene.css(`
    #root { display: flex; flex-direction: column; width: 200px; height: 240px; background-color: #050505; }
    .col-gap { display: flex; flex-direction: column; width: 100%; gap: 10px; }
    .col-rowgap { display: flex; flex-direction: column; width: 100%; row-gap: 10px; }
    .row-gap { display: flex; flex-direction: row; width: 100%; height: 40px; gap: 10px; }
    .cell { display: block; width: 40px; height: 20px; background-color: #151515; }
  `);

  scene.root(() => (
    <div id="root">
      <div id="d-col" className="col-gap">
        <span id="d1" className="cell" />
        <span id="d2" className="cell" />
      </div>
      <section id="s-col" className="col-gap">
        <span id="s1" className="cell" />
        <span id="s2" className="cell" />
      </section>
      <main id="m-col" className="col-rowgap">
        <span id="m1" className="cell" />
        <span id="m2" className="cell" />
      </main>
      <section id="s-row" className="row-gap">
        <span id="r1" className="cell" />
        <span id="r2" className="cell" />
      </section>
    </div>
  ));

  // <div>: tag COM defaults — sempre funcionou.
  scene.expectLayout("#d1").toMatchBox({ x: 0, y: 0, width: 40, height: 20 });
  scene.expectLayout("#d2").toMatchBox({ x: 0, y: 30, width: 40, height: 20 });

  // <section>: tag SEM defaults — aqui o shorthand `gap` era descartado (y=20).
  scene.expectLayout("#s1").toMatchBox({ x: 0, y: 50, width: 40, height: 20 });
  scene.expectLayout("#s2").toMatchBox({ x: 0, y: 80, width: 40, height: 20 });

  // <main> com o LONGHAND: era o unico caminho que ja funcionava sem defaults.
  scene.expectLayout("#m1").toMatchBox({ x: 0, y: 100, width: 40, height: 20 });
  scene.expectLayout("#m2").toMatchBox({ x: 0, y: 130, width: 40, height: 20 });

  // Mesmo defeito no eixo principal horizontal.
  scene.expectLayout("#r1").toMatchBox({ x: 0, y: 150, width: 40, height: 20 });
  scene.expectLayout("#r2").toMatchBox({ x: 50, y: 150, width: 40, height: 20 });
});

console.log("SCENE_GAP_SHORTHAND_TAG_DEFAULTS_DONE");
