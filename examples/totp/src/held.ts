// What a screen holds while it is open.
import { effect, signal, usePathname, type Signal } from "@meedwire/ts-native-ui";

const leaving: (() => void)[] = [];

// A signal of a screen: what the person typed, a secret key above all, is not kept once they leave.
export function held<T>(empty: T): Signal<T> {
  const made = signal(empty);
  leaving.push(() => made.set(empty));
  return made;
}
effect(() => {
  usePathname();
  for (const clear of leaving) clear();
});
// What went wrong in the screen that is open.
export const problem = held("");
