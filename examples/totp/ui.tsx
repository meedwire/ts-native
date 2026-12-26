import { Date } from "native:date";
import { quitApp } from "@meedwire/native-app";
import { writeClipboard } from "@meedwire/native-clipboard";
import { readSecret, writeSecret } from "@meedwire/native-secrets";
import { start } from "./src/start.ts";
import "./app.css";

const SERVICE = "dev.nativets.example.totp", ACCOUNTS = "accounts";

start({
  read: () => readSecret(SERVICE, ACCOUNTS),
  write: (text) => writeSecret(SERVICE, ACCOUNTS, text),
  copy: (text) => writeClipboard(text, { secret: true }),
  before: undefined,
  now: () => Date.now(),
  quit: quitApp,
});

