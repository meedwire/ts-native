// Blob, File and FormData, and both as the body of a Request or a Response, compared with Node.
import { console } from "native:console";
import "native:string";

async function failure(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    console.log(what, "no error");
  } catch (error) {
    console.log(what, error instanceof Error ? error.name : error);
  }
}

function show(value: string | File | null): string {
  if (value === null) return "null";
  return typeof value === "string" ? `"${value}"` : `${value.name}(${value.size},${value.type})`;
}

async function main(): Promise<void> {
  const blob = new Blob(["olá", new Uint8Array([33, 63]), new Blob(["-x"])], { type: "Text/Plain" });
  console.log(blob.size, blob.type, await blob.text(), new Blob().size, new Blob(["a"], { type: "é" }).type === "");
  console.log(await blob.slice(4, 6).text(), await blob.slice(-2).text(), blob.slice(2, 1).size, blob.slice(0, 3, "A/B").type, blob.slice(0, 3).type === "");
  console.log((await blob.arrayBuffer()).byteLength, (await blob.bytes())[4]);
  const file = new File(["abc"], "a.txt", { type: "text/x", lastModified: 5 });
  console.log(file.name, file.lastModified, file.size, file.type, file instanceof Blob, file instanceof File, new File([], "x").lastModified > 1700000000000);

  const form = new FormData();
  form.append("a", "1");
  form.append("b", "x\ny");
  form.append("a", "2");
  form.append("file", file);
  form.append("blob", new Blob(["zz"]));
  form.append("named", new Blob(["\r\n--"], { type: "a/b" }), "n\"1.bin");
  console.log(show(form.get("a")), form.getAll("a").map(show).join(), form.has("b"), form.has("c"), show(form.get("c")));
  form.set("a", "3");
  form.set("nova", "4");
  form.delete("b");
  for (const [name, value] of form) console.log(name, show(value));
  console.log([...form.keys()].join(), [...form.values()].length);
  form.forEach((value, name) => { if (name === "a") console.log("each", show(value)); });
  form.append("linha", "x\ny\r\nz");

  const response = new Response(form);
  const type = response.headers.get("content-type") ?? "";
  const boundary = type.slice(type.indexOf("boundary=") + 9);
  console.log(type.startsWith("multipart/form-data; boundary=----formdata-"));
  const copy = response.clone();
  console.log((await copy.text()).split(boundary).join("BOUNDARY").split("\r\n").join("|"));
  const back = await response.formData();
  for (const [name, value] of back) console.log(name, typeof value === "string" ? value.split("\r\n").join("|") : show(value));
  const named = back.get("named");
  if (named instanceof File) console.log((await named.text()).length);

  const simple = await new Request("http://a/", { method: "POST", body: new URLSearchParams("a=1&b=%C3%A9+x") }).formData();
  console.log(show(simple.get("a")), show(simple.get("b")));
  const got = await new Response(blob).blob();
  console.log(got.size, got.type, new Response(blob).headers.get("content-type"), new Response(new Blob(["a"])).headers.has("content-type"));
  console.log((await new Response("á", { headers: { "content-type": "application/X; a=B" } }).blob()).size);
  await failure("not a form", () => new Response("a").formData());
  await failure("no boundary", () => new Response("a", { headers: { "content-type": "multipart/form-data" } }).formData());
  await failure("broken", () => new Response("a", { headers: { "content-type": "multipart/form-data; boundary=x" } }).formData());
}
void main();
