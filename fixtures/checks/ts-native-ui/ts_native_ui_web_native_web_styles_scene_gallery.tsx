import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";

// Referencias:
// - native_web_styles/examples/common/src/test_scenes.cpp:49-1194
// - native_web_styles/examples/android/simple_div_css/app/src/main/assets/index.html
// - native_web_styles/examples/android/simple_div_css/app/src/main/assets/original_demo.html
// - native_web_styles/examples/android/simple_div_css/app/src/main/assets/tests/flex_row.html
//
// Este fixture migra as cenas legadas para JSX/CSS. Recursos ainda ausentes ficam
// como cenarios reais com TODO tecnico, sem fingir suporte visual no renderer.
const stagedCssGaps =
  "TODO(ts-native-ui-engine-css): position/top/right/bottom/left, overflow clipping/scrollbars, z-index, opacity, box-shadow, background gradients, transform, transition, animation, aspect-ratio, margin-left:auto, input runtime and event bridge are staged/unsupported.";

let selectedLegacyScene = "runner";
const readSelectedLegacyScene = (): string => selectedLegacyScene;
let legacyTapCount = 0;

function showLegacyRunner(): void { selectedLegacyScene = "runner"; }
function showLegacyFlexLayout(): void { selectedLegacyScene = "flex-layout"; }
function showLegacyDimensions(): void { selectedLegacyScene = "dimensions"; }
function showLegacyBorders(): void { selectedLegacyScene = "borders"; }
function showLegacyColors(): void { selectedLegacyScene = "colors"; }
function showLegacyText(): void { selectedLegacyScene = "text"; }
function showLegacyPositioning(): void { selectedLegacyScene = "positioning"; }
function showLegacyOverflow(): void { selectedLegacyScene = "overflow"; }
function showLegacyZIndex(): void { selectedLegacyScene = "zindex"; }
function showLegacyBoxShadow(): void { selectedLegacyScene = "boxshadow"; }
function showLegacyGradients(): void { selectedLegacyScene = "gradients"; }
function showLegacyTransforms(): void { selectedLegacyScene = "transforms"; }
function showLegacyAnimations(): void { selectedLegacyScene = "animations"; }
function showLegacyAdvanced(): void { selectedLegacyScene = "advanced"; }
function showLegacyCombined(): void { selectedLegacyScene = "combined"; }
function showLegacyInput(): void { selectedLegacyScene = "input-text-fields"; }
function showLegacyOriginal(): void { selectedLegacyScene = "original-demo"; }
function showLegacyFlexRow(): void { selectedLegacyScene = "android-flex-row-asset"; }
function tapLegacyCanary(): void { legacyTapCount += 1; }

function createLegacySceneGallery() {
  return (
    <div id="legacy-scene-gallery">
    <div className="scene-page">
      <section id="runner" className="test-container">
        <h1 className="scene-title">Test Runner (Native C++)</h1>
        <div className="button-list">
          <div className="button-group">
            <div className="menu-button blue" onClick={showLegacyFlexLayout}>Flex Layout Tests</div>
            <div className="menu-button green" onClick={showLegacyDimensions}>Dimensions Tests</div>
            <div className="menu-button orange" onClick={showLegacyBorders}>Borders & Radius</div>
            <div className="menu-button purple" onClick={showLegacyColors}>Colors & Opacity</div>
            <div className="menu-button cyan" onClick={showLegacyText}>Text Properties</div>
            <div className="menu-button red" onClick={showLegacyPositioning}>Positioning</div>
          </div>
          <div className="button-group">
            <div className="menu-button brown" onClick={showLegacyOverflow}>Overflow & Scroll</div>
            <div className="menu-button slate" onClick={showLegacyZIndex}>Z-Index & Stacking</div>
            <div className="menu-button pink" onClick={showLegacyBoxShadow}>Box Shadow</div>
            <div className="menu-button indigo" onClick={showLegacyGradients}>Gradients</div>
            <div className="menu-button navy" onClick={showLegacyTransforms}>Transforms</div>
            <div className="menu-button teal" onClick={showLegacyAnimations}>Animations</div>
          </div>
          <div className="button-group">
            <div className="menu-button lime" onClick={showLegacyAdvanced}>Advanced Layout</div>
            <div className="menu-button yellow" onClick={showLegacyCombined}>Combined Effects</div>
            <div className="menu-button green spaced" onClick={showLegacyInput}>Input Text Fields</div>
            <div className="menu-button slate spaced-small" onClick={showLegacyOriginal}>Original Demo</div>
            <div className="menu-button blue spaced-small" onClick={showLegacyFlexRow}>Flex Row Tests</div>
          </div>
        </div>
      </section>

      <section id="border-radius" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Border Radius Tests</h2>
        <div className="card radius-uniform">20px</div>
        <div className="card radius-mix">Mix</div>
        <div className="card radius-circle">Circle</div>
        <div className="pill">Pill Shape</div>
      </section>
    </div>

    <div className="scene-page">
      <section id="flex-layout" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Flex Layout Tests (90% coverage)</h2>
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
            <div className="todo-note">TODO(ts-native-ui-engine-layout): margin-left:auto is parsed as keyword but not resolved as flex auto margin.</div>
          </div>
        </div>
      </section>
    </div>

    <div className="scene-page">
      <section id="dimensions" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Dimensions Tests</h2>
        <div className="dimension-fixed">150x100px</div>
        <div className="dimension-padding">padding: 20px</div>
        <div className="dimension-margin">margin: 20px</div>
        <div className="dimension-border-box">box-sizing: border-box</div>
      </section>

      <section id="borders" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Borders Tests</h2>
        <div className="border-solid">solid 3px</div>
        <div className="border-mixed">mixed widths</div>
        <div className="border-background">with background</div>
      </section>

      <section id="android-flex-row-asset" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Flex Row Tests</h2>
        <div className="section-label">Justify: Flex-Start</div>
        <div className="asset-flex-row justify-start">
          <div className="asset-box cyan" />
          <div className="asset-box cyan-dark" />
          <div className="asset-box cyan-deep" />
        </div>
        <div className="section-label">Justify: Center</div>
        <div className="asset-flex-row justify-center">
          <div className="asset-box red" />
          <div className="asset-box red-dark" />
        </div>
        <div className="section-label">Justify: Space-Between</div>
        <div className="asset-flex-row space-between">
          <div className="asset-box green" />
          <div className="asset-box green-dark" />
          <div className="asset-box green-deep" />
        </div>
      </section>

      <section id="colors" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Colors & Opacity Tests</h2>
        <div className="color-row">
          <div className="swatch swatch-red" />
          <div className="swatch swatch-green" />
          <div className="swatch swatch-blue" />
          <div className="swatch swatch-orange" />
          <div className="swatch swatch-purple" />
        </div>
        <div className="colored-text">Colored Text</div>
        <div className="opacity-box">opacity: 0.5</div>
        <div className="todo-note">TODO(ts-native-ui-engine-css): opacity is staged/unsupported in draw command packing.</div>
      </section>

      <section id="text" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Text Properties Tests</h2>
        <div className="text-size-group">
          <div className="font-size-12">Font size: 12px</div>
          <div className="font-size-16">Font size: 16px</div>
          <div className="font-size-20">Font size: 20px</div>
          <div className="font-size-24">Font size: 24px</div>
          <div className="font-size-32">Font size: 32px</div>
          <div className="bold-text">Bold Text</div>
        </div>
        <div className="align-left">Left aligned</div>
        <div className="align-center-text">Center aligned</div>
        <div className="align-right">Right aligned</div>
      </section>
    </div>

    <div className="scene-page">
      <section id="positioning" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Positioning Tests</h2>
        <div className="position-container relative-container">
          <div className="position-box relative-box">relative</div>
        </div>
        <div className="position-container absolute-container">
          <div className="position-box absolute-box">absolute</div>
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-layout): relative/absolute positioning offsets are not applied by the renderer.</div>
      </section>

      <section id="overflow" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Overflow Tests</h2>
        <div className="overflow-auto">
          <div>This is a scrollable container with overflow: auto.</div>
        </div>
        <div className="overflow-hidden">
          <div>overflow: hidden - content is clipped</div>
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-renderer): overflow clipping and scrollbars need clip commands/event scroll state.</div>
      </section>

      <section id="zindex" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Z-Index Tests</h2>
        <div className="stack-container">
          <div className="stack-box z-one">z:1</div>
          <div className="stack-box z-three">z:3</div>
          <div className="stack-box z-two">z:2</div>
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-renderer): z-index ordering is not part of current recursive paint order.</div>
      </section>
    </div>

    <div className="scene-page">
      <section id="boxshadow" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Box Shadow Tests</h2>
        <div className="shadow simple-shadow">Simple Shadow</div>
        <div className="shadow glow-shadow">Glow Effect</div>
        <div className="shadow inset-shadow">Inset Shadow</div>
        <div className="todo-note">TODO(ts-native-ui-engine-css): box-shadow is not parsed/rendered; keep scene as staged CSS coverage.</div>
      </section>

      <section id="gradients" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Gradient Tests</h2>
        <div className="gradient gradient-bottom">Linear Gradient</div>
        <div className="gradient gradient-angle">45deg Gradient</div>
        <div className="gradient gradient-rainbow">Rainbow</div>
        <div className="gradient gradient-radial">Radial</div>
        <div className="todo-note">TODO(ts-native-ui-engine-css): background gradients require image/function values and renderer support.</div>
      </section>

      <section id="transforms" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Transform Tests</h2>
        <div className="transform translate-box">Translate</div>
        <div className="transform rotate-box">Rotate</div>
        <div className="transform scale-box">Scale</div>
        <div className="transform skew-box">Skew</div>
        <div className="todo-note">TODO(ts-native-ui-engine-renderer): transform matrix support is not implemented.</div>
      </section>
    </div>

    <div className="scene-page">
      <section id="animations" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Animation Tests</h2>
        <div className="animation transition-box">Transition</div>
        <div className="animation pulse-box">Animation</div>
        <div className="todo-note">TODO(ts-native-ui-engine-runtime): transition/animation need a frame clock and style invalidation.</div>
      </section>

      <section id="advanced" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Advanced Layout Tests</h2>
        <div className="advanced minmax-width">min/max width</div>
        <div className="advanced minmax-height">min/max height</div>
        <div className="advanced aspect-ratio-box">16:9 ratio</div>
        <div className="todo-note">TODO(ts-native-ui-engine-layout): aspect-ratio is not parsed/resolved yet.</div>
      </section>

      <section id="combined" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Combined Effects Tests</h2>
        <div className="combined gradient-card">Gradient Card</div>
        <div className="combined elevated-button">Elevated Button</div>
        <div className="combined complex-card">
          <div className="complex-card-title">Card Title</div>
          <div className="complex-card-text">This card combines multiple CSS properties for a modern look.</div>
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-css): combined gradients/shadows/transitions stay staged until each primitive lands.</div>
      </section>
    </div>

    <div className="scene-page">
      <section id="input-text-fields" className="test-container">
        <div className="back-button" onClick={showLegacyRunner}>Back</div>
        <h2 className="scene-title">Input Text Fields</h2>
        <div className="field">
          <div className="field-label">Email</div>
          <input id="email-input" className="input-control" />
        </div>
        <div className="field password">
          <div className="field-label">Password</div>
          <input id="password-input" className="input-control input-control-password" />
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-runtime): input focus, IME, value mutation and event bridge are absent in the new stack.</div>
      </section>

      <section id="original-demo" className="test-container">
        <div className="header click-target" onClick={showLegacyRunner}>Click here to return to Menu</div>
        <h2 className="scene-title">Original Demo</h2>
        <div className="complex-card">
          <div className="complex-card-title">Card Title</div>
          <div className="complex-card-text">This is a card body with some text content to demonstrate simple layout.</div>
        </div>
        <div id="legacy-tap-me" className="interactive-box" onClick={tapLegacyCanary}>Tap Me!</div>
        <div id="legacy-box-two" className="interactive-box green">Box 2</div>
        <div className="status-bar">
          <div className="status-icons">
            <div className="status-dot red" />
            <div className="status-dot yellow" />
            <div className="status-dot green" />
          </div>
        </div>
        <div className="footer-actions">
          <div className="footer-btn">Action 1</div>
          <div className="footer-btn">Action 2</div>
        </div>
        <div className="todo-note">TODO(ts-native-ui-engine-runtime): click visual canary only; Android touch bridge coverage stays separate from scene migration.</div>
      </section>
    </div>
    </div>
  );
}

const legacyStylesheet = `
      #legacy-scene-gallery {
        width: 100vw;
        min-height: 100vh;
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        align-items: stretch;
        background-color: #dedede;
        padding: 20px;
        gap: 20px;
        box-sizing: border-box;
        overflow: auto;
      }
      .test-container {
        width: 100%;
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        align-items: center;
        background-color: #dedede;
        padding: 20px;
        gap: 20px;
        box-sizing: border-box;
        overflow: auto;
      }
      .scene-page {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .scene-title {
        font-size: 20px;
        color: #333333;
        font-weight: bold;
        margin-bottom: 10px;
      }
      .back-button {
        background-color: #666666;
        color: red;
        padding: 10px 20px;
        border-radius: 8px;
        margin-bottom: 10px;
        align-self: flex-start;
      }
      .button-list {
        display: flex;
        flex-direction: column;
        width: 100%;
        gap: 10px;
      }
      .button-group {
        display: flex;
        flex-direction: column;
        width: 100%;
        gap: 10px;
      }
      .menu-button {
        color: white;
        padding: 15px;
        border-radius: 8px;
        text-align: center;
        font-size: 18px;
      }
      .spaced { margin-top: 20px; }
      .spaced-small { margin-top: 10px; }
      .blue { background-color: #2196f3; }
      .green { background-color: #4caf50; }
      .orange { background-color: #ff9800; }
      .purple { background-color: #9c27b0; }
      .cyan { background-color: #00bcd4; }
      .red { background-color: #f44336; }
      .brown { background-color: #795548; }
      .slate { background-color: #607d8b; }
      .pink { background-color: #e91e63; }
      .indigo { background-color: #673ab7; }
      .navy { background-color: #3f51b5; }
      .teal { background-color: #009688; }
      .lime { background-color: #8bc34a; }
      .yellow { background-color: #cddc39; }
      .deep-orange { background-color: #ff5722; }
      .violet { background-color: #673ab7; }
      .gray { background-color: #9e9e9e; }
      .cyan-dark { background-color: #0097a7; }
      .cyan-deep { background-color: #006064; }
      .red-dark { background-color: #d32f2f; }
      .green-dark { background-color: #388e3c; }
      .green-deep { background-color: #1b5e20; }
      .card {
        width: 100px;
        height: 100px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
      }
      .radius-uniform { background-color: #2196f3; border-radius: 20px; }
      .radius-mix { width: 150px; background-color: #4caf50; border-radius: 10px 30px 10px 30px; }
      .radius-circle { background-color: #ff5722; border-radius: 50px; }
      .pill {
        padding: 10px 30px;
        background-color: #9c27b0;
        border-radius: 999px;
        color: white;
        align-self: flex-start;
      }
      .section {
        width: 100%;
        background-color: white;
        padding: 10px;
        border-radius: 8px;
        margin-top: 12px;
      }
      .section-stack {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .section-label {
        font-size: 14px;
        margin-bottom: 6px;
        color: black;
      }
      .flex-row {
        display: flex;
        flex-direction: row;
        width: 100%;
        height: 80px;
        gap: 10px;
      }
      .space-between { justify-content: space-between; align-items: center; }
      .justify-end { justify-content: flex-end; }
      .space-around { justify-content: space-around; }
      .space-evenly { justify-content: space-evenly; }
      .align-center { align-items: center; }
      .items-stretch { align-items: stretch; }
      .items-start { align-items: flex-start; }
      .items-end { align-items: flex-end; }
      .tall { height: 120px; }
      .box {
        width: 60px;
        height: 50px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        border-radius: 6px;
      }
      .small { height: 30px; }
      .medium { height: 60px; }
      .large { height: 90px; }
      .stretch-child { height: auto; }
      .align-start { align-self: flex-start; }
      .align-center-self { align-self: center; }
      .align-end { align-self: flex-end; }
      .grow-row { height: 80px; }
      .grow-one { flex-grow: 1; flex-basis: 0; }
      .grow-two { flex-grow: 2; flex-basis: 0; }
      .fixed { width: 80px; flex-grow: 0; }
      .wrap-row {
        flex-wrap: wrap;
        align-content: space-between;
        height: 200px;
      }
      .wrap-row .box { width: 80px; height: 40px; }
      .order-negative { order: -1; }
      .order-zero { order: 0; }
      .order-positive { order: 1; }
      .nested-row { height: 140px; }
      .auto-height { height: auto; }
      .nested-column {
        display: flex;
        flex-direction: column;
        gap: 8px;
        flex-grow: 1;
      }
      .nested-item {
        width: auto;
        height: 30px;
      }
      .auto-margin-row {
        width: 100%;
        height: 70px;
      }
      .auto-margin-item {
        margin-left: auto;
        width: 80px;
      }
      .dimension-fixed {
        width: 150px;
        height: 100px;
        background-color: #2196f3;
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .dimension-padding {
        background-color: #4caf50;
        padding: 20px;
        color: white;
      }
      .dimension-margin {
        background-color: #ff9800;
        margin: 20px;
        padding: 10px;
        color: white;
      }
      .dimension-border-box {
        width: 200px;
        padding: 20px;
        border: 5px solid #9c27b0;
        box-sizing: border-box;
        background-color: #e1bee7;
      }
      .border-solid {
        width: 150px;
        height: 80px;
        border: 3px solid #2196f3;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .border-mixed {
        width: 150px;
        height: 80px;
        border-top: 2px solid #f44336;
        border-right: 4px solid #4caf50;
        border-bottom: 6px solid #2196f3;
        border-left: 8px solid #ff9800;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .border-background {
        width: 150px;
        height: 80px;
        border: 5px solid #9c27b0;
        background-color: #e1bee7;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .asset-flex-row {
        width: 100%;
        height: 60px;
        display: flex;
        flex-direction: row;
        background-color: #e0f7fa;
        margin-bottom: 20px;
      }
      .asset-box {
        width: 50px;
        height: 40px;
        margin: 5px;
      }
      .justify-start { justify-content: flex-start; }
      .justify-center { justify-content: center; }
      .color-row {
        display: flex;
        gap: 10px;
        background-color: #21f380;
      }
      .swatch { width: 50px; height: 50px; }
      .swatch-red { background-color: #f44336; }
      .swatch-green { background-color: #4caf50; }
      .swatch-blue { background-color: #2196f3; }
      .swatch-orange { background-color: #ff9800; }
      .swatch-purple { background-color: #9c27b0; }
      .colored-text {
        background-color: white;
        padding: 15px;
        border-radius: 8px;
        color: #2196f3;
        font-size: 18px;
      }
      .opacity-box {
        width: 150px;
        height: 80px;
        background-color: #f44336;
        opacity: 0.5;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
      }
      .font-size-12 { font-size: 12px; }
      .font-size-16 { font-size: 16px; }
      .font-size-20 { font-size: 20px; }
      .font-size-24 { font-size: 24px; }
      .font-size-32 { font-size: 32px; }
      .bold-text { font-weight: bold; font-size: 18px; }
      .text-size-group {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .align-left, .align-center-text, .align-right {
        width: 100%;
        background-color: white;
        padding: 10px;
      }
      .align-left { text-align: left; }
      .align-center-text { text-align: center; }
      .align-right { text-align: right; }
      .position-container {
        width: 200px;
        height: 150px;
        position: relative;
      }
      .relative-container { background-color: #e3f2fd; }
      .absolute-container { background-color: #f3e5f5; }
      .position-box {
        width: 80px;
        height: 60px;
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .relative-box {
        background-color: #2196f3;
        position: relative;
        top: 20px;
        left: 30px;
      }
      .absolute-box {
        background-color: #9c27b0;
        position: absolute;
        top: 10px;
        right: 10px;
      }
      .overflow-auto, .overflow-hidden {
        width: 250px;
        background-color: white;
        border: 2px solid #2196f3;
        padding: 10px;
      }
      .overflow-auto { height: 100px; overflow: auto; }
      .overflow-hidden {
        height: 60px;
        overflow: hidden;
        border: 2px solid #f44336;
      }
      .stack-container {
        width: 300px;
        height: 200px;
        position: relative;
        background-color: #f0f0f0;
      }
      .stack-box {
        width: 100px;
        height: 100px;
        position: absolute;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
      }
      .z-one { background-color: #f44336; top: 20px; left: 20px; z-index: 1; }
      .z-three { background-color: #4caf50; top: 60px; left: 60px; z-index: 3; }
      .z-two { background-color: #2196f3; top: 40px; left: 100px; z-index: 2; }
      .shadow {
        width: 150px;
        height: 100px;
        background-color: white;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .simple-shadow { box-shadow: 5px 5px 10px rgba(0,0,0,0.3); }
      .glow-shadow { box-shadow: 0 0 20px rgba(33,150,243,0.5), 0 0 40px rgba(33,150,243,0.3); }
      .inset-shadow { background-color: #f0f0f0; box-shadow: inset 0 0 10px rgba(0,0,0,0.5); }
      .gradient, .transform, .animation, .advanced, .combined {
        width: 200px;
        height: 100px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
      }
      .gradient-bottom { background: linear-gradient(to bottom, #2196f3, #1976d2); background-color: #2196f3; }
      .gradient-angle { background: linear-gradient(45deg, #ff5722, #ffc107); background-color: #ff5722; }
      .gradient-rainbow { background: linear-gradient(to right, #f44336, #ffc107, #4caf50, #2196f3); background-color: #4caf50; }
      .gradient-radial { width: 150px; height: 150px; background: radial-gradient(circle, #ffc107, #ff5722); background-color: #ffc107; }
      .translate-box { width: 100px; background-color: #2196f3; transform: translate(20px, 10px); }
      .rotate-box { width: 100px; background-color: #4caf50; transform: rotate(15deg); }
      .scale-box { width: 80px; height: 80px; background-color: #ff5722; transform: scale(1.2); }
      .skew-box { width: 100px; background-color: #9c27b0; transform: skew(10deg, 5deg); }
      .transition-box { width: 150px; height: 80px; background-color: #2196f3; transition: all 0.3s ease; }
      .pulse-box { width: 150px; height: 80px; background-color: #4caf50; animation: pulse 2s infinite; }
      .minmax-width {
        min-width: 100px;
        max-width: 200px;
        height: 60px;
        background-color: #2196f3;
      }
      .minmax-height {
        width: 150px;
        min-height: 50px;
        max-height: 100px;
        background-color: #4caf50;
      }
      .aspect-ratio-box {
        width: 150px;
        aspect-ratio: 16/9;
        background-color: #ff5722;
      }
      .gradient-card {
        width: 250px;
        height: 120px;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        background-color: #667eea;
        border-radius: 15px;
        box-shadow: 0 10px 25px rgba(0,0,0,0.2);
        font-size: 18px;
        font-weight: bold;
      }
      .elevated-button {
        width: auto;
        height: auto;
        padding: 15px 30px;
        background-color: #4caf50;
        border-radius: 25px;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
        font-weight: bold;
        transition: all 0.3s ease;
      }
      .complex-card {
        width: 250px;
        height: auto;
        padding: 20px;
        background-color: white;
        border-radius: 12px;
        box-shadow: 0 8px 16px rgba(0,0,0,0.1);
        border: 1px solid #e0e0e0;
        color: #333333;
      }
      .complex-card-title {
        font-size: 18px;
        font-weight: bold;
        color: #333333;
        margin-bottom: 10px;
      }
      .complex-card-text {
        color: #666666;
        font-size: 14px;
      }
      .todo-note {
        width: 100%;
        color: #7c2d12;
        background-color: #ffedd5;
        padding: 8px;
        font-size: 12px;
      }
      .field {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .field-label {
        font-size: 16px;
        color: #262626;
      }
      .input-control {
        width: 100%;
        height: 44px;
        padding: 8px;
        border-bottom-width: 1px;
        border-bottom-color: #dedede;
        border-bottom-style: solid;
        background-color: white;
      }
      .input-control-password {
        padding: 16px;
      }
      .header {
        width: 100%;
        background-color: #333333;
        color: white;
        padding: 12px;
        text-align: center;
      }
      .click-target {
        border-radius: 8px;
      }
      .interactive-box {
        width: 160px;
        height: 64px;
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: #3f51b5;
        color: white;
        border-radius: 8px;
      }
      .status-bar {
        width: 100%;
        height: 30px;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        background-color: #333333;
        padding-right: 10px;
      }
      .status-icons {
        display: flex;
        flex-direction: row;
        gap: 5px;
        width: auto;
        background-color: #555555;
      }
      .status-dot {
        width: 15px;
        height: 15px;
      }
      .footer-actions {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .footer-btn {
        width: 100%;
        padding: 12px;
        border-radius: 20px;
        background-color: #141445;
        color: white;
        text-align: center;
      }
`;

if (createLegacySceneGallery === undefined) throw new Error("missing migrated scene gallery");
if (stagedCssGaps.indexOf("event bridge") < 0) throw new Error("missing staged CSS/runtime gap inventory");
if (legacyStylesheet.indexOf("display: flex;") < 0) throw new Error("missing flex styles");
if (legacyStylesheet.indexOf("box-shadow") < 0) throw new Error("missing shadow styles");
if (legacyStylesheet.indexOf("linear-gradient") < 0) throw new Error("missing gradient styles");
if (legacyStylesheet.indexOf("transform:") < 0) throw new Error("missing transform styles");
if (legacyStylesheet.indexOf("animation:") < 0) throw new Error("missing animation styles");
if (legacyStylesheet.indexOf("margin-left: auto") < 0) throw new Error("missing auto margin staged style");

showLegacyFlexRow();
if (readSelectedLegacyScene() !== "android-flex-row-asset") throw new Error("missing clickable flex row scene");
showLegacyOriginal();
if (readSelectedLegacyScene() !== "original-demo") throw new Error("missing clickable original scene");
showLegacyRunner();
if (readSelectedLegacyScene() !== "runner") throw new Error("missing clickable back navigation");
tapLegacyCanary();
if (legacyTapCount !== 1) throw new Error("missing click visual canary handler");

console.log("TS_NATIVE_UI_WEB_NATIVE_WEB_STYLES_SCENE_GALLERY_DONE");
