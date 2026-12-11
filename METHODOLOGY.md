# Metodologia — Projeta Dengue

Financiamento: FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26.

## O que é real

Casos prováveis de dengue: SINAN (PySUS), residentes de MG (`SG_UF = 31`), excluindo `CLASSI_FIN = 5` (descartado). Graves: classes 11 e 12. Idade 0–19 a partir de `NU_IDADE_N`.

Internações: SIH/SUS RD de MG, diagnóstico principal A90/A91, por `MUNIC_RES` e mês. 141 arquivos mensais, 2015–2026 (até o mês disponível em 2026).

Censo 2022 (SIDRA): população, área, densidade (tabela 4714), faixas etárias (9514), água de rede (6803), esgoto adequado (6805), lixo coletado (6892). 853 municípios.

Clima mensal no centróide: NASA POWER / MERRA-2 para os 853 (temperatura, ponto de orvalho, umidade, vento u/v, pressão, chuva). ERA5 Open-Meteo ficou em 25 municípios (HTTP 429). Uma amostra ERA5 do ARCO (`1959-2022-full_37-1h`, dia 15 às 12 UTC) cobre 2015–2021 nos 853; 2022 devolveu HTTP 404 nesse zarr. Não é a média mensal.

Regiões de saúde: planilha SES-MG 2026 (PDR, ajuste 2025), 16 macrorregiões e 89 microrregiões, os 853 municípios pelo código DATASUS de 6 dígitos.

Renda: rendimento médio do trabalho, Censo 2022, SIDRA tabela 10280, variável 13536, 853 municípios. Não é a renda domiciliar per capita.

NDVI: MODIS 13A1 no Planetary Computer, média zonal no overview de ~500 m, 853 municípios, 2015–2026. Agosto–outubro de 2025 não tinham cena.

Relevo: Copernicus DEM 30 m, mínimo/média/máximo de 9 pontos no retângulo, 853 municípios. Não é o zonal do polígono.

Floresta: MapBiomas coleção 11, hectares de vegetação secundária e de desmatamento em 2024. Não é a classe floresta.

SNIS: atendimento de água, coleta de esgoto e perda na distribuição (Base dos Dados), 850 municípios, último ano com dado.

IVS: índice e três subíndices, base municipal do Atlas IPEA, ano 2010 (o mais recente no arquivo), 853 municípios.

CNES junho de 2024: estabelecimentos, leitos SUS e equipes tipo 70, por 100 mil habitantes. Um mês.

ENSO: ONI da NOAA.

## O que não entrou

REGIC, ANTT, ANAC, GAL/LACEN, LIRAa/ovitrapa em série pública, percentual de casas versus apartamentos, favelas, mancha urbana MapBiomas e a classe floresta (não a vegetação secundária). N-HiTS e TFT foram treinados na origem 2024/25 e ficaram de fora do comitê porque o WIS foi pior que o ensemble.

Sorotipo (campo `SOROTIPO`) existe, mas está preenchido em uma fração pequena das fichas. A incidência acumulada em 1 e 5 anos entra como proxy de exposição, não como imunidade sorológica.

## Modelos

Treino só com meses anteriores a cada origem (outubro de 2022, 2023 e 2024). Avaliação nos 8 meses seguintes (temporadas 2022/23, 2023/24, 2024/25).

- LightGBM quantílico (0,025 a 0,975) e CatBoost MultiQuantile, pesos pelo pinball de um bloco de calibração.
- Faixas 50/80/95% recalibradas por conformal (CQR) em tercis de população.
- Ablação: LightGBM só com o histórico de casos, e o mesmo modelo mais uma família de cada vez.
- N-HiTS e TFT globais, com temperatura, chuva, NDVI e ONI, só na origem 2024/25. Não entram no comitê publicado.

Horizonte longo (1–3 anos): cenário base = soma da sazonalidade típica; otimista × 0,7; crítico × 1,5. Não é o modelo de três meses.

Internação projetada = casos projetados × (internações + 0,5) / (casos + 10) do próprio município.

## Métricas do ensemble (municipal-mês, sem peso)

| Temporada | Cobertura 50/80/95 antes | Depois do CQR | WIS | MAE | nRMSE |
|---|---|---|---|---|---|
| 2022/23 | 33,6 / 42,1 / 59,0% | 45,2 / 71,8 / 90,5% | 40,84 | 28,89 | 0,024 |
| 2023/24 | 36,9 / 62,7 / 80,1% | 44,1 / 71,7 / 90,2% | 216,34 | 152,67 | 0,018 |
| 2024/25 | 42,3 / 63,7 / 78,3% | 54,4 / 87,4 / 95,6% | 16,39 | 11,18 | 0,015 |

Ponderado pela população (o mesmo erro, municípios grandes pesam mais):

| Temporada | WIS | MAE | Cobertura 50/80/95 |
|---|---|---|---|
| 2022/23 | 340,49 | 279,73 | 41,9 / 74,4 / 93,0% |
| 2023/24 | 5442,52 | 3566,56 | 43,3 / 68,0 / 88,4% |
| 2024/25 | 151,97 | 99,33 | 61,7 / 90,3 / 96,7% |

## Ablação (MAE municipal-mês / MAE ponderado pela população)

| Família | 2022/23 | 2023/24 | 2024/25 |
|---|---|---|---|
| Histórico | 26,96 / 262,88 | 155,81 / 3619,52 | 11,26 / 98,06 |
| Imunidade | 26,97 / 280,55 | 157,64 / 3636,95 | 11,30 / 102,77 |
| Sorotipo | 25,55 / 237,26 | 158,09 / 3636,02 | 11,21 / 100,04 |
| Socioeconomia | 27,67 / 279,47 | 160,08 / 3672,97 | 11,49 / 106,82 |
| Clima | 27,69 / 278,89 | 162,62 / 3698,48 | 11,68 / 109,92 |
| Ambiente (NDVI, relevo, MapBiomas) | 26,49 / 254,44 | 154,72 / 3616,37 | 11,12 / 99,04 |
| Espacial | 26,75 / 260,27 | 155,81 / 3619,52 | 11,26 / 98,06 |
| Interação | 26,11 / 249,08 | 158,31 / 3636,06 | 11,31 / 100,06 |
| Completo | 27,60 / 274,69 | 165,51 / 3710,31 | 11,59 / 107,53 |

A família ambiente reduz um pouco o MAE nas três temporadas. Socioeconomia, clima e o conjunto completo não melhoram o histórico de casos e, em 2023/24, pioram. O ganho das covariáveis novas é pequeno.

N-HiTS na origem 2024/25: WIS 23,06, MAE 11,02, cobertura 57,6 / 94,8 / 96,8%. TFT: WIS 34,48, MAE 16,62, cobertura 28,6 / 49,0 / 47,3%. O ensemble dessa origem tem WIS 16,39. Nenhum dos dois entrou no comitê.

## Referências

Sebastianelli et al., Scientific Reports, 2024 (artigo do ensemble que o DIRE segue). O DIRE (Disease Incidence and Resource Estimator) é uma plataforma de alerta precoce de dengue e malária para o Peru e o Brasil, com bolsa Wellcome à Universidade da Califórnia em San Diego. No Brasil, município; o painel também oferece a UF. Previsão mensal: mês corrente e até dois meses à frente. Modelos CatBoost, SVM e LSTM combinados por uma Random Forest. Incerteza em três classes relativas de confiança. Estimativas de recursos e custos. Código Apache-2.0, documentação CC BY 4.0. Mazoni, Carvalho e Laudares, revisão de dez estudos espaciais de dengue no Brasil, 2005–2021. Bracher et al., 2021 (WIS).
