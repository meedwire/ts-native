// The app itself before the system: it ends, and it opens a link in another app. Each file is of one system, and the compiler takes the one of the target; `system.ts` says what
// each of them has and stands for the systems that have none. On Android the system comes with the window: call from components and handlers, not
// from a module as it starts.
import { openAddress } from "./system.ts";
import { isWebAddress } from "./address.ts";

export { quitApp } from "./system.ts";

/** Opens a page, a message or a phone call in the app of the person that takes it. Any other kind of address is refused: it could run a program. */
export function openLink(address: string): void {
  if (!isWebAddress(address)) throw new Error("native-app: only http, https, mailto, tel and sms are opened: " + address);
  openAddress(address);
}
