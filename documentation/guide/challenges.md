# Os desafios

O que foi difícil, o que deu errado no caminho e o que ainda falta. Cada `§` é uma entrada de [KNOWN_ISSUES.md](../reference/KNOWN_ISSUES.md), com causa e prova.

## O tipo é uma promessa que o programa pode quebrar

TypeScript é estrutural: um `Pedido` pode chegar com campos a mais, numa ordem que ninguém declarou. Ler o campo pelo lugar que o tipo indica é rápido, e errado quando o
objeto é outro. Por isso a leitura confere a forma do objeto, e só a dispensa quando o compilador prova de onde ele veio.

Os defeitos mais caros foram os calados, em que o programa roda e responde errado:

- `{ b: f(), a: g() }` trocava os valores quando o tipo declarava `a` primeiro (§419).
- `{ ...pedido, ...(pago ? { status } : {}) }` apagava os outros campos (§436). Apareceu enquanto se escrevia o teste de uma otimização, na preparação da beta.

A defesa: cada caso roda também no Node, e a saída tem que ser a mesma, com e sem otimização.

## Um coletor de lixo sem motor

Começamos sem coletor nos executáveis. Um programa que descartava objetos chegava a 1,8 GB; com o coletor, o mesmo programa fica em 19 MB. Custou 30 KB ao menor binário, e
foi uma troca consciente (§394). Depois vieram as pausas: marcar tudo de uma vez perdia quadros, então o trabalho foi partido em pedaços (§370). E as threads: cada uma ganhou o
seu heap, porque um coletor só, parando todas, soltava objeto ainda em uso no Linux e no Android (§379).

## A primeira tela era bonita e lenta

O primeiro motor de UI tinha um objeto por elemento, como quase todo framework. Num Redmi de entrada perdia de 27% a 32% dos quadros e usava de 474 a 489 MB. Ajustamos ponto a
ponto, e cada ajuste rendia pouco. O problema era o desenho.

O motor foi reescrito com a tela em tabelas de números. No mesmo aparelho: menos de 1,5% de quadros perdidos, uns 50 MB. O antigo foi apagado, não mantido ao lado.

## Medir antes de mexer

- Um app inteiro fazia contas pelo caminho lento porque tinha um sinal chamado `performance`, o mesmo nome do módulo. Corrigido, 33% menos instruções no Mac.
- A abertura no Redmi caiu de 1,62 s para cerca de 0,61 s. A maior parte não era código nosso: eram programas da GPU criados cedo demais e nunca guardados.
- Espalhar um objeto (`{ ...pedido }`) custava 100 vezes escrevê-lo campo a campo. O perfil mostrou chaves comparadas como texto, uma a uma (§435).

## O texto grande saía borrado

Cada letra ia no app como imagem, feita num tamanho só, e a GPU a esticava. Num número de 64 px a diferença para a letra certa era de 17% da tinta. Aumentar a imagem melhorava
um tamanho e engordava o app. A saída foi não levar imagem nenhuma: vai o contorno, e a letra é desenhada no tamanho em que aparece. O pacote de um app perdeu 1,1 MB, e a comparação com o
Chrome passou a ser feita também numa tela de densidade 2, ponto a ponto (§492).

## Uma GPU, três línguas

Metal, Vulkan e Direct3D 12 não concordam em quase nada. Em vez de levar uma biblioteca de terceiros, há um tradutor de WGSL em TypeScript, com os três backends. O preço
é conferir três vezes: o mesmo desenho é comparado ponto a ponto entre sistemas e com um desenhista em software.

## Provar que está certo

Captura de tela não prova nada: alguém tem que olhar. O juiz da UI é o Chrome. A mesma página abre nos dois, e a posição, o tamanho e a cor de cada elemento têm que bater. São cerca de
300 telas e passos. Além disso, um programa toca e digita ao acaso nas páginas e compara a tela alterada com uma feita do zero.

E o que não roda não prova: ao arrumar a casa para a beta, 157 arquivos de teste não eram chamados por comando nenhum. Ao rodá-los, dois defeitos apareceram na hora.

## O que ainda falta

- **Compilar um app grande demora:** minutos em `-O2`. O `dev` troca um arquivo em bem menos de um segundo, mas a primeira compilação é inteira.
- **A abertura no Android de entrada** ainda perde para uma lista em RecyclerView.
- **iOS só no simulador**; o código compila para o aparelho e não foi testado num. A [atualização pela rede](updates.md) também não existe ali.
- **Ler ou escrever fora da lista, em dois níveis** (`tabela[9]![0]`): a leitura dá `undefined` e a escrita se perde, sem aviso.
- **JavaScript do npm não entra.** É decisão, não falta: ele quebraria as garantias do Strong. Bibliotecas precisam de uma versão em TypeScript.
- **Alterar no lugar o que está num sinal não atualiza a tela**, e o compilador ainda não avisa (§417).
- **É uma beta.** A API pode mudar, e há lugares que ainda respondem errado sem avisar; os que conhecemos estão em [KNOWN_ISSUES](../reference/KNOWN_ISSUES.md), marcados como abertos.
