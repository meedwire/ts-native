# @meedwire/ts-native

TypeScript compiled to a native binary, without a JavaScript engine. This package is the `ts-native` command.

```bash
bunx @meedwire/ts-native@latest init my-app --template app --platform macos,android
bunx @meedwire/ts-native@latest init my-program
```

| In the project | What it does |
| --- | --- |
| `ts-native build` | builds each platform of `ts-native.json` |
| `ts-native run` | builds and opens |
| `ts-native dev` | opens the app and takes each saved file to it, without losing its state |
| `ts-native types` | writes the types of the system APIs you import (`apple:`, `android:`, `c:`) and the addresses of your pages |
| `ts-native update` | publishes versions of the app over the network, follows, pauses and cancels them |
| `ts-native cache` | shows what the compiler keeps on this machine; `cache clean` removes it |
| `ts-native eject` | copies the host of a system into the project, to change it |

It needs [Bun](https://bun.sh) 1.3 or newer, and the tools of the system you build for: Xcode, or JDK 17 with Gradle and the NDK, or Zig for Windows.

Guides, examples and what is supported: [github.com/meedwire/ts-native](https://github.com/meedwire/ts-native). This is a beta: the API can change.
