// When the system may end the app without a word. Where it does not do that, never: an app that ends without closing fell.
export function whenAway(_away: () => void, _back: () => void): void { /* Nobody ends it but the person, and then it closes. */ }
