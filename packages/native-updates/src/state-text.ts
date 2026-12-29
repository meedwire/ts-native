// The state of a device as text. Apart from the rest of what travels, which brings the signatures: the launcher reads this and has none of them.
import { JSON } from "native:json";
import type { DeviceState, Installed } from "./device.ts";
import type { DeviceEvent, Extra, HealthEvent, StepEvent } from "./steps.ts";

/** Events by kind: the typed reader takes one shape for each list. */
export interface Events { readonly steps: readonly StepEvent[]; readonly healths: readonly HealthEvent[] }
interface StateText extends Events {
  readonly device: string;
  readonly order: number;
  readonly embedded: Installed;
  readonly current: Installed;
  readonly before: Installed | null;
  readonly next: Installed | null;
  readonly trying: boolean;
  readonly open: boolean;
  readonly cut: number;
  readonly refused: readonly string[];
  readonly canceled: readonly string[];
  readonly extra?: Extra;
}

export function split(events: readonly DeviceEvent[]): Events {
  const steps: StepEvent[] = [], healths: HealthEvent[] = [];
  for (const event of events) if (event.kind === "step") steps.push(event); else healths.push(event);
  return { steps, healths };
}
export function joined(of: Events): DeviceEvent[] {
  const all: DeviceEvent[] = [...of.steps, ...of.healths];
  return all.sort((a, b) => a.order - b.order);
}

export function more(extra: Extra | undefined): { extra?: Extra } { return extra === undefined ? {} : { extra }; }

export function writeState(state: DeviceState): string {
  const { device, order, embedded, current, before, next, trying, open, cut, refused, canceled } = state;
  return JSON.stringify({ device, order, embedded, current, before, next, trying, open, cut, refused, canceled, ...split(state.events), ...more(state.extra) });
}
export function readState(text: string): DeviceState {
  const { device, order, embedded, current, before, next, trying, open, cut, refused, canceled, steps, healths, extra } = JSON.parse<StateText>(text);
  return { device, order, events: joined({ steps, healths }), embedded, current, before, next, trying, open, cut, refused, canceled, ...more(extra) };
}
