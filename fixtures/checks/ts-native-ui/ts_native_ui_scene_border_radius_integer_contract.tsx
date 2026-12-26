import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

describeScene("BorderRadiusIntegerContract", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 300, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });

  scene.assets({
    "border-nine.png": fixture.image({ width: 30, height: 30, fill: "#f59e0b" }),
  });

  scene.html(`
    <div id="screen">
      <div id="width-px" class="box width-case"></div>
      <div id="width-thin" class="box width-case"></div>
      <div id="width-medium" class="box width-case"></div>
      <div id="width-thick" class="box width-case"></div>
      <div id="width-shorthand-one" class="box width-case"></div>
      <div id="width-shorthand-two" class="box width-case"></div>
      <div id="width-shorthand-three" class="box width-case"></div>
      <div id="width-shorthand-four" class="box width-case"></div>
      <div id="width-longhands" class="box width-case"></div>

      <div id="style-none" class="box style-case"></div>
      <div id="style-hidden" class="box style-case"></div>
      <div id="style-solid" class="box style-case"></div>
      <div id="style-dashed" class="box style-case"></div>
      <div id="style-dotted" class="box style-case"></div>
      <div id="style-double" class="box style-case"></div>
      <div id="style-groove" class="box style-case"></div>
      <div id="style-ridge" class="box style-case"></div>
      <div id="style-inset" class="box style-case"></div>
      <div id="style-outset" class="box style-case"></div>

      <div id="color-shorthand" class="box color-case"></div>
      <div id="color-longhand" class="box color-case"></div>
      <div id="color-current" class="box color-case"></div>
      <div id="color-transparent" class="box color-case"></div>

      <div id="border-shorthand" class="box shorthand-case"></div>
      <div id="side-shorthands" class="box shorthand-case"></div>

      <div id="radius-one" class="box radius-case"></div>
      <div id="radius-two" class="box radius-case"></div>
      <div id="radius-three" class="box radius-case"></div>
      <div id="radius-four" class="box radius-case"></div>
      <div id="radius-percent" class="box radius-case"></div>
      <div id="radius-per-corner" class="box radius-case"></div>
      <div id="radius-two-radii" class="box radius-case"></div>
      <div id="radius-slash" class="box radius-case"></div>
      <div id="radius-clamp" class="box radius-case"></div>

      <div id="border-image-longhand" class="box image-case"></div>
      <div id="border-image-shorthand" class="box image-case"></div>
    </div>
  `);

  scene.css(`
    #screen {
      display: block;
      width: 300px;
      height: 742px;
      background-color: #101010;
      color: #13579b;
      font-size: 10px;
      line-height: 12px;
    }

    .box {
      display: block;
      width: 40px;
      height: 12px;
      background-color: transparent;
    }

    .width-case {
      border-style: solid;
      border-color: #334455;
    }
    #width-px { border-width: 6px; }
    #width-thin { border-width: thin; }
    #width-medium { border-width: medium; }
    #width-thick { border-width: thick; }
    #width-shorthand-one { border-width: 4px; }
    #width-shorthand-two { border-width: 2px 4px; }
    #width-shorthand-three { border-width: 1px 3px 5px; }
    #width-shorthand-four { border-width: 1px 2px 3px 4px; }
    #width-longhands {
      border-top-width: 1px;
      border-right-width: 2px;
      border-bottom-width: 3px;
      border-left-width: 4px;
      border-style: solid;
      border-color: #334455;
    }

    .style-case {
      border-width: 4px;
      border-color: #486070;
    }
    #style-none { border-style: none; }
    #style-hidden { border-style: hidden; }
    #style-solid { border-style: solid; }
    #style-dashed { border-style: dashed; }
    #style-dotted { border-style: dotted; }
    #style-double { border-style: double; }
    #style-groove { border-style: groove; }
    #style-ridge { border-style: ridge; }
    #style-inset { border-style: inset; }
    #style-outset { border-style: outset; }

    .color-case {
      border-width: 4px;
      border-style: solid;
    }
    #color-shorthand {
      border-color: #112233 #445566 #778899 #aabbcc;
    }
    #color-longhand {
      border-top-color: #112233;
      border-right-color: #445566;
      border-bottom-color: #778899;
      border-left-color: #aabbcc;
    }
    #color-current {
      color: #13579b;
      border-color: currentColor;
    }
    #color-transparent {
      border-color: transparent;
    }

    .shorthand-case {
      border-color: #5f6f7f;
      border-style: solid;
    }
    #border-shorthand {
      border: 3px solid #5f6f7f;
    }
    #side-shorthands {
      border-top: 1px solid #111111;
      border-right: 2px dashed #222222;
      border-bottom: 3px dotted #333333;
      border-left: 4px double #444444;
    }

    .radius-case {
      width: 40px;
      height: 20px;
      border: 2px solid #607080;
      background-color: #202a33;
    }
    #radius-one { border-radius: 6px; }
    #radius-two { border-radius: 4px 8px; }
    #radius-three { border-radius: 2px 4px 6px; }
    #radius-four { border-radius: 1px 2px 3px 4px; }
    #radius-percent { border-radius: 50%; }
    #radius-per-corner {
      border-top-left-radius: 7px;
      border-top-right-radius: 5px;
      border-bottom-right-radius: 3px;
      border-bottom-left-radius: 1px;
    }
    #radius-two-radii {
      border-top-left-radius: 8px 4px;
      border-top-right-radius: 10px 5px;
      border-bottom-right-radius: 12px 6px;
      border-bottom-left-radius: 14px 7px;
    }
    #radius-slash { border-radius: 8px 16px / 4px 10px; }
    #radius-clamp { border-radius: 80px; }

    .image-case {
      width: 40px;
      height: 20px;
      border: 6px solid transparent;
      background-color: #202a33;
    }
    #border-image-longhand {
      border-image-source: url("border-nine.png");
      border-image-slice: 10 fill;
      border-image-width: 6px;
      border-image-outset: 0;
      border-image-repeat: repeat;
    }
    #border-image-shorthand {
      border-image: url("border-nine.png") 10 fill / 6px / 0 repeat;
    }
  `);

  scene.expectComputedStyle("#screen").toMatch({
    display: "block",
    width: 300,
    height: 742,
    backgroundColor: "#101010",
    color: "#13579b",
  });
  scene.expectComputedStyle("#radius-one").toMatch({ borderRadius: 6, backgroundColor: "#202a33" });

  scene.expectLayout("#screen").toMatchBox({ x: 0, y: 0, width: 300, height: 742 });
  scene.expectLayout("#width-px").toMatchBox({ x: 0, y: 0, width: 52, height: 24 });
  scene.expectLayout("#width-thin").toMatchBox({ x: 0, y: 24, width: 42, height: 14 });
  scene.expectLayout("#width-medium").toMatchBox({ x: 0, y: 38, width: 46, height: 18 });
  scene.expectLayout("#width-thick").toMatchBox({ x: 0, y: 56, width: 50, height: 22 });
  scene.expectLayout("#width-shorthand-one").toMatchBox({ x: 0, y: 78, width: 48, height: 20 });
  scene.expectLayout("#width-shorthand-two").toMatchBox({ x: 0, y: 98, width: 48, height: 16 });
  scene.expectLayout("#width-shorthand-three").toMatchBox({ x: 0, y: 114, width: 46, height: 18 });
  scene.expectLayout("#width-shorthand-four").toMatchBox({ x: 0, y: 132, width: 46, height: 16 });
  scene.expectLayout("#width-longhands").toMatchBox({ x: 0, y: 148, width: 46, height: 16 });

  scene.expectLayout("#style-none").toMatchBox({ x: 0, y: 164, width: 40, height: 12 });
  scene.expectLayout("#style-hidden").toMatchBox({ x: 0, y: 176, width: 40, height: 12 });
  scene.expectLayout("#style-solid").toMatchBox({ x: 0, y: 188, width: 48, height: 20 });
  scene.expectLayout("#style-dashed").toMatchBox({ x: 0, y: 208, width: 48, height: 20 });
  scene.expectLayout("#style-dotted").toMatchBox({ x: 0, y: 228, width: 48, height: 20 });
  scene.expectLayout("#style-double").toMatchBox({ x: 0, y: 248, width: 48, height: 20 });
  scene.expectLayout("#style-groove").toMatchBox({ x: 0, y: 268, width: 48, height: 20 });
  scene.expectLayout("#style-ridge").toMatchBox({ x: 0, y: 288, width: 48, height: 20 });
  scene.expectLayout("#style-inset").toMatchBox({ x: 0, y: 308, width: 48, height: 20 });
  scene.expectLayout("#style-outset").toMatchBox({ x: 0, y: 328, width: 48, height: 20 });

  scene.expectLayout("#color-shorthand").toMatchBox({ x: 0, y: 348, width: 48, height: 20 });
  scene.expectLayout("#color-longhand").toMatchBox({ x: 0, y: 368, width: 48, height: 20 });
  scene.expectLayout("#color-current").toMatchBox({ x: 0, y: 388, width: 48, height: 20 });
  scene.expectLayout("#color-transparent").toMatchBox({ x: 0, y: 408, width: 48, height: 20 });

  scene.expectLayout("#border-shorthand").toMatchBox({ x: 0, y: 428, width: 46, height: 18 });
  scene.expectLayout("#side-shorthands").toMatchBox({ x: 0, y: 446, width: 46, height: 16 });

  scene.expectLayout("#radius-one").toMatchBox({ x: 0, y: 462, width: 44, height: 24 });
  scene.expectLayout("#radius-two").toMatchBox({ x: 0, y: 486, width: 44, height: 24 });
  scene.expectLayout("#radius-three").toMatchBox({ x: 0, y: 510, width: 44, height: 24 });
  scene.expectLayout("#radius-four").toMatchBox({ x: 0, y: 534, width: 44, height: 24 });
  scene.expectLayout("#radius-percent").toMatchBox({ x: 0, y: 558, width: 44, height: 24 });
  scene.expectLayout("#radius-per-corner").toMatchBox({ x: 0, y: 582, width: 44, height: 24 });
  scene.expectLayout("#radius-two-radii").toMatchBox({ x: 0, y: 606, width: 44, height: 24 });
  scene.expectLayout("#radius-slash").toMatchBox({ x: 0, y: 630, width: 44, height: 24 });
  scene.expectLayout("#radius-clamp").toMatchBox({ x: 0, y: 654, width: 44, height: 24 });

  scene.expectLayout("#border-image-longhand").toMatchBox({ x: 0, y: 678, width: 52, height: 32 });
  scene.expectLayout("#border-image-shorthand").toMatchBox({ x: 0, y: 710, width: 52, height: 32 });

  scene.expectHitTest({ x: 51, y: 1 }).toBe("#width-px");
  scene.expectHitTest({ x: 41, y: 25 }).toBe("#width-thin");
  scene.expectHitTest({ x: 41, y: 165 }).toBe("#screen");
  scene.expectHitTest({ x: 47, y: 409 }).toBe("#color-transparent");
  scene.expectHitTest({ x: 43, y: 655 }).toBe("#radius-clamp");
  scene.expectHitTest({ x: 51, y: 711 }).toBe("#border-image-shorthand");
});

console.log("TS_NATIVE_UI_SCENE_BORDER_RADIUS_INTEGER_CONTRACT_DONE");
