// The addresses of the app (`myapp://...`): the project declares the scheme, and the system hands the address to the app. Each file is of one
// system, and the compiler takes the one of the target; this one stands for the systems that have none.
// On Android the system comes with the window: call from components and handlers, not from a module as it starts.

/** Hears each address that the system gives the app, starting with the one that opened it, until the function it returns is called. */
export function onLink(_listener: (address: string) => void): () => void { throw new Error("native-app: macOS, Windows, Android and iOS have this, and this system does not"); }
