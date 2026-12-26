let count = 0;
const step = 1;
function next(): number { count += step; return count; }
export function aTwice(): number { next(); return next(); }
