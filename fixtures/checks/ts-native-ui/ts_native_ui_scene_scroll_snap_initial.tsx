import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// CSS Scroll Snap 1: com `scroll-snap-type: y mandatory` o contêiner ja nasce encaixado (o Chrome mede
// `scrollTop` = ponto de snap mais proximo no PRIMEIRO layout, nao so depois de um gesto) e se
// reencaixa quando o conteudo muda de tamanho. O alinhamento e contra o snapport, o scrollport
// menos `scroll-padding`. Pontos de snap de um contêiner de rolagem ANINHADO pertencem a ele.
// Observado pela posicao dos marcadores no quadro (a rolagem sai do offset do estado). Valores
// medidos no Chrome na pagina `overflow-scroll` do comparador (scrollTop inicial = 10 - 8 = 2).
function initialSnap(mode: "scratch" | "incremental"): void {
  const env = {
    platform: "android" as const,
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference" as const,
    renderMode: mode,
    inset: 0,
    tolerance: 0,
  };

  // padding 10 + scroll-padding-top 8: o primeiro marcador (offset 10) alinha em 10 - 8 = 2.
  describeScene("ScrollSnapInitialPadding_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="sp-${mode}"><div id="m1" class="m"></div><div id="m2" class="m"></div><div id="m3" class="m"></div></div></div>`);
    scene.css(`
      #screen { width: 300px; }
      #sp-${mode} { width: 200px; height: 100px; padding: 10px 0; overflow: auto; scroll-snap-type: y mandatory; scroll-padding-top: 8px; }
      .m { height: 30px; margin-bottom: 10px; scroll-snap-align: start; }
    `);
    scene.expectLayout("#m1").toMatchBox({ x: 0, y: 8, width: 200, height: 30 });
    scene.expectLayout("#m2").toMatchBox({ x: 0, y: 48, width: 200, height: 30 });
  });

  // sem scroll-padding o ponto mais proximo de 0 e o proprio offset do marcador (10).
  describeScene("ScrollSnapInitialNoPadding_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="sn-${mode}"><div id="m1" class="m"></div><div id="m2" class="m"></div><div id="m3" class="m"></div></div></div>`);
    scene.css(`
      #screen { width: 300px; }
      #sn-${mode} { width: 200px; height: 100px; padding: 10px 0; overflow: auto; scroll-snap-type: y mandatory; }
      .m { height: 30px; margin-bottom: 10px; scroll-snap-align: start; }
    `);
    scene.expectLayout("#m1").toMatchBox({ x: 0, y: 0, width: 200, height: 30 });
    scene.expectLayout("#m2").toMatchBox({ x: 0, y: 40, width: 200, height: 30 });
  });

  // marcador DENTRO de um contêiner aninhado (sem snap) nao e ponto de snap do de fora.
  describeScene("ScrollSnapInitialNestedBoundary_" + mode, scene => {
    scene.env(env);
    scene.html(`<div id="screen"><div id="sb-${mode}"><div id="n"><div id="nm" class="m"></div></div><div id="m1" class="m"></div><div id="m2" class="m"></div></div></div>`);
    scene.css(`
      #screen { width: 300px; }
      #sb-${mode} { width: 200px; height: 100px; overflow: auto; scroll-snap-type: y mandatory; }
      #n { width: 150px; height: 40px; padding-top: 10px; overflow: auto; }
      .m { height: 30px; margin-bottom: 10px; scroll-snap-align: start; }
    `);
    // #n ocupa 50 (10 de padding + 40 de altura): #m1 em 50, #m2 em 90, e o maximo de rolagem e 30 (conteudo 130, scrollport 100),
    // entao o ponto mais proximo de 0 e o 30 (50 limitado ao maximo). Se #nm (offset 10 dentro de #n) contasse, o offset seria 10.
    scene.expectLayout("#m1").toMatchBox({ x: 0, y: 20, width: 200, height: 30 });
    scene.expectLayout("#m2").toMatchBox({ x: 0, y: 60, width: 200, height: 30 });
  });

  // o conteudo cresce acima dos marcadores: o contêiner reencaixa no ponto mais proximo do offset atual.
  describeScene("ScrollSnapResnapOnContentChange_" + mode, scene => {
    scene.env(env);
    const grown = signal<string>("small");
    const grow = (): void => { grown.set("big"); };
    scene.root(
      (): UINode => (
        <div id="screen">
          <div id="grow" onClick={grow} />
          <div id={"sr-" + mode}>
            <div id="pad" className={grown} />
            <div id="m1" className="m" />
            <div id="m2" className="m" />
            <div id="m3" className="m" />
          </div>
        </div>
      ),
    );
    scene.css(`
      #screen { width: 300px; }
      #grow { height: 10px; background-color: #aa0000; }
      #sr-${mode} { width: 200px; height: 100px; overflow: auto; scroll-snap-type: y mandatory; scroll-padding-top: 8px; }
      .small { height: 10px; }
      .big { height: 30px; }
      .m { height: 30px; margin-bottom: 10px; scroll-snap-align: start; }
    `);
    // #s em y=10; #m1 em 10 dentro do conteudo, snap em 10 - 8 = 2: o marcador fica em 10 + 10 - 2 = 18.
    scene.expectLayout("#m1").toMatchBox({ x: 0, y: 18, width: 200, height: 30 });
    scene.action("o conteudo acima cresce", action => {
      action.click("#grow");
      // #m1 passa para o offset 30; o ponto mais proximo de 2 e 30 - 8 = 22: o marcador continua em 10 + 30 - 22 = 18.
      action.expectLayout("#m1").toMatchBox({ x: 0, y: 18, width: 200, height: 30 });
    });
  });
}

initialSnap("scratch");
initialSnap("incremental");

console.log("TS_NATIVE_UI_SCENE_SCROLL_SNAP_INITIAL_DONE");
