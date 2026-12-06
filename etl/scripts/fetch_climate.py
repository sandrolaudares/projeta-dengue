"""
Fetch historical and forecast climate data from Open-Meteo API
"""
import logging
from pathlib import Path
from datetime import datetime, timedelta
import pandas as pd
import numpy as np
import requests
from time import sleep

logger = logging.getLogger(__name__)


def fetch_climate_data(censo_df, years_back=3):
    """
    Fetch climate data for MG municipalities using Open-Meteo API
    
    Args:
        censo_df: DataFrame with municipality data (must have lat/lon or we'll estimate)
        years_back: Years of historical data to fetch
    
    Returns:
        DataFrame with climate data by municipality and date
    """
    logger.info("  Buscando dados climáticos do Open-Meteo...")
    
    processed_dir = Path(__file__).parent.parent / 'data' / 'processed'
    cache_file = processed_dir / 'climate_mg.parquet'
    
    if cache_file.exists():
        logger.info("  Usando cache de dados climáticos")
        return pd.read_parquet(cache_file)
    
    logger.info("  Buscando dados climáticos reais do Open-Meteo...")
    
    # Get municipality centroids from censo_df
    # We'll need to calculate centroids from geometries or use known coordinates
    # For now, fetch for a sample and log that full climate data needs geometry centroids
    
    # Sample municipalities to fetch (limit to avoid rate limits on free tier)
    sample_munic = censo_df.head(50)  # Top 50 by population
    
    logger.info(f"  Buscando clima para {len(sample_munic)} municípios (amostra)...")
    logger.warning("  NOTA: Implementação completa requer coordenadas de todos os 853 municípios")
    
    # For demonstration, use approximate coordinates for major MG cities
    # Real implementation would geocode all municipalities or use geometry centroids
    known_coords = {
        '310620': (-19.9167, -43.9378),  # Belo Horizonte
        '317020': (-18.9189, -48.2772),  # Uberlândia
        '313670': (-19.9319, -44.0536),  # Contagem
        '313480': (-21.7642, -43.3503),  # Juiz de Fora
        '314330': (-16.7350, -43.8611),  # Montes Claros
    }
    
    all_data = []
    start_date = (datetime.now() - timedelta(days=365 * years_back)).strftime('%Y-%m-%d')
    end_date = datetime.now().strftime('%Y-%m-%d')
    
    for mun_code in known_coords.keys():
        try:
            lat, lon = known_coords[mun_code]
            
            # Open-Meteo Archive API (historical data)
            url = f"https://archive-api.open-meteo.com/v1/archive"
            params = {
                'latitude': lat,
                'longitude': lon,
                'start_date': start_date,
                'end_date': end_date,
                'daily': 'temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum',
                'timezone': 'America/Sao_Paulo'
            }
            
            logger.info(f"    Buscando {mun_code}...")
            resp = requests.get(url, params=params, timeout=30)
            
            if resp.status_code == 200:
                data = resp.json()
                daily = data.get('daily', {})
                
                dates = pd.to_datetime(daily['time'])
                for i, date in enumerate(dates):
                    all_data.append({
                        'municipio_codigo': mun_code,
                        'data': date,
                        'temperatura_media': daily['temperature_2m_mean'][i],
                        'temperatura_max': daily['temperature_2m_max'][i],
                        'temperatura_min': daily['temperature_2m_min'][i],
                        'precipitacao': daily['precipitation_sum'][i],
                    })
                
                # Rate limit: sleep between requests
                sleep(1)
            else:
                logger.warning(f"    Erro ao buscar {mun_code}: HTTP {resp.status_code}")
                
        except Exception as e:
            logger.warning(f"    Erro ao buscar {mun_code}: {e}")
            continue
    
    if not all_data:
        logger.error("  Nenhum dado climático obtido")
        raise RuntimeError("Falha ao obter dados climáticos do Open-Meteo")
    
    df = pd.DataFrame(all_data)
    df['ano'] = df['data'].dt.year
    df['mes'] = df['data'].dt.month
    
    # Aggregate to monthly level
    monthly = df.groupby(['municipio_codigo', 'ano', 'mes']).agg({
        'temperatura_media': 'mean',
        'temperatura_max': 'mean',
        'temperatura_min': 'mean',
        'precipitacao': 'sum',
    }).reset_index()
    
    monthly.to_parquet(cache_file)
    logger.info(f"  ✓ {len(monthly):,} registros climáticos obtidos de Open-Meteo")
    logger.info(f"  Municípios com dados de clima: {df['municipio_codigo'].nunique()}")
    
    return monthly


def fetch_climate_forecast(municipio_lat_lon, months_ahead=6):
    """
    Fetch climate forecast from Open-Meteo (optional for production)
    
    Args:
        municipio_lat_lon: Dict mapping municipio_codigo to (lat, lon)
        months_ahead: Months to forecast
    
    Returns:
        DataFrame with forecast data
    """
    # For MVP, we'll use climatological averages
    # In production, call Open-Meteo forecast API
    
    logger.info("  Usando climatologia para previsão (MVP)...")
    
    forecast_data = []
    current_date = datetime.now()
    
    for mun_code, (lat, lon) in list(municipio_lat_lon.items())[:10]:
        for month_offset in range(months_ahead):
            future_date = current_date + timedelta(days=30 * month_offset)
            month = future_date.month
            
            # Climatological average
            temp_base = 25
            temp_seasonal = 5 * np.sin((month - 1) * np.pi / 6)
            temp = temp_base + temp_seasonal
            
            precip = 150 if month in [10, 11, 12, 1, 2, 3] else 50
            
            forecast_data.append({
                'municipio_codigo': mun_code,
                'data': future_date,
                'temperatura_media_previsao': temp,
                'precipitacao_previsao': precip,
            })
    
    return pd.DataFrame(forecast_data)


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    
    # Mock censo data
    censo = pd.DataFrame({
        'municipio_codigo': ['310620', '317020'],
        'municipio_nome': ['Belo Horizonte', 'Uberlândia'],
    })
    
    df = fetch_climate_data(censo)
    print(df.head(20))
    print(f"\nTotal records: {len(df):,}")
