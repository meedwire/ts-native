function abi(kind: string): (target: unknown) => void { return function (target: unknown): void {}; }
@abi("value")
function unrelatedEntry(value: number): number { return value; }
