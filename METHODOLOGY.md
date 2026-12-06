# Metodologia — Projeta Dengue

Financiamento: FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26.

## O que é real

Casos prováveis de dengue: SINAN (PySUS), residentes de MG (`SG_UF = 31`), excluindo `CLASSI_FIN = 5` (descartado). Graves: classes 11 e 12. Idade 0–19 a partir de `NU_IDADE_N`.

Internações: SIH/SUS RD de MG, diagnóstico principal A90/A91, por `MUNIC_RES` e mês. 141 arquivos mensais, 2015–2026 (até o mês disponível em 2026).

Censo 2022 (SIDRA): população, área, densidade (tabela 4714), faixas etárias (9514), água de rede (6803), esgoto adequado (6805), lixo coletado (6892). 853 municípios.

Clima no centróide: NASA POWER / MERRA-2 para os 853 (temperatura, ponto de orvalho, umidade, vento u/v, pressão, chuva). ERA5 via Open-Meteo só para 25 municípios — a API devolveu 429 e timeout; não foi inventado o restante.

Regiões de saúde: geobr/IPEA 2013 (77 regiões, 14 macrorregiões), junção espacial do centróide. A base territorial DATASUS de junho de 2026 não completou o download. Não é o desenho atual de 16 macrorregiões da SES-MG.

ENSO: ONI da NOAA.

## O que não entrou

NDVI MODIS mensal, perda florestal MapBiomas, SRTM zonal (mín/média/máx do polígono), SNIS, IVS/IPEA, REGIC, ANTT, ANAC, CNES, GAL/LACEN, LIRAa/ovitrapa em série pública, percentual de casas versus apartamentos, favelas, escolaridade e renda. Modelo profundo (N-HiTS/TFT) não foi treinado: o pacote puxaria o PyTorch e não coube neste ciclo.

Sorotipo (campo `SOROTIPO`) existe, mas está preenchido em uma fração pequena das fichas. A incidência acumulada em 1 e 5 anos entra como proxy de exposição, não como imunidade sorológica.

## Modelos

Treino só com meses anteriores a cada origem (outubro de 2022, 2023 e 2024). Avaliação nos 8 meses seguintes (temporadas 2022/23, 2023/24, 2024/25).

- LightGBM com perda quantílica na mediana.
- CatBoost com componentes PLS de clima e Censo, as 10 variáveis brutas mais importantes preservadas, e uma cópia com ruído gaussiano de 3%.
- Hierárquico rápido: 70% da média sazonal do município e 30% da taxa per capita da região × população. Não é INLA/BYM.
- Baselines: naive sazonal (mesmo mês do ano anterior) e dummy (LightGBM só com defasagens de casos).
- Faixas 50/80/95%: resíduos do bloco de calibração, escalados pela raiz da previsão (conformal).
- Comitê: pesos proporcionais a 1/WIS médio nas três temporadas. Pesos obtidos: CatBoost 0,42, LightGBM 0,37, hierárquico 0,21.

As métricas abaixo são a média dos municípios-mês, sem peso pela população. Municípios pequenos e silenciosos puxam o erro para baixo. O nRMSE por região soma os casos antes de calcular o erro e é o número comparável ao DIRE.

Horizonte longo (1–3 anos): cenário base = soma da sazonalidade típica; otimista × 0,7; crítico × 1,5. Não é o modelo de três meses.

Internação projetada = casos projetados × (internações + 0,5) / (casos + 10) do próprio município.

## Ablação (temporada 2024/25, MAE municipal-mês)

| Família | MAE |
|---|---|
| Só histórico (dummy) | 11,13 |
| + imunidade (incidência acumulada) | 10,71 |
| + sorotipo | 11,03 |
| + socioeconomia / saneamento | 10,58 |
| + clima | 10,98 |
| + vizinhança | 11,08 |
| Completo | 10,60 |

Nessa temporada o ganho das famílias extras é pequeno perto do histórico de casos. Em 2022/23 e 2023/24 o comitê reduz o WIS frente ao naive sazonal (habilidade 0,35 e 0,31). A cobertura da faixa de 50% ficou em geral abaixo de 50%: as faixas estão estreitas. Isso está mostrado na aba Metodologia, sem ajuste posterior.

## Referências

Sebastianelli et al., Scientific Reports, 2024 (DIRE). Mazoni, Carvalho e Laudares, revisão de dez estudos espaciais de dengue no Brasil, 2005–2021. Bracher et al., 2021 (WIS).
