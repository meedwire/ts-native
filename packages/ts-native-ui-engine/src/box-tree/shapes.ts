// What `clip-path` leaves of a box: a box with round corners, that a clip of the GPU does. A style has the number of its shape; where it falls is
// worked out when it is painted, since it depends on the size of the box.
import { reserveRegion } from "./memory";

// SHAPE: nine words. The first says what the others are: an INSET is how far it is from each side and its four radii, as words of `resolve`; a
// circle is its middle and its radius, or as far as the NEAREST or the FARTHEST side.
export const SHAPE = 36, INSET = 0, CIRCLE = 1, NEAREST = 2, FARTHEST = 3;
export const shapeTable = reserveRegion(65536 * SHAPE);
// By what is said and the size of the font. The words are only good for as long as the styles are.
export const shapeKeys: string[] = [""];
export function resetShapes(): void { shapeKeys.length = 1; }
