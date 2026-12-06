#!/usr/bin/env python3
"""
Dengue MG - Complete ETL Pipeline
Fetches SINAN, SIH, IBGE Censo 2022, and climate data, 
builds predictive models, and generates static outputs for the webapp.
"""

import sys
import logging
from pathlib import Path
from datetime import datetime
import pandas as pd

# Add scripts to path
sys.path.insert(0, str(Path(__file__).parent / 'scripts'))

from fetch_sinan import fetch_sinan_data
from fetch_sih import fetch_sih_data
from fetch_ibge import fetch_ibge_censo_data, fetch_mg_geometry
from fetch_climate import fetch_climate_data
from build_models import build_prediction_models, backtest_models
from generate_outputs import generate_static_outputs

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


def main():
    """Run the complete ETL pipeline"""
    logger.info("=" * 80)
    logger.info("DENGUE MG - ETL PIPELINE INICIADO")
    logger.info("=" * 80)
    
    start_time = datetime.now()
    
    try:
        # 1. Fetch SINAN dengue notifications data
        logger.info("\n[1/7] Buscando dados do SINAN (notificações de dengue)...")
        sinan_df = fetch_sinan_data()
        logger.info(f"  ✓ {len(sinan_df):,} registros obtidos")
        
        # 2. Fetch SIH/SUS hospitalization data
        logger.info("\n[2/7] Buscando dados do SIH/SUS (internações)...")
        try:
            sih_df = fetch_sih_data()
            logger.info(f"  ✓ {len(sih_df):,} registros obtidos")
        except RuntimeError as e:
            logger.warning(f"  ! SIH data unavailable: {e}")
            logger.warning("  Continuing without hospitalization data (will estimate from case-to-hosp ratio)")
            sih_df = pd.DataFrame()  # Empty dataframe
        
        # 3. Fetch IBGE Censo 2022 and geometry
        logger.info("\n[3/7] Buscando dados do IBGE Censo 2022...")
        censo_df = fetch_ibge_censo_data()
        logger.info(f"  ✓ {len(censo_df):,} municípios obtidos")
        
        logger.info("\n[3.5/7] Buscando geometria dos municípios de MG...")
        mg_geo = fetch_mg_geometry()
        logger.info(f"  ✓ {len(mg_geo):,} municípios com geometria")
        
        # 4. Fetch climate data
        logger.info("\n[4/7] Buscando dados climáticos (Open-Meteo)...")
        climate_df = fetch_climate_data(censo_df)
        logger.info(f"  ✓ {len(climate_df):,} registros climáticos obtidos")
        
        # 5. Build predictive models
        logger.info("\n[5/7] Construindo modelos preditivos...")
        models_data = build_prediction_models(sinan_df, sih_df, censo_df, climate_df)
        logger.info(f"  ✓ Modelos treinados: {list(models_data['models'].keys())}")
        
        # 6. Backtest models
        logger.info("\n[6/7] Realizando backtesting dos modelos...")
        backtest_results = backtest_models(models_data, sinan_df, sih_df)
        logger.info(f"  ✓ Backtest completo")
        logger.info(f"    - MAPE Curto Prazo: {backtest_results['short_term_mape']:.2f}%")
        logger.info(f"    - RMSE Curto Prazo: {backtest_results['short_term_rmse']:.2f}")
        logger.info(f"    - MAPE Longo Prazo: {backtest_results['long_term_mape']:.2f}%")
        
        # 7. Generate static outputs
        logger.info("\n[7/7] Gerando saídas estáticas (GeoJSON, JSON)...")
        output_summary = generate_static_outputs(
            models_data, 
            backtest_results,
            mg_geo, 
            censo_df,
            sinan_df,
            sih_df
        )
        logger.info(f"  ✓ Arquivos gerados em public/data/")
        
        # Summary
        elapsed = datetime.now() - start_time
        logger.info("\n" + "=" * 80)
        logger.info("PIPELINE CONCLUÍDO COM SUCESSO!")
        logger.info("=" * 80)
        logger.info(f"Tempo total: {elapsed}")
        logger.info(f"\nResumo dos dados processados:")
        logger.info(f"  - Período SINAN: {output_summary['sinan_period']}")
        logger.info(f"  - Período SIH: {output_summary['sih_period']}")
        logger.info(f"  - Municípios: {output_summary['num_municipalities']}")
        logger.info(f"  - Modelos: {', '.join(output_summary['models'])}")
        logger.info(f"  - Métricas de backtesting salvas")
        logger.info("\nPróximos passos:")
        logger.info("  1. npm install")
        logger.info("  2. npm run dev")
        logger.info("  3. Acesse http://localhost:3000")
        
        return 0
        
    except Exception as e:
        logger.error(f"\n❌ ERRO NO PIPELINE: {e}", exc_info=True)
        return 1


if __name__ == "__main__":
    sys.exit(main())
