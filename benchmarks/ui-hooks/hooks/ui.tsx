// A component of five hooks, `COUNT` times.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COUNT, measure } from "../run.ts";

const sets: (() => void)[] = [];
function Row({ index }: { index: number }) {
  const [count, setCount] = useState(0), renders = useRef(0);
  const double = useMemo(() => count * 2, [count]), more = useCallback(() => setCount((now) => now + 1), []);
  useEffect(() => { sets[index] = more; }, [index, more]);
  renders.current += 1;
  return <div className="row" onClick={more}>{`${index} ${double}`}</div>;
}
const rows = Array.from({ length: COUNT }, (_, index) => index);
function App() { return <div>{rows.map((index) => <Row key={index} index={index} />)}</div>; }
measure(() => <App />, (i) => { sets[i]?.(); }, () => { for (const set of sets) set(); });
