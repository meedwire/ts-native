// What a person does in the app, with made-up accounts and a clock that stays at the second 59 (a vector of RFC 6238).
// Runs in Bun from tests/app.test.ts, and compiled: bun run ../../cli.ts compile tests/app.tsx -o <out> && <out>
import "native:string";
import { __ntui_set_visible } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";
import { console } from "native:console";
import { readFileSync } from "native:fs";
import { readAccounts } from "../src/accounts.ts";
import { openVault, type Computer } from "../src/vault.ts";
import { start } from "../src/start.ts";
import { RoutedPage, setRoutes } from "@meedwire/ts-native-ui-engine/box-tree/routes";
import Layout from "../app/_layout.tsx";
import Add from "../app/add.tsx";
import Edit from "../app/edit/[id].tsx";
import List from "../app/index.tsx";
import Settings from "../app/settings.tsx";

const RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", OTHER = "JBSWY3DPEHPK3PXP";
const OLD = '[{"id":"1","issuer":"Old bank","accountName":"me","secret":"' + RFC + '","algorithm":"SHA1","digits":6,"period":30,"createdAt":1,"group":"Money"},' +
  '{"id":"2","issuer":"Old mail","accountName":"","secret":"' + OTHER + '","algorithm":"SHA1","digits":6,"period":30,"createdAt":2,"group":""}]';
const RETURN = 7;

let kept: string | undefined, copied = "", broken = false, old: string | undefined;
function check(what: string, right: boolean): void { if (!right) throw new Error("wrong: " + what); }
const names = (): string => readAccounts(kept ?? "").map((account) => account.issuer + "/" + account.name + "/" + account.group).join(" ");

const computer: Computer = {
  read: () => { if (broken) throw new Error("the keychain is locked"); return kept; },
  write: (text) => { if (broken) throw new Error("the keychain is locked"); kept = text; },
  copy: (text) => { copied = text; },
  before: () => old,
  now: () => 59_000,
  quit: () => {},
};
start(computer);
setRoutes([
  { path: "/", layouts: [Layout], page: List }, { path: "/add", layouts: [Layout], page: Add },
  { path: "/edit/[id]", layouts: [Layout], page: Edit }, { path: "/settings", layouts: [Layout], page: Settings },
], "");

describeScene("Authenticator", (scene) => {
  scene.env({ platform: "macos", viewport: { width: 380, height: 600, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0.5 });
  scene.css(readFileSync("app.css", "utf8"));
  scene.root(() => <RoutedPage />);

  scene.action("an account typed by hand", (action) => {
    action.click("#add-first");
    action.click("#pick-Manual");
    action.click("#save");
    action.expectText("#problem").toHaveLines([{ text: "Informe o serviço" }]);
    action.click("#issuer");
    action.type("GitHub");
    action.click("#name");
    action.type("ana");
    action.click("#secret");
    action.type("gezd gnbv gy3t qojq gezd gnbv gy3t qojq");
    action.expectText("#preview-code").toHaveLines([{ text: "287 082" }]);
    action.click("#pick-8");
    action.expectText("#preview-code").toHaveLines([{ text: "9428 7082" }]);
    action.click("#pick-6");
    action.click("#group");
    action.type("Work");
    action.key(RETURN);
    check("saved " + names(), names() === "GitHub/ana/Work");
  });
  scene.action("an account by its link", (action) => {
    action.click("#add");
    action.click("#link");
    action.type("otpauth://totp/Mail:bob%40example.com?secret=" + OTHER + "&issuer=Mail");
    action.click("#save");
    check("saved " + names(), names() === "GitHub/ana/Work Mail/bob@example.com/");
  });
  scene.action("search, and Enter copies the first", (action) => {
    action.click("#search");
    action.type("git");
    action.key(RETURN);
    check("copied " + copied, copied === "287082");
  });
  scene.action("a wrong key is refused", (action) => {
    action.click("#add");
    action.click("#link");
    action.type("otpauth://totp/x");
    action.click("#save");
    check("nothing saved", names() === "GitHub/ana/Work Mail/bob@example.com/");
    action.click("#back");
  });
  scene.action("the previous app, twice", (action) => {
    old = OLD;
    action.click("#settings");
    action.click("#bring");
    action.expectText("#brought").toHaveLines([{ text: "2 contas trazidas e conferidas" }]);
    check("brought " + names(), names() === "GitHub/ana/Work Mail/bob@example.com/ Old bank/me/Money Old mail//");
    action.click("#bring");
    action.expectText("#brought").toHaveLines([{ text: "Todas as contas já estão aqui" }]);
    action.click("#back");
  });
  scene.action("a group, then an account with a new name", (action) => {
    action.click("#group-Money");
    action.click("#edit-0");
    action.click("#issuer");
    action.type(" 2");
    action.click("#save");
    check("renamed " + names(), names() === "GitHub/ana/Work Mail/bob@example.com/ Old bank 2/me/Money Old mail//");
  });
  scene.action("delete asks first", (action) => {
    action.click("#edit-0");
    action.click("#delete");
    action.click("#keep");
    action.click("#delete");
    action.click("#delete-sure");
    check("deleted " + names(), names() === "GitHub/ana/Work Mail/bob@example.com/ Old mail//");
  });
  scene.action("a keychain that does not open is never written over", (action) => {
    const before = kept;
    broken = true;
    action.click("#edit-0");
    action.click("#delete");
    action.click("#delete-sure");
    action.expectText("#problem").toHaveLines([{ text: "Não foi possível salvar: the keychain is locked" }]);
    check("kept as it was", kept === before);
    action.click("#back");
    openVault(computer);
    action.expectText("#why").toHaveLines([{ text: "the keychain is locked" }]);
    broken = false;
    action.click("#again");
    action.click("#edit-0");
    action.click("#back");
  });
  scene.action("what was typed is gone after leaving", (action) => {
    action.click("#add");
    action.click("#pick-Manual");
    action.click("#secret");
    action.type("gezd gnbv");
    action.click("#back");
    action.click("#add");
    action.expectText("#link").toHaveLines([{ text: "otpauth://totp/..." }]);
    action.click("#back");
  });
});
__ntui_set_visible(false);
console.log("AUTHENTICATOR_DONE");
