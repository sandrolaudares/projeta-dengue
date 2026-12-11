# Projeções de Dengue em Minas Gerais

Sistema de projeção de casos e internações por dengue para os 853 municípios de Minas Gerais, com horizontes de curto prazo (1-6 meses) e longo prazo (1-3 anos).

🔗 **Aplicação:** Fly.io, app `projeta-dengue` (região `gru`). Ver [DEPLOY.md](DEPLOY.md). Não publicar daqui.

## 💰 Financiamento

**FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais**  
Projeto APQ-04929-26

Este projeto é financiado pela FAPEMIG através do edital de Apoio a Projetos de Pesquisa (APQ).

## 📊 Funcionalidades

### Abas principais

1. **Panorama** — Visão geral estadual, municípios onde a dengue vai subir, ranking
2. **Projeções** — Casos e incidência por horizonte temporal, intervalos de predição, cenários
3. **Internações e leitos** — Histórico SIH A90/A91, projeções de internações, alertas de demanda por leitos
4. **Vulnerabilidade** — Indicadores do Censo 2022 (saneamento, densidade, estrutura etária), mapas bivariados e correlações
5. **Comparar** — Comparação lado a lado de municípios, busca de municípios similares
6. **Consultas/Explorar** — Construtor de consultas com filtros, tabela classificável, exportação CSV
7. **Metodologia** — Fontes de dados, períodos, métricas de backtesting, ressalvas, como citar

### Recursos

- 🔍 **Busca de municípios** com autocompletar
- 🗺️ **Mapa coroplético** interativo com classes de risco
- 📈 **Gráficos de série temporal** (observado vs. projetado)
- 🎚️ **Seletor de horizonte temporal** intuitivo
- 📱 **Design responsivo** (desktop e mobile)
- 🔗 **Estado de URL** (compartilhamento de visualizações)
- ♿ **Acessibilidade** (contraste, foco, ARIA, navegação por teclado)
- 📥 **Exportação** de dados em CSV

## 📦 Fontes de dados

- **SINAN** — Notificações de dengue (DATASUS) via PySUS
- **SIH/SUS** — Internações com CID-10 A90/A91 (DATASUS)
- **IBGE Censo 2022** — População, densidade, saneamento, estrutura etária
- **Open-Meteo** — Dados climáticos históricos e previsões (temperatura, precipitação)

## 🤖 Modelos preditivos

### Curto prazo (1-6 meses)
- **Algoritmo:** LightGBM/XGBoost
- **Features:** Lags, médias móveis, sazonalidade, temperatura, precipitação, indicadores censitários
- **Métrica:** MAPE e RMSE em backtesting

### Longo prazo (1-3 anos)
- **Abordagem:** Cenários (base, otimista, crítico) com intervalos de predição
- **Fatores:** Ciclos epidêmicos históricos + vulnerabilidade estrutural (Censo)
- **Saída:** Projeções por cenário com limites inferior e superior

### Projeção de internações
- **Método:** Casos projetados × taxa histórica de conversão município-específica
- **Objetivo:** Alerta precoce para demanda de leitos clínicos e UTI

## 🛠️ Arquitetura técnica

### Pipeline ETL (Python)
- Busca e processa dados de SINAN, SIH, IBGE e clima
- Treina modelos preditivos com backtesting
- Gera saídas estáticas (GeoJSON simplificado, JSON por município)
- Executado offline/agendado (GitHub Actions ou similar)

### Frontend (Next.js + TypeScript)
- Interface com abas para diferentes análises
- Mapas interativos com MapLibre GL
- Gráficos com Recharts
- Estado de URL com nuqs
- Implantação no Fly.io (Next.js standalone, região gru, escala a zero). Projeções pré-calculadas em JSON estático.

### Escalabilidade futura
- **MVP:** Dados estáticos pré-computados (GeoJSON + JSON)
- **Produção:** PostGIS + FastAPI para consultas dinâmicas, camadas vetoriais via pg_tileserv

## 🚀 Desenvolvimento

### Requisitos
- Node.js 20+
- Python 3.10+
- pnpm (ou npm/yarn)

### Instalação

```bash
# Clonar o repositório
git clone <repo-url>
cd dengue-mg-projetos

# Instalar dependências do frontend
npm install

# Instalar dependências do ETL
npm run etl:install
# ou manualmente:
pip install -r etl/requirements.txt
```

### Executar pipeline ETL

```bash
npm run etl
# ou
python etl/run_pipeline.py
```

Isso irá:
1. Buscar dados de SINAN, SIH, IBGE e clima
2. Treinar os modelos preditivos
3. Realizar backtesting e calcular métricas
4. Gerar arquivos estáticos em `public/data/`

**Nota:** O primeiro run pode demorar (download de dados DATASUS). Runs subsequentes usam cache.

### Executar aplicação web

```bash
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000)

### Build para produção

```bash
npm run build
npm start
```

### Deploy no Fly.io

Não rode o deploy sem o ok do dono. Com flyctl autenticado:

```bash
flyctl apps create projeta-dengue --org personal
flyctl deploy --remote-only -a projeta-dengue --ha=false
```

Passo a passo, atualização dos JSON e rollback: [DEPLOY.md](DEPLOY.md).

## 📝 Como citar

Se usar este projeto em pesquisa ou publicações, cite:

> Projeções de Dengue em Minas Gerais. Financiamento: FAPEMIG - Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26. Disponível em: [URL do projeto]. Acesso em: [data].

## 📋 Ressalvas

- Projeções são **estimativas** baseadas em dados históricos e modelos estatísticos
- Incertezas aumentam com o horizonte temporal
- Cenários de longo prazo representam possibilidades, não certezas
- Dados de clima no MVP são sintéticos; versão final usará dados reais do Open-Meteo
- Taxas de internação são estimadas a partir de médias históricas municipais

## 📄 Licença

MIT. Copyright (c) 2026 Sandro Laudares. Texto em [LICENSE](LICENSE).

## 👥 Autores

[A definir]

## 🙏 Agradecimentos

Este projeto é possível graças ao financiamento da **FAPEMIG** (Fundação de Amparo à Pesquisa do Estado de Minas Gerais) através do projeto APQ-04929-26.

Dados públicos fornecidos por:
- DATASUS / Ministério da Saúde
- IBGE
- Open-Meteo

---

**Financiamento:** FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26
