// Brings the pictures of a page: asks for each one, has it decoded and gives its texels to the page. Who opens a file is `quad-surface`, and
// who downloads one is `far-pictures.ts`, which only goes in an app that shows pictures of the network.
import { forgetRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { pictureAway, pictureGone, pictureNotBack, pictureRead, pictureSized, pictureUploads, pictures, picturesSeen, sideFor, wantedPictures, type Picture, type PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { PICTURE_SOLID } from "@meedwire/ts-native-ui-engine/box-tree/solid";
import { NTUI_IMAGE_SCHEME_DATA, ntuiImageClassifyScheme, ntuiImageDataUrlBytes } from "@meedwire/ts-native-ui-engine/image-policy";
import type { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";

export interface PictureDisk {
  // BYTES: what was downloaded; without them SOURCE is a file of the app. MOST: the largest side to decode it to, by its size. A file whose
  // size takes long to know comes with none, and the state says when it is there.
  open(source: string, bytes: Uint8Array | undefined, most: (width: number, height: number) => number): PictureFile | undefined;
  // 0 while it is decoded, `PICTURE_READY` or `PICTURE_SOLID` when its texels are there, -1 when they will not be, and 2, once, when a file that
  // came without a size has one.
  state(file: PictureFile): number;
  close(file: PictureFile): void;
}
// AGAIN: it may come if it is asked for later.
export type GotPicture = (bytes: Uint8Array | undefined, reason: string, again: boolean) => void;
export interface PictureNet { get(source: string, got: GotPicture): void; later(ms: number, run: () => void): void }

// How many are downloaded at a time, and the ms until the first and the longest wait for a network that failed.
const TOGETHER = 6, SOON = 2000, LATE = 60000;
// The bytes of textures that stay for pictures that are out of the page. Those of the app are read again in no time, so only the small ones
// stay, and the others go after AWAY ms. One of the network has to be downloaded again.
const KEPT_OWN = 1 << 22, KEPT_FAR = 1 << 25, AWAY = 30000;

export class PictureReader {
  disk: PictureDisk;
  net: PictureNet | undefined = undefined;
  // Those that are being decoded, and those whose texels are not in a texture yet.
  reading: { id: number; file: PictureFile }[] = [];
  taken: PictureFile[] = [];
  // Those that came from the network since the last look, how many are on their way, and those that it failed to bring.
  came: { id: number; bytes: Uint8Array | undefined; reason: string; again: boolean }[] = [];
  going = 0;
  lost: number[] = [];
  // Those of them that were asked for again: where one had a text, the text is still there.
  tried: number[] = [];
  wait = SOON;
  waiting = false;
  // The layout the pictures were last looked for in, and how many there were and were seen then.
  asked = -1;
  known = 0;
  seen = 0;
  // One of the network has room to go.
  room = false;
  keepFar = KEPT_FAR;

  // The pages of all the windows, when there is more than one: a picture that comes is for all that show it.
  screens: (() => Screen[]) | undefined = undefined;

  constructor(disk: PictureDisk) { this.disk = disk; }
  private tell(screen: Screen, what: (one: Screen) => void): void {
    if (this.screens === undefined) what(screen); else for (const one of this.screens()) what(one);
  }
  // Something is being decoded: it has to be looked at.
  get busy(): boolean { return this.reading.length > 0; }
  // Something came that no frame has seen.
  get news(): boolean { return this.came.length > 0 || this.room; }
  look(screen: Screen): void {
    if (this.came.length > 0) this.open(screen);
    if (wantedPictures.length > 0 && (this.room || screen.tree.laid !== this.asked || pictures.length !== this.known || picturesSeen !== this.seen)) this.ask(screen);
    this.room = false;
    if (this.reading.length > 0) this.take(screen);
  }
  // Only a picture that takes a place is read. A file of the app has its size at once: the page does not move when the texels come.
  private ask(screen: Screen): void {
    this.asked = screen.tree.laid;
    this.known = pictures.length;
    this.seen = picturesSeen;
    screen.tree.seePictures();
    const far: Picture[] = [];
    for (const picture of wantedPictures.splice(0)) {
      if (picture.far && this.net === undefined) this.fail(screen, picture.id, "this app does not show pictures of the network here");
      else if (picture.far) { if (picture.seen > 0) far.push(picture); else wantedPictures.push(picture); }
      else if (screen.tree.pictureShows(picture.id)) this.read(screen, picture, undefined);
      else wantedPictures.push(picture);
    }
    // Those of the last painting go first: the ones that were scrolled by can wait.
    if (far.length > TOGETHER - this.going) far.sort((a, b) => b.seen - a.seen || a.id - b.id);
    for (const picture of far) if (this.going < TOGETHER) this.download(picture); else wantedPictures.push(picture);
  }
  private download(picture: Picture): void {
    const id = picture.id;
    this.going += 1;
    this.net?.get(picture.source, (bytes, reason, again): void => {
      this.going -= 1;
      this.came.push({ id, bytes, reason, again });
    });
  }
  private open(screen: Screen): void {
    this.room = true;
    for (const { id, bytes, reason, again } of this.came.splice(0)) {
      const picture = pictures[id];
      if (picture === undefined) continue;
      if (bytes !== undefined) { this.wait = SOON; this.read(screen, picture, bytes); continue; }
      this.fail(screen, id, reason);
      if (again && picture.state < 0) this.tryLater(screen, id);
    }
  }
  private tryLater(screen: Screen, id: number): void {
    this.lost.push(id);
    if (this.waiting) return;
    this.waiting = true;
    this.net?.later(this.wait, (): void => {
      this.waiting = false;
      this.room = true;
      for (const one of this.lost.splice(0)) {
        this.tell(screen, (page): void => page.tree.pictureTried(one));
        if (this.tried.indexOf(one) < 0) this.tried.push(one);
      }
    });
    this.wait = Math.min(this.wait * 2, LATE);
  }
  private read(screen: Screen, picture: Picture, bytes: Uint8Array | undefined): void {
    // One that is in its address is whole, as a file of the app is.
    const inside = bytes === undefined && ntuiImageClassifyScheme(picture.source) === NTUI_IMAGE_SCHEME_DATA;
    const file = this.disk.open(picture.source, inside ? ntuiImageDataUrlBytes(picture.source) : bytes, (width, height) => {
      if (bytes === undefined) return Math.max(width, height);
      picture.asked = sideFor(picture, width, height);
      return picture.asked;
    });
    if (file === undefined) { this.fail(screen, picture.id, "the file could not be opened"); return; }
    this.reading.push({ id: picture.id, file });
    if (file.width > 0) this.sized(screen, picture.id, file);
  }
  // Its place. One that is on the screen has it already.
  private sized(screen: Screen, id: number, file: PictureFile): void {
    if (pictures[id]?.state !== 0) return;
    pictureSized(id, file.width, file.height);
    this.tell(screen, (page): void => { page.tree.pictureArrived(id); page.changed(); });
  }
  // One that is on the screen stays there when a larger one does not come.
  private fail(screen: Screen, id: number, reason: string): void {
    const picture = pictures[id];
    if (picture !== undefined) pictureNotBack(picture);
    if (picture?.state !== 0) return;
    this.tell(screen, (page): void => { page.tree.pictureFailed(id, reason); page.changed(); });
  }
  private take(screen: Screen): void {
    for (const read of this.reading.splice(0)) {
      const { id, file } = read, state = this.disk.state(file);
      if (state === 2) this.sized(screen, id, file);
      if (state === 0 || state === 2) { this.reading.push(read); continue; }
      if (state > 0) {
        pictureRead(id, file.width, file.height, file.address, file.across, file.down, state === PICTURE_SOLID);
        this.taken.push(file);
        const back = this.tried.indexOf(id);
        if (back >= 0) {
          this.tried.splice(back, 1);
          this.tell(screen, (page): void => page.tree.showAgain(id));
        }
        this.tell(screen, (page): void => page.changed());
      } else {
        if (file.room > 0) forgetRegion(file.address, file.room);
        this.fail(screen, id, file.width > 0 ? "the file could not be decoded" : "the file could not be opened");
      }
      this.disk.close(file);
    }
  }
  // Gives back the textures of what left the page, those that left it first before the others. It is called when nothing moves.
  leave(now: number, drop: (image: number) => void): void {
    if (pictureUploads.length > 0) return;
    let own = 0, far = 0;
    const out: Picture[] = [], pages = this.screens?.() ?? [];
    for (const page of pages) page.tree.seePictures();
    for (const picture of pictures) {
      const cover = picture.covers[0];
      if (picture.svg >= 0 || cover === undefined || cover.image === 0 || !pictureAway(picture) || pages.some((page) => page.tree.pictureShows(picture.id))) continue;
      if (picture.away < 0) picture.away = now;
      if (!picture.far && now - picture.away < AWAY) continue;
      if (picture.far) far += cover.room; else own += cover.room;
      out.push(picture);
    }
    if (own <= KEPT_OWN && far <= this.keepFar) return;
    out.sort((a, b) => a.painted - b.painted || a.id - b.id);
    for (const picture of out) {
      const cover = picture.covers[0];
      if (cover === undefined || (picture.far ? far <= this.keepFar : own <= KEPT_OWN)) continue;
      if (picture.far) far -= cover.room; else own -= cover.room;
      drop(cover.image);
      pictureGone(picture);
    }
  }
  // Their textures have them now.
  uploaded(): void { for (const file of this.taken.splice(0)) forgetRegion(file.address, file.room); }
}
