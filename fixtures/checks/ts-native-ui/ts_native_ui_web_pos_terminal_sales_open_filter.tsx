import { console } from "native:console";
import { signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// TDD RED da rota /terminal-sales no estado aberto. O markup e as regras abaixo
// sao o recorte literal dos contratos de terminal-sales.tsx e app.css. Em especial,
// a lista rola e os cards preservam a altura do contrato RN mesmo no viewport
// reduzido pelo painel aberto.
const VIEWPORT_WIDTH = 360;
const VIEWPORT_HEIGHT = 648;
const INSET = 0;

let saleClicks = 0;
const filtersClass = signal<string>("tsl-filters");
const filterButtonClass = signal<string>("tsl-filter-btn tsl-filter-btn-on");
const filterGlyphClass = signal<string>("tsl-filter-glyph tsl-filter-glyph-on");

function onSaleClick(_event: UIPointerEvent): void {
  saleClicks += 1;
}

function FilterField(props: { id: string; label: string; placeholder: string }): UINode {
  return (
    <div id={"field-" + props.id} className="tsl-field">
      <div id={"label-" + props.id} className="tsl-field-label" value={props.label} />
      <div id={"input-" + props.id} className="tsl-input">
        <div className="tsl-input-placeholder" value={props.placeholder} />
      </div>
    </div>
  );
}

function SaleCard(props: { id: string; amount: string; date: string; status: string }): UINode {
  return (
    <div id={props.id} className="tsl-sale-card" onClick={onSaleClick}>
      <div className="tsl-sale-info">
        <div className="tsl-sale-amount" value={props.amount} />
        <div className="tsl-sale-date" value={props.date} />
      </div>
      <div className="tsl-sale-status" value={props.status} />
      <div className="tsl-sale-chevron" value=">" />
    </div>
  );
}

function App(): UINode {
  return (
    <div id="screen" className="screen-body">
      <div id="header">
        <div id="back" onClick={onSaleClick} value="<" />
        <div id="title" value="Vendas" />
      </div>
      <div id="content" className="tsl-content">
        <div id="controls" className="tsl-controls">
          <div id="chips-row" className="tsl-chips-row">
            <div className="tsl-chip-group">
              <div className="tsl-chip"><div className="tsl-chip-label" value="CRÉDITO" /></div>
              <div className="tsl-chip"><div className="tsl-chip-label" value="DÉBITO" /></div>
              <div className="tsl-chip"><div className="tsl-chip-label" value="PIX" /></div>
            </div>
            <div id="filter-button" className={filterButtonClass} onClick={onSaleClick}>
              <div id="filter-glyph" className={filterGlyphClass} value="=" />
            </div>
          </div>
          <div id="filters" className={filtersClass}>
            <FilterField id="nsu" label="NSU" placeholder="Número da transação" />
            <FilterField id="valor" label="VALOR" placeholder="R$ 0,00" />
            <FilterField id="data" label="DATA" placeholder="dd/mm/aaaa" />
            <div id="filter-actions" className="tsl-filter-actions">
              <div className="tsl-pill-sm tsl-pill-primary" onClick={onSaleClick} value="APLICAR" />
              <div className="tsl-pill-sm tsl-pill-secondary" onClick={onSaleClick} value="LIMPAR" />
            </div>
          </div>
        </div>
        <div id="sales-list" className="tsl-list">
          <SaleCard id="sale-1" amount="R$ 320,00" date="Hoje · 14:32" status="APROVADA" />
          <SaleCard id="sale-2" amount="R$ 149,90" date="Hoje · 13:58" status="APROVADA" />
          <SaleCard id="sale-3" amount="R$ 89,60" date="Hoje · 12:07" status="APROVADA" />
          <SaleCard id="sale-4" amount="R$ 425,00" date="Hoje · 11:41" status="CANCELADA" />
          <SaleCard id="sale-5" amount="R$ 300,00" date="Ontem · 18:22" status="APROVADA" />
          <SaleCard id="sale-6" amount="R$ 1.200,00" date="05/07 · 09:14" status="APROVADA" />
        </div>
      </div>
    </div>
  );
}

const stylesheetSource = `
  .screen-body { width: 360px; height: 648px; display: flex; flex-direction: column; background-color: #f1f0ee; }
  #header { height: 48px; box-sizing: border-box; display: flex; flex-direction: row; align-items: center; gap: 18px; padding: 16px 22px 10px 22px; }
  #back { width: 26px; height: 22px; color: #222222; font-size: 22px; line-height: 22px; }
  #title { color: #4a4a47; font-size: 17px; line-height: 22px; font-weight: 600; }

  .tsl-content { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 20px; }
  .tsl-controls { display: flex; flex-direction: column; gap: 14px; padding: 0 0 14px 0; }
  .tsl-chips-row { display: flex; flex-direction: row; align-items: center; gap: 10px; padding: 10px 0 0 0; }
  .tsl-chip-group { flex: 1; display: flex; flex-direction: row; align-items: center; gap: 10px; }
  .tsl-chip { display: flex; flex-direction: row; align-items: center; justify-content: center; padding: 12px 18px; border-radius: 100px; border-width: 1.5px; background-color: #ffffff; border-color: #dcdad4; }
  .tsl-chip-label { white-space: nowrap; color: #111111; font-size: 11.5px; line-height: 15px; font-weight: 700; letter-spacing: 1.5px; }
  .tsl-filter-btn { width: 42px; height: 42px; box-sizing: border-box; display: flex; flex-direction: row; align-items: center; justify-content: center; border-radius: 21px; border-width: 1.5px; }
  .tsl-filter-btn-off { background-color: #ffffff; border-color: #dcdad4; }
  .tsl-filter-btn-on { background-color: #111111; border-color: #111111; }
  .tsl-filter-glyph { text-align: center; font-size: 20px; line-height: 20px; font-weight: 700; }
  .tsl-filter-glyph-off { color: #111111; }
  .tsl-filter-glyph-on { color: #ffffff; }

  .tsl-filters { display: flex; flex-direction: column; gap: 14px; background-color: #ffffff; border-radius: 18px; padding: 24px; overflow: hidden; }
  .tsl-filters-closed { height: 0px; padding: 0px; overflow: hidden; }
  .tsl-field { display: flex; flex-direction: column; gap: 8px; }
  .tsl-field-label { color: #8f8d88; font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 1.8px; }
  .tsl-input { display: flex; flex-direction: column; justify-content: center; background-color: #f3f2ef; border-radius: 12px; padding: 12px 14px; }
  .tsl-input-placeholder { color: #8f8d88; font-size: 15px; line-height: 20px; font-weight: 700; }
  .tsl-filter-actions { display: flex; flex-direction: column; gap: 10px; }
  .tsl-pill-sm { display: flex; flex-direction: row; align-items: center; justify-content: center; box-sizing: border-box; height: 52px; border-radius: 100px; color: #111111; font-size: 12.5px; line-height: 18px; }
  .tsl-pill-primary { background-color: #111111; color: #ffffff; }
  .tsl-pill-secondary { background-color: #ffffff; border-width: 1.5px; border-color: #dcdad4; }

  .tsl-list { flex: 1; min-height: 0px; display: flex; flex-direction: column; overflow-y: auto; padding: 0 0 16px 0; }
  .tsl-sale-card { flex-shrink: 0; display: flex; flex-direction: row; align-items: center; gap: 14px; background-color: #ffffff; border-radius: 18px; padding: 18px 24px; margin-bottom: 10px; }
  .tsl-sale-info { flex: 1; display: flex; flex-direction: column; gap: 2px; }
  .tsl-sale-amount { color: #111111; font-size: 16px; line-height: 22px; font-weight: 700; }
  .tsl-sale-date { color: #97958f; font-size: 12.5px; line-height: 17px; font-weight: 600; }
  .tsl-sale-status { width: 78px; text-align: right; white-space: nowrap; color: #35a06b; font-size: 10.5px; line-height: 15px; font-weight: 700; letter-spacing: 1.5px; }
  .tsl-sale-chevron { width: 16px; text-align: center; color: #9a988f; font-size: 22px; line-height: 22px; font-weight: 600; }
`;

describeScene("PosTerminalSalesOpenFilterRed", scene => {
  scene.env({ platform: "android", viewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT, density: 1 }, backend: "software-reference", inset: INSET, tolerance: 0.05 });
  scene.root(() => <App />);
  scene.css(stylesheetSource);

  // Layout/paint: os tres campos abertos precisam sobreviver ao viewport curto.
  scene.expectText("#label-nsu").toHaveLines([{ text: "NSU" }]);
  scene.expectText("#label-valor").toHaveLines([{ text: "VALOR" }]);
  scene.expectText("#label-data").toHaveLines([{ text: "DATA" }]);
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#label-nsu", text: "NSU" },
    { op: "drawText", selector: "#label-valor", text: "VALOR" },
    { op: "drawText", selector: "#label-data", text: "DATA" },
  ]);

  // O card tem 41px de conteudo + 36px de padding. Flex-shrink nao pode
  // comprimi-lo para fazer seis itens caberem na janela de 118px.
  scene.expectLayout("#sale-1").toMatchBox({ x: 20, y: 530, width: 320, height: 77 });
  scene.expectLayout("#sale-2").toMatchBox({ x: 20, y: 617, width: 320, height: 77 });

  // Hit real no primeiro card visivel e scroll real da lista, sem chamar handler.
  scene.expectHitTest({ x: 28, y: 538 }).toBe("#sale-1");
  scene.action("scroll-sales-list", action => {
    action.scroll("#sales-list", { deltaY: 48 });
    action.expectDispatch().toMatch({ handled: true, currentTarget: "#sales-list", handler: "", scrollKey: "#sales-list", scrollTop: 48 });
    action.expectHitTest({ x: 28, y: 538 }).toBe("#sale-1");
  });
});

console.log("TS_NATIVE_UI_WEB_POS_TERMINAL_SALES_OPEN_FILTER_DONE");
