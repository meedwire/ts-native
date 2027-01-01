// The pictures that a page shows from the network. The program of an app has it only when the app shows one (`ts-native-ui-app/src/app-sources.ts`):
// `fetch` is large.
import { setTimeout } from "native:timers";
import { ntuiImageDecideDecode } from "@meedwire/ts-native-ui-engine/image-policy";
import { farLineOf, type GotPicture, type PictureSource } from "./far-line.ts";
import type { PictureNet } from "./quad-pictures.ts";

const BUSY = 429, SLOW = 408, BROKEN = 500;

async function download(source: string): Promise<Uint8Array> {
  const response = await fetch(source);
  if (!response.ok) throw new Refused("the server answered " + response.status, response.status === SLOW || response.status === BUSY || response.status >= BROKEN);
  const said = Number(response.headers.get("content-length") ?? "0"), much = ntuiImageDecideDecode(said, 1, 1);
  if (!much.allowed) throw new Refused(much.reason, false);
  const bytes = await response.bytes(), all = ntuiImageDecideDecode(bytes.length, 1, 1);
  if (!all.allowed) throw new Refused(all.reason, false);
  return bytes;
}
class Refused extends Error {
  again: boolean;
  constructor(reason: string, again: boolean) {
    super(reason);
    this.again = again;
  }
}

export const network: PictureSource = {
  // The address is not in the reason: it may have a key in it.
  get(source: string, got: GotPicture): void {
    download(source).then((bytes) => got(bytes, "", false), (error: unknown) => {
      if (error instanceof Refused) got(undefined, error.message, error.again); else got(undefined, "the network did not answer", true);
    });
  },
  later(ms: number, run: () => void): void { setTimeout(run, ms); },
};
export const farPictures: PictureNet = farLineOf(network);
