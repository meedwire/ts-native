import { console } from "native:console";

function run(): void {
  let count = 0;
  for (let i = 0; i < 3; i++) count++;

  const nested = (): number => {
    for (let i = 0; i < 1; i++) {
      if (i !== 0) throw new Error("INNER_LOOP_INDEX");
    }
    return 7;
  };

  if (nested() !== 7 || count !== 3) throw new Error("LOOP_SHADOW_CAPTURE");

  let captured = 4;
  const update = (): void => { captured++; };
  update();
  if (captured !== 5) throw new Error("ACTUAL_CAPTURE");
  console.log("CLOSURE_LOOP_SHADOW_PASS");
}

run();
