// A picture read on Windows. The first argument is the bytes of the file in hexadecimal, or `file:` and a name next to the program; the second
// is the largest side to decode to. Run by `scripts/windows/pictures-prove.ts`; `pictures-android.ts` is the same for Android.
import "native:string";
import { toolArgument } from "@meedwire/native-webgpu/tools/platform-init";
import { closePicture, openPicture, pictureState, setQuadResources } from "../src/quad-picture-file.windows.ts";
import { bytesOf, sayPicture } from "./picture-line.ts";

const told = toolArgument(0), most = Number(toolArgument(1)), local = told.startsWith("file:");
setQuadResources(".");
sayPicture(openPicture(local ? told.slice(5) : "far", local ? undefined : bytesOf(told), () => most), pictureState, closePicture);
