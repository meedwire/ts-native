import { console } from "native:console";
import type { UIAnimationEvent, UITransitionEvent } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Eventos de CSS Transitions 1 / Animations 1 chegam aos handlers do JSX (`onTransition*`, `onAnimation*`) com
// `propertyName`/`animationName`/`elapsedTime`, depois do quadro que mostra o valor, pelo relogio injetado da cena.
const log: string[] = [];
let failures = 0;

function note(text: string): void {
  log.push(text);
}

function expectLog(label: string, want: string): void {
  const got = log.join("|");
  log.length = 0;
  if (got !== want) {
    failures += 1;
    console.log("divergente " + label + ": got=" + got + " want=" + want);
  }
}

function onTRun(event: UITransitionEvent): void {
  note("run:" + event.propertyName + ":" + event.elapsedTime);
}
function onTStart(event: UITransitionEvent): void {
  note("start:" + event.propertyName + ":" + event.elapsedTime);
}
function onTEnd(event: UITransitionEvent): void {
  note("end:" + event.propertyName + ":" + event.elapsedTime + ":" + event.type + ":" + (event.target === event.currentTarget ? "same" : "diff"));
}
function onTCancel(event: UITransitionEvent): void {
  note("cancel:" + event.propertyName + ":" + event.elapsedTime);
}
function onAStart(event: UIAnimationEvent): void {
  note("astart:" + event.animationName + ":" + event.elapsedTime);
}
function onAIter(event: UIAnimationEvent): void {
  note("aiter:" + event.animationName + ":" + event.elapsedTime);
}
function onAEnd(event: UIAnimationEvent): void {
  note("aend:" + event.animationName + ":" + event.elapsedTime);
}

describeScene("MotionEventsScene", scene => {
  scene.env({
    platform: "macos",
    viewport: { width: 200, height: 160, density: 1 },
    backend: "software-reference",
    inset: 0,
    renderMode: "incremental",
  });

  scene.css(`
    @keyframes pulse { from { opacity: 0.2 } to { opacity: 0.8 } }
    #tela { width: 200px; height: 160px; background-color: #f1f0ee; }
    #t { width: 100px; height: 40px; background-color: #ffffff; transition: background-color 1000ms linear; }
    #t:hover { background-color: #111111; }
    #a { width: 100px; height: 40px; background-color: #2196f3; animation: pulse 1000ms linear 2; }
    #n { width: 100px; height: 40px; background-color: #2196f3; transition: background-color 1000ms linear; }
    #n:hover { background-color: #111111; }
  `);

  scene.root(() => (
    <div id="tela">
      <div id="t" onTransitionRun={onTRun} onTransitionStart={onTStart} onTransitionEnd={onTEnd} onTransitionCancel={onTCancel} />
      <div id="a" onAnimationStart={onAStart} onAnimationIteration={onAIter} onAnimationEnd={onAEnd} />
      <div id="n" />
    </div>
  ));

  scene.action("inicio", action => {
    // o motor avanca ANTES do quadro que cria o estado: o primeiro tique so ve o estilo, o segundo emite o start
    action.advanceTime(0);
    action.advanceTime(0);
    expectLog("animationstart", "astart:pulse:0");
  });

  scene.action("hover cria a transicao: run", action => {
    action.hover("#t");
    action.advanceTime(0);
    action.advanceTime(0);
    expectLog("transitionrun e start", "run:background-color:0|start:background-color:0");
  });

  scene.action("meio: nada novo", action => {
    action.advanceTime(500);
    expectLog("meio", "");
  });

  scene.action("iteracao da animacao", action => {
    action.advanceTime(500);
    expectLog("fim da transicao e iteracao", "end:background-color:1:transitionend:same|aiter:pulse:1");
  });

  scene.action("fim da animacao", action => {
    action.advanceTime(1000);
    expectLog("animationend", "aend:pulse:2");
  });

  scene.action("cancela ao voltar no meio da transicao", action => {
    action.pointerLeave();
    action.advanceTime(0);
    action.advanceTime(250);
    expectLog("volta cria transicao", "run:background-color:0|start:background-color:0");
    action.hover("#t");
    action.advanceTime(0);
    expectLog("cancelamento", "cancel:background-color:0.25|run:background-color:0|start:background-color:0");
  });

  scene.action("sem handler nao quebra", action => {
    action.hover("#n");
    action.advanceTime(2000);
    expectLog("sem handler", "cancel:background-color:0|run:background-color:0|start:background-color:0|end:background-color:0.75:transitionend:same");
  });
});

console.log("failures=" + failures);
console.log("TS_NATIVE_UI_SCENE_MOTION_EVENTS_DONE");
