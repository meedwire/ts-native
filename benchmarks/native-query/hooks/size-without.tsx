// The page of size-with.tsx without the hooks of queries.
import { console } from "native:console";
import { useState } from "react";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";

function Name() { const [name] = useState("ada"); return <p>{name}</p>; }
const page = new ScenePage(<div><Name /></div>, parse(""), 400, 400, 1, {});
console.log(page.lines().map((line) => line.text).join());
