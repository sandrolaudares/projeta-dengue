"""
Fetch SINAN dengue notification data for Minas Gerais
"""
import logging
from datetime import datetime
from pathlib import Path
import pandas as pd
import numpy as np
import pysus

logger = logging.getLogger(__name__)

# MG IBGE code
MG_UF = '31'

def fetch_sinan_data(start_year=2015, end_year=None):
    """
    Fetch SINAN dengue notification data for MG
    
    Args:
        start_year: First year to fetch (default: 2015)
        end_year: Last year to fetch (default: current year)
    
    Returns:
        DataFrame with dengue cases by municipality and epidemiological week
    """
    data_dir = Path(__file__).parent.parent / 'data' / 'raw'
    data_dir.mkdir(parents=True, exist_ok=True)
    
    if end_year is None:
        end_year = datetime.now().year
    
    all_data = []
    
    for year in range(start_year, end_year + 1):
        try:
            logger.info(f"  Buscando SINAN Dengue {year}...")
            
            # Try to load from cache first
            cache_file = data_dir / f'sinan_dengue_{year}.parquet'
            if cache_file.exists():
                logger.info(f"    Usando cache: {cache_file.name}")
                df = pd.read_parquet(cache_file)
            else:
                # Fetch from PySUS using arboviroses (includes dengue)
                # For SINAN, we can also use pysus.ftp.sinan but arboviroses from saude is cleaner
                try:
                    # Fetch from FTP SINAN (more reliable for state-level data)
                    bag = pysus.ftp.sinan(disease='DENG', year=year, state=MG_UF)
                    
                    # FileBag can be converted directly to DataFrame
                    if hasattr(bag, 'to_dataframe'):
                        df = bag.to_dataframe()
                    elif hasattr(bag, 'df'):
                        df = bag.df
                    else:
                        df = bag  # Already a DataFrame
                    
                    if df is not None and len(df) > 0:
                        df.to_parquet(cache_file)
                        logger.info(f"    Salvou cache: {cache_file.name}")
                except Exception as e:
                    logger.warning(f"    Erro FTP SINAN ano {year}: {e}")
                    continue
            
            if df is not None and len(df) > 0:
                # Filter for MG residents
                if 'UF_RESID' in df.columns:
                    df = df[df['UF_RESID'] == MG_UF].copy()
                
                # Keep only probable cases (exclude discarded)
                # CLASSI_FIN: 1-4 = confirmed/probable, 5 = discarded
                if 'CLASSI_FIN' in df.columns:
                    df = df[df['CLASSI_FIN'].isin([1, 2, 3, 4])].copy()
                
                # Extract municipality code (6 digits)
                if 'ID_MUNICIP' in df.columns:
                    df['municipio_codigo'] = df['ID_MUNICIP'].astype(str).str[:6]
                elif 'MUNI_RESI' in df.columns:
                    df['municipio_codigo'] = df['MUNI_RESI'].astype(str).str[:6]
                
                # Extract date and epidemiological week
                if 'DT_NOTIFIC' in df.columns:
                    df['data'] = pd.to_datetime(df['DT_NOTIFIC'], errors='coerce')
                    df['ano'] = df['data'].dt.year
                    df['mes'] = df['data'].dt.month
                    df['semana_epi'] = df['data'].dt.isocalendar().week
                
                # Flag severe cases
                # CLASSI_FIN: 2 = dengue with warning signs, 3 = severe dengue
                if 'CLASSI_FIN' in df.columns:
                    df['caso_grave'] = df['CLASSI_FIN'].isin([2, 3]).astype(int)
                
                all_data.append(df)
                logger.info(f"    ✓ {len(df):,} registros de MG")
        
        except Exception as e:
            logger.warning(f"  Erro ao processar ano {year}: {e}")
            continue
    
    if not all_data:
        logger.error("  ERRO: Nenhum dado SINAN obtido. Verifique conexão com DATASUS/PySUS.")
        raise RuntimeError("Falha ao obter dados SINAN. Sem dado disponível.")
    
    # Combine all years
    df_combined = pd.concat(all_data, ignore_index=True)
    
    # Aggregate by municipality, year, and month
    agg_df = df_combined.groupby(['municipio_codigo', 'ano', 'mes']).agg({
        'data': 'count',  # Total cases
        'caso_grave': 'sum',  # Severe cases
    }).reset_index()
    
    agg_df.columns = ['municipio_codigo', 'ano', 'mes', 'casos_totais', 'casos_graves']
    
    # Save processed data
    processed_dir = Path(__file__).parent.parent / 'data' / 'processed'
    processed_dir.mkdir(parents=True, exist_ok=True)
    output_file = processed_dir / 'sinan_dengue_mg.parquet'
    agg_df.to_parquet(output_file)
    
    logger.info(f"  Processado: {len(agg_df):,} registros municipio-mes")
    logger.info(f"  Período: {agg_df['ano'].min()}-{agg_df['ano'].max()}")
    logger.info(f"  Municípios únicos: {agg_df['municipio_codigo'].nunique()}")
    
    return agg_df



if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    df = fetch_sinan_data()
    print(df.head(20))
    print(f"\nTotal records: {len(df):,}")
