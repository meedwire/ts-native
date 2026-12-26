// The same app with made-up accounts, kept only in memory: for the tests, for pictures and for measuring.
import { Date } from "native:date";
import { writtenAccounts, type Account } from "./src/accounts.ts";
import { start } from "./src/start.ts";
import "./app.css";

const NAMES: string[] = ["GitHub", "Google", "Cloudflare", "Amazon Web Services", "Figma", "Discord", "Slack", "npm", "Vercel", "Stripe", "Dropbox", "Notion", "Linear", "Sentry", "Docker Hub", "Bitwarden"];
const made: Account[] = NAMES.map((issuer, at) => ({
  id: "demo-" + at, issuer, name: at % 4 === 3 ? "" : "pessoa@exemplo.com", group: at % 3 === 0 ? "Trabalho" : at % 3 === 1 ? "Pessoal" : "",
  secret: "JBSWY3DPEHPK3PX" + "ABCDEFGHIJKLMNOP".charAt(at), digits: 6, period: 30, algorithm: "SHA1",
}));
let kept = writtenAccounts(made);

start({
  read: () => kept,
  write: (text) => { kept = text; },
  copy: () => {},
  before: () => undefined,
  now: () => Date.now(),
  quit: () => {},
});

