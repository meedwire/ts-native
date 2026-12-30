// What the renderer takes of the engine for a frame, and the sizes of the records in it.
import type { GPUBindGroup, GPUTexture, GPUTextureView } from "@meedwire/native-webgpu";

export const QUAD_INSTANCE_BYTES = 40;
export const SPACE_BYTES = 64, MATRIX_BYTES = 48, GRADIENT_BYTES = 112, GROUP_BYTES = 32, CUT_BYTES = 12, COPY_BYTES = 56;
export const GLOBAL_BYTES = 32, SPACE_ROOM = 256, MATRIX_ROOM = 128, GRADIENT_ROOM = 128;

// The bars of the app behind what the system writes at the ends of the window: how tall each one goes on, in px from its end. 0 = none.
export interface QuadStrips { width: number; height: number; above: number; below: number }
// What the painter left: addresses and counts. The records are described in `box-tree/paint.ts` and `box-tree/ink.ts`.
export interface QuadFrame {
  width: number;
  height: number;
  // Where the page starts in the target, that may be larger: the rest of it is only cleared.
  left: number;
  top: number;
  quads: number;
  count: number;
  spaces: number;
  spaceCount: number;
  matrices: number;
  matrixCount: number;
  gradients: number;
  gradientCount: number;
  // How many times the gradients were solved: they are taken again only when it changes.
  gradientTurn: number;
  groups: number;
  groupCount: number;
  layerCount: number;
  cuts: number;
  cutCount: number;
  copies: number;
  copyCount: number;
  // The parts of the screen that go through a filter, and another number when the glyphs of the sheet change their places.
  patches: number;
  patchCount: number;
  sheetTurn: number;
  sheetWidth: number;
  sheetHeight: number;
  // The sheet of the letters in color, as wide as the other: 0 = there is none.
  colorHeight: number;
  // With it, two quads come after those of COUNT, each as large as the page: the one of above and the one of below.
  strips?: QuadStrips;
}
// SOLID: nothing shows through it.
export interface QuadPicture { id: number; solid: boolean; texture: GPUTexture; view: GPUTextureView; group: GPUBindGroup }
