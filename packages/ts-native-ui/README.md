# @meedwire/ts-native-ui

Screens in TSX and CSS, compiled to native code and drawn on the GPU on macOS, iOS, Android and Windows. No WebView, no DOM, no JavaScript engine.

```tsx
import { signal } from "@meedwire/ts-native-ui";
import "./app.css";

const total = signal(0);

export default function App() {
  return <button className="count" onClick={() => total.set(total.get() + 1)}>{total.get()}</button>;
}
```

A project with everything in place:

```bash
bunx @meedwire/ts-native@latest init my-app --template app --platform macos,android
```

Pages go one per file in `app/`, with the names of Expo Router (`Stack`, `Tabs`, `Drawer`, `Link`, `useParams`): [routes](https://github.com/meedwire/ts-native/blob/main/documentation/guide/routes.md).

Guides, examples and what is supported: [github.com/meedwire/ts-native](https://github.com/meedwire/ts-native). This is a beta: the API can change.
