// Components that are not of the app: the one that `memo` makes, and the one that holds an error.
import { isComponentNode, isElement, isFragment, type UIComponent, type UIComponentNode, type UIElement, type UIFragment, type UINode, type UIProps } from "@meedwire/ts-native-ui";
import { jsx, jsxComponent, type UIIntrinsicElements } from "@meedwire/ts-native-ui/jsx-runtime";
import { useCallback, useRef, useState, type RefObject } from "./hooks.ts";
import { instanceNow } from "./instance.ts";
import { group, type FC, type Key, type ReactElement, type ReactNode } from "./types.ts";

// A component that is on the page by itself does not run when it is given the same. One without a hook is not, and runs with who holds it: this gives it
// a place. With SAME, it is who says what is the same.
export function memo<P extends object>(component: FC<P>, same?: (before: Readonly<P>, next: Readonly<P>) => boolean): FC<P> {
  const placed = (props: P): UINode | null => { instanceNow("memo"); return component(props); };
  if (same === undefined) return placed;
  return (props: P): UIComponentNode => {
    const shown = useRef(props);
    if (shown.current !== props && !same(shown.current, props)) shown.current = props;
    return jsxComponent(placed, shown.current);
  };
}

// JSX without the syntax. The children come after the props.
export function createElement<P extends object>(type: UIComponent<P>, props: P & { key?: Key }, ...children: ReactNode[]): ReactElement;
export function createElement<P extends object>(type: UIComponent<P>, props?: null, ...children: ReactNode[]): ReactElement;
export function createElement<T extends keyof UIIntrinsicElements>(type: T, props?: UIIntrinsicElements[T] | null, ...children: ReactNode[]): ReactElement;
export function createElement(type: string | UIComponent<object>, props?: (UIProps & { key?: Key }) | null, ...children: ReactNode[]): ReactElement {
  const { key, ...own }: UIProps & { key?: Key } = props ?? {};
  if (children.length > 0) own.children = children.length === 1 ? children[0] : children;
  return typeof type === "string" ? jsx(type, own, key) : jsx(type, own, key);
}
// What JSX or `createElement` gives, and not a text or a number.
export function isValidElement(value: ReactNode): value is UIElement | UIComponentNode | UIFragment {
  if (value === null || value === undefined || typeof value === "boolean" || Array.isArray(value)) return false;
  return isElement(value) || isComponentNode(value) || isFragment(value);
}
export function createRef<T>(): RefObject<T | null> { return { current: null }; }

export interface FallbackProps { error: unknown; resetErrorBoundary: () => void }
export interface ErrorBoundaryProps {
  children?: ReactNode;
  fallback?: ReactNode;
  fallbackRender?: (props: FallbackProps) => ReactNode;
  onError?: (error: unknown) => void;
  onReset?: () => void;
}
interface Failure { error: unknown }
// Shows something else when what is inside throws, in the body or in an effect. What is thrown in an event goes to `onError` of ts-native-ui.
export function ErrorBoundary(props: ErrorBoundaryProps): ReactElement {
  const [failure, setFailure] = useState<Failure | undefined>(undefined), instance = instanceNow("ErrorBoundary");
  const reset = useCallback(() => { props.onReset?.(); setFailure(undefined); }, [props.onReset]);
  instance.catches = failure !== undefined ? undefined : (error: unknown) => { props.onError?.(error); setFailure({ error }); };
  if (failure === undefined) return group(props.children);
  return group(props.fallbackRender !== undefined ? props.fallbackRender({ error: failure.error, resetErrorBoundary: reset }) : props.fallback);
}
