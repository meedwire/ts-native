# ts-native

TypeScript compiled to a native binary. No Node, no V8, no JavaScript engine inside. Only what the program imports goes into the binary: a `console.log` is 81 KB.

And `ts-native-ui`: screens in TSX and CSS, drawn on the GPU, from the same code on macOS, iOS, Android and Windows. No WebView, no DOM.

> **0.0.3-beta.** The API can change, and there are bugs. Read [what is supported](documentation/guide/support.md) before you choose it for something serious.
> The guides are in Portuguese for now.

[How it works](documentation/guide/how-it-works.md) · [How to use it](documentation/guide/using.md) · [What is supported](documentation/guide/support.md) · [Calling the system](documentation/guide/native.md) · [What was hard](documentation/guide/challenges.md) · [Versions](documentation/guide/versions.md)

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
| `console.log` | 81 KB |
| + JSON | 140 KB |
| + threads | 306 KB |
| + `fetch` | 923 KB |
| HTTP server | 3.2 MB |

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

The whole example, for macOS and Android: [examples/battery](examples/battery). A `.swift` or `.kt` file can also be imported, when you want one.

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

The others are pieces of these two: [packages/README.md](packages/README.md). MIT, except `@meedwire/otpauth`, a TypeScript version of [otpauth](https://github.com/hectorm/otpauth) with its own MIT notice.

## This repository

`examples/` has complete apps: `bun run scripts/run-example.ts --example=ts-native-ui-example` opens one. Before a change, read [CONTRIBUTING](documentation/governance/CONTRIBUTING.md);
`bun run check:ai` and `bun run test:ui` are the quick checks.
