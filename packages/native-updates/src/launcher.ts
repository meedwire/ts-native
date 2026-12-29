// The program of the launcher: the installer brings it under the name of the app.
import { foreign } from "native:ffi";
import type { u32 } from "native:ffi";
import { runLauncher } from "./launcher-windows.ts";

const kernel = foreign.lib("kernel32");
const end = kernel.fn<(code: u32) => void>("ExitProcess");

end(runLauncher());
