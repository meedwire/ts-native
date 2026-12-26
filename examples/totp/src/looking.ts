// What the person looks for in the list. It stays while they are in another screen, and the search ends when they leave the app.
import { effect, isAppVisible, signal } from "@meedwire/ts-native-ui";

export const search = signal("");
export const group = signal("");

// What just came in is not to stay hidden behind an old search.
export function showAll(): void {
  search.set("");
  group.set("");
}
effect(() => { if (!isAppVisible()) search.set(""); });
