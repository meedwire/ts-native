# Direção de Produto — `ts-native` e `ts-native-ui`

## Objetivo
Definir a direção de produto e arquitetura de alto nível do projeto para orientar implementação humana e assistida por IA.

Este documento é deliberadamente normativo. Quando houver ambiguidade entre "parece viável tecnicamente" e "está alinhado com a direção do produto", este documento vence.

## 1) Identidade do projeto
- `ts-native` é a linguagem/plataforma.
- O compilador e o runtime core não devem ser tratados como framework de UI.
- O objetivo é suportar o máximo possível de JavaScript/TypeScript útil, mas com `TypeScript` fortemente tipado, subset previsível e fail-fast quando o contrato do projeto não puder ser mantido.
- O mesmo núcleo deve servir:
  - backend nativo;
  - aplicações frontend nativas;
  - bibliotecas e features instaláveis.

## 2) Separação entre core e features
- O core de `ts-native` deve permanecer neutro em relação a domínio de produto.
- UI, janela, GPU, texto, imagem, filesystem, rede e integrações de plataforma devem entrar como features instaláveis.
- UI não deve ser acoplada ao compilador, ao runtime core nem ao contrato mínimo da linguagem.
- A direção oficial é:
  - `ts-native` = linguagem + compilador + runtime core + features padrão de biblioteca;
  - `ts-native-ui` = biblioteca/stack de UI instalável em workspace/pacotes externos, construída sobre contratos genéricos do compilador, sem registro dedicado no core.

## 3) Direção do `ts-native-ui`
- `ts-native-ui` deve ser React-like na superfície de uso.
- `ts-native-ui` não deve copiar a arquitetura interna do React.
- A meta é reduzir a barreira de migração de projetos React/TSX, preservando a ergonomia mental que desenvolvedores já conhecem.

### 3.1) O que deve ser familiar para quem vem de React
- componentes em função;
- TSX;
- `props`;
- `children`;
- composição de componentes;
- estado local;
- effects;
- listas e condicionais em TSX;
- ergonomia parecida o suficiente para migração incremental.

### 3.2) O que não deve ser herdado como contrato obrigatório
- VDOM como núcleo arquitetural;
- rerender amplo de árvore por default;
- dependência implícita de event loop web/DOM;
- semântica acoplada a browser;
- decisões de render single-thread por padrão.

## 4) Reatividade
- `ts-native-ui` deve ser reativo por definição.
- A reatividade deve nascer granular desde o início.
- O modelo preferencial é de grafo reativo fino, não de rerender amplo de componente inteiro como primitivo básico.

### 4.1) Princípios obrigatórios
- estado observável explícito;
- dependências reativas explícitas;
- atualização localizada;
- custo proporcional à parte realmente afetada da árvore;
- sem diff genérico pesado como mecanismo central, salvo quando explicitamente necessário.

### 4.2) Forma de API esperada
- A API pública pode ser React-like, mas o núcleo deve ser signal-based/granular.
- Exemplos de primitives aceitáveis:
  - `signal<T>`
  - `computed<T>`
  - `effect(fn)`
  - wrappers React-like como `useSignal(...)` se isso ajudar adoção.

Regra para IA:
- priorizar compatibilidade conceitual com React;
- não presumir compatibilidade literal com React runtime/hook semantics quando isso conflitar com granularidade ou threading.

## 5) Multithread
- `ts-native-ui` deve ser multithread por definição, não adaptação tardia.
- O modelo recomendado é de ownership explícita + message passing/schedulers, não memória compartilhada implícita como default de ergonomia.

### 5.1) Princípios obrigatórios
- thread de UI/eventos claramente definida;
- backend gráfico com afinidade explícita de recursos;
- possibilidade de trabalho paralelo em layout, preparação de render e lógica de aplicação;
- cross-thread update com contrato explícito;
- ausência de escrita concorrente implícita em estado de UI.

### 5.2) Regra para IA
- não introduzir API de UI que assuma single-thread como contrato inevitável;
- não esconder sincronização/thread ownership atrás de magia arquitetural;
- quando houver dúvida, favorecer desenho compatível com scheduler e boundaries de thread explícitos.

## 6) TSX
- O projeto deve dar suporte a TSX.
- TSX é parte da direção oficial do produto, mas não deve contaminar o core da linguagem antes de existir contrato claro.
- O lowering de TSX deve servir ao modelo de UI nativo, não emular DOM/web por padrão.

### 6.1) Regras de direção
- TSX não implica DOM.
- TSX não implica React runtime.
- TSX deve baixar para um modelo de elemento/nó compatível com o runtime de `ts-native-ui`.
- O runtime pode expor tags intrínsecas JSX normais (`div`, `span`, `h1`...) quando isso vier de biblioteca externa; o core continua agnóstico desses nomes.
- A surface pode ser React-like; a implementação pode ser inteiramente própria.

## 7) Backends gráficos
- Renderização nativa é um objetivo oficial do produto.
- A stack de render deve ser desacoplada do core da linguagem.
- Backends: Metal, Vulkan e Direct3D 12 (`packages/native-webgpu`). OpenGL não.

Direção arquitetural:
- `ts-native-ui` deve depender de abstrações de render;
- backends concretos devem entrar como camadas/subfeatures instaláveis;
- backend ou app sem UI não deve arrastar dependências de render.

## 8) Estratégia de adoção
- O projeto deve ser amigável para quem migra de React.
- A migração desejada é:
  - familiaridade de superfície;
  - ganho de previsibilidade;
  - ganho de performance;
  - ganho de modelo nativo/multithread.

### 8.1) Frase-guia de produto
- React-like na ergonomia.
- Granular na reatividade.
- Native-first no runtime.
- Multithread por arquitetura.

## 9) Implicações práticas para manutenção por IA
- Não acoplar UI ao core do compilador.
- Não adicionar primitivas de UI ao runtime core sem decisão explícita.
- Não introduzir arquitetura web-first por padrão em TSX.
- Não assumir DOM, browser ou event loop web como base de UI.
- Intrínsecos do compilador devem ser descobertos via `native:ts` e documentação canônica, não por conhecimento tribal de nomes `__ntsc_*`.
- Ao desenhar APIs novas, perguntar:
  - isso pertence ao core da linguagem?
  - isso deve ser uma feature instalável?
  - isso preserva backend/frontend como usos igualmente válidos?
  - isso mantém a superfície React-like sem perder granularidade?
  - isso continua compatível com multithread?

## 10) Direção futura para `native:types`
- O projeto pode evoluir para uma família de tipos nativos de memória/layout controlado, como:
  - inteiros físicos (`u8`, `u16`, `u32`, `u64`, `i8`, `i16`, `i32`, `i64`);
  - floats físicos (`f32`, `f64`);
  - arrays nativos de tamanho fixo (`NativeArray<T, N>` ou equivalente).
- Essa direção é desejável para casos de performance, layout previsível, buffers gráficos, dados binários, backend de alto desempenho e integração futura com UI nativa.

### 10.1) Regra de compatibilidade
- A surface desses tipos deve permanecer portável para JavaScript sempre que possível.
- A meta oficial é:
  - API compatível com JavaScript;
  - otimização especial no `ts-native`;
  - fallback correto fora do compilador.
- Em outras palavras:
  - a API pode parecer classe/factory normal;
  - o compilador pode reconhecê-la e lowerar para representação física mais eficiente;
  - a mesma API deve continuar executável em JavaScript, ainda que com custo diferente.

### 10.2) O que isso significa na prática
- A direção preferida não é introduzir sintaxe nova e mágica da linguagem logo de início.
- A direção preferida é expor uma surface portável, por exemplo:
  - `u64.from(...)`
  - `value.add(...)`
  - `new NativeArray<...>()`
  - `get/set/length`
- No `ts-native`, essa surface pode receber lowering especial para:
  - layout compacto;
  - storage inline/fixo;
  - bounds/layout conhecidos estaticamente;
  - representação física sem overhead de objeto JS comum.

### 10.3) Regras para IA
- Não presumir que tipos físicos futuros devem ser implementados como sintaxe nova da linguagem.
- Não presumir que tipos físicos futuros devam ser apenas classes JS comuns sem otimização nativa.
- Priorizar desenho em três camadas:
  - surface portável para JS;
  - regras fortes no checker/strict mode;
  - lowering especializado no compilador.
- A migração de código entre `ts-native` e JavaScript deve ser tratada como objetivo explícito dessa família de tipos.

## 11) Ordem recomendada de evolução
1. consolidar o core da linguagem e do sistema de features;
2. definir contrato formal de TSX;
3. definir modelo reativo de `ts-native-ui`;
4. definir scheduler/threading model;
5. implementar `ts-native-ui` como stack externa baseada em TSX/import runtime genérico;
6. plugar backends de render;
7. só depois expandir widgets/layout avançado.

## 12) Critério de rejeição de proposta
Uma proposta deve ser tratada como fora da direção do projeto se:
- acoplar UI ao compilador ou runtime core sem necessidade estrutural;
- exigir semântica web/DOM como contrato base;
- depender de rerender amplo/VDOM como núcleo inevitável;
- impedir evolução para granularidade fina;
- inviabilizar multithread por desenho;
- tratar frontend como uso principal e backend como caso secundário;
- introduzir tipos físicos futuros sem estratégia de portabilidade mínima para JavaScript quando o objetivo declarado for migração possível entre ambientes.
