<p align="center">
  <a href="https://bytecodestudio.company"><img src="assets/bytecode-logo.svg" alt="Bytecode Studio" height="48"></a>
</p>

<h1 align="center">bytecode-loop</h1>

<p align="center">
  <b>O laço de jogo para jogos de navegador, sem motor pronto.</b><br>
  Passo fixo com interpolação, teto de quadros para celular que não engasga<br>
  e uma fila que faz o trabalho pesado no tempo que sobra de cada quadro.
</p>

<p align="center">
  <a href="https://bytecode-studio.github.io/bytecode-loop/demo/"><b>Demo ao vivo</b></a> ·
  <a href="#começo-rápido">Começo rápido</a> ·
  <a href="#como-funciona">Como funciona</a> ·
  <a href="#api">API</a> ·
  <a href="README.md">English</a>
</p>

---

- **A mesma física em toda tela.** `update(dt)` recebe sempre o mesmo `dt` (1/60 s por padrão), num celular a 30 Hz e num monitor de 240 Hz. Um pulo chega à mesma altura em todo lugar.
- **Liso mesmo assim.** `render(alpha)` diz quanto já se andou entre duas atualizações, e você desenha no meio do caminho: o movimento fica fluido em qualquer taxa de quadros.
- **Teto de quadros que não engasga.** Limitar o celular a 40 quadros poupa bateria e calor, mas o comum `if (passou < 1000 / 40) pula` deixa quadros desiguais. O bytecode-loop mede a taxa da tela e só desenha em atualizações inteiras dela: 40 quadros numa tela de 120 Hz, 30 numa de 60 Hz, todos do mesmo tamanho.
- **Trabalho pesado sem travadinha.** Ponha um gerador na fila, `yield` entre os pedaços, e o laço o executa no que sobra do orçamento de cada quadro. A fila ainda diz qual pedaço foi o mais lento.
- **O miúdo que todo laço precisa.** `damp` independente da taxa de quadros (suavização que não acelera em monitor rápido), `lerp`, `runSteps` para tela de carregamento, pausar, voltar e trocar de aba sem o jogo dar um salto.
- **Zero dependências.** Um módulo ES + tipos de TypeScript. Funciona com canvas, three.js, Babylon, PixiJS ou o que mais desenhar.
- **Tirado de jogo de verdade.** O passo fixo vem do [Prisma](https://bytecodestudio.company/prisma); o teto de quadros e a fila de segundo plano, do [The Rage](https://bytecodestudio.company/the-rage). Os dois são jogos de navegador da Bytecode Studio que rodam no PC e no celular.

<p align="center">
  <a href="https://bytecode-studio.github.io/bytecode-loop/demo/"><img src="assets/demo.png" alt="Demo do bytecode-loop: uma bola quicando, uma cidade construída em segundo plano, os números do laço ao vivo e um gráfico do tempo de cada quadro" width="720"></a>
</p>

## Instalar

É um arquivo só. Escolha:

**Copie** para o seu projeto: [`src/bytecode-loop.js`](src/bytecode-loop.js) (e [`src/bytecode-loop.d.ts`](src/bytecode-loop.d.ts) se usar TypeScript).

**CDN** (o jsDelivr serve direto deste repositório, preso a uma versão):

```js
import { createLoop } from 'https://cdn.jsdelivr.net/gh/Bytecode-Studio/bytecode-loop@v1.0.0/src/bytecode-loop.js';
```

**npm pelo GitHub**:

```bash
npm install github:Bytecode-Studio/bytecode-loop#v1.0.0
```

```js
import { createLoop } from 'bytecode-loop';
```

## Começo rápido

```js
import { createLoop, lerp } from 'bytecode-loop';

const jogador = { x: 0, px: 0, vx: 120 };

const loop = createLoop({
  // simulação: sempre com o mesmo dt (1/60 s)
  update(dt) {
    jogador.px = jogador.x; // lembra onde estava
    jogador.x += jogador.vx * dt;
  },
  // desenho: alpha (0..1) é quanto já se andou entre as duas últimas atualizações
  render(alpha) {
    desenhar(lerp(jogador.px, jogador.x, alpha));
  },
  maxFpsMobile: 40, // celular e tablet: 40 quadros, ou 30 numa tela de 60 Hz
});

loop.start();
```

Trabalho pesado vai para a fila de segundo plano. Cada `yield` é um ponto em que o laço pode parar e continuar no quadro seguinte:

```js
loop.background(function* montarCidade() {
  for (const quadra of quadras) {
    montarGeometria(quadra); // alguns ms cada
    yield quadra.nome;       // opcional: dá nome ao passo em loop.stats.longest
  }
});
```

Uma tela de carregamento, em que você quer o trabalho pronto o quanto antes, mas com a barra andando:

```js
import { runSteps } from 'bytecode-loop';

await runSteps(carregarFase, {
  sliceMs: 40, // trabalha 40 ms, deixa o navegador pintar, repete
  onStep: (p) => (barra.style.width = p * 100 + '%'), // o que o seu gerador der no yield
});
```

Mais em [`examples/`](examples): [`minimal.html`](examples/minimal.html) e [`loading.html`](examples/loading.html).

## Como funciona

A versão longa, com a história de cada peça num jogo de verdade, está no blog da Bytecode Studio: [**Um jogo sem motor pronto**](https://bytecodestudio.company/blog/sem-motor). A curta:

### Passo fixo e acumulador

Quem decide de quanto em quanto tempo chega um quadro é a tela: 60, 90, 120, 144 vezes por segundo, ou menos quando o aparelho está ocupado. Se o jogo move as coisas por `velocidade * tempoDoQuadro`, tudo funciona, até não funcionar: a colisão é conferida em pontos diferentes, o pulo chega a uma altura um pouco diferente e um quadro lento deixa uma bala atravessar a parede.

Então o tempo entra num acumulador, e a simulação o consome em fatias fixas:

```
acumulador += tempoDoQuadro
while (acumulador >= PASSO) { update(PASSO); acumulador -= PASSO }
alpha = acumulador / PASSO
```

Um monitor de 144 Hz roda 0 ou 1 atualização por quadro, um celular a 30 Hz roda 2. Mesma física.

Dois limites deixam isso seguro. `maxDt` (0,25 s): um quadro mais longo que isso (a aba que volta, uma pausa no depurador) conta como 0,25 s, para o jogo não tentar simular dez segundos de uma vez. `maxSteps` (5): se o aparelho não dá conta, o tempo que sobra é descartado e o jogo fica em câmera lenta, em vez de cair na espiral da morte, em que cada quadro tem mais atualizações para rodar que o anterior.

### Interpolação

Com passo fixo, a tela quase sempre está entre duas atualizações. Desenhar a última como está faz o movimento tremer em telas que não são múltiplas de 60 Hz. `alpha` é quanto já se andou do próximo passo: desenhe em `lerp(anterior, atual, alpha)`. A demo tem um passo de 1/10 s para dar para ver a diferença desligando a interpolação.

### Teto em atualizações inteiras da tela

A tela só mostra uma imagem nova na atualização dela. Se você pula quadros com um cronômetro, os que ficam não caem num ritmo regular: duas atualizações de 60 Hz medem 33,2 ms, menos que 1000/30, então o quadro é pulado e aquele dura 50 ms. O jogo parece picotado a "30 quadros".

O bytecode-loop mede o intervalo da tela (a mediana dos últimos 40 intervalos do `requestAnimationFrame`), transforma o teto num número inteiro de atualizações (`ceil(hz / maxFps)`) e aceita um quadro quando esse tanto de atualizações passou, com meia atualização de folga para a variação. Aperte o `30 naive` da demo e olhe o gráfico.

### Orçamento do segundo plano

A cada quadro, depois de `update` e `render`, o laço calcula o que sobrou: `clamp(14 ms − trabalho, 0,6 ms, 4 ms)`. A fila roda até gastar esse orçamento, um `yield` por vez, então uma tarefa feita de pedaços pequenos nunca atrasa um quadro. Um quadro pesado ainda dá 0,6 ms à fila, então o trabalho sempre anda.

### damp no lugar de `x += (alvo - x) * 0.1`

A suavização clássica anda 10% por quadro, então é duas vezes mais rápida a 120 quadros do que a 60. `damp(x, alvo, k, dt)` anda o mesmo tanto por segundo em qualquer tela. Para converter um fator ajustado no olho: `dampFromFactor(0.1, 60)` dá `k ≈ 6,32`.

## API

### `createLoop(opções)` / `new Loop(opções)`

| Opção | Padrão | |
| --- | --- | --- |
| `update(dt)` | | Simulação. `dt` é o `step` (ou o tempo real do quadro, com teto, quando `step` é `null`). |
| `render(alpha, dt)` | | Desenho. `alpha` 0..1 para interpolar (1 com passo variável ou em pausa); `dt` é o tempo real do quadro, com o teto de `maxDt`. |
| `step` | `1/60` | Passo fixo em segundos. `null` para passo variável. |
| `maxSteps` | `5` | Máximo de atualizações num quadro. |
| `maxDt` | `0.25` | Quadro mais longo considerado, em segundos. |
| `maxFps` | `null` | Teto de quadros em todo aparelho. |
| `maxFpsMobile` | `null` | Teto só em celular e tablet (ponteiro grosso sem hover). |
| `budget` | `{ targetMs: 14, minMs: 0.6, maxMs: 4 }` | Orçamento do segundo plano: `clamp(targetMs − trabalho, minMs, maxMs)`. |
| `pauseWhenHidden` | `true` | Quando a aba volta, o tempo escondido é esquecido. |
| `raf`, `caf`, `clock` | navegador | Seu próprio agendador e relógio (testes, workers). |

Pelo menos um entre `update` e `render` é obrigatório.

| Instância | |
| --- | --- |
| `start()`, `stop()` | Liga ou desliga o laço. Os dois devolvem o laço. |
| `pause()`, `resume()` | Para de simular (o render continua, para menus); volta sem rodar o tempo pausado. |
| `background(tarefa, nome?)` | Põe na fila uma função, função geradora ou gerador. Devolve uma promessa com o valor de retorno. |
| `maxFps` | Lê ou muda o teto a qualquer momento (um menu de opções, um modo economia). |
| `stats` | `{ fps, hz, workMs, steps, budgetMs, queued, longest: { name, ms } }`, atualizado a cada quadro. |
| `fixed`, `pacer`, `queue` | As peças abaixo, se precisar delas direto. |
| `frame(t)` | Um quadro. Chamado pelo `requestAnimationFrame`; chame você mesmo só com o seu agendador. |

### Peças

Cada peça é pura (sem DOM) e funciona sozinha, por exemplo no seu próprio laço ou num servidor.

| | |
| --- | --- |
| `new FixedStep({ step, maxSteps, maxFrame })` | `advance(dt)` devolve quantos passos rodar; depois leia `alpha`. `reset()` esquece o tempo pendente; `dropped` soma os segundos perdidos para o `maxSteps`. |
| `new Pacer(maxFps)` | `shouldDraw(t)` com cada carimbo de tempo do `requestAnimationFrame`. `hz` e `vsyncMs` são a taxa medida da tela, `every` é quantas atualizações dura cada quadro desenhado. |
| `new TaskQueue({ clock })` | `add(tarefa, nome?)`, `run(orçamentoMs)`, `clear()` (as promessas pendentes rejeitam com `AbortError`), `size`, `longest`. Uma tarefa que lança erro rejeita a promessa dela e a fila segue. |
| `runSteps(gerador, { sliceMs, onStep })` | Roda um gerador até o fim em fatias, devolvendo a vez ao navegador entre elas. Resolve com o valor de retorno do gerador. |

### Ajudantes

| | |
| --- | --- |
| `damp(a, b, k, dt)` | Leva `a` para `b`, `k` por segundo, independente da taxa de quadros. |
| `dampAngle(a, b, k, dt)` | O mesmo para ângulos em radianos, pelo caminho mais curto. |
| `dampFromFactor(fator, fps = 60)` | O `k` equivalente a um fator por quadro ajustado a `fps`. |
| `lerp(a, b, t)`, `clamp(v, min, max)` | Os de sempre. |
| `isMobile()` | Ponteiro grosso sem hover. `?touch=1` ou `?touch=0` na URL força, para testar no PC. |

## Dicas

- **Nada de desenho no `update`, nada de regra do jogo no `render`.** O `update` pode rodar 0, 1 ou 5 vezes num quadro.
- **Câmera e efeitos que seguem o jogador** vão no `render`, com `damp` e o `dt` real: são sobre a aparência, não sobre a simulação.
- **Controles**: leia no `update` (uma vez por passo) tudo o que muda o jogo, para se comportar igual em qualquer taxa de quadros.
- **Pedaços pequenos no segundo plano.** Um pedaço de 1 a 3 ms está ótimo; a fila não consegue cortar um pedaço no meio. `loop.stats.longest` diz qual dividir.
- **Modo economia de bateria** é uma linha: `loop.maxFps = 30`.

## Desenvolvimento

```bash
npm test                         # testes (node --test, Node 18+)
python3 -m http.server 8080      # e abra http://localhost:8080/demo/ e /examples/
```

Não tem etapa de build: o arquivo em `src/` é o arquivo que vai para o jogo.

Relatos de bug e pull requests são bem-vindos. Por favor, mantenha sem dependências.

## Feito pela Bytecode Studio

O bytecode-loop é feito pela [**Bytecode Studio**](https://bytecodestudio.company), um estúdio independente que faz jogos que rodam no navegador.

- **Jogue The Rage**, um dos jogos de onde este laço saiu: [the-rage.company/play](https://the-rage.company/play) · [sobre o jogo](https://bytecodestudio.company/the-rage)
- **Blog**: [bytecodestudio.company/blog](https://bytecodestudio.company/blog)
- **Instagram**: [@bytecode.std](https://www.instagram.com/bytecode.std/)
- **Também nosso**: [bytecode-touch](https://github.com/Bytecode-Studio/bytecode-touch), controles de toque na tela para jogos de navegador.

Se lançar um jogo com ele, a gente adoraria ver: abra uma issue ou marque a gente.

## Licença

[MIT](LICENSE) © Bytecode Studio
