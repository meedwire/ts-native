// Components of the system (`native/`) as elements of the page: in a list that scrolls, cut by its corners, with a menu of the page over them.
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Calendar } from "./native/calendar";
import "./app.css";

const open = signal(false), enabled = signal(true), clicks = signal(0), day = signal("");
const rows = Array.from({ length: 60 }, (_, i) => i);

function Row(props: { at: number }): UINode {
  if (props.at % 6 !== 2) return <div className="row" onClick={() => clicks.set(clicks.get() + 1)}>{`Row ${props.at + 1}`}</div>;
  return (
    <div className="card">
      <div className="name">{`Calendar of the system, in row ${props.at + 1}`}</div>
      <Calendar className="calendar" enabled={enabled.get()} onPick={(picked) => day.set(picked)} />
    </div>
  );
}
function Menu(): UINode {
  return (
    <div id="menu" className="menu">
      <button className="item" onClick={() => { enabled.set(!enabled.get()); open.set(false); }}>{enabled.get() ? "Disable the calendars" : "Enable the calendars"}</button>
      <button className="item" onClick={() => { clicks.set(0); day.set(""); open.set(false); }}>Count from zero</button>
      <button className="item" onClick={() => open.set(false)}>Close</button>
    </div>
  );
}
export default function App(): UINode {
  return (
    <div className="page">
      <div className="bar">
        <div className="title">{day.get() === "" ? `Native views, ${clicks.get()} clicks` : `Day ${day.get()}`}</div>
        <button id="open" className="more" onClick={() => open.set(!open.get())}>Menu</button>
      </div>
      <div id="list" className="list">{rows.map((at) => <Row key={at} at={at} />)}</div>
      {open.get() ? <Menu /> : null}
    </div>
  );
}
