import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromSmokeVisualAlignment(): void { push("/"); }

// Estilo inline (prop `style`) nao e suportado pelo runtime do ts-native-ui: era ignorado em silencio.
// Valores que estavam declarados inline: smoke-justify-flex-start, smoke-justify-center e
// smoke-justify-space-between com altura 84 e gap 10; smoke-align-stretch e smoke-align-self com
// altura 120 e gap 10; smoke-wrap-basic com altura 190, wrap, align-content space-between e gap 8;
// smoke-wrap-reverse-row com margin-top 10, altura 190, wrap-reverse, align-content space-evenly e gap 8.
// Mover para app.css quando o smoke for revisado.
export default function SmokeVisualAlignmentPage(): UINode {
  return (
    <section id="scene-smoke-visual-alignment" className="scene-panel">
      <div className="back-button" onClick={goBackFromSmokeVisualAlignment}>Back</div>
      <h2 className="scene-title">Smoke Visual Alignment</h2>
    <>
      <div className="section-stack">
        <div className="section" id="smoke-justify-align">
          <div className="section-label">justify-content: flex-start / center / space-between</div>
          <div id="smoke-justify-flex-start" className="flex-row justify-start">
            <div id="smoke-js-a" className="box blue">A</div>
            <div id="smoke-js-b" className="box blue">B</div>
            <div id="smoke-js-c" className="box blue">C</div>
          </div>
          <div id="smoke-justify-center" className="flex-row justify-center">
            <div id="smoke-jc-a" className="box blue">A</div>
            <div id="smoke-jc-b" className="box blue">B</div>
            <div id="smoke-jc-c" className="box blue">C</div>
          </div>
          <div id="smoke-justify-space-between" className="flex-row space-between">
            <div id="smoke-jsb-a" className="box blue">A</div>
            <div id="smoke-jsb-b" className="box blue">B</div>
            <div id="smoke-jsb-c" className="box blue">C</div>
          </div>
        </div>

        <div className="section" id="smoke-align-items">
          <div className="section-label">align-items: stretch / self overrides</div>
          <div id="smoke-align-stretch" className="flex-row items-stretch">
            <div id="smoke-as-a" className="box teal stretch-child">A</div>
            <div id="smoke-as-b" className="box teal stretch-child">B</div>
            <div id="smoke-as-c" className="box teal stretch-child">C</div>
          </div>
          <div id="smoke-align-self" className="flex-row align-center">
            <div id="smoke-al-start" className="box deep-orange align-start">start</div>
            <div id="smoke-al-mid" className="box deep-orange align-center-self">center</div>
            <div id="smoke-al-end" className="box deep-orange align-end">end</div>
          </div>
        </div>

        <div className="section" id="smoke-wrap-reverse">
          <div className="section-label">wrap + align-content + wrap-reverse</div>
          <div id="smoke-wrap-basic">
            <div id="smoke-wrap-a" className="box violet">1</div>
            <div id="smoke-wrap-b" className="box violet">2</div>
            <div id="smoke-wrap-c" className="box violet">3</div>
            <div id="smoke-wrap-d" className="box violet">4</div>
            <div id="smoke-wrap-e" className="box violet">5</div>
            <div id="smoke-wrap-f" className="box violet">6</div>
          </div>
          <div id="smoke-wrap-reverse-row">
            <div id="smoke-wrapr-a" className="box violet">R1</div>
            <div id="smoke-wrapr-b" className="box violet">R2</div>
            <div id="smoke-wrapr-c" className="box violet">R3</div>
            <div id="smoke-wrapr-d" className="box violet">R4</div>
            <div id="smoke-wrapr-e" className="box violet">R5</div>
            <div id="smoke-wrapr-f" className="box violet">R6</div>
          </div>
        </div>
      </div>
      <div className="todo-note">Smoke canary scene used only in automated visual mode.</div>
    </>
    </section>
  );
}
