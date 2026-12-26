import { console } from "native:console";
import { describeScene, fixture } from "@meedwire/ts-native-ui-test/scene-api";

// ALT e FALHA. Uma imagem que nao resolve nao pode virar um buraco silencioso:
// com `alt` ela vira o texto alternativo, e sem `alt` ela reserva a caixa e
// segue decorativa.
describeScene("ImageAltFallbackOnFailure", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  // Nenhum asset: a textura de `quebrada.png` NUNCA resolve.
  scene.html(`<div id="host"><img id="broken" src="quebrada.png" alt="Foto do produto" /></div>`);
  scene.css(`
    #host { width: 240px; }
    #broken { width: 120px; height: 40px; font-size: 12px; color: #333333; }
  `);

  // O texto alternativo e desenhado DE VERDADE...
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#broken", text: "Foto do produto" },
  ]);
  // ...e nenhum comando de imagem sai: nao ha textura para amostrar.
  scene.expectPaint().notToContainCommands([
    { op: "drawImage", selector: "#broken" },
  ]);
});

describeScene("ImageDecorativeEmptyAlt", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  scene.html(`<div id="host"><img id="deco" src="quebrada.png" alt="" width="60" height="20" /></div>`);
  scene.css(`#host { width: 240px; }`);

  // `alt=""` e decorativo: nao vira texto. A caixa continua reservada pelos
  // atributos, entao o conteudo em volta nao pula quando a imagem chega.
  scene.expectLayout("#deco").toMatchBox({ x: 0, y: 0, width: 60, height: 20 });
  scene.expectPaint().notToContainCommands([
    { op: "drawText", selector: "#deco" },
  ]);
});

describeScene("ImageAltIgnoredWhenLoaded", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  scene.assets({ "ok.png": fixture.image({ width: 50, height: 20, fill: "#2f6fed" }) });
  scene.html(`<div id="host"><img id="fine" src="ok.png" alt="Nao deve aparecer" /></div>`);
  scene.css(`#host { width: 240px; }`);

  // Com a textura resolvida o `alt` NAO e desenhado — ele e alternativa, nao
  // legenda.
  scene.expectPaint().toContainCommands([
    { op: "drawImage", selector: "#fine", src: "ok.png", width: 50, height: 20 },
  ]);
  scene.expectPaint().notToContainCommands([
    { op: "drawText", selector: "#fine", text: "Nao deve aparecer" },
  ]);
});

describeScene("ImageRejectedSchemeNeverLoads", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference" });
  // A politica de origem recusa `javascript:` e `file:` (nenhuma raiz liberada
  // por padrao). Nada disso pode virar textura, e o `alt` assume.
  scene.html(`
    <div id="host">
      <img id="js" src="javascript:alert(1)" alt="origem recusada" />
      <img id="file" src="file:///etc/passwd" alt="arquivo fora da raiz" />
    </div>
  `);
  scene.css(`
    #host { width: 240px; }
    #js, #file { width: 120px; height: 20px; font-size: 12px; }
  `);

  scene.expectPaint().notToContainCommands([
    { op: "drawImage", selector: "#js" },
    { op: "drawImage", selector: "#file" },
  ]);
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#js", text: "origem recusada" },
    { op: "drawText", selector: "#file", text: "arquivo fora da raiz" },
  ]);
});

console.log("TS_NATIVE_UI_IMAGE_ALT_FAILURE_FALLBACK_DONE");
