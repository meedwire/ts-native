// The layers behind a box that are not simply one gradient over all of it. A style has the number of its list; what they cover is worked
// out where they are painted, since it depends on the size of the box.
import { Map } from "native:map";
import { pictures } from "./pictures";
import { AUTO, resolve } from "./tables";

export const FIT_GIVEN = 0, FIT_INSIDE = 1, FIT_OVER = 2;
export const REPEATS = 0, REPEATS_NOT = 1, REPEATS_SPACED = 2, REPEATS_WHOLE = 3;
export const BOX_BORDER = 0, BOX_PADDING = 1, BOX_CONTENT = 2;
// One of GRADIENT and PICTURE, or none of them. The sizes and the place are the words of `resolve`.
export interface BackgroundLayer {
  gradient: number; picture: number; fit: number; wide: number; tall: number; x: number; y: number; acrossHow: number; downHow: number; origin: number; clip: number;
}
// The first layer is the one on top. The color has a clip of its own, that of the last one.
export interface Background { layers: BackgroundLayer[]; clip: number }
export const backgrounds: Background[] = [{ layers: [], clip: BOX_BORDER }];
const backgroundKeys = new Map<string, number>();
export function knownBackground(key: string): number { return backgroundKeys.get(key) ?? 0; }
export function addBackground(key: string, made: Background): number {
  backgrounds.push(made);
  backgroundKeys.set(key, backgrounds.length - 1);
  return backgrounds.length - 1;
}

// The size of a tile and where the first one is, from the corner of an area of WIDE x TALL, and how far one is from the next (0 = there is
// only one). Nothing to paint: the width is 0.
export let tileW = 0, tileH = 0, tileX = 0, tileY = 0, stepX = 0, stepY = 0;
export function placeTiles(layer: BackgroundLayer, wide: number, tall: number, unit: number): void {
  const picture = layer.picture === 0 ? undefined : pictures[layer.picture], ownW = picture === undefined ? 0 : picture.width * unit, ownH = picture === undefined ? 0 : picture.height * unit;
  const sized = picture !== undefined && picture.sized, ratio = ownH > 0 ? ownW / ownH : 0;
  const w = layer.wide === AUTO ? -1 : resolve(layer.wide, wide), h = layer.tall === AUTO ? -1 : resolve(layer.tall, tall);
  if (layer.fit !== FIT_GIVEN || (w < 0 && h < 0 && !sized)) {
    const across = ratio === 0 || (wide < tall * ratio) === (layer.fit !== FIT_OVER);
    tileW = ratio === 0 || across ? wide : tall * ratio;
    tileH = ratio === 0 || !across ? tall : wide / ratio;
  } else {
    tileW = w >= 0 ? w : ratio > 0 ? (h >= 0 ? h * ratio : ownW) : wide;
    tileH = h >= 0 ? h : ratio > 0 ? (w >= 0 ? w / ratio : ownH) : tall;
  }
  if (tileW <= 0 || tileH <= 0) { tileW = 0; return; }
  if (layer.acrossHow === REPEATS_WHOLE) { const to = wide / Math.max(1, Math.round(wide / tileW)); if (h < 0 && ratio > 0 && layer.fit === FIT_GIVEN && layer.downHow !== REPEATS_WHOLE) tileH *= to / tileW; tileW = to; }
  if (layer.downHow === REPEATS_WHOLE) { const to = tall / Math.max(1, Math.round(tall / tileH)); if (w < 0 && ratio > 0 && layer.fit === FIT_GIVEN && layer.acrossHow !== REPEATS_WHOLE) tileW *= to / tileH; tileH = to; }
  tileX = resolve(layer.x, wide - tileW);
  tileY = resolve(layer.y, tall - tileH);
  stepX = layer.acrossHow === REPEATS_NOT ? 0 : tileW;
  stepY = layer.downHow === REPEATS_NOT ? 0 : tileH;
  if (layer.acrossHow === REPEATS_SPACED) { const many = Math.floor(wide / tileW + 0.0001); if (many > 1) { stepX = (wide - tileW) / (many - 1); tileX = 0; } else stepX = 0; }
  if (layer.downHow === REPEATS_SPACED) { const many = Math.floor(tall / tileH + 0.0001); if (many > 1) { stepY = (tall - tileH) / (many - 1); tileY = 0; } else stepY = 0; }
}
