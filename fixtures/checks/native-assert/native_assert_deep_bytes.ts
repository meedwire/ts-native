// deepStrictEqual compares typed arrays, Buffers and ArrayBuffers by their
// bytes (not their internal fields), class instances by their own fields (not
// their methods) and, strictly, requires the same class. Compared with Node.
import { console } from "native:console";
import assert from "native:assert";
import { Buffer } from "native:buffer";

function check(label: string, run: () => void): void {
  try {
    run();
    console.log(label + " equal");
  } catch (error) {
    console.log(label + " differ");
  }
}

class Point {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  norm(): number {
    return this.x * this.x + this.y * this.y;
  }
}
class Other {
  x = 1;
  y = 2;
}

check("buffer-same", (): void => assert.deepStrictEqual(Buffer.from("abc"), Buffer.from("abc")));
check("buffer-diff", (): void => assert.deepStrictEqual(Buffer.from("abc"), Buffer.from("abd")));
check("buffer-length", (): void => assert.deepStrictEqual(Buffer.from("ab"), Buffer.from("abc")));
check("u8-same", (): void => assert.deepStrictEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3])));
check("u8-vs-buffer", (): void => assert.deepStrictEqual(new Uint8Array([97]), Buffer.from("a")));
check("u8-vs-buffer-loose", (): void => assert.deepEqual(new Uint8Array([97]), Buffer.from("a")));
check("arraybuffer", (): void => assert.deepStrictEqual(new Uint8Array([4, 5]).buffer, new Uint8Array([4, 5]).buffer));
check("class-same", (): void => assert.deepStrictEqual(new Point(1, 2), new Point(1, 2)));
check("class-diff", (): void => assert.deepStrictEqual(new Point(1, 2), new Point(1, 3)));
check("class-other", (): void => assert.deepStrictEqual(new Point(1, 2), new Other()));
check("nested", (): void => assert.deepStrictEqual({ raw: Buffer.from("x"), at: [new Point(0, 0)] }, { raw: Buffer.from("x"), at: [new Point(0, 0)] }));
