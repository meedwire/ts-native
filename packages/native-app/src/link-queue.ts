// The addresses that came for the app. One that came before anyone listened waits for the first.
import { isAppLink } from "./link-address.ts";
import { listeners, type Listeners } from "./listeners.ts";

export interface LinkQueue {
  take(address: string): void;
  on(listener: (address: string) => void): () => void;
}

export function linkQueue(): LinkQueue {
  let waiting: string[] = [];
  const heard: Listeners<string> = listeners<string>();
  return {
    take: (address: string): void => {
      if (!isAppLink(address)) return;
      if (heard.size() === 0) waiting.push(address);
      else heard.tell(address);
    },
    on: (listener: (address: string) => void): () => void => {
      const stop = heard.add(listener), kept = waiting;
      waiting = [];
      for (const address of kept) heard.tell(address);
      return stop;
    },
  };
}
