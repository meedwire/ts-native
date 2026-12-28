import { afterAll, expect, test } from "bun:test";
import { farPictures } from "./far-pictures.ts";

const server = Bun.serve({
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/a.png") return new Response(new Uint8Array([1, 2, 3]));
    if (path === "/huge.png") return new Response(new Uint8Array(33 * 1024 * 1024));
    return new Response("", { status: Number(path.slice(1)) });
  },
});
afterAll(() => server.stop(true));
const bring = (path: string): Promise<{ bytes: number; reason: string; again: boolean }> =>
  new Promise((done) => farPictures.get(path.startsWith("http") ? path : `http://localhost:${server.port}${path}`, (bytes, reason, again) => done({ bytes: bytes?.length ?? -1, reason, again })));

test("a picture of the network comes as bytes, or with why it did not and whether it may come later", async () => {
  expect(await bring("/a.png")).toEqual({ bytes: 3, reason: "", again: false });
  expect(await bring("/404")).toEqual({ bytes: -1, reason: "the server answered 404", again: false });
  expect(await bring("/503")).toEqual({ bytes: -1, reason: "the server answered 503", again: true });
  expect(await bring("/huge.png")).toEqual({ bytes: -1, reason: "resposta acima de 32 MiB", again: false });
  expect(await bring("http://localhost:1/a.png?key=secret")).toEqual({ bytes: -1, reason: "the network did not answer", again: true });
});
