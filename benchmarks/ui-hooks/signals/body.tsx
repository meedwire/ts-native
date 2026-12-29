// The same with the signal read in the body: the component runs again at each change, as one with `setState` does.
import { signal } from "@meedwire/ts-native-ui";
import { COUNT, measure } from "../run.ts";

const rows = Array.from({ length: COUNT }, (_, index) => ({ index, count: signal(0) }));
function Row({ row }: { row: (typeof rows)[number] }) {
  const more = () => row.count.set(row.count.get() + 1);
  const text = `${row.index} ${row.count.get() * 2}`;
  return <div className="row" onClick={more}>{text}</div>;
}
function App() { return <div>{rows.map((row) => <Row key={row.index} row={row} />)}</div>; }
measure(() => <App />, (i) => { const row = rows[i]; if (row !== undefined) row.count.set(row.count.get() + 1); }, () => { for (const row of rows) row.count.set(row.count.get() + 1); });
