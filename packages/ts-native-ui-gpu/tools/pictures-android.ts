// A picture read on Android: the bytes of the file in hexadecimal, and the largest side to decode to. Run by `quad-picture-file.native.test.ts`.
import { toolArgument } from "@meedwire/native-webgpu/tools/platform-init";
import { closePicture, openPicture, pictureState } from "../src/quad-picture-file.android.ts";
import { bytesOf, sayPicture } from "./picture-line.ts";

const most = Number(toolArgument(1));
sayPicture(openPicture("far", bytesOf(toolArgument(0)), () => most), pictureState, closePicture);
