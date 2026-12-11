'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { bp } from '@/lib/base';

export function Didactic() {
  const t = useTranslations();
  const locale = useLocale();
  const fmt = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 });
  const [bh, setBh] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  useEffect(() => {
    fetch(bp('/data/mun/310620.json')).then((r) => r.json()).then(setBh).catch(() => setBh(null));
    fetch(bp('/data/metadata.json')).then((r) => r.json()).then(setMeta).catch(() => setMeta(null));
  }, []);
  const en = locale === 'en';
  const chart = bh ? [
    ...bh.historico.slice(-18).map((h: any) => ({ x: `${h.ano}-${String(h.mes).padStart(2, '0')}`, obs: h.casos, p50: null })),
    ...bh.projecao.map((p: any) => ({ x: `${p.ano}-${String(p.mes).padStart(2, '0')}`, obs: null, p50: p.p50, low: p.p025, high: p.p975 })),
  ] : [];
  const p3 = bh ? bh.projecao.reduce((s: number, p: any) => s + p.p50, 0) : null;
  const low = bh ? bh.projecao.reduce((s: number, p: any) => s + p.p025, 0) : null;
  const high = bh ? bh.projecao.reduce((s: number, p: any) => s + p.p975, 0) : null;
  const hosp = bh && bh.taxa_internacao != null && p3 != null ? p3 * bh.taxa_internacao : null;

  return (
    <article className="max-w-3xl mx-auto p-4 md:p-8 space-y-6">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Link href="/" className="font-semibold text-primary-700 underline underline-offset-2">{t('app.title')}</Link>
        <a href={locale === 'en' ? bp('/en/about') : bp('/pt/sobre')} className="text-primary-700 underline underline-offset-2">{t('about.nav')}</a>
      </p>
      <h1 className="text-3xl font-bold">{t('how.title')}</h1>
      <p className="text-lg text-gray-700">{t('how.lead')}</p>

      <section className="card">
        <h2 className="text-xl font-semibold">1. {en ? 'Where the numbers come from' : 'De onde vêm os dados'}</h2>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-2">
          <li><strong>SINAN</strong> — {en ? 'dengue notifications for people who live in Minas Gerais. A probable case is any notification that was not discarded.' : 'notificações de dengue de quem mora em Minas Gerais. Caso provável é toda notificação que não foi descartada.'}</li>
          <li><strong>SIH/SUS</strong> — {en ? 'hospital admissions with main diagnosis A90 or A91, by municipality of residence.' : 'internações com diagnóstico principal A90 ou A91, pelo município de residência.'}</li>
          <li><strong>IBGE Censo 2022</strong> — {en ? 'population, age groups and sanitation (piped water, sewage, garbage collection).' : 'população, faixas de idade e saneamento (água de rede, esgoto, coleta de lixo).'}</li>
          <li>{en ? 'Climate at the municipality centroid: temperature, dew point, humidity, wind, pressure and rain (NASA POWER / MERRA-2 for every municipality; ERA5 from Open-Meteo only where the service answered).' : 'Clima no centro do município: temperatura, ponto de orvalho, umidade, vento, pressão e chuva (NASA POWER / MERRA-2 em todos; ERA5 do Open-Meteo só onde o serviço respondeu).'}</li>
        </ul>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">2. {en ? 'Cleaning and late reports' : 'Limpeza e atraso de notificação'}</h2>
        <p className="text-sm mt-2">{en
          ? 'The latest weeks always look smaller because some cases have not been typed yet. We estimate that delay from the gap between first symptoms and the notification date, and we lift the most recent month before forecasting. The chart below is Belo Horizonte: the blue line is what was already recorded; the orange line is the projection.'
          : 'As últimas semanas sempre parecem menores porque parte dos casos ainda não foi digitada. Estimamos esse atraso pela distância entre os primeiros sintomas e a data da notificação, e corrigimos o mês mais recente antes de projetar. O gráfico é Belo Horizonte: a linha azul é o que já foi registrado; a laranja é a projeção.'}</p>
        <div className="h-56 mt-3">
          {chart.length > 0 && (
            <ResponsiveContainer>
              <LineChart data={chart}>
                <XAxis dataKey="x" hide />
                <YAxis />
                <Tooltip />
                <Line dataKey="obs" stroke="#1d4ed8" dot={false} name={en ? 'Recorded' : 'Registrado'} />
                <Line dataKey="p50" stroke="#ea580c" dot={false} name={en ? 'Projection' : 'Projeção'} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">3. {en ? 'Why weather matters' : 'Por que o clima importa'}</h2>
        <p className="text-sm mt-2">{en
          ? 'The mosquito does not respond to today’s rain alone. Heat and rain from previous weeks change how many mosquitoes are biting now. A simple curve is zero below 14 °C and also falls when it is too hot (above about 32 °C). That curve is one of the model inputs, with a lag.'
          : 'O mosquito não reage só à chuva de hoje. Calor e chuva das semanas anteriores mudam quantos mosquitos picam agora. Uma curva simples fica em zero abaixo de 14 °C e também cai quando está quente demais (acima de cerca de 32 °C). Essa curva entra no modelo, com atraso.'}</p>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">4. {en ? 'A committee of models' : 'Um comitê de modelos'}</h2>
        <p className="text-sm mt-2">{en
          ? 'No single recipe is trusted alone. One member looks at each health region and then shares that total across municipalities (a fast stand-in for a hierarchical model). Another is LightGBM, trained to aim at the median. Another compresses climate and census variables (PLS) and lets CatBoost see the ten strongest raw variables plus a little noise. Two simple baselines are always in the room: “same month last year” and a model that sees only past case counts (the dummy). The committee weight of each member is higher when it was less wrong on seasons it had not seen.'
          : 'Nenhuma receita vale sozinha. Um membro olha cada região de saúde e reparte o total entre os municípios (um atalho para o modelo hierárquico). Outro é o LightGBM, treinado para acertar a mediana. Outro comprime clima e Censo (PLS) e deixa o CatBoost ver as dez variáveis mais fortes, mais um pouco de ruído. Dois modelos simples ficam na sala: “o mesmo mês do ano passado” e um que só enxerga os casos passados (o dummy). O peso de cada membro é maior quando ele errou menos em temporadas que ainda não tinha visto.'}</p>
        <details className="mt-2 text-sm">
          <summary>{en ? 'For technical readers' : 'Para técnicos'}</summary>
          <p className="mt-1">WIS = (1/1.5) × [0.5|y−m| + Σ (α/2) IS_α], α ∈ {'{'}0.5, 0.2, 0.05{'}'}. nRMSE = RMSE / (max − min) na janela. Skill = 1 − WIS_modelo / WIS_naive.</p>
        </details>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">5. {en ? 'What the 50 / 80 / 95% bands mean' : 'O que significam as faixas de 50 / 80 / 95%'}</h2>
        <p className="text-sm mt-2">{en
          ? 'They are not a promise. If the model is well calibrated, the real value falls inside the 50% band about half the time, inside the 80% band about four times in five, and inside the 95% band almost always. For Belo Horizonte, the sum of the next three monthly medians is shown below, with the outer 95% band added month by month (adding bands is a rough picture, not the exact sum of a probability distribution).'
          : 'Não são uma promessa. Se o modelo estiver bem calibrado, o valor real cai na faixa de 50% cerca de metade das vezes, na de 80% cerca de quatro em cinco, e na de 95% quase sempre. Em Belo Horizonte, a soma das medianas dos próximos três meses está abaixo, com a faixa externa de 95% somada mês a mês (somar faixas é um retrato aproximado, não a soma exata da distribuição).'}</p>
        {bh && (
          <p className="mt-2 text-lg"><strong>Belo Horizonte</strong>: {fmt.format(p3)} {en ? 'cases (median, 3 months)' : 'casos (mediana, 3 meses)'} · 95%: {fmt.format(low)}–{fmt.format(high)} · {en ? 'per 100,000' : 'por 100 mil'}: {bh.pop ? fmt.format((p3 / bh.pop) * 1e5) : '—'}</p>
        )}
        {!bh && <p>{t('risk.sem_dado')}</p>}
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">6. {en ? 'From cases to admissions and beds' : 'De casos a internações e leitos'}</h2>
        <p className="text-sm mt-2">{en
          ? 'Admissions ≈ projected cases × the share of past cases in that municipality that became an SIH admission for dengue. Hospital cost ≈ admissions × the mean AIH value observed there. For Belo Horizonte:'
          : 'Internações ≈ casos projetados × a fração dos casos passados daquele município que viraram internação SIH por dengue. Custo ≈ internações × o valor médio da AIH observado ali. Em Belo Horizonte:'}</p>
        {bh && <p className="mt-2">{en ? 'Historical share' : 'Fração histórica'}: {bh.taxa_internacao ?? '—'} · {en ? 'projected admissions (3 months, median)' : 'internações projetadas (3 meses, mediana)'}: {hosp != null ? fmt.format(hosp) : '—'} · {en ? 'mean AIH' : 'AIH média'}: {bh.custo_medio_aih != null ? fmt.format(bh.custo_medio_aih) : '—'}</p>}
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">7. {en ? 'Long-range scenarios and their limits' : 'Cenários de longo prazo e seus limites'}</h2>
        <p className="text-sm mt-2">{en
          ? 'Beyond a few months we do not pretend to know the exact month of the next outbreak. The one-, two- and three-year views repeat the typical year (base), cut it by about 30% (optimistic) or raise it by about 50% (critical). They are stories for planning, with a wide margin, not the same object as the three-month forecast.'
          : 'Além de alguns meses não fingimos saber o mês exato do próximo surto. As visões de um, dois e três anos repetem o ano típico (base), cortam cerca de 30% (otimista) ou aumentam cerca de 50% (crítico). São histórias para planejar, com margem larga, e não são a mesma coisa que a projeção de três meses.'}</p>
        {bh && <p className="mt-2">{en ? 'Base year' : 'Ano base'}: {fmt.format(bh.cenarios.base)} · {en ? 'Optimistic' : 'Otimista'}: {fmt.format(bh.cenarios.otimista)} · {en ? 'Critical' : 'Crítico'}: {fmt.format(bh.cenarios.critico)}</p>}
      </section>

      <section className="card scroll-mt-4" id="setores">
        <h2 className="text-xl font-semibold">8. {en ? 'Census tracts: an estimate, not observed cases' : 'Setores censitários: estimativa, não casos observados'}</h2>
        <p className="text-sm mt-2">{en
          ? 'Public SINAN data give the municipality of residence, not the address, so we cannot count cases by census tract. When you open a municipality, the app takes the municipal projection for the chosen horizon and scenario and shares it out across the tracts of the 2022 Census. Each tract receives a part proportional to its population times a relative risk weight from a vulnerability index. The tract values always add up to the municipal total.'
          : 'O SINAN público informa o município de residência, não o endereço, então não dá para contar casos por setor censitário. Quando você abre um município, o app pega a projeção municipal do horizonte e do cenário escolhidos e reparte entre os setores do Censo 2022. Cada setor recebe uma parte proporcional à sua população vezes um peso relativo de risco, tirado de um índice de vulnerabilidade. A soma dos setores é sempre igual ao total do município.'}</p>
        <ol className="list-decimal ml-5 text-sm space-y-1 mt-2">
          <li>{en ? 'Components (2022 Census, tract aggregates): sanitation deficit (mean share of households without piped water, without adequate sewage — public network or septic tank connected to it — and without garbage collection), mean income of the household head, residents per km², and share of residents aged 0 to 14.' : 'Componentes (Censo 2022, agregados por setor): déficit de saneamento (média das proporções de domicílios sem água de rede, sem esgoto adequado, isto é, rede geral ou fossa séptica ligada à rede, e sem coleta de lixo), renda média do responsável pelo domicílio, moradores por km² e proporção de moradores de 0 a 14 anos.'}</li>
          <li>{en ? 'Each component becomes a z-score among the inhabited tracts of the same municipality (capped at ±3). Income and density use the logarithm; income enters with the sign flipped (lower income, more risk). A value withheld by IBGE for confidentiality takes the municipal median (z ≈ 0).' : 'Cada componente vira um z-score entre os setores habitados do mesmo município (limitado a ±3). Renda e densidade entram em logaritmo; a renda entra com sinal invertido (menos renda, mais risco). Valor omitido pelo IBGE por sigilo recebe a mediana do município (z ≈ 0).'}</li>
          <li>{en ? 'Index = 0.40 × sanitation + 0.30 × low income + 0.20 × density + 0.10 × children.' : 'Índice = 0,40 × saneamento + 0,30 × renda baixa + 0,20 × densidade + 0,10 × crianças.'}</li>
          <li>{en ? 'Relative risk weight = exp(0.35 × index), kept between 0.5× and 2×. So a tract never gets more than twice, nor less than half, the per-capita share of the municipality average.' : 'Peso relativo de risco = exp(0,35 × índice), limitado entre 0,5× e 2×. Assim nenhum setor recebe mais que o dobro, nem menos que a metade, da parte per capita média do município.'}</li>
          <li>{en ? 'Tract share = population × weight ÷ the sum over the municipality. Estimated cases = municipal projection × share; estimated incidence = cases ÷ population × 100,000. The municipal range (95% band of the model at 3 months; optimistic–critical range for longer horizons) is carried over in the same proportion.' : 'Parte do setor = população × peso ÷ soma do município. Casos estimados = projeção municipal × parte; incidência estimada = casos ÷ população × 100 mil. A faixa do município (95% do modelo em 3 meses; entre otimista e crítico nos horizontes longos) é levada na mesma proporção.'}</li>
        </ol>
        <p className="text-sm mt-2">{en
          ? 'Weights were set by judgment, following the literature on sanitation, income and crowding as dengue risk factors; they were not fitted to tract cases, because those do not exist in public data. Use the map to prioritize visits, larval surveys and communication, not as a forecast for a street. The uncertainty of a tract is larger than that of the municipality.'
          : 'Os pesos foram definidos por julgamento, seguindo a literatura sobre saneamento, renda e adensamento como fatores de risco da dengue; não foram ajustados a casos por setor, porque esses dados não existem publicamente. Use o mapa para priorizar visitas, LIRAa e comunicação, não como previsão para uma rua. A incerteza de um setor é maior que a do município.'}</p>
        <p className="text-xs text-gray-600 mt-2">{en ? 'Sources' : 'Fontes'}: IBGE — {en ? '2022 census tract boundaries (MG_setores_CD2022.gpkg) and Agregados por Setores Censitários (basic, demography, household characteristics part 2, income of the household head).' : 'malha de setores censitários 2022 (MG_setores_CD2022.gpkg) e Agregados por Setores Censitários (básico, demografia, características do domicílio parte 2, renda do responsável).'}</p>
      </section>

      <section className="card scroll-mt-4" id="usosolo" data-testid="method-usosolo">
        <h2 className="text-xl font-semibold">9. {en ? 'Land use, age of occupation and OpenStreetMap risk points' : 'Uso do solo, idade da ocupação e pontos de risco do OpenStreetMap'}</h2>
        <p className="text-sm mt-2">{en
          ? 'When you open a municipality, the “Land use” tab shows layers clipped to its boundary and summaries per municipality and per 2022 census tract. They are for exploration and for field planning: they do not enter the projection model, and they do not change the tract weights of section 8.'
          : 'Ao abrir um município, a aba “Uso do solo” mostra camadas recortadas no limite dele e resumos por município e por setor censitário de 2022. Servem para explorar e planejar o campo: não entram no modelo de projeção e não mudam os pesos dos setores da seção 8.'}</p>
        <ol className="list-decimal ml-5 text-sm space-y-1 mt-2">
          <li>{en
            ? 'Land cover: ESA WorldCover 2021 v200 (10 m). Classes grouped into built-up (50), trees and mangrove (10, 95), grassland/pasture/shrubs (20, 30, 100), cropland (40), water and wetlands (80, 90) and bare soil (60, 70). Pasture is not separated from natural grassland in this product. The share of each group is counted pixel by pixel inside each tract (grid of 10 m, or coarser in very large municipalities; the panel shows the grid size).'
            : 'Cobertura do solo: ESA WorldCover 2021 v200 (10 m). Classes agrupadas em área construída (50), árvores e mangue (10, 95), campo/pastagem/arbustos (20, 30, 100), lavoura (40), água e áreas úmidas (80, 90) e solo exposto (60, 70). Este produto não separa pastagem de campo natural. A parte de cada grupo é contada pixel a pixel dentro de cada setor (grade de 10 m, ou mais grossa em municípios muito grandes; o painel mostra o tamanho da grade).'}</li>
          <li>{en
            ? 'Built-up (impervious) surface: mean share of built-up area in 2020 from JRC GHSL GHS-BUILT-S R2023A (100 m cells), used as a proxy for imperviousness.'
            : 'Superfície construída (impermeável): fração média de área construída em 2020 do JRC GHSL GHS-BUILT-S R2023A (células de 100 m), usada como aproximação da impermeabilização.'}</li>
          <li>{en
            ? 'Age of occupation: for each GHSL cell, the first epoch (1975, 1980 … 2020) in which at least 20% of the cell was built. Per tract we show the median epoch of the cells built today and the share of today’s built area that was already built by 1990, a proxy for old buildings.'
            : 'Idade da ocupação: para cada célula GHSL, a primeira época (1975, 1980 … 2020) em que pelo menos 20% da célula estava construída. Por setor mostramos a época mediana das células ocupadas hoje e a parte da área ocupada hoje que já estava ocupada em 1990, uma aproximação de construções antigas.'}</li>
          <li>{en
            ? 'OpenStreetMap risk points (Geofabrik Sudeste extract of 6 Dec 2026): bus stops, tyre shops, scrap yards and recycling centres, cemeteries, vacant lots, construction sites, fuel stations and car washes, plus commercial/retail areas (landuse=commercial/retail). Counts per tract and per municipality; share of each tract inside commercial areas.'
            : 'Pontos de risco do OpenStreetMap (extrato Geofabrik Sudeste de 06/12/2026): pontos de ônibus, borracharias, ferros-velhos e reciclagem, cemitérios, terrenos baldios, obras, postos de combustível e lava-jatos, além de áreas comerciais/varejo (landuse=commercial/retail). Contagens por setor e por município; parte de cada setor dentro de áreas comerciais.'}</li>
        </ol>
        <p className="text-sm mt-2 bg-amber-50 border-l-4 border-amber-500 rounded p-2">{en
          ? 'Hypothesis, not a result: central commercial areas and areas of old occupation tend to concentrate cases (old buildings, gutters, water tanks, closed properties). This comes from the literature and from field experience; we do not measure it with our data, because public SINAN data have no neighbourhood or address.'
          : 'Hipótese, não resultado: áreas comerciais centrais e de ocupação antiga tendem a concentrar casos (construções antigas, calhas, caixas d’água, imóveis fechados). Isso vem da literatura e da experiência de campo; não medimos com os nossos dados, porque o SINAN público não tem bairro nem endereço.'}</p>
        <h3 className="font-semibold mt-3">{en ? 'Limitations' : 'Limitações'}</h3>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-1">
          <li>{en
            ? 'MapBiomas: the plan was MapBiomas Collection 11 (1985–2025). Its GeoTIFFs and municipal tables were not openly downloadable on 7 Dec 2026 (they need Google Earth Engine or a platform account), so we used ESA WorldCover and GHSL, which are open. The layers can be swapped for MapBiomas when that access is available.'
            : 'MapBiomas: o plano era a Coleção 11 do MapBiomas (1985–2025). Em 07/12/2026 os GeoTIFFs e as tabelas por município não estavam abertos para download direto (exigem Google Earth Engine ou conta na plataforma), então usamos o ESA WorldCover e o GHSL, que são abertos. As camadas podem ser trocadas pelo MapBiomas quando houver esse acesso.'}</li>
          <li>{en
            ? 'GHSL cells are 100 m: small tracts inherit the value of the cells around them, and “age” is the age of the built-up area, not of each building.'
            : 'As células do GHSL têm 100 m: setores pequenos herdam o valor das células em volta, e a “idade” é a da área construída, não de cada edifício.'}</li>
          <li>{en
            ? 'OpenStreetMap is collaborative and uneven: many small towns have few or no mapped points. Zero points means “not mapped”, not “none exists”.'
            : 'O OpenStreetMap é colaborativo e desigual: muitas cidades pequenas têm poucos ou nenhum ponto mapeado. Zero pontos quer dizer “não mapeado”, não “não existe”.'}</li>
          <li>{en
            ? 'How municipalities collect data: cases come from SINAN notifications by health units (municipality of residence in public data); breeding sites come from LIRAa/LIA larval surveys and routine visits by endemic-disease agents (ACE), which are kept by the municipal health departments and are not public by tract. Linking these local data to the layers here would allow testing the hypothesis above.'
            : 'Como os municípios coletam os dados: os casos vêm das notificações ao SINAN feitas pelas unidades de saúde (nos dados públicos, só o município de residência); os focos vêm do LIRAa/LIA e das visitas de rotina dos agentes de combate às endemias (ACE), que ficam com as secretarias municipais e não são públicos por setor. Cruzar esses dados locais com as camadas daqui permitiria testar a hipótese acima.'}</li>
        </ul>
        <p className="text-xs text-gray-600 mt-2">{en ? 'Sources' : 'Fontes'}: ESA WorldCover 2021 v200 (CC BY 4.0) · JRC GHSL GHS-BUILT-S R2023A (CC BY 4.0) · © {en ? 'OpenStreetMap contributors' : 'colaboradores do OpenStreetMap'} (ODbL), Geofabrik · IBGE {en ? '2022 census tracts and 2024 municipal boundaries' : 'setores censitários 2022 e malha municipal 2024'}.</p>
      </section>

      <section className="card scroll-mt-4" id="d3" data-testid="method-3d">
        <h2 className="text-xl font-semibold">10. {en ? 'Dengue 3D: water-accumulation susceptibility in Minas Gerais' : 'Dengue 3D: suscetibilidade ao acúmulo de água em Minas Gerais'}</h2>
        <p className="text-sm mt-2">{en
          ? 'The Dengue 3D page (CesiumJS) shows the terrain of Minas Gerais only, with a layer that marks where rain water is more likely to stay still: flat land, at the bottom of valleys, close to rivers and lakes, and built up (where containers, gutters and drains hold water). It is computed for the whole state on a grid of 1/1200° (about 90 m) and does not enter the case projection.'
          : 'A página Dengue 3D (CesiumJS) mostra só o relevo de Minas Gerais, com uma camada que marca onde a água da chuva tende a ficar parada: terreno plano, no fundo de vale, perto de rios e lagos, e construído (onde recipientes, calhas e ralos guardam água). É calculada para o estado inteiro numa grade de 1/1200° (cerca de 90 m) e não entra na projeção de casos.'}</p>
        <ol className="list-decimal ml-5 text-sm space-y-1 mt-2">
          <li>{en ? 'Flat (weight 0.35): 1 − slope/8°, slope from the Copernicus DEM GLO-90.' : 'Plano (peso 0,35): 1 − declividade/8°, declividade do Copernicus DEM GLO-90.'}</li>
          <li>{en ? 'Low-lying (0.30): 1 − height above the local valley floor/20 m; the valley floor is the lowest elevation in a window of about 1.5 km (a simple stand-in for HAND).' : 'Baixada (0,30): 1 − altura sobre o fundo de vale local/20 m; o fundo de vale é a menor altitude numa janela de cerca de 1,5 km (uma versão simples do HAND).'}</li>
          <li>{en ? 'Near water (0.20): 1 − distance/1,000 m to water (ESA WorldCover 2021 class 80 plus OpenStreetMap rivers, streams, canals and drains).' : 'Perto d’água (0,20): 1 − distância/1.000 m até a água (classe 80 do ESA WorldCover 2021 mais rios, córregos, canais e drenos do OpenStreetMap).'}</li>
          <li>{en ? 'Built-up (0.15): GHSL built-up share in 2020 divided by 30%.' : 'Construído (0,15): fração construída do GHSL em 2020 dividida por 30%.'}</li>
        </ol>
        <p className="text-sm mt-2">{en
          ? 'Each part is clipped to 0–1 and the weighted sum is split into five classes (cuts at 0.2, 0.4, 0.6 and 0.8). High and very high cover about 5% of the state. For each municipality the panel shows the share of area in high + very high, flat land up to 500 m from water, the share of the built-up area that falls in high classes, mean slope and elevation.'
          : 'Cada parte é limitada a 0–1 e a soma ponderada é dividida em cinco classes (cortes em 0,2, 0,4, 0,6 e 0,8). Alta e muito alta cobrem cerca de 5% do estado. Para cada município o painel mostra a parte da área em alta + muito alta, o terreno plano a até 500 m da água, a parte da área construída que cai em classes altas, a declividade média e a altitude.'}</p>
        <p className="text-sm mt-2">{en
          ? 'The page opens on the whole globe and flies down to Minas Gerais (you can skip it); after that the camera, the search and every tool stay inside the state. Terrain is Cesium World Terrain (Cesium ion, with water mask and vertex normals); if ion fails, the page falls back to open Terrain Tiles (SRTM-based, about 30 m). 3D buildings come from Cesium OSM Buildings, shown by default in every municipality of Minas Gerais, over the terrain; they can be switched off. Because these models carry no susceptibility attribute, the high and very high zones are drawn over them as orange polygons (Cesium classification) computed from the same 90 m grid. Basemap options are Esri streets, Esri imagery and Bing aerial with labels (ion).'
          : 'A página abre no globo inteiro e voa até Minas Gerais (dá para pular); depois disso a câmera, a busca e todas as ferramentas ficam dentro do estado. O relevo é o Cesium World Terrain (Cesium ion, com máscara de água e normais de vértice); se o ion falhar, a página volta para o Terrain Tiles aberto (baseado no SRTM, cerca de 30 m). As construções 3D vêm do Cesium OSM Buildings, mostrado por padrão em todos os municípios de Minas Gerais, sobre o relevo; dá para desligá-lo. Como esses modelos não trazem atributo de suscetibilidade, as zonas alta e muito alta são desenhadas por cima como polígonos laranja (classificação do Cesium), calculados na mesma grade de 90 m. Mapas base: ruas Esri, imagem Esri e Bing aéreo com rótulos (ion).'}</p>
        <p className="text-sm mt-2">{en
          ? 'Water tour: for the municipality you pick, the tour visits 4 to 8 stops that were precomputed from OpenStreetMap waterways (the longest rivers and streams, in OSM downstream order), ESA WorldCover water (compact lakes and reservoirs of at least 0.2 km², named from OSM when a named water body is close), the stretch of a river with the most built-up area within about 300 m (GHSL), and the largest continuous patches of high or very high susceptibility. Stops are at least 1.5 km apart and ordered by nearest neighbour from the town centre. At each stop the camera looks obliquely along the course while it moves downstream; the caption gives the share of high or very high susceptibility within about 1.5 km, the mean slope and the elevation. A few small municipalities have little mapped water and get fewer stops. The topographic profile tool reads the terrain along the stretch.'
          : 'Tour da água: para o município escolhido, o tour visita de 4 a 8 paradas calculadas antes a partir dos cursos d’água do OpenStreetMap (os rios e córregos mais longos, na ordem do OSM, rio abaixo), da água do ESA WorldCover (lagos e represas compactos de pelo menos 0,2 km², com nome do OSM quando há uma massa d’água nomeada por perto), do trecho de rio com mais área construída a menos de cerca de 300 m (GHSL) e das maiores manchas contínuas de suscetibilidade alta ou muito alta. As paradas ficam a pelo menos 1,5 km uma da outra e são ordenadas pelo vizinho mais próximo a partir do centro da cidade. Em cada parada a câmera olha em oblíquo ao longo do curso enquanto desce o rio; a legenda traz a parte de suscetibilidade alta ou muito alta num raio de cerca de 1,5 km, a declividade média e a altitude. Alguns municípios pequenos têm pouca água mapeada e recebem menos paradas. A ferramenta de perfil topográfico lê o relevo ao longo do trecho.'}</p>
        <p className="text-sm mt-2">{en
          ? 'Address search is limited to Minas Gerais: it uses the Cesium ion geocoder (Microsoft Bing), keeps only results inside the state boundary and then shows the susceptibility class and the municipality at the point; if ion is unavailable it falls back to Nominatim/OpenStreetMap with a viewbox on MG. Type “street, city”; an address in another state is refused.'
          : 'A busca de endereços é limitada a Minas Gerais: usa o geocodificador do Cesium ion (Microsoft Bing), mantém só os resultados dentro do limite do estado e mostra a classe de suscetibilidade e o município no ponto; se o ion estiver indisponível, usa o Nominatim/OpenStreetMap com caixa em MG. Digite “rua, cidade”; endereço de outro estado é recusado.'}</p>
        <p className="text-sm mt-2 bg-amber-50 border-l-4 border-amber-500 rounded p-2">{en
          ? 'Hypothesis, not a result: water that stays still favours Aedes aegypti, but most urban breeding sites are containers inside lots (tanks, pots, tyres), which a 90 m grid does not see. The weights are by judgment and were not fitted to cases or LIRAa. Use the layer to plan inspections and drainage, not as a map of dengue.'
          : 'Hipótese, não resultado: água parada favorece o Aedes aegypti, mas a maior parte dos focos urbanos está em recipientes dentro dos lotes (caixas, vasos, pneus), que uma grade de 90 m não vê. Os pesos são por julgamento e não foram ajustados a casos nem ao LIRAa. Use a camada para planejar vistorias e drenagem, não como mapa de dengue.'}</p>
        <h3 className="font-semibold mt-3">{en ? 'Limitations' : 'Limitações'}</h3>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-1">
          <li>{en ? 'The DEM is a surface model (it includes buildings and trees), so in dense centres “flat” and “valley floor” are approximate. Micro-drainage, culverts and storm drains are not represented.' : 'O MDE é um modelo de superfície (inclui prédios e árvores), então em centros densos “plano” e “fundo de vale” são aproximados. Microdrenagem, bueiros e galerias não estão representados.'}</li>
          <li>{en ? 'OpenStreetMap streams are uneven between municipalities; few streams means “not mapped”. The Cesium ion account is on the free community plan (non-commercial use, with monthly limits on streamed data). If the quota runs out, the page falls back to open terrain and basemaps.' : 'Os córregos do OpenStreetMap são desiguais entre municípios; poucos córregos quer dizer “não mapeado”. A conta do Cesium ion é do plano gratuito (uso não comercial, com limites mensais de dados transmitidos). Se a cota acabar, a página volta para relevo e mapas abertos.'}</li>
        </ul>
        <p className="text-xs text-gray-600 mt-2">{en ? 'Sources' : 'Fontes'}: Copernicus DEM GLO-90 (© DLR/Airbus, ESA; AWS Open Data) · Cesium World Terrain and Cesium OSM Buildings via Cesium ion · Bing Maps (© Microsoft) · Terrain Tiles (Mapzen/Tilezen, AWS Open Data) · ESA WorldCover 2021 v200 (CC BY 4.0) · JRC GHSL GHS-BUILT-S R2023A (CC BY 4.0) · © {en ? 'OpenStreetMap contributors' : 'colaboradores do OpenStreetMap'} (ODbL) · IBGE 2024 · CesiumJS (Apache 2.0). {en ? 'Funding' : 'Financiamento'}: FAPEMIG APQ-04929-26. <a href={en ? bp('/en/3d') : bp('/pt/3d')} className="text-primary-700 underline">{en ? 'Open Dengue 3D' : 'Abrir o Dengue 3D'}</a></p>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">11. {en ? 'How close we were in the past' : 'Quão perto chegamos no passado'}</h2>
        <p className="text-sm mt-2">{en
          ? 'We hid the seasons 2022/23, 2023/24 and 2024/25, trained only on earlier months, and scored the guesses. WIS punishes both a wrong center and a band that is too narrow or too wide. Skill above zero means better than “same month last year”. The numbers on the Methods tab are those scores, not a slogan.'
          : 'Escondemos as temporadas 2022/23, 2023/24 e 2024/25, treinamos só com os meses anteriores e pontuamos o chute. O WIS pune tanto o centro errado quanto uma faixa estreita ou larga demais. Habilidade acima de zero significa melhor do que “o mesmo mês do ano passado”. Os números na aba Metodologia são essas notas, não um slogan.'}</p>
        <Link href="/?tab=metodologia" className="text-primary-700 underline text-sm">{t('method.scores')}</Link>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">12. {en ? 'Limits and care' : 'Limitações e cuidados'}</h2>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-2">
          <li>{en ? 'A municipality with almost no dengue is flagged as low confidence.' : 'Município com quase nenhuma dengue recebe o aviso de baixa confiança.'}</li>
          <li>{en ? 'MODIS NDVI is a zonal mean (500 m overview) for 2015–2026, except August–October 2025, when the catalog had no scene. Forest is MapBiomas collection 11 secondary vegetation and annual deforestation, not the full forest class. Elevation is a 9-point Copernicus DEM sample, not a polygon zonal statistic.' : 'O NDVI MODIS é a média zonal (overview de 500 m) de 2015 a 2026, exceto agosto–outubro de 2025, quando o catálogo não tinha cena. Floresta aqui é vegetação secundária e desmatamento anual do MapBiomas coleção 11, não a classe de floresta inteira. A elevação é uma amostra de 9 pontos do Copernicus DEM, não a estatística zonal do polígono.'}</li>
          <li>{en ? 'Health regions follow the SES-MG 2026 spreadsheet (PDR review, 2025 adjustment): 16 macroregions and 89 health regions, all 853 municipalities.' : 'As regiões de saúde seguem a planilha da SES-MG de 2026 (PDR, ajuste 2025): 16 macrorregiões e 89 microrregiões, nos 853 municípios.'}</li>
          <li>{en ? 'Serotype is filled in on only a small share of notifications.' : 'O sorotipo está preenchido só numa parte pequena das notificações.'}</li>
        </ul>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">13. {en ? 'Glossary and references' : 'Glossário e referências'}</h2>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-2">
          <li><strong>SINAN</strong> — {en ? 'national notifiable-disease system.' : 'sistema nacional de agravos de notificação.'}</li>
          <li><strong>SIH/SUS</strong> — {en ? 'hospital information system. AIH is the admission record.' : 'sistema de informações hospitalares. AIH é a guia da internação.'}</li>
          <li><strong>WIS</strong> — {en ? 'weighted interval score: one number for the whole band.' : 'escore de intervalo ponderado: um número para a faixa inteira.'}</li>
          <li>Sebastianelli et al., Scientific Reports, 2024.</li>
          <li>DIRE (Disease Incidence and Resource Estimator) — {en
            ? 'dengue and malaria early warning for Peru and Brazil, funded by a Wellcome grant to the University of California, San Diego. In Brazil, municipality level. Monthly forecasts for the current month and up to two months ahead, from CatBoost, SVM and LSTM combined by a Random Forest. Three relative confidence classes. Resource and cost estimates. Code Apache-2.0, documentation CC BY 4.0.'
            : 'alerta precoce de dengue e malária para o Peru e o Brasil, com bolsa Wellcome à Universidade da Califórnia em San Diego. No Brasil, município. Previsão mensal do mês atual e até dois meses à frente, com CatBoost, SVM e LSTM combinados por uma Random Forest. Três classes relativas de confiança. Estimativas de recursos e custos. Código Apache-2.0, documentação CC BY 4.0.'}</li>
          <li>Mazoni, Carvalho e Laudares — {en ? 'review of ten Brazilian spatial dengue studies, 2005–2021.' : 'revisão de dez estudos espaciais de dengue no Brasil, 2005–2021.'}</li>
          <li>Bracher et al., 2021 — WIS.</li>
        </ul>
        <p className="text-sm mt-3">{t('app.funding')}</p>
      </section>
    </article>
  );
}
