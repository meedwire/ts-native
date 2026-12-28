// If the app is in front, as the system says: each `activity.<system>.ts` watches it and tells here.
import { listeners, type Listeners } from "./listeners.ts";

export interface ActivityState {
  isActive(): boolean;
  onChange(listener: (active: boolean) => void): () => void;
  tell(active: boolean): void;
}

export function activityState(first: boolean): ActivityState {
  let now = first;
  const heard: Listeners<boolean> = listeners<boolean>();
  return {
    isActive: (): boolean => now,
    onChange: (listener: (active: boolean) => void): () => void => heard.add(listener),
    tell: (active: boolean): void => {
      if (active === now) return;
      now = active;
      heard.tell(active);
    },
  };
}
