// The same name as the enumeration of the program that imports it.
enum Mode { On = 5 }
export const five = (): Mode => Mode.On;
export const nameOfFive = (): string => Mode[five()] ?? "";
