import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Markers and numbers of lists. Compared with Chrome by `bun run test:ui-chrome html-lists`.
export default function App(): UINode {
  return <div className="page">
    <ul id="discs"><li id="one">um</li><li id="two">dois<ul id="circles"><li id="inner">dentro<ul><li id="deep">mais dentro</li></ul></li></ul></li></ul>
    <ol id="numbers"><li id="n1">primeiro</li><li id="n2">segundo</li></ol>
    <ol id="from" start={9}><li>nove</li><li id="ten">dez</li></ol>
    <ol id="back" reversed><li>tres</li><li>dois</li><li id="last">um</li></ol>
    <ol type="a"><li>a</li><li value={8}>h</li><li type="I">IX</li></ol>
    <ul className="inside"><li id="in">dentro da linha</li><li><span>outro</span></li></ul>
    <ol className="inside zero"><li id="in-number">com zero</li></ol>
    <ul className="plain"><li id="bare">sem marcador</li></ul>
    <ul className="square"><li id="big">grande</li><li className="row"><span>flex</span><span>sem marcador</span></li></ul>
    <ul><li id="paragraph"><p>um paragrafo dentro</p></li><li className="center">no meio</li></ul>
    <ol className="roman"><li>quatro</li></ol>
  </div>;
}
