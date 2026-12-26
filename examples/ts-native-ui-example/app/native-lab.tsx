import { push, signal, type UINode } from "@meedwire/ts-native-ui";
import { Calendar } from "../../native-view/native/calendar";

// UM COMPONENTE DO SISTEMA NA PAGINA: o calendario do Android, do macOS ou do Windows, com props, evento, cantos cortados e um aviso por cima.
const day = signal<string>("");
const enabled = signal<boolean>(true);
const noticed = signal<boolean>(false);

export function resetNativeLab(): void {
  day.set("");
  enabled.set(true);
  noticed.set(false);
}

export default function NativeLabPage(): UINode {
  return (
    <section id="scene-native-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">Native Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-buttons">
        <button id="native-enabled" className="lab-button" onClick={() => enabled.set(!enabled.get())}>{enabled.get() ? "Desligar" : "Ligar"}</button>
        <button id="native-notice" className="lab-button" onClick={() => noticed.set(!noticed.get())}>{noticed.get() ? "Tirar o aviso" : "Aviso por cima"}</button>
      </div>
      <div id="native-day" className="lab-note">{day.get() === "" ? "Escolha um dia" : "Dia " + day.get()}</div>
      <div className="native-stage">
        <Calendar className="native-calendar" enabled={enabled.get()} onPick={(picked) => day.set(picked)} />
        {noticed.get() ? <div className="native-notice">Desenhado pela página, por cima do sistema</div> : null}
      </div>
    </section>
  );
}
