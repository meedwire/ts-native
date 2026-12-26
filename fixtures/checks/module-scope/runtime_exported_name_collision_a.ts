// The program's own Frame/Bytes/FrameReader: homonyms of names the native:http2
// and native:tls runtimes export between their internal files.
export class Frame {
  kind: string;
  constructor(length: number, type: number) {
    this.kind = "user frame " + length + "/" + type;
  }
}

export class Bytes {
  size: number;
  constructor(size: number) {
    this.size = size * 10;
  }
}

export class FrameReader {
  next(): string {
    return "user reader";
  }
}
