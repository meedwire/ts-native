# Fundamentos cientificos

## Fontes

- Parnas, D. L. (1972), `On the Criteria To Be Used in Decomposing Systems into Modules`: https://sunnyday.mit.edu/16.355/parnas-criteria.html
- Meyer, B., `Applying Design by Contract`: https://pages.mtu.edu/~aebnenas/teaching/spring2010/cs3141/readings/meyerPDF.pdf
- Chen, T. Y. et al., `Metamorphic Testing: A Review of Challenges and Opportunities`, ACM Computing Surveys, DOI 10.1145/3143561: https://doi.org/10.1145/3143561
- Ford, N. et al., `Building Evolutionary Architectures`, fitness functions: https://www.thoughtworks.com/content/dam/thoughtworks/documents/books/bk_building-evolutionary-architectures-second-edition-free-chapter.pdf

## Como isso vira pratica no repo

- Parnas: decompor por decisao escondida. No TS Native, isso significa separar core compiler, ASM backend, runtime feature, UI web, bridge, host e renderer. Corrigir no seam onde o dado diverge.
- Meyer: cada seam precisa de contrato. O contrato deve dizer entrada aceita, saida esperada, invariantes e falhas fora do subset.
- Metamorphic testing: quando um oraculo absoluto e fragil, usar relacoes entre entradas e saidas. Exemplo: `(x | 0) === ((x | 0) | 0)` para `ToInt32`.
- Fitness functions: transformar regras arquiteturais e de performance em gates recorrentes. Exemplo: scroll move nao pode gerar repaint canonico por frame.

## Regra operacional

Nao usar essas fontes como decoracao. Cada uma deve aparecer como acao concreta: seam explicito, contrato executavel, relacao metamorfica ou fitness function.
