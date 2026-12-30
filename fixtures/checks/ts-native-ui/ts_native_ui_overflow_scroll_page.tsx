// The page of the example, in a program that shows it: by itself nobody names it, and what nobody names is not in the binary (KNOWN_ISSUES 673).
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import OverflowScrollPage from "../../../examples/ts-native-ui-example/app/overflow-scroll";

export default function App(): UINode { return <OverflowScrollPage />; }
