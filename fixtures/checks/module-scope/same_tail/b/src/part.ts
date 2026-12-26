let count = 0;
const step = 10;
function next(): number { count += step; return count; }
export function bTwice(): number { next(); return next(); }
