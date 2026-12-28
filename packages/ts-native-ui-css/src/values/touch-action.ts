// `touch-action` (Pointer Events): the axes a finger may scroll, PAN_X | PAN_Y, or -1 when the value is not one of the property.
export const PAN_X = 1, PAN_Y = 2;
export function touchPans(words: string[]): number {
  let pans = 0, zoom = false, alone = false;
  for (const word of words) {
    const one = word.toLowerCase();
    const x = one === "pan-x" || one === "pan-left" || one === "pan-right", y = one === "pan-y" || one === "pan-up" || one === "pan-down";
    if (x || y) { const bit = x ? PAN_X : PAN_Y; if ((pans & bit) !== 0) return -1; pans |= bit; }
    else if (one === "pinch-zoom") { if (zoom) return -1; zoom = true; }
    else if (one === "auto" || one === "manipulation" || one === "inherit" || one === "initial" || one === "unset" || one === "revert") { alone = true; pans = PAN_X | PAN_Y; }
    else if (one === "none") alone = true;
    else return -1;
  }
  // Those are all the value.
  return alone && words.length > 1 ? -1 : words.length === 0 ? PAN_X | PAN_Y : pans;
}
