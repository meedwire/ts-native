import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Values of CSS: the unit `ex`, the functions of numbers in `calc()`, `translate3d` with no depth, the position of a background by axis and `:dir()`.
export default function App(): UINode {
  return <div className="page">
    <div id="ex" className="bar ex" />
    <div id="exCalc" className="bar exCalc" />
    <div id="root" className="bar root" />
    <div id="sine" className="bar sine" />
    <div id="power" className="bar power" />
    <div id="moved" className="bar moved" />
    <div id="dir" className="bar dir" />
    <div id="other" className="bar other" />
    <div className="picture x" />
    <div className="picture y" />
    <div className="picture xy" />
    <div className="picture after" />
    <div className="picture before" />
    <div className="picture edge" />
  </div>;
}
