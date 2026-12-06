# Implantar o Projeta Dengue no Fly.io

O site é um Next.js em modo `standalone`. Projeções, cenários, PDF e o simulador rodam no navegador em cima de JSON/GeoJSON já calculados em `public/data`. Não há banco, volume nem processo Python na imagem. O ETL (`etl/run_pipeline.py` e os scripts em `etl/scripts`) fica fora do ar: gera os arquivos estáticos, que entram no deploy no próximo `flyctl deploy`.

Não há configuração de Vercel neste repositório.

## Antes do primeiro deploy

1. [flyctl](https://fly.io/docs/flyctl/install/) instalado e autenticado (`flyctl auth login`).
2. Os arquivos de `public/data` que o mapa consome já commitados (saída do ETL). Sem eles o site abre, mas os indicadores ficam sem dado.

## Criar o app e publicar

Estes comandos não foram executados daqui. Rode você, depois que o dono aprovar:

```bash
flyctl apps create projeta-dengue --org personal
flyctl deploy --remote-only -a projeta-dengue --ha=false
```

O `fly.toml` já fixa:

- app `projeta-dengue`
- região primária `gru` (São Paulo)
- HTTP na porta interna 3000, HTTPS obrigatório
- máquinas que desligam sem tráfego (`auto_stop_machines = 'stop'`) e religam sozinhas
- `min_machines_running = 0` (escala a zero)
- uma máquina compartilhada com 1 CPU e 512 MB
- sem volume e sem Postgres

O build remoto usa o `Dockerfile` (Node 20 Alpine): instala dependências, roda `npm run build` e sobe `node server.js` com `PORT=3000` e `HOSTNAME=0.0.0.0`.

## Conferir

```bash
flyctl status -a projeta-dengue
flyctl logs -a projeta-dengue
curl -sI https://projeta-dengue.fly.dev/
```

A raiz deve responder 200.

## Atualizar os números

```bash
python etl/run_pipeline.py   # na máquina de quem mantém os dados; exige Python
git add public/data
git commit -m "data: atualiza projeções"
flyctl deploy --remote-only -a projeta-dengue --ha=false
```

## Voltar uma versão

```bash
flyctl releases list -a projeta-dengue
flyctl releases rollback <versão> -a projeta-dengue
```

A versão é o número que `releases list` mostra (por exemplo `v3`). O rollback republica a imagem anterior; não apaga o Git.

Se o app foi criado no org errado, `flyctl apps destroy projeta-dengue` remove o app vazio. Não há disco para recuperar.

## Por que não há API Python no ar

Treino, backtest e exportação escrevem JSON estático. O contêiner só entrega o Next. Um endpoint FastAPI só faria sentido se a projeção passasse a ser recalculada a cada request; hoje isso não acontece, então não há segundo processo.

---

**Financiamento:** FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26
