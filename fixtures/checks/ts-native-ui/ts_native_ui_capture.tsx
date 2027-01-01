// `captureWindow`: sem janela recusa com o motivo; com ela, quem faz a imagem recebe as opções. A imagem em si é de `window-capture.native.test.ts`.
import { console } from "native:console";
import "native:string";
import { captureWindow, registerCapture } from "@meedwire/ts-native-ui/capture";

async function main(): Promise<void> {
  const refused = await captureWindow().then(() => "imagem", (error: unknown) => error instanceof Error ? error.message : "?");
  console.log(refused === "captureWindow: there is no window" ? "sem janela: ok" : "divergente: " + refused);
  registerCapture(async ({ maxWidth = 1600, quality = 0.7 }) => ({ url: "data:image/jpeg;base64," + quality, width: maxWidth, height: 10 }));
  const usual = await captureWindow(), own = await captureWindow({ maxWidth: 800, quality: 0.5 });
  const said = [usual.url, usual.width, own.url, own.width].join(" ");
  console.log(said === "data:image/jpeg;base64,0.7 1600 data:image/jpeg;base64,0.5 800" ? "opções: ok" : "divergente: " + said);
  console.log("TS_NATIVE_UI_CAPTURE_DONE");
}
main().catch(() => console.log("FALHA"));
