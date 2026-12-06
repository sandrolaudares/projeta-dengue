'use client';

interface RegionFiltersProps {
  selectedRegion: string | null;
  onRegionChange: (region: string | null) => void;
}

const macrorregioes = [
  { id: null, label: 'Todo o estado' },
  { id: 'centro', label: 'Centro' },
  { id: 'centro-sul', label: 'Centro Sul' },
  { id: 'extremo-sul', label: 'Extremo Sul' },
  { id: 'jequitinhonha', label: 'Jequitinhonha' },
  { id: 'leste', label: 'Leste' },
  { id: 'nordeste', label: 'Nordeste' },
  { id: 'noroeste', label: 'Noroeste' },
  { id: 'norte', label: 'Norte' },
  { id: 'oeste', label: 'Oeste' },
  { id: 'sudeste', label: 'Sudeste' },
  { id: 'sudoeste', label: 'Sudoeste' },
  { id: 'sul', label: 'Sul' },
];

export function RegionFilters({ selectedRegion, onRegionChange }: RegionFiltersProps) {
  return (
    <div className="card">
      <label htmlFor="region-select" className="block text-sm font-medium text-gray-700 mb-2">
        Macrorregião de saúde
      </label>
      
      <select
        id="region-select"
        value={selectedRegion || ''}
        onChange={(e) => onRegionChange(e.target.value || null)}
        className="input"
      >
        {macrorregioes.map((macro) => (
          <option key={macro.id || 'all'} value={macro.id || ''}>
            {macro.label}
          </option>
        ))}
      </select>
      
      <p className="text-xs text-gray-500 mt-2">
        Filtra municípios pela macrorregião de saúde do SUS-MG
      </p>
    </div>
  );
}
