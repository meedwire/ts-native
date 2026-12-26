import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromFlexLayout(): void { push("/"); }

export default function FlexLayoutPage(): UINode {
  return (
    <section id="scene-flex-layout" className="scene-panel">
      <div className="back-button" onClick={goBackFromFlexLayout}>Back</div>
      <h2 className="scene-title">Flex Layout Tests (90% coverage)</h2>
    <>
      <div className="section-stack">
        <div className="section">
          <div className="section-label">justify-content: flex-start</div>
          <div className="flex-row justify-start align-center">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">justify-content: center</div>
          <div className="flex-row justify-center align-center">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">justify-content: flex-end</div>
          <div className="flex-row justify-end align-center">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">justify-content: space-between</div>
          <div className="flex-row space-between">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">justify-content: space-around</div>
          <div className="flex-row space-around align-center">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">justify-content: space-evenly</div>
          <div className="flex-row space-evenly align-center">
            <div className="box blue">1</div>
            <div className="box blue">2</div>
            <div className="box blue">3</div>
          </div>
        </div>
      </div>
      <div className="section-stack">
        <div className="section">
          <div className="section-label">align-items: stretch</div>
          <div className="flex-row items-stretch tall">
            <div className="box teal stretch-child">A</div>
            <div className="box teal stretch-child">B</div>
            <div className="box teal stretch-child">C</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">align-items: flex-start</div>
          <div className="flex-row items-start tall">
            <div className="box teal small">A</div>
            <div className="box teal medium">B</div>
            <div className="box teal large">C</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">align-items: center</div>
          <div className="flex-row align-center tall">
            <div className="box teal small">A</div>
            <div className="box teal medium">B</div>
            <div className="box teal large">C</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">align-items: flex-end</div>
          <div className="flex-row items-end tall">
            <div className="box teal small">A</div>
            <div className="box teal medium">B</div>
            <div className="box teal large">C</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">align-self override</div>
          <div className="flex-row align-center tall">
            <div className="box deep-orange align-start">start</div>
            <div className="box deep-orange align-center-self">center</div>
            <div className="box deep-orange align-end">end</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">flex-grow / shrink / basis</div>
          <div className="flex-row grow-row">
            <div className="box brown grow-one">grow 1</div>
            <div className="box brown grow-two">grow 2</div>
            <div className="box brown fixed">fixed</div>
          </div>
        </div>
      </div>
      <div className="section-stack">
        <div className="section">
          <div className="section-label">flex-wrap + align-content</div>
          <div className="flex-row wrap-row">
            <div className="box violet">1</div>
            <div className="box violet">2</div>
            <div className="box violet">3</div>
            <div className="box violet">4</div>
            <div className="box violet">5</div>
            <div className="box violet">6</div>
            <div className="box violet">7</div>
            <div className="box violet">8</div>
            <div className="box violet">9</div>
            <div className="box violet">10</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">order</div>
          <div className="flex-row order-row">
            <div className="box gray order-zero">0</div>
            <div className="box gray order-negative">-1</div>
            <div className="box gray order-positive">1</div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">nested flex</div>
          <div className="flex-row nested-row">
            <div className="box deep-orange auto-height">L</div>
            <div className="nested-column">
              <div className="box deep-orange nested-item">Top</div>
              <div className="box deep-orange nested-item">Mid</div>
              <div className="box deep-orange nested-item">Bot</div>
            </div>
          </div>
        </div>
        <div className="section">
          <div className="section-label">margin-left: auto</div>
          <div className="flex-row auto-margin-row">
            <div className="box yellow">Left</div>
            <div className="box yellow">Mid</div>
            <div className="box yellow auto-margin-item">Auto</div>
          </div>
        </div>
      </div>
    </>
    </section>
  );
}

export { FlexLayoutPage };
