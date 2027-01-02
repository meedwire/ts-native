# ts-native

TypeScript compiled to a native binary. No Node, no V8, no JavaScript engine inside. Only what the program imports goes into the binary: a `console.log` is 68 KB.

And `ts-native-ui`: screens in TSX and CSS, drawn on the GPU, from the same code on macOS, iOS, Android and Windows. No WebView, no DOM.

> **0.0.15-beta.** The API can change, and there are bugs. Read [what is supported](documentation/guide/support.md) before you choose it for something serious.
> The guides are in Portuguese for now.

[How it works](documentation/guide/how-it-works.md) · [How to use it](documentation/guide/using.md) · [Routes](documentation/guide/routes.md) · [What is supported](documentation/guide/support.md) · [Calling the system](documentation/guide/native.md) · [What was hard](documentation/guide/challenges.md) · [Versions](documentation/guide/versions.md)

## Start

You need [Bun](https://bun.sh) 1.3 or newer. Then, for each system you build for: Xcode (macOS and iOS), JDK 17, Gradle and the NDK (Android), Zig (Windows).

```bash
bunx @meedwire/ts-native@latest init my-app --template app --platform macos,android
cd my-app
bun run macos      # builds and opens
bun run android    # builds, installs and opens on the connected device
```

```tsx
import { signal } from "@meedwire/ts-native-ui";
import "./app.css";

const total = signal(0);

export default function App() {
  return <button className="count" onClick={() => total.set(total.get() + 1)}>{total.get()}</button>;
}
```

A program without a screen (terminal, server, library) is `--template lib`. It does not install the UI, nor know about it:

```ts
import { console } from "native:console";
import { createServer } from "native:http";

const server = createServer((request, response) => { response.end(`you asked for ${request.url}\n`); });
server.listen(8080, () => { console.log("http://localhost:8080"); });
```

## The size follows the imports

| Program (macOS arm64, `-O2`) | Binary |
| --- | ---: |
| `console.log` | 68 KB |
| + JSON | 102 KB |
| + threads | 234 KB |
| + `fetch` | 796 KB |
| HTTP server | 2.7 MB |

The same `console.log` made by `bun build --compile` is 139.5 MB. How it was measured: [benchmarks/binary-size](benchmarks/binary-size/README.md).

## The system, in TypeScript

The APIs of the system are imports, with the types of its SDK. There is no bridge to write:

```ts
import { activity } from "android:app";
import { Intent, IntentFilter } from "android:android.content";
import { BatteryManager } from "android:android.os";

const battery = activity.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
const level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
```

The whole example, for macOS, iOS and Android: [examples/battery](examples/battery). A `.swift` or `.kt` file can also be imported, when you want one.

## Libraries

With the API of the ones you know, written in TypeScript. Who does not import one has nothing of it in the binary.

| For | Packages | Guide |
| --- | --- | --- |
| expo-router: a page per file, `Stack`, `Tabs`, `Drawer` | `ts-native-ui` | [routes](documentation/guide/routes.md) |
| React hooks, React Native components | `ts-native-ui-react`, `ts-native-ui-react-native` | [react](documentation/guide/react.md) |
| axios | `native-axios` | [axios](documentation/guide/axios.md) |
| zustand | `native-store`, `ts-native-ui-store` | [state](documentation/guide/state.md) |
| TanStack Query | `native-query`, `ts-native-ui-query` | [query](documentation/guide/query.md) |
| react-native-mmkv | `native-app` (`createKv`), over `native-kv` | [native-app](packages/native-app/README.md) |
| Firebase: Auth, Firestore, Realtime Database | `native-firebase` | [firebase](documentation/guide/firebase.md) |
| updates of an app over the network | `native-updates`, `ts-native-ui-updates` | [updates](documentation/guide/updates.md) |
| work with the app closed: service worker, `BroadcastChannel`, `navigator.locks` | `native-background` | [background](documentation/guide/background.md) |

An update on Windows and Android sends only what changed, a version that fails goes back by itself, and you see what happened on each device.

## What is not there yet

- **iOS runs in the simulator only.** Apps open and are drawn with Metal; none was tried on an iPhone yet.
- **JavaScript packages from npm do not get in.** It is a choice: only strictly typed TypeScript compiles. `any` is refused.
- **Building a big app takes minutes** in `-O2`. The `dev` command changes one file in under a second.
- **On an entry-level Android phone** it opens slower than a native list.
- The rest is in the [support map](documentation/guide/support.md), which a script generates by running each piece, and in [KNOWN_ISSUES](documentation/reference/KNOWN_ISSUES.md).

## Packages

| Package | What it is |
| --- | --- |
| [`@meedwire/ts-native`](packages/ts-native) | the `ts-native` command: creates, builds and runs projects |
| [`@meedwire/ts-native-ui`](packages/ts-native-ui) | signals, components and types of the UI |

The others are pieces of these two: [packages/README.md](packages/README.md). MIT, except `@meedwire/otpauth`, a TypeScript version of [otpauth](https://github.com/hectorm/otpauth) with its own MIT notice, and the ones that follow the API of another library and credit it in their notice: [TanStack Query](https://github.com/TanStack/query), [axios](https://github.com/axios/axios) and [zustand](https://github.com/pmndrs/zustand).

## This repository

`examples/` has complete apps: `bun run scripts/run-example.ts --example=ts-native-ui-example` opens one. Before a change, read [CONTRIBUTING](documentation/governance/CONTRIBUTING.md);
`bun run check:ai` and `bun run test:ui` are the quick checks.
