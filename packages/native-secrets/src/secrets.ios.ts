// iOS: the same keychain as macOS; each app has its own.
export { readSecret, removeSecret, writeSecret } from "./secrets.macos.ts";
