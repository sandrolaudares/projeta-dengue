"""
Fetch SIH/SUS hospitalization data for dengue (CID-10 A90/A91) in Minas Gerais
"""
import logging
from datetime import datetime
from pathlib import Path
import pandas as pd
import numpy as np
import pysus

logger = logging.getLogger(__name__)

MG_UF = '31'

def fetch_sih_data(years_back=3):
    """
    Fetch SIH/SUS hospitalization data for dengue in MG
    CID-10: A90 (Dengue) and A91 (Dengue hemorrágica)
    
    Args:
        years_back: Number of years to fetch (default: 10)
    
    Returns:
        DataFrame with hospitalizations by municipality and month
    """
    data_dir = Path(__file__).parent.parent / 'data' / 'raw'
    data_dir.mkdir(parents=True, exist_ok=True)
    
    current_year = datetime.now().year
    start_year = current_year - years_back
    
    all_data = []
    
    for year in range(start_year, current_year + 1):
        for month in range(1, 13):
            # Don't fetch future months
            if year == current_year and month > datetime.now().month:
                break
            
            try:
                logger.info(f"  Buscando SIH RD {year}-{month:02d}...")
                
                # Cache file
                cache_file = data_dir / f'sih_rd_{year}{month:02d}.parquet'
                if cache_file.exists():
                    logger.info(f"    Usando cache")
                    df = pd.read_parquet(cache_file)
                else:
                    # Fetch RD (Reduzida) files from PySUS FTP
                    try:
                        bag = pysus.ftp.sih(file_type='RD', state=MG_UF, year=year, month=month)
                        
                        # FileBag can be converted directly to DataFrame
                        if hasattr(bag, 'to_dataframe'):
                            df = bag.to_dataframe()
                        elif hasattr(bag, 'df'):
                            df = bag.df
                        else:
                            df = bag
                        
                        if df is not None and len(df) > 0:
                            df.to_parquet(cache_file)
                            logger.info(f"    Salvou cache")
                    except Exception as e:
                        logger.warning(f"    Erro: {e}")
                        continue
                
                if df is not None and len(df) > 0:
                    # Filter for dengue diagnoses (A90, A91)
                    # Principal diagnosis field: DIAG_PRINC
                    if 'DIAG_PRINC' in df.columns:
                        df = df[df['DIAG_PRINC'].isin(['A90', 'A91'])].copy()
                    
                    # Extract municipality of residence
                    if 'MUNIC_RES' in df.columns:
                        df['municipio_codigo'] = df['MUNIC_RES'].astype(str).str[:6]
                    
                    # Extract admission date
                    if 'DT_INTER' in df.columns:
                        df['data'] = pd.to_datetime(df['DT_INTER'], format='%Y%m%d', errors='coerce')
                        df['ano'] = df['data'].dt.year
                        df['mes'] = df['data'].dt.month
                    
                    # Extract length of stay
                    if 'DIAS_PERM' in df.columns:
                        df['dias_internacao'] = pd.to_numeric(df['DIAS_PERM'], errors='coerce')
                    
                    # Extract cost
                    if 'VAL_TOT' in df.columns:
                        df['custo_total'] = pd.to_numeric(df['VAL_TOT'], errors='coerce')
                    
                    all_data.append(df)
                    logger.info(f"    ✓ {len(df):,} internações de dengue")
            
            except Exception as e:
                logger.warning(f"  Erro em {year}-{month:02d}: {e}")
                continue
    
    if not all_data:
        logger.error("  ERRO: Nenhum dado SIH obtido. Verifique conexão com DATASUS.")
        raise RuntimeError("Falha ao obter dados SIH. Sem dado disponível.")
    
    # Combine all periods
    df_combined = pd.concat(all_data, ignore_index=True)
    
    # Aggregate by municipality, year, and month
    agg_df = df_combined.groupby(['municipio_codigo', 'ano', 'mes']).agg({
        'data': 'count',  # Total hospitalizations
        'dias_internacao': 'mean',  # Average length of stay
        'custo_total': 'sum',  # Total cost
    }).reset_index()
    
    agg_df.columns = ['municipio_codigo', 'ano', 'mes', 'internacoes', 
                      'media_dias_internacao', 'custo_total']
    
    # Save processed data
    processed_dir = Path(__file__).parent.parent / 'data' / 'processed'
    processed_dir.mkdir(parents=True, exist_ok=True)
    output_file = processed_dir / 'sih_dengue_mg.parquet'
    agg_df.to_parquet(output_file)
    
    logger.info(f"  Processado: {len(agg_df):,} registros municipio-mes")
    logger.info(f"  Período: {agg_df['ano'].min()}-{agg_df['ano'].max()}")
    logger.info(f"  Total internações: {agg_df['internacoes'].sum():,.0f}")
    logger.info(f"  Custo total: R$ {agg_df['custo_total'].sum():,.2f}")
    
    return agg_df



if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    df = fetch_sih_data()
    print(df.head(20))
    print(f"\nTotal records: {len(df):,}")
