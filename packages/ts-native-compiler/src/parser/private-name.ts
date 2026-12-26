import { createHash } from "node:crypto";
import ts from "typescript";
import { PRIVATE_MARK } from "../ir/private-key.ts";

const classMarks = new WeakMap<ts.SourceFile, Map<ts.ClassLikeDeclaration, string>>();

/**
 * Which class it is, by the end of the path of its file, its name and its place among the ones of the same name there. Not by the text, which changes
 * under the live objects of a program that is being edited, nor by the whole path, which would put the folder of the build in the binary.
 */
function classMark(owner: ts.ClassLikeDeclaration): string {
  const source = owner.getSourceFile();
  let marks = classMarks.get(source);
  if (marks === undefined) {
    const found = new Map<ts.ClassLikeDeclaration, string>(), made = new Map<string, number>(), place = source.fileName.split(/[\\/]/).slice(-4).join("/");
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node)) {
        const name = node.name?.text ?? "", nth = made.get(name) ?? 0;
        made.set(name, nth + 1);
        found.set(node, createHash("sha1").update(`${place}\n${name}\n${nth}`).digest("hex").slice(0, 8));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    marks = found;
    classMarks.set(source, found);
  }
  const mark = marks.get(owner);
  if (mark === undefined) throw new Error(`[lower] classe fora da árvore de ${source.fileName}`);
  return mark;
}

/** The innermost class around `name` that declares it, as the language resolves a private name. */
export function privateNameOwner(name: ts.PrivateIdentifier): ts.ClassLikeDeclaration | null {
  for (let around: ts.Node | undefined = name.parent; around !== undefined; around = around.parent) {
    if (ts.isClassLike(around) && around.members.some((member) => member.name !== undefined && ts.isPrivateIdentifier(member.name) && member.name.text === name.text)) return around;
  }
  return null;
}

/**
 * `#x` as the key of a slot of the object: `__ntsc_#x@<class>`.
 *
 * The name belongs to the class that declares it, not to the object, so a class and one that extends it may each have a `#x` in the same instance,
 * and `#x in value` is true only for the instances of that class. The part after the `@` says which class it is. Everything else about the slot is
 * the same as for a `private` field: the place in the shape, the read, the write. What lists the keys of an object does not see it
 * (`isPrivateKey` of ir/private-key.ts, in the shape descriptor of llvm/emitter/runtime-core.ts).
 */
function privateKey(name: ts.PrivateIdentifier): string {
  const owner = privateNameOwner(name);
  if (owner === null) throw new Error(`[lower] ${name.text} não é declarado por nenhuma classe em volta`);
  return `${PRIVATE_MARK}${name.text.slice(1)}@${classMark(owner)}`;
}

/** The key a member is read and written by: `x` of `value.x`, and the slot of the class for `value.#x`. */
export function memberNameKey(name: ts.MemberName): string {
  return ts.isPrivateIdentifier(name) ? privateKey(name) : name.text;
}
