// The keys of a keyboard for the app: what a shortcut hears, with a field in focus or not. The engine asks here before it does what the key
// does by itself, as a page's `keydown`: whoever answers `true` took it.
import { endWithOwner } from "./signals.ts";

export interface UIKeyPress {
  /** The name of the web: "ArrowLeft", "Escape", "Enter", "Tab"... or the character. A letter with ctrl or meta comes in lower case. */
  key: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  /** A text field is in focus. What is written in it does not come here; the other keys do. */
  typing: boolean;
}
export type UIKeyListener = (press: UIKeyPress) => boolean;

interface Listening { hear: UIKeyListener; layer: number }
// In the order they are asked. The list is never changed in place: a listener may end another, or itself, while a key goes around.
let listening: Listening[] = [];

/**
 * Hears the keys until what it returns is called, or until the component it was called in leaves. The higher `layer` is asked first (a sheet
 * over a page), and in the same layer the one that came last.
 */
export function onKey(hear: UIKeyListener, layer: number = 0): () => void {
  const own: Listening = { hear, layer }, at = listening.findIndex((other) => other.layer <= layer);
  listening = at < 0 ? [...listening, own] : [...listening.slice(0, at), own, ...listening.slice(at)];
  const end = (): void => { listening = listening.filter((other) => other !== own); };
  endWithOwner(end);
  return end;
}

export function isKeyHeard(): boolean { return listening.length > 0; }
export function tellKey(press: UIKeyPress): boolean {
  for (const { hear } of listening) if (hear(press)) return true;
  return false;
}
