export interface Shape { side: number }
export function area(shape: Shape): number { return shape.side * shape.side; }
export function first<T>(list: T[], other: T): T { return list[0] ?? other; }
export const unit: Shape = { side: 1 };
