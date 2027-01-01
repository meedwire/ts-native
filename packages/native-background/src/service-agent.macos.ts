// A LaunchAgent for each service: launchd opens it now and at each login, and again when it dies.
import { agentOf, type Agent } from "./agent.macos.ts";
import { onLeave } from "./process.ts";
import { SERVICE } from "./opened.ts";
import { WOKEN } from "./woken.ts";

const ALWAYS = "<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>";
function agentFor(written: string): Agent { return agentOf("service." + written, WOKEN + SERVICE + written); }

/** Asks for the service, if it is not there yet: an app asks for the same at each opening. */
export function putService(written: string): void {
  const agent = agentFor(written), text = agent.text(ALWAYS);
  if (agent.read() !== text) agent.put(text);
}
/** Takes it back. launchd tells the process to end, and ends it 20 seconds later. */
export function takeService(written: string): void {
  const agent = agentFor(written);
  if (agent.read() !== undefined) agent.put(undefined);
}
/** Runs `run` when this process, the one of the service, is told to end. */
export function onTold(_written: string, run: () => void): void { onLeave(run); }
