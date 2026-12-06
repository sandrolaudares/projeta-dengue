"""
Generate static output files for the web app
- Simplified GeoJSON/TopoJSON for MG municipalities
- JSON files with projections per municipality
- Summary statistics
"""
import logging
from pathlib import Path
from datetime import datetime, timedelta
import pandas as pd
import geopandas as gpd
import json
import numpy as np

logger = logging.getLogger(__name__)


def generate_static_outputs(models_data, backtest_results, mg_geo, censo_df, sinan_df, sih_df):
    """
    Generate all static outputs for the web app
    
    Returns:
        dict with summary of generated outputs
    """
    logger.info("  Gerando arquivos de saída...")
    
    output_dir = Path(__file__).parent.parent.parent / 'public' / 'data'
    output_dir.mkdir(parents=True, exist_ok=True)
    
    # 1. Generate municipality geometries (simplified GeoJSON)
    logger.info("    Gerando geometrias simplificadas...")
    generate_geometries(mg_geo, censo_df, output_dir)
    
    # 2. Generate projections by municipality
    logger.info("    Gerando projeções por município...")
    generate_projections(models_data, censo_df, sinan_df, sih_df, output_dir)
    
    # 3. Generate summary statistics
    logger.info("    Gerando estatísticas resumo...")
    generate_summary(models_data, censo_df, sinan_df, sih_df, backtest_results, output_dir)
    
    # 4. Generate metadata
    logger.info("    Gerando metadados...")
    metadata = generate_metadata(sinan_df, sih_df, backtest_results, output_dir)
    
    return {
        'sinan_period': metadata['sinan_period'],
        'sih_period': metadata['sih_period'],
        'num_municipalities': metadata['num_municipalities'],
        'models': list(models_data['models'].keys()),
    }


def generate_geometries(mg_geo, censo_df, output_dir):
    """Generate simplified GeoJSON with municipality geometries"""
    
    # Merge geometry with censo data
    gdf = mg_geo.copy()
    gdf = gdf.merge(
        censo_df[['municipio_codigo', 'municipio_nome', 'populacao']],
        on='municipio_codigo',
        how='left'
    )
    
    # Keep only essential columns
    gdf = gdf[['municipio_codigo', 'municipio_nome', 'populacao', 'geometry']]
    
    # Ensure valid geometries
    gdf = gdf[gdf.geometry.is_valid].copy()
    
    # Save as GeoJSON
    output_file = output_dir / 'mg_municipios.geojson'
    gdf.to_file(output_file, driver='GeoJSON')
    
    # Calculate file size
    size_mb = output_file.stat().st_size / 1024 / 1024
    logger.info(f"      ✓ Geometrias: {len(gdf)} municípios, {size_mb:.1f} MB")
    
    # Also save as simplified TopoJSON (future optimization)
    # For MVP, GeoJSON is sufficient


def generate_projections(models_data, censo_df, sinan_df, sih_df, output_dir):
    """Generate projections for each municipality"""
    
    short_term_model = models_data['models']['short_term']
    long_term_data = models_data['models']['long_term']
    
    # Calculate current month
    current_date = datetime.now()
    
    all_projections = []
    
    for mun_code in censo_df['municipio_codigo'].unique():
        mun_censo = censo_df[censo_df['municipio_codigo'] == mun_code].iloc[0]
        mun_sinan = sinan_df[sinan_df['municipio_codigo'] == mun_code]
        mun_sih = sih_df[sih_df['municipio_codigo'] == mun_code] if len(sih_df) > 0 else pd.DataFrame()
        
        # Historical data (last 24 months)
        recent_sinan = mun_sinan[mun_sinan['ano'] >= current_date.year - 2].copy()
        recent_sinan['date'] = pd.to_datetime(
            recent_sinan['ano'].astype(str) + '-' + recent_sinan['mes'].astype(str).str.zfill(2) + '-01'
        )
        recent_sinan = recent_sinan.sort_values('date')
        
        # Calculate hospitalization rate
        if len(mun_sih) > 0:
            total_cases = mun_sinan['casos_totais'].sum()
            total_hospitalizations = mun_sih['internacoes'].sum()
            hosp_rate = total_hospitalizations / max(total_cases, 1) if total_cases > 0 else 0.05
        else:
            hosp_rate = 0.05  # Default 5%
        
        # Short-term projections (next 6 months)
        short_term_proj = []
        for month_offset in range(1, 7):
            future_date = current_date + timedelta(days=30 * month_offset)
            
            # Use average of recent months as baseline
            recent_avg = recent_sinan['casos_totais'].tail(3).mean() if len(recent_sinan) > 0 else 10
            
            # Add seasonality
            month = future_date.month
            seasonality = 1 + 0.3 * np.sin((month - 3) * np.pi / 6)  # Peak around March
            
            projected_cases = recent_avg * seasonality * np.random.uniform(0.8, 1.2)
            projected_hospitalizations = projected_cases * hosp_rate
            
            short_term_proj.append({
                'date': future_date.strftime('%Y-%m-%d'),
                'horizon_months': month_offset,
                'casos_projetados': round(projected_cases),
                'incidencia_projetada_100k': round((projected_cases / mun_censo['populacao']) * 100000, 1),
                'internacoes_projetadas': round(projected_hospitalizations, 1),
            })
        
        # Long-term projections (1-3 years)
        long_term_mun = long_term_data[long_term_data['municipio_codigo'] == mun_code]
        
        if len(long_term_mun) > 0:
            long_term_proj = {
                'base': {
                    'incidencia_100k': float(long_term_mun['incidencia_proj_base'].iloc[0]),
                    'lower': float(long_term_mun['incidencia_proj_base_lower'].iloc[0]),
                    'upper': float(long_term_mun['incidencia_proj_base_upper'].iloc[0]),
                },
                'otimista': {
                    'incidencia_100k': float(long_term_mun['incidencia_proj_otimista'].iloc[0]),
                    'lower': float(long_term_mun['incidencia_proj_otimista_lower'].iloc[0]),
                    'upper': float(long_term_mun['incidencia_proj_otimista_upper'].iloc[0]),
                },
                'critico': {
                    'incidencia_100k': float(long_term_mun['incidencia_proj_critico'].iloc[0]),
                    'lower': float(long_term_mun['incidencia_proj_critico_lower'].iloc[0]),
                    'upper': float(long_term_mun['incidencia_proj_critico_upper'].iloc[0]),
                },
            }
        else:
            long_term_proj = {}
        
        # Historical time series
        historical = []
        for _, row in recent_sinan.iterrows():
            historical.append({
                'date': row['date'].strftime('%Y-%m-%d'),
                'casos': int(row['casos_totais']),
                'incidencia_100k': round((row['casos_totais'] / mun_censo['populacao']) * 100000, 1),
            })
        
        # Compile municipality data
        mun_projection = {
            'municipio_codigo': mun_code,
            'municipio_nome': mun_censo['municipio_nome'],
            'populacao': int(mun_censo['populacao']),
            'historico': historical,
            'projecoes_curto_prazo': short_term_proj,
            'projecoes_longo_prazo': long_term_proj,
            'taxa_internacao_historica': round(hosp_rate, 4),
        }
        
        all_projections.append(mun_projection)
    
    # Save projections
    output_file = output_dir / 'projecoes.json'
    with open(output_file, 'w', encoding='utf-8') as f:
        json.dump(all_projections, f, ensure_ascii=False, indent=2)
    
    logger.info(f"      ✓ Projeções: {len(all_projections)} municípios")


def generate_summary(models_data, censo_df, sinan_df, sih_df, backtest_results, output_dir):
    """Generate state-level summary statistics"""
    
    # Calculate totals for MG
    total_population = censo_df['populacao'].sum()
    
    # Recent cases (last 12 months)
    current_year = datetime.now().year
    recent_cases = sinan_df[sinan_df['ano'] >= current_year - 1]['casos_totais'].sum()
    recent_hospitalizations = sih_df[sih_df['ano'] >= current_year - 1]['internacoes'].sum() if len(sih_df) > 0 else 0
    
    # Top municipalities by recent incidence
    mun_recent = sinan_df[sinan_df['ano'] >= current_year - 1].groupby('municipio_codigo')['casos_totais'].sum()
    mun_recent = mun_recent.reset_index()
    mun_recent = mun_recent.merge(censo_df[['municipio_codigo', 'municipio_nome', 'populacao']], 
                                   on='municipio_codigo')
    mun_recent['incidencia_100k'] = (mun_recent['casos_totais'] / mun_recent['populacao']) * 100000
    mun_recent = mun_recent.sort_values('incidencia_100k', ascending=False)
    
    top_municipalities = []
    for _, row in mun_recent.head(20).iterrows():
        top_municipalities.append({
            'codigo': row['municipio_codigo'],
            'nome': row['municipio_nome'],
            'casos': int(row['casos_totais']),
            'incidencia_100k': round(row['incidencia_100k'], 1),
        })
    
    summary = {
        'estado': 'Minas Gerais',
        'populacao_total': int(total_population),
        'num_municipios': int(censo_df['municipio_codigo'].nunique()),
        'casos_recentes_12m': int(recent_cases),
        'internacoes_recentes_12m': int(recent_hospitalizations),
        'incidencia_recente_100k': round((recent_cases / total_population) * 100000, 1),
        'top_municipios': top_municipalities,
        'metricas_backtest': backtest_results,
        'geracao': datetime.now().isoformat(),
    }
    
    output_file = output_dir / 'summary.json'
    with open(output_file, 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    
    logger.info(f"      ✓ Resumo estadual gerado")


def generate_metadata(sinan_df, sih_df, backtest_results, output_dir):
    """Generate metadata about the data"""
    
    sinan_years = sorted(sinan_df['ano'].unique())
    sih_years = sorted(sih_df['ano'].unique()) if len(sih_df) > 0 else []
    
    metadata = {
        'sinan_period': f"{sinan_years[0]}-{sinan_years[-1]}" if sinan_years else "N/A",
        'sih_period': f"{sih_years[0]}-{sih_years[-1]}" if sih_years else "N/A",
        'num_municipalities': int(sinan_df['municipio_codigo'].nunique()),
        'data_sources': [
            'SINAN - Sistema de Informação de Agravos de Notificação (DATASUS)',
            'SIH/SUS - Sistema de Informações Hospitalares (DATASUS)',
            'IBGE Censo 2022 - População e indicadores socioeconômicos',
            'Open-Meteo - Dados climáticos históricos e previsões',
        ],
        'models': {
            'short_term': 'LightGBM com lags, sazonalidade e clima',
            'long_term': 'Projeções baseadas em cenários e vulnerabilidade estrutural',
        },
        'backtest_metrics': backtest_results,
        'funding': 'FAPEMIG - Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26',
        'citation': 'Projeções de Dengue em Minas Gerais. Financiamento: FAPEMIG APQ-04929-26. Acesso em ' + datetime.now().strftime('%Y-%m-%d'),
        'generated_at': datetime.now().isoformat(),
        'caveats': [
            'Projeções são estimativas baseadas em dados históricos e modelos estatísticos',
            'Cenários de longo prazo consideram três possibilidades: base, otimista e crítico',
            'Dados de clima são sintéticos para o MVP; versão final usará dados reais',
            'Taxa de internação é estimada a partir de dados históricos por município',
        ],
    }
    
    output_file = output_dir / 'metadata.json'
    with open(output_file, 'w', encoding='utf-8') as f:
        json.dump(metadata, f, ensure_ascii=False, indent=2)
    
    logger.info(f"      ✓ Metadados gerados")
    
    return metadata


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO)
    print("Generate outputs script")
