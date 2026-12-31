import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Tables, compiled. The numbers are of Chrome; `fixtures/screens/html-table` compares a whole page of them.
const amount = signal("7"), rows = signal(3);

function lines(count: number): UINode[] {
  const out: UINode[] = [];
  for (let i = 0; i < count; i++) out.push(<tr id={`row-${i}`}><td><div className="name" /></td><td id={`cell-${i}`}>{i === 1 ? amount.get() : "00"}</td><td><div className="more" /></td></tr>);
  return out;
}

describeScene("Tables", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 400, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 400px; font-size: 16px; line-height: 20px; background: #ffffff; }
    #products { border-spacing: 2px 4px; }
    td { padding: 1px; }
    .name { width: 60px; height: 30px; }
    .more { width: 40px; height: 10px; }
    #cell-0 { width: 50px; }
    #whole { width: 300px; }
    #whole td { background-color: #ee3333; }
    #share { width: 25%; }
    #after { height: 10px; }
  `);
  scene.root(() => (
    <div id="page">
      <table id="products"><tbody id="body">{lines(rows.get())}</tbody></table>
      <table id="whole"><tbody><tr><td id="share"><div className="more" /></td><td id="rest"><div className="more" /></td></tr></tbody></table>
      <div id="after" onClick={() => amount.set("17")} />
      <div id="longer" className="more" onClick={() => amount.set("extraordinarily")} />
      <div id="another" className="more" onClick={() => rows.set(4)} />
    </div>
  ));
  // Columns of 62, 52 and 42, with 2px around each, and rows of 32 with 4px between them.
  scene.expectLayout("#products").toMatchBox({ x: 0, y: 0, width: 164, height: 112 });
  scene.expectLayout("#row-1").toMatchBox({ x: 2, y: 40, width: 160, height: 32 });
  scene.expectLayout("#cell-1").toMatchBox({ x: 66, y: 40, width: 52, height: 32 });
  scene.expectLayout("#whole").toMatchBox({ x: 0, y: 112, width: 300, height: 16 });
  scene.expectLayout("#share").toMatchBox({ x: 2, y: 114, width: 73.5, height: 12 });
  scene.expectLayout("#rest").toMatchBox({ x: 77.5, y: 114, width: 220.5, height: 12 });
  scene.expectPixel(10, 120).toBeColor("#ee3333");
  scene.expectPixel(76, 120).toBeColor("#ffffff");
  // The text, its row, the group and the table, that asks the columns again; no other row and no other cell.
  scene.action("a text that fits its column", action => {
    action.click("#after");
    action.expectWorkToRespect({ written: 4, arranged: 4 });
  });
  scene.expectLayout("#cell-1").toMatchBox({ x: 66, y: 40, width: 52, height: 32 });
  scene.action("a text that widens its column", action => {
    action.click("#longer");
  });
  scene.action("one more row", action => {
    action.click("#another");
  });
  scene.expectLayout("#row-3").toMatchBox({ x: 2, y: 112, width: 213.359, height: 32 });
});

const open = signal(false);
function Name(): UINode { return <td id="name"><div className={open.get() ? "tall" : "low"} id="inside" /></td>; }
function Whole(): UINode { return <tr id="line">{open.get() ? <td id="own"><div className="low" /></td> : <td id="own"><div className="tall" id="deep" /></td>}<td className="high" /></tr>; }

// The contents of a cell stand in the middle of its row, moved there after they are laid out. A component made again takes the measures of the old one.
describeScene("A component in a table", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 200px; background: #ffffff; }
    table { border-spacing: 0; }
    td { padding: 0; }
    .low { width: 30px; height: 10px; }
    .tall { width: 30px; height: 20px; }
    .high { width: 10px; height: 50px; }
  `);
  scene.root(() => (
    <div id="page">
      <table><tbody id="lines"><tr><Name /><td className="high" /></tr><Whole /></tbody></table>
      <div id="button" className="low" onClick={() => open.set(!open.get())} />
    </div>
  ));
  scene.expectLayout("#inside").toMatchBox({ x: 0, y: 20, width: 30, height: 10 });
  scene.expectLayout("#own").toMatchBox({ x: 0, y: 50, width: 30, height: 50 });
  scene.action("both", action => { action.click("#button"); });
  scene.expectLayout("#inside").toMatchBox({ x: 0, y: 15, width: 30, height: 20 });
  scene.expectLayout("#line").toMatchBox({ x: 0, y: 50, width: 40, height: 50 });
  scene.action("and back", action => { action.click("#button"); });
  scene.expectLayout("#inside").toMatchBox({ x: 0, y: 20, width: 30, height: 10 });
  scene.expectLayout("#deep").toMatchBox({ x: 0, y: 65, width: 30, height: 20 });
});

const word = signal("a"), over = signal(2);

// A cell over two rows and one over two columns, a caption under the table and a column with a width and a background.
describeScene("Cells over many rows and columns", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 300, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 300px; font-size: 16px; line-height: 20px; background: #ffffff; }
    table { border-spacing: 0; caption-side: bottom; }
    td { padding: 0; }
    #first { width: 50px; background-color: #ee3333; }
    .low { width: 30px; height: 10px; }
    .wide { width: 110px; height: 10px; }
    .tall { width: 20px; height: 60px; }
    #fixed { table-layout: fixed; width: 300px; }
  `);
  scene.root(() => (
    <div id="page">
      <table id="spans">
        <caption id="under"><div className="low" /></caption>
        <col id="first" /><col />
        <tbody>
          <tr id="top"><td id="tall" rowSpan={2}><div className="tall" /></td><td id="text">{word.get()}</td></tr>
          <tr id="second"><td><div className="low" /></td></tr>
          <tr><td id="wide" colSpan={over.get()}><div className="wide" /></td></tr>
        </tbody>
      </table>
      <table id="fixed"><tbody><tr><td id="narrow"><div className="wide" /></td><td id="other" /></tr></tbody></table>
      <div id="change" className="low" onClick={() => word.set("b")} />
      <div id="one" className="low" onClick={() => over.set(1)} />
    </div>
  ));
  // 50 and 30 ask for 80, and the cell over both shares its 110 between the one with a width and the other. The rows of 20 and 10 share the 60.
  scene.expectLayout("#spans").toMatchBox({ x: 0, y: 0, width: 110, height: 80 });
  scene.expectLayout("#tall").toMatchBox({ x: 0, y: 0, width: 50, height: 60 });
  scene.expectLayout("#text").toMatchBox({ x: 50, y: 0, width: 60, height: 40 });
  scene.expectLayout("#second").toMatchBox({ x: 0, y: 40, width: 110, height: 20 });
  scene.expectLayout("#wide").toMatchBox({ x: 0, y: 60, width: 110, height: 10 });
  scene.expectLayout("#under").toMatchBox({ x: 0, y: 70, width: 110, height: 10 });
  scene.expectPixel(30, 30).toBeColor("#ee3333");
  scene.expectPixel(80, 30).toBeColor("#ffffff");
  scene.expectLayout("#narrow").toMatchBox({ x: 0, y: 80, width: 150, height: 10 });
  scene.action("a text", action => {
    action.click("#change");
    action.expectWorkToRespect({ written: 4, arranged: 6 });
  });
  scene.action("one column", action => { action.click("#one"); });
  scene.expectLayout("#wide").toMatchBox({ x: 0, y: 60, width: 110, height: 10 });
  scene.expectLayout("#text").toMatchBox({ x: 110, y: 0, width: 30, height: 40 });
});

const padded = signal(false);

// Another style in one cell changes the column in every row, when the least and the most of its contents are the same as before too.
describeScene("The style of a cell", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 100px; background: #ffffff; }
    table { border-spacing: 0; }
    td { padding: 0; }
    td div { width: 40px; height: 10px; }
    .padded { padding: 5px 10px; }
    .change { width: 30px; height: 10px; }
  `);
  scene.root(() => (
    <div id="page">
      <table id="styled"><tbody>
        <tr><td id="style" className={padded.get() ? "padded" : ""}><div /></td><td id="beside"><div /></td></tr>
        <tr><td id="below"><div /></td><td><div /></td></tr>
      </tbody></table>
      <div className="change" id="pad" onClick={() => padded.set(true)} />
    </div>
  ));
  scene.expectLayout("#below").toMatchBox({ x: 0, y: 10, width: 40, height: 10 });
  scene.action("padding", action => { action.click("#pad"); });
  scene.expectLayout("#style").toMatchBox({ x: 0, y: 0, width: 60, height: 20 });
  scene.expectLayout("#beside").toMatchBox({ x: 60, y: 0, width: 40, height: 20 });
  scene.expectLayout("#below").toMatchBox({ x: 0, y: 20, width: 60, height: 10 });
  scene.expectLayout("#styled").toMatchBox({ x: 0, y: 0, width: 100, height: 30 });
});

// What only a table reads of its style lays it out again too.
describeScene("The way of a table", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 100px; background: #ffffff; }
    table { border-spacing: 0; width: 200px; }
    td { padding: 0; }
    td div { width: 40px; height: 10px; }
    #long { width: 100px; }
    caption { height: 20px; }
    #way:hover { table-layout: fixed; caption-side: bottom; }
  `);
  scene.root(() => (
    <div id="page">
      <table id="way"><caption id="title" /><tbody><tr><td id="short-cell"><div /></td><td><div id="long" /></td></tr></tbody></table>
    </div>
  ));
  scene.expectLayout("#title").toMatchBox({ x: 0, y: 0, width: 200, height: 20 });
  scene.action("another way", action => { action.hover("#short-cell"); });
  scene.expectLayout("#short-cell").toMatchBox({ x: 0, y: 0, width: 100, height: 10 });
  scene.expectLayout("#title").toMatchBox({ x: 0, y: 10, width: 200, height: 20 });
});

const wider = signal(false);

// The cells share their borders: the widest one wins, and each cell has half of it. What is absolute goes from the inside of that half.
describeScene("Borders that the cells share", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 100px; background: #ffffff; }
    #grid { border-collapse: collapse; border: 3px solid #000000; }
    td { padding: 2px; border: 1px solid #ee3333; }
    td div { width: 40px; height: 10px; }
    #head { border-bottom: 4px solid #3333ee; }
    #holds { position: relative; }
    #holds:hover { border-color: #33ee33; }
    #pin { position: absolute; right: 0; bottom: 0; width: 6px; height: 4px; }
    .wider { border-right: 7px solid #33ee33; }
    .change { width: 30px; height: 10px; }
  `);
  scene.root(() => (
    <div id="page">
      <table id="grid"><tbody>
        <tr id="head"><td id="first"><div /></td><td><div /></td></tr>
        <tr id="last"><td id="wins" className={wider.get() ? "wider" : ""}><div /></td><td id="holds"><div /><div id="pin" /></td></tr>
      </tbody></table>
      <div className="change" id="widen" onClick={() => wider.set(true)} />
    </div>
  ));
  scene.expectLayout("#grid").toMatchBox({ x: 0, y: 0, width: 95, height: 38 });
  scene.expectLayout("#first").toMatchBox({ x: 1.5, y: 1.5, width: 46, height: 17.5 });
  scene.expectLayout("#holds").toMatchBox({ x: 47.5, y: 19, width: 46, height: 17.5 });
  scene.expectLayout("#pin").toMatchBox({ x: 86, y: 31, width: 6, height: 4 });
  scene.expectPixel(20, 1).toBeColor("#000000");
  scene.expectPixel(20, 18).toBeColor("#3333ee");
  scene.expectPixel(47, 28).toBeColor("#ee3333");
  // As wide as before, it is only painted again: the row, the group and the table find their numbers right.
  scene.action("another color", action => {
    action.hover("#holds");
    action.expectWorkToRespect({ arranged: 5 });
  });
  scene.action("a wider border", action => { action.click("#widen"); });
  scene.expectLayout("#grid").toMatchBox({ x: 0, y: 0, width: 101, height: 38 });
  scene.expectLayout("#first").toMatchBox({ x: 1.5, y: 1.5, width: 49, height: 17.5 });
  scene.expectLayout("#pin").toMatchBox({ x: 92, y: 31, width: 6, height: 4 });
  scene.expectPixel(50, 28).toBeColor("#33ee33");
});

function many(): UINode[] {
  const out: UINode[] = [];
  for (let i = 0; i < 300; i++) out.push(<tr className={i % 2 === 0 ? "even" : "odd"}><td><div /></td><td><div /></td></tr>);
  return out;
}

// Only the borders in view are painted, wherever the table was scrolled to.
describeScene("Shared borders that scroll", scene => {
  scene.env({ platform: "macos", viewport: { width: 120, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #view { width: 120px; height: 100px; overflow-y: auto; background: #ffffff; }
    table { border-collapse: collapse; }
    td { padding: 0; border-left: 2px solid #ee3333; }
    td div { width: 40px; height: 18px; }
    .even { border-bottom: 2px solid #3333ee; }
    .odd { border-bottom: 2px solid #33ee33; }
  `);
  scene.root(() => <div id="view"><table><tbody>{many()}</tbody></table></div>);
  scene.expectPixel(20, 19).toBeColor("#3333ee");
  scene.expectPixel(20, 39).toBeColor("#33ee33");
  // 201 rows of 20: the first one in view is odd now.
  scene.action("far down", action => { action.scroll("#view", { deltaY: 4020 }); });
  scene.expectPixel(20, 19).toBeColor("#33ee33");
  scene.expectPixel(20, 39).toBeColor("#3333ee");
  scene.expectPixel(42, 30).toBeColor("#ee3333");
  scene.expectPixel(20, 30).toBeColor("#ffffff");
});

console.log("TS_NATIVE_UI_SCENE_TABLE_DONE");
