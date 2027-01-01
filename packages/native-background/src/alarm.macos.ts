// The LaunchAgent that opens the app with `WOKEN` each so many seconds.
import "native:string";
import { agentOf } from "./agent.macos.ts";
import { WOKEN } from "@meedwire/native-app/opened";

const EVERY = "<key>ProcessType</key><string>Background</string><key>StartInterval</key><integer>";
/** The seconds between two wakes that are asked for now; `undefined` for none, or for ones that open another program. */
export function asked(): number | undefined {
  const agent = agentOf("background", WOKEN), text = agent.read(), at = text?.indexOf(EVERY) ?? -1;
  if (text === undefined || at < 0) return undefined;
  const seconds = parseInt(text.slice(at + EVERY.length), 10);
  return text === agent.text(every(seconds)) ? seconds : undefined;
}
function every(seconds: number): string { return EVERY + seconds + "</integer>"; }
export function ask(seconds: number | undefined): void {
  const agent = agentOf("background", WOKEN);
  agent.put(seconds === undefined ? undefined : agent.text(every(seconds)));
}
/** If there is something to take back, also what another version of the app asked. */
export function isAsked(): boolean { return agentOf("background", WOKEN).read() !== undefined; }
