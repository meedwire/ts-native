import { shallow } from "@meedwire/native-store/shallow";
import { useRef } from "react";

/** SELECTOR, but what has the same things inside as the last one is the last one: the component does not run for it. */
export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  const last = useRef<U>();
  return (state) => {
    const next = selector(state), before = last.current;
    if (before !== undefined && shallow(before, next)) return before;
    last.current = next;
    return next;
  };
}
