// Maps of macOS in a list that scrolls, with a menu of the page over them (`--entry=map.tsx`).
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { WorldMap } from "./native/map.macos";
import "./app.css";

const PLACES = [
  { name: "São Paulo", latitude: -23.5505, longitude: -46.6333 }, { name: "Lisboa", latitude: 38.7223, longitude: -9.1393 }, { name: "Tokyo", latitude: 35.6762, longitude: 139.6503 },
  { name: "New York", latitude: 40.7128, longitude: -74.006 }, { name: "Nairobi", latitude: -1.2921, longitude: 36.8219 }, { name: "Sydney", latitude: -33.8688, longitude: 151.2093 },
];
const open = signal(false), meters = signal(12000);
function zoom(to: number): void {
  meters.set(to);
  open.set(false);
}

export default function App(): UINode {
  return (
    <div className="page">
      <div className="bar">
        <div className="title">Maps of the system</div>
        <button id="open" className="more" onClick={() => open.set(!open.get())}>Menu</button>
      </div>
      <div id="list" className="list">{PLACES.map((place) => (
        <div key={place.name} className="card">
          <div className="name">{place.name}</div>
          <WorldMap className="calendar" latitude={place.latitude} longitude={place.longitude} meters={meters.get()} />
        </div>
      ))}</div>
      {open.get() ? (
        <div id="menu" className="menu">
          <button className="item" onClick={() => zoom(3000)}>Closer</button>
          <button className="item" onClick={() => zoom(60000)}>Farther</button>
        </div>
      ) : null}
    </div>
  );
}
