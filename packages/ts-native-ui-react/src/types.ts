// The types that an app imports from `react`.
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, type UIChild, type UIIntrinsicElements } from "@meedwire/ts-native-ui/jsx-runtime";

export type ReactNode = UIChild;
export type ReactElement = UINode;
export type Key = string | number;
export type FC<P = {}> = (props: P) => UINode | null;
export type FunctionComponent<P = {}> = FC<P>;
export type ComponentType<P = {}> = FC<P>;
export type PropsWithChildren<P = {}> = P & { children?: ReactNode };
export type ComponentProps<T extends keyof UIIntrinsicElements | ((props: never) => UINode | null)> =
  T extends (props: infer P) => UINode | null ? P : T extends keyof UIIntrinsicElements ? UIIntrinsicElements[T] : never;
// What a component gives when it only holds CHILDREN.
export function group(children: ReactNode): ReactElement { return jsx(Fragment, { children }); }
