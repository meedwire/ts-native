// How far from being seen are the pictures of the network that were not seen yet. Only the program of an app that shows some has it.
import { mem } from "native:mem";
import { backgrounds } from "./backgrounds";
import { awayOf } from "./paint";
import { boxTakes, nextShown, pictures } from "./pictures";
import { L_HIDDEN, L_MOVED, L_PICTURE, N_SPAN, NODE, PX, S_GRADIENT, S_PAINT, S_PICTURE, styleOf } from "./tables";
import type { Tree } from "./tree";

// How far the page and all in it was scrolled, in units.
export function scrolledBy(tree: Tree): number {
  let all = 0;
  for (const place of tree.scrolled) all = all + place.x + place.y;
  return all;
}
// Writes `near` of each picture, and how many device px it takes when it is no further than REACH px.
// Nobody knows where a transform puts what it moves, and what is hidden is not about to be seen.
export function picturesNear(tree: Tree, scale: number, reach: number): void {
  const root = tree.root, end = root + mem.readI32(root, N_SPAN) * NODE;
  for (const picture of pictures) picture.near = Infinity;
  for (let n = nextShown(root, end, L_MOVED); n < end; n = nextShown(n + NODE, end, L_MOVED)) {
    const s = styleOf(n), look = mem.readI32(s, S_PAINT), behind = -mem.readI32(s, S_GRADIENT);
    if ((look & L_HIDDEN) !== 0) continue;
    if ((look & L_PICTURE) !== 0) pictureNear(tree, mem.readI32(s, S_PICTURE), n, reach, scale / PX);
    if (behind > 0) for (const layer of backgrounds[behind]!.layers) pictureNear(tree, layer.picture, n, reach, Infinity);
  }
}
function pictureNear(tree: Tree, id: number, n: number, reach: number, perUnit: number): void {
  const picture = pictures[id];
  if (picture === undefined || !picture.far) return;
  const state = picture.state;
  if (state < 0 || (state > 0 && picture.seen > 0)) return;
  const away = (awayOf(n, tree.root, tree.width * PX, 0) + awayOf(n, tree.root, tree.height * PX, 4)) / PX;
  if (away > reach) return;
  if (away < picture.near) picture.near = away;
  if (state === 0) boxTakes(picture, n, perUnit);
}
