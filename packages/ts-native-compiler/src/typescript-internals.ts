import type ts from "typescript";

// What TypeScript has and its public types leave out, for the few places that ask for it.
declare module "typescript" {
  interface TypeChecker {
    /** What a generic call was given, or what was inferred for it. */
    getTypeArgumentsForResolvedSignature(signature: ts.Signature): readonly ts.Type[] | undefined;
  }
  interface CompilerOptions {
    /** An import resolves to the file that runs, never to the declarations of it. */
    noDtsResolution?: boolean;
  }
  function isIdentifierText(name: string, languageVersion: ts.ScriptTarget, identifierVariant?: ts.LanguageVariant): boolean;
}
