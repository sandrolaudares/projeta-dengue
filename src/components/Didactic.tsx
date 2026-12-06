'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export function Didactic() {
  const t = useTranslations();
  const locale = useLocale();
  const fmt = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 1 });
  const [bh, setBh] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  useEffect(() => {
    fetch('/data/mun/310620.json').then((r) => r.json()).then(setBh).catch(() => setBh(null));
    fetch('/data/metadata.json').then((r) => r.json()).then(setMeta).catch(() => setMeta(null));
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
        <a href={locale === 'en' ? '/en/about' : '/pt/sobre'} className="text-primary-700 underline underline-offset-2">{t('about.nav')}</a>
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
          ? 'No single recipe is trusted alone. One member looks at each health region and then shares that total across municipalities (a fast stand-in for a hierarchical model). Another is LightGBM, trained to aim at the median. Another compresses climate and census variables (PLS) and lets CatBoost see the ten strongest raw variables plus a little noise, in the spirit of DIRE. Two simple baselines are always in the room: “same month last year” and a model that sees only past case counts (the dummy). The committee weight of each member is higher when it was less wrong on seasons it had not seen.'
          : 'Nenhuma receita vale sozinha. Um membro olha cada região de saúde e reparte o total entre os municípios (um atalho para o modelo hierárquico). Outro é o LightGBM, treinado para acertar a mediana. Outro comprime clima e Censo (PLS) e deixa o CatBoost ver as dez variáveis mais fortes, mais um pouco de ruído, no espírito do DIRE. Dois modelos simples ficam na sala: “o mesmo mês do ano passado” e um que só enxerga os casos passados (o dummy). O peso de cada membro é maior quando ele errou menos em temporadas que ainda não tinha visto.'}</p>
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

      <section className="card">
        <h2 className="text-xl font-semibold">8. {en ? 'How close we were in the past' : 'Quão perto chegamos no passado'}</h2>
        <p className="text-sm mt-2">{en
          ? 'We hid the seasons 2022/23, 2023/24 and 2024/25, trained only on earlier months, and scored the guesses. WIS punishes both a wrong center and a band that is too narrow or too wide. Skill above zero means better than “same month last year”. The numbers on the Methods tab are those scores, not a slogan.'
          : 'Escondemos as temporadas 2022/23, 2023/24 e 2024/25, treinamos só com os meses anteriores e pontuamos o chute. O WIS pune tanto o centro errado quanto uma faixa estreita ou larga demais. Habilidade acima de zero significa melhor do que “o mesmo mês do ano passado”. Os números na aba Metodologia são essas notas, não um slogan.'}</p>
        <Link href="/?tab=metodologia" className="text-primary-700 underline text-sm">{t('method.scores')}</Link>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">9. {en ? 'Limits and care' : 'Limitações e cuidados'}</h2>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-2">
          <li>{en ? 'A municipality with almost no dengue is flagged as low confidence.' : 'Município com quase nenhuma dengue recebe o aviso de baixa confiança.'}</li>
          <li>{en ? 'MODIS NDVI is a zonal mean (500 m overview) for 2015–2026, except August–October 2025, when the catalog had no scene. Forest is MapBiomas collection 11 secondary vegetation and annual deforestation, not the full forest class. Elevation is a 9-point Copernicus DEM sample, not a polygon zonal statistic.' : 'O NDVI MODIS é a média zonal (overview de 500 m) de 2015 a 2026, exceto agosto–outubro de 2025, quando o catálogo não tinha cena. Floresta aqui é vegetação secundária e desmatamento anual do MapBiomas coleção 11, não a classe de floresta inteira. A elevação é uma amostra de 9 pontos do Copernicus DEM, não a estatística zonal do polígono.'}</li>
          <li>{en ? 'Health regions follow the SES-MG 2026 spreadsheet (PDR review, 2025 adjustment): 16 macroregions and 89 health regions, all 853 municipalities.' : 'As regiões de saúde seguem a planilha da SES-MG de 2026 (PDR, ajuste 2025): 16 macrorregiões e 89 microrregiões, nos 853 municípios.'}</li>
          <li>{en ? 'Serotype is filled in on only a small share of notifications.' : 'O sorotipo está preenchido só numa parte pequena das notificações.'}</li>
        </ul>
      </section>

      <section className="card">
        <h2 className="text-xl font-semibold">10. {en ? 'Glossary and references' : 'Glossário e referências'}</h2>
        <ul className="list-disc ml-5 text-sm space-y-1 mt-2">
          <li><strong>SINAN</strong> — {en ? 'national notifiable-disease system.' : 'sistema nacional de agravos de notificação.'}</li>
          <li><strong>SIH/SUS</strong> — {en ? 'hospital information system. AIH is the admission record.' : 'sistema de informações hospitalares. AIH é a guia da internação.'}</li>
          <li><strong>WIS</strong> — {en ? 'weighted interval score: one number for the whole band.' : 'escore de intervalo ponderado: um número para a faixa inteira.'}</li>
          <li>Sebastianelli et al., Scientific Reports, 2024 (DIRE).</li>
          <li>Mazoni, Carvalho e Laudares — {en ? 'review of ten Brazilian spatial dengue studies, 2005–2021.' : 'revisão de dez estudos espaciais de dengue no Brasil, 2005–2021.'}</li>
          <li>Bracher et al., 2021 — WIS.</li>
        </ul>
        <p className="text-sm mt-3">{t('app.funding')}</p>
      </section>
    </article>
  );
}
