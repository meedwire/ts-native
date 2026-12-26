import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("FlexLayoutIntegerContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.html(`
    <div id="screen">
      <div id="int-row" class="case"><span id="row-a" class="row-cell">A</span><span id="row-b" class="row-cell">B</span><span id="row-c" class="row-cell">C</span></div>
      <div id="int-column" class="case"><span id="column-a" class="column-cell">A</span><span id="column-b" class="column-cell">B</span><span id="column-c" class="column-cell">C</span></div>
      <div id="justify-start" class="case justify-case"><span id="start-a" class="jcell">1</span><span id="start-b" class="jcell">2</span><span id="start-c" class="jcell">3</span></div>
      <div id="justify-center" class="case justify-case"><span id="center-a" class="jcell">1</span><span id="center-b" class="jcell">2</span><span id="center-c" class="jcell">3</span></div>
      <div id="justify-end" class="case justify-case"><span id="end-a" class="jcell">1</span><span id="end-b" class="jcell">2</span><span id="end-c" class="jcell">3</span></div>
      <div id="justify-between" class="case justify-case"><span id="between-a" class="jcell">1</span><span id="between-b" class="jcell">2</span><span id="between-c" class="jcell">3</span></div>
      <div id="justify-around" class="case justify-case"><span id="around-a" class="jcell">1</span><span id="around-b" class="jcell">2</span><span id="around-c" class="jcell">3</span></div>
      <div id="justify-evenly" class="case justify-case"><span id="evenly-a" class="jcell">1</span><span id="evenly-b" class="jcell">2</span><span id="evenly-c" class="jcell">3</span></div>
      <div id="align-start" class="case align-case"><span id="align-start-a" class="align-cell">A</span><span id="align-start-b" class="align-cell">B</span><span id="align-start-c" class="align-cell">C</span></div>
      <div id="align-center" class="case align-case"><span id="align-center-a" class="align-cell">A</span><span id="align-center-b" class="align-cell">B</span><span id="align-center-c" class="align-cell">C</span></div>
      <div id="align-end" class="case align-case"><span id="align-end-a" class="align-cell">A</span><span id="align-end-b" class="align-cell">B</span><span id="align-end-c" class="align-cell">C</span></div>
      <div id="align-stretch" class="case align-case"><span id="stretch-a" class="stretch-cell">A</span><span id="stretch-b" class="stretch-cell">B</span><span id="stretch-c" class="stretch-cell">C</span></div>
      <div id="align-self-row" class="case"><span id="self-start" class="align-cell">S</span><span id="self-center" class="align-cell">C</span><span id="self-end" class="align-cell">E</span></div>
      <div id="grow-row" class="case"><span id="grow-one" class="grow-cell">1</span><span id="grow-two" class="grow-cell">2</span><span id="grow-fixed" class="grow-cell">F</span></div>
      <div id="shrink-row" class="case"><span id="shrink-a" class="shrink-cell">1</span><span id="shrink-b" class="shrink-cell">2</span><span id="shrink-c" class="shrink-cell">3</span></div>
      <div id="wrap-row" class="case"><span id="wrap-a" class="wrap-cell">1</span><span id="wrap-b" class="wrap-cell">2</span><span id="wrap-c" class="wrap-cell">3</span><span id="wrap-d" class="wrap-cell">4</span></div>
      <div id="axis-gap-row" class="case"><span id="axis-a" class="wrap-cell axis-cell">1</span><span id="axis-b" class="wrap-cell axis-cell">2</span><span id="axis-c" class="wrap-cell axis-cell">3</span><span id="axis-d" class="wrap-cell axis-cell">4</span></div>
      <div id="order-row" class="case"><span id="order-first" class="order-cell">1</span><span id="order-second" class="order-cell">2</span><span id="order-third" class="order-cell">3</span></div>
      <div id="nested-row" class="case"><span id="nested-aside">A</span><div id="nested-body"><span id="nested-title">T</span><span id="nested-copy">C</span></div></div>
      <div id="auto-margin-row" class="case"><span id="auto-left" class="auto-cell">L</span><span id="auto-push" class="auto-cell">P</span><span id="auto-right" class="auto-cell">R</span></div>
      <div id="row-reverse-row" class="case reverse-case"><span id="row-reverse-a" class="reverse-cell">A</span><span id="row-reverse-b" class="reverse-cell">B</span><span id="row-reverse-c" class="reverse-cell">C</span></div>
      <div id="column-reverse-row" class="case column-reverse-case"><span id="column-reverse-a" class="reverse-cell">A</span><span id="column-reverse-b" class="reverse-cell">B</span><span id="column-reverse-c" class="reverse-cell">C</span></div>
      <div id="wrap-reverse-row" class="case wrap-reverse-case"><span id="wrap-reverse-a" class="wrap-cell">1</span><span id="wrap-reverse-b" class="wrap-cell">2</span><span id="wrap-reverse-c" class="wrap-cell">3</span><span id="wrap-reverse-d" class="wrap-cell">4</span></div>
      <div id="minmax-width-row" class="case minmax-width-case"><span id="min-width-cell" class="minmax-width-cell">N</span><span id="max-width-cell" class="minmax-width-cell">X</span></div>
      <div id="minmax-height-row" class="case minmax-height-case"><span id="min-height-cell" class="minmax-height-cell">N</span><span id="max-height-cell" class="minmax-height-cell">X</span></div>
      <div id="flex-one-row" class="case flex-one-case"><span id="flex-one-a" class="flex-one-cell">1</span><span id="flex-one-b" class="flex-one-cell">1</span><span id="flex-one-fixed" class="flex-one-cell">F</span></div>
      <div id="child-growth" class="case"><span id="child-one" class="child-cell">1</span><span id="child-two" class="child-cell">2</span><span id="child-three" class="child-cell">3</span></div>
      <div id="after-growth" />
    </div>
  `);

  scene.css(`
    #screen {
      display: block;
      width: 300px;
      height: 1480px;
      padding: 10px;
      box-sizing: border-box;
      background-color: #101010;
    }

    .case {
      display: flex;
      box-sizing: border-box;
      background-color: #202020;
    }

    #int-row {
      flex-direction: row;
      width: 280px;
      height: 50px;
      padding: 5px;
      gap: 10px;
    }
    .row-cell {
      display: block;
      width: 80px;
      height: 40px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }

    #int-column {
      flex-direction: column;
      width: 120px;
      height: 80px;
      padding: 5px;
      gap: 5px;
      background-color: #202830;
    }
    .column-cell {
      display: block;
      width: 40px;
      height: 20px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #506030;
    }

    .justify-case {
      flex-direction: row;
      width: 240px;
      height: 30px;
      background-color: #182818;
    }
    #justify-start { justify-content: flex-start; gap: 10px; }
    #justify-center { justify-content: center; gap: 10px; }
    #justify-end { justify-content: flex-end; gap: 10px; }
    #justify-between { justify-content: space-between; }
    #justify-around { justify-content: space-around; }
    #justify-evenly { justify-content: space-evenly; }
    .jcell {
      display: block;
      width: 40px;
      height: 20px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #284828;
    }

    .align-case {
      flex-direction: row;
      width: 120px;
      height: 50px;
      background-color: #202830;
    }
    #align-start { align-items: flex-start; }
    #align-center { align-items: center; }
    #align-end { align-items: flex-end; }
    #align-stretch { align-items: stretch; }
    .align-cell {
      display: block;
      width: 30px;
      height: 20px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }
    .stretch-cell {
      display: block;
      width: 30px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }

    #align-self-row {
      flex-direction: row;
      align-items: center;
      width: 120px;
      height: 60px;
      background-color: #182818;
    }
    #self-start { align-self: flex-start; }
    #self-end { align-self: flex-end; }

    #grow-row {
      flex-direction: row;
      width: 240px;
      height: 40px;
      background-color: #202830;
    }
    .grow-cell {
      display: block;
      height: 40px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #604030;
    }
    #grow-one { flex-grow: 1; flex-shrink: 1; flex-basis: 40px; }
    #grow-two { flex-grow: 2; flex-shrink: 1; flex-basis: 40px; }
    #grow-fixed { flex-grow: 0; flex-shrink: 0; flex-basis: 40px; }

    #shrink-row {
      flex-direction: row;
      width: 180px;
      height: 40px;
      background-color: #182818;
    }
    .shrink-cell {
      display: block;
      flex-grow: 0;
      flex-basis: 80px;
      height: 40px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #506030;
    }
    #shrink-a, #shrink-c { flex-shrink: 1; }
    #shrink-b { flex-shrink: 2; }

    #wrap-row {
      flex-direction: row;
      flex-wrap: wrap;
      align-content: space-between;
      width: 130px;
      height: 120px;
      gap: 6px 10px;
      background-color: #202830;
    }
    .wrap-cell {
      display: block;
      width: 60px;
      height: 30px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }

    #axis-gap-row {
      flex-direction: row;
      flex-wrap: wrap;
      width: 130px;
      height: 70px;
      row-gap: 10px;
      column-gap: 5px;
      background-color: #182818;
    }
    .axis-cell {
      background-color: #284828;
    }

    #order-row {
      flex-direction: row;
      width: 160px;
      height: 40px;
      gap: 10px;
      background-color: #202830;
    }
    .order-cell {
      display: block;
      width: 40px;
      height: 30px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }
    #order-first { order: 2; }
    #order-second { order: 0; }
    #order-third { order: 1; }

    #nested-row {
      flex-direction: row;
      width: 240px;
      height: 80px;
      padding: 10px;
      gap: 10px;
      background-color: #182818;
    }
    #nested-aside {
      display: block;
      width: 60px;
      height: 60px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #506030;
    }
    #nested-body {
      display: flex;
      flex-direction: column;
      flex-grow: 1;
      height: 60px;
      gap: 4px;
      background-color: #604030;
    }
    #nested-title, #nested-copy {
      display: block;
      width: 150px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }
    #nested-title { height: 20px; }
    #nested-copy { height: 36px; }

    #auto-margin-row {
      flex-direction: row;
      width: 240px;
      height: 40px;
      background-color: #202830;
    }
    .auto-cell {
      display: block;
      width: 40px;
      height: 30px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #284828;
    }
    #auto-push { margin-left: auto; }
    #auto-right { margin-left: 10px; }

    #row-reverse-row {
      flex-direction: row-reverse;
      width: 160px;
      height: 40px;
      gap: 10px;
      background-color: #182818;
    }
    .reverse-cell {
      display: block;
      width: 40px;
      height: 20px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #305070;
    }

    #column-reverse-row {
      flex-direction: column-reverse;
      width: 80px;
      height: 80px;
      gap: 5px;
      background-color: #202830;
    }

    #wrap-reverse-row {
      flex-direction: row;
      flex-wrap: wrap-reverse;
      width: 130px;
      height: 80px;
      gap: 6px 10px;
      background-color: #182818;
    }

    #minmax-width-row {
      flex-direction: row;
      width: 140px;
      height: 40px;
      background-color: #202830;
    }
    .minmax-width-cell {
      display: block;
      height: 30px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #604030;
    }
    #min-width-cell {
      width: 30px;
      min-width: 50px;
    }
    #max-width-cell {
      width: 100px;
      max-width: 70px;
    }

    #minmax-height-row {
      flex-direction: column;
      width: 90px;
      height: 80px;
      background-color: #182818;
    }
    .minmax-height-cell {
      display: block;
      width: 80px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #506030;
    }
    #min-height-cell {
      height: 20px;
      min-height: 30px;
    }
    #max-height-cell {
      height: 70px;
      max-height: 40px;
    }

    #flex-one-row {
      flex-direction: row;
      width: 180px;
      height: 40px;
      background-color: #202830;
    }
    .flex-one-cell {
      display: block;
      height: 40px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #284828;
    }
    #flex-one-a, #flex-one-b { flex: 1; }
    #flex-one-fixed { width: 60px; }

    #child-growth {
      flex-direction: column;
      width: 120px;
      height: auto;
      padding: 5px;
      gap: 5px;
      background-color: #182818;
    }
    .child-cell {
      display: block;
      width: 110px;
      height: 20px;
      color: #ffffff;
      font-size: 10px;
      line-height: 10px;
      background-color: #284828;
    }
    #after-growth {
      width: 280px;
      height: 20px;
      background-color: #303030;
    }
  `);

  scene.expectComputedStyle("#screen").toMatch({
    display: "block",
    width: 300,
    height: 1480,
    padding: 10,
    backgroundColor: "#101010",
  });
  scene.expectComputedStyle("#int-row").toMatch({ display: "flex", width: 280, height: 50, padding: 5, gap: 10, backgroundColor: "#202020" });

  scene.expectLayout("#screen").toMatchBox({ x: 0, y: 0, width: 300, height: 1480 });

  scene.expectLayout("#int-row").toMatchBox({ x: 10, y: 10, width: 280, height: 50 });
  scene.expectLayout("#row-a").toMatchBox({ x: 15, y: 15, width: 80, height: 40 });
  scene.expectLayout("#row-b").toMatchBox({ x: 105, y: 15, width: 80, height: 40 });
  scene.expectLayout("#row-c").toMatchBox({ x: 195, y: 15, width: 80, height: 40 });

  scene.expectLayout("#int-column").toMatchBox({ x: 10, y: 60, width: 120, height: 80 });
  scene.expectLayout("#column-a").toMatchBox({ x: 15, y: 65, width: 40, height: 20 });
  scene.expectLayout("#column-b").toMatchBox({ x: 15, y: 90, width: 40, height: 20 });
  scene.expectLayout("#column-c").toMatchBox({ x: 15, y: 115, width: 40, height: 20 });

  scene.expectLayout("#justify-start").toMatchBox({ x: 10, y: 140, width: 240, height: 30 });
  scene.expectLayout("#start-a").toMatchBox({ x: 10, y: 140, width: 40, height: 20 });
  scene.expectLayout("#start-b").toMatchBox({ x: 60, y: 140, width: 40, height: 20 });
  scene.expectLayout("#start-c").toMatchBox({ x: 110, y: 140, width: 40, height: 20 });

  scene.expectLayout("#justify-center").toMatchBox({ x: 10, y: 170, width: 240, height: 30 });
  scene.expectLayout("#center-a").toMatchBox({ x: 60, y: 170, width: 40, height: 20 });
  scene.expectLayout("#center-b").toMatchBox({ x: 110, y: 170, width: 40, height: 20 });
  scene.expectLayout("#center-c").toMatchBox({ x: 160, y: 170, width: 40, height: 20 });

  scene.expectLayout("#justify-end").toMatchBox({ x: 10, y: 200, width: 240, height: 30 });
  scene.expectLayout("#end-a").toMatchBox({ x: 110, y: 200, width: 40, height: 20 });
  scene.expectLayout("#end-b").toMatchBox({ x: 160, y: 200, width: 40, height: 20 });
  scene.expectLayout("#end-c").toMatchBox({ x: 210, y: 200, width: 40, height: 20 });

  scene.expectLayout("#justify-between").toMatchBox({ x: 10, y: 230, width: 240, height: 30 });
  scene.expectLayout("#between-a").toMatchBox({ x: 10, y: 230, width: 40, height: 20 });
  scene.expectLayout("#between-b").toMatchBox({ x: 110, y: 230, width: 40, height: 20 });
  scene.expectLayout("#between-c").toMatchBox({ x: 210, y: 230, width: 40, height: 20 });

  scene.expectLayout("#justify-around").toMatchBox({ x: 10, y: 260, width: 240, height: 30 });
  scene.expectLayout("#around-a").toMatchBox({ x: 30, y: 260, width: 40, height: 20 });
  scene.expectLayout("#around-b").toMatchBox({ x: 110, y: 260, width: 40, height: 20 });
  scene.expectLayout("#around-c").toMatchBox({ x: 190, y: 260, width: 40, height: 20 });

  scene.expectLayout("#justify-evenly").toMatchBox({ x: 10, y: 290, width: 240, height: 30 });
  scene.expectLayout("#evenly-a").toMatchBox({ x: 40, y: 290, width: 40, height: 20 });
  scene.expectLayout("#evenly-b").toMatchBox({ x: 110, y: 290, width: 40, height: 20 });
  scene.expectLayout("#evenly-c").toMatchBox({ x: 180, y: 290, width: 40, height: 20 });

  scene.expectLayout("#align-start").toMatchBox({ x: 10, y: 320, width: 120, height: 50 });
  scene.expectLayout("#align-start-a").toMatchBox({ x: 10, y: 320, width: 30, height: 20 });
  scene.expectLayout("#align-center").toMatchBox({ x: 10, y: 370, width: 120, height: 50 });
  scene.expectLayout("#align-center-a").toMatchBox({ x: 10, y: 385, width: 30, height: 20 });
  scene.expectLayout("#align-end").toMatchBox({ x: 10, y: 420, width: 120, height: 50 });
  scene.expectLayout("#align-end-a").toMatchBox({ x: 10, y: 450, width: 30, height: 20 });
  scene.expectLayout("#align-stretch").toMatchBox({ x: 10, y: 470, width: 120, height: 50 });
  scene.expectLayout("#stretch-a").toMatchBox({ x: 10, y: 470, width: 30, height: 50 });

  scene.expectLayout("#align-self-row").toMatchBox({ x: 10, y: 520, width: 120, height: 60 });
  scene.expectLayout("#self-start").toMatchBox({ x: 10, y: 520, width: 30, height: 20 });
  scene.expectLayout("#self-center").toMatchBox({ x: 40, y: 540, width: 30, height: 20 });
  scene.expectLayout("#self-end").toMatchBox({ x: 70, y: 560, width: 30, height: 20 });

  scene.expectLayout("#grow-row").toMatchBox({ x: 10, y: 580, width: 240, height: 40 });
  scene.expectLayout("#grow-one").toMatchBox({ x: 10, y: 580, width: 80, height: 40 });
  scene.expectLayout("#grow-two").toMatchBox({ x: 90, y: 580, width: 120, height: 40 });
  scene.expectLayout("#grow-fixed").toMatchBox({ x: 210, y: 580, width: 40, height: 40 });

  scene.expectLayout("#shrink-row").toMatchBox({ x: 10, y: 620, width: 180, height: 40 });
  scene.expectLayout("#shrink-a").toMatchBox({ x: 10, y: 620, width: 65, height: 40 });
  scene.expectLayout("#shrink-b").toMatchBox({ x: 75, y: 620, width: 50, height: 40 });
  scene.expectLayout("#shrink-c").toMatchBox({ x: 125, y: 620, width: 65, height: 40 });

  scene.expectLayout("#wrap-row").toMatchBox({ x: 10, y: 660, width: 130, height: 120 });
  scene.expectLayout("#wrap-a").toMatchBox({ x: 10, y: 660, width: 60, height: 30 });
  scene.expectLayout("#wrap-b").toMatchBox({ x: 80, y: 660, width: 60, height: 30 });
  scene.expectLayout("#wrap-c").toMatchBox({ x: 10, y: 750, width: 60, height: 30 });
  scene.expectLayout("#wrap-d").toMatchBox({ x: 80, y: 750, width: 60, height: 30 });

  scene.expectLayout("#axis-gap-row").toMatchBox({ x: 10, y: 780, width: 130, height: 70 });
  scene.expectLayout("#axis-a").toMatchBox({ x: 10, y: 780, width: 60, height: 30 });
  scene.expectLayout("#axis-b").toMatchBox({ x: 75, y: 780, width: 60, height: 30 });
  scene.expectLayout("#axis-c").toMatchBox({ x: 10, y: 820, width: 60, height: 30 });
  scene.expectLayout("#axis-d").toMatchBox({ x: 75, y: 820, width: 60, height: 30 });

  scene.expectLayout("#order-row").toMatchBox({ x: 10, y: 850, width: 160, height: 40 });
  scene.expectLayout("#order-first").toMatchBox({ x: 110, y: 850, width: 40, height: 30 });
  scene.expectLayout("#order-second").toMatchBox({ x: 10, y: 850, width: 40, height: 30 });
  scene.expectLayout("#order-third").toMatchBox({ x: 60, y: 850, width: 40, height: 30 });

  scene.expectLayout("#nested-row").toMatchBox({ x: 10, y: 890, width: 240, height: 80 });
  scene.expectLayout("#nested-aside").toMatchBox({ x: 20, y: 900, width: 60, height: 60 });
  scene.expectLayout("#nested-body").toMatchBox({ x: 90, y: 900, width: 150, height: 60 });
  scene.expectLayout("#nested-title").toMatchBox({ x: 90, y: 900, width: 150, height: 20 });
  scene.expectLayout("#nested-copy").toMatchBox({ x: 90, y: 924, width: 150, height: 36 });

  scene.expectLayout("#auto-margin-row").toMatchBox({ x: 10, y: 970, width: 240, height: 40 });
  scene.expectLayout("#auto-left").toMatchBox({ x: 10, y: 970, width: 40, height: 30 });
  scene.expectLayout("#auto-push").toMatchBox({ x: 160, y: 970, width: 40, height: 30 });
  scene.expectLayout("#auto-right").toMatchBox({ x: 210, y: 970, width: 40, height: 30 });

  scene.expectLayout("#row-reverse-row").toMatchBox({ x: 10, y: 1010, width: 160, height: 40 });
  scene.expectLayout("#row-reverse-a").toMatchBox({ x: 130, y: 1010, width: 40, height: 20 });
  scene.expectLayout("#row-reverse-b").toMatchBox({ x: 80, y: 1010, width: 40, height: 20 });
  scene.expectLayout("#row-reverse-c").toMatchBox({ x: 30, y: 1010, width: 40, height: 20 });

  scene.expectLayout("#column-reverse-row").toMatchBox({ x: 10, y: 1050, width: 80, height: 80 });
  scene.expectLayout("#column-reverse-a").toMatchBox({ x: 10, y: 1110, width: 40, height: 20 });
  scene.expectLayout("#column-reverse-b").toMatchBox({ x: 10, y: 1085, width: 40, height: 20 });
  scene.expectLayout("#column-reverse-c").toMatchBox({ x: 10, y: 1060, width: 40, height: 20 });

  scene.expectLayout("#wrap-reverse-row").toMatchBox({ x: 10, y: 1130, width: 130, height: 80 });
  // Valores do oraculo Chrome (caixa do container em 10,1130 de 130x80; gap 6px
  // 10px; align-content:stretch estica as duas linhas de 30 para 37). W3C:
  // `wrap-reverse` permuta cross-start e cross-end, entao a PRIMEIRA linha (a, b)
  // fica EMBAIXO e os itens encostam no fim fisico da linha.
  //
  // Os valores anteriores (a,b em 1150 e c,d em 1180) foram assados quando duas
  // coisas estavam quebradas ao mesmo tempo: `align-content: stretch` era um
  // no-op silencioso (a escrita `lineCrossSizes[i] = ...` era descartada pelo
  // compilador em array crescido por push, corrigido em 3300152) e a reversao de
  // wrap-reverse era aplicada duas vezes.
  scene.expectLayout("#wrap-reverse-a").toMatchBox({ x: 10, y: 1180, width: 60, height: 30 });
  scene.expectLayout("#wrap-reverse-b").toMatchBox({ x: 80, y: 1180, width: 60, height: 30 });
  scene.expectLayout("#wrap-reverse-c").toMatchBox({ x: 10, y: 1137, width: 60, height: 30 });
  scene.expectLayout("#wrap-reverse-d").toMatchBox({ x: 80, y: 1137, width: 60, height: 30 });

  scene.expectLayout("#minmax-width-row").toMatchBox({ x: 10, y: 1210, width: 140, height: 40 });
  scene.expectLayout("#min-width-cell").toMatchBox({ x: 10, y: 1210, width: 50, height: 30 });
  scene.expectLayout("#max-width-cell").toMatchBox({ x: 60, y: 1210, width: 70, height: 30 });

  scene.expectLayout("#minmax-height-row").toMatchBox({ x: 10, y: 1250, width: 90, height: 80 });
  scene.expectLayout("#min-height-cell").toMatchBox({ x: 10, y: 1250, width: 80, height: 30 });
  scene.expectLayout("#max-height-cell").toMatchBox({ x: 10, y: 1280, width: 80, height: 40 });

  scene.expectLayout("#flex-one-row").toMatchBox({ x: 10, y: 1330, width: 180, height: 40 });
  scene.expectLayout("#flex-one-a").toMatchBox({ x: 10, y: 1330, width: 60, height: 40 });
  scene.expectLayout("#flex-one-b").toMatchBox({ x: 70, y: 1330, width: 60, height: 40 });
  scene.expectLayout("#flex-one-fixed").toMatchBox({ x: 130, y: 1330, width: 60, height: 40 });

  scene.expectLayout("#child-growth").toMatchBox({ x: 10, y: 1370, width: 120, height: 80 });
  scene.expectLayout("#child-one").toMatchBox({ x: 15, y: 1375, width: 110, height: 20 });
  scene.expectLayout("#child-two").toMatchBox({ x: 15, y: 1400, width: 110, height: 20 });
  scene.expectLayout("#child-three").toMatchBox({ x: 15, y: 1425, width: 110, height: 20 });
  scene.expectLayout("#after-growth").toMatchBox({ x: 10, y: 1450, width: 280, height: 20 });

  scene.expectText("#row-a").toHaveLines([{ text: "A" }]);
  scene.expectText("#grow-two").toHaveLines([{ text: "2" }]);
  scene.expectText("#nested-copy").toHaveLines([{ text: "C" }]);

  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#screen", color: "#101010" },
    { op: "drawRect", selector: "#int-row", color: "#202020" },
    { op: "drawRect", selector: "#grow-two", color: "#604030" },
    { op: "drawRect", selector: "#auto-push", color: "#284828" },
    { op: "drawText", selector: "#row-a", text: "A" },
    { op: "drawText", selector: "#nested-copy", text: "C" },
  ]);

  scene.expectHitTest({ x: 20, y: 20 }).toBe("#row-a");
  scene.expectHitTest({ x: 95, y: 590 }).toBe("#grow-two");
  scene.expectHitTest({ x: 165, y: 975 }).toBe("#auto-push");
  scene.expectHitTest({ x: 135, y: 1015 }).toBe("#row-reverse-a");
  // A primeira linha do wrap-reverse fica embaixo: 1180..1210.
  scene.expectHitTest({ x: 20, y: 1185 }).toBe("#wrap-reverse-a");
  scene.expectHitTest({ x: 20, y: 1155 }).toBe("#wrap-reverse-c");
  scene.expectHitTest({ x: 20, y: 1455 }).toBe("#after-growth");
  scene.expectFrame().toMatch({ parity: true });
});

console.log("TS_NATIVE_UI_SCENE_FLEX_LAYOUT_INTEGER_CONTRACT_DONE");
