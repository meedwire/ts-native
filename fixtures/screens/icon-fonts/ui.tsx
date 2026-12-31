import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./icons.css";
import "./app.css";

// Icons that come from a font: by the classes of a library, by the letter itself, and beside a text.
function Glyphs(): UINode {
  return (
    <div className="page">
      <div className="row"><i className="ic-home" /><i className="ic-search blue" /><i className="ic-star" /><i className="ic-half" /><i className="icon ic-work" /><i className="ic-menu" /></div>
      <div className="row"><i className="ic-home big" /><i className="ic-star big blue" /><i className="ic-work small" /></div>
      <div className="row"><i className="ic-home woff" /><i className="ic-half woff" /><i className="ic-home ttf" /><i className="ic-half ttf" /></div>
      <div className="row"><span className="button">Settings</span><span className="icon">{"\ue8b6\ue88a"}</span></div>
      <p className="in-text">HOME {"\ue88a"} AND STAR {"\ue838"}, TWICE: {"\ue838\ue838"}</p>
    </div>
  );
}

// Icons by their names, which the font has as ligatures: `letter-spacing` and the features of the font say whether they are one letter.
function Names(): UINode {
  return (
    <div className="page">
      <div className="row"><i className="mi">home</i><i className="mi blue">search</i><i className="mi big">star_half</i><i className="mi">menu</i><i className="mi home" /></div>
      <div className="row"><i className="mi">homestar</i><i className="mi">home_</i><i className="mi">home_work</i></div>
      <div className="row"><i className="mi spaced">home</i>|<i className="mi spaced asked">home</i>|</div>
      <div className="row"><i className="mi none">menu</i>|<i className="mi refused">menu</i>|<i className="mi none asked">menu</i>|</div>
      <div className="row"><i className="mi ttf spaced">home</i>|<i className="mi ttf none">home</i>|<i className="mi ttf refused">home</i>|</div>
      <button className="button plain"><i className="mi">settings</i>SETTINGS</button>
      <p><i className="mi middle">star</i> Saved in the list, and <i className="mi middle up">HOME</i> is the first.</p>
    </div>
  );
}

// One family in three files, each with the letters of its `unicode-range`; and one whose two files say no range.
function Ranges(): UINode {
  const city = "Łódź";
  return (
    <div className="page ranges">
      <p>Zażółć gęślą jaźń, {city}</p>
      <p>Home {"\ue88a"} e coração {"\ue838"}</p>
      <p className="tall">Ação {"\ue8b8"} İstanbul</p>
      <p className="both">Čeština: AVATAR</p>
    </div>
  );
}

const page = signal("glyphs");
export default function App(): UINode {
  return (
    <div className="all">
      <button id="nav-names" className="nav" onClick={() => page.set("names")}>Names</button>
      <button id="nav-ranges" className="nav" onClick={() => page.set("ranges")}>Ranges</button>
      {page.get() === "names" ? <Names /> : page.get() === "ranges" ? <Ranges /> : <Glyphs />}
    </div>
  );
}
