'use client';

import { useState, useEffect, useRef } from 'react';

interface MunicipalitySearchProps {
  selectedMunicipality: string | null;
  onSelect: (codigo: string) => void;
}

// Mock data - will be loaded from API in production
const mockMunicipalities = [
  { codigo: '310620', nome: 'Belo Horizonte' },
  { codigo: '317020', nome: 'Uberlândia' },
  { codigo: '313670', nome: 'Contagem' },
  { codigo: '313480', nome: 'Juiz de Fora' },
  { codigo: '314330', nome: 'Montes Claros' },
  { codigo: '310390', nome: 'Betim' },
  { codigo: '317010', nome: 'Uberaba' },
];

export function MunicipalitySearch({ selectedMunicipality, onSelect }: MunicipalitySearchProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState(mockMunicipalities);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (query.length > 0) {
      const filtered = mockMunicipalities.filter((mun) =>
        mun.nome.toLowerCase().includes(query.toLowerCase()) ||
        mun.codigo.includes(query)
      );
      setResults(filtered);
      setIsOpen(true);
    } else {
      setResults(mockMunicipalities);
      setIsOpen(false);
    }
  }, [query]);

  const handleSelect = (mun: typeof mockMunicipalities[0]) => {
    setQuery(mun.nome);
    setIsOpen(false);
    onSelect(mun.codigo);
  };

  const handleClear = () => {
    setQuery('');
    setIsOpen(false);
    onSelect('');
    inputRef.current?.focus();
  };

  return (
    <div className="relative">
      <label htmlFor="municipality-search" className="block text-sm font-medium text-gray-700 mb-2">
        Buscar município
      </label>
      
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
          <svg className="h-5 w-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
        
        <input
          ref={inputRef}
          id="municipality-search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsOpen(true)}
          placeholder="Ex: Belo Horizonte"
          className="input pl-10 pr-10"
          aria-autocomplete="list"
          aria-controls="municipality-results"
          aria-expanded={isOpen}
        />
        
        {query && (
          <button
            onClick={handleClear}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600"
            aria-label="Limpar busca"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Autocomplete dropdown */}
      {isOpen && results.length > 0 && (
        <div
          ref={dropdownRef}
          id="municipality-results"
          className="absolute z-10 mt-1 w-full bg-white rounded-lg shadow-lg border border-gray-200 max-h-60 overflow-y-auto"
          role="listbox"
        >
          {results.map((mun) => (
            <button
              key={mun.codigo}
              onClick={() => handleSelect(mun)}
              className="w-full px-4 py-2 text-left hover:bg-primary-50 focus:bg-primary-50 focus:outline-none transition-colors"
              role="option"
              aria-selected={selectedMunicipality === mun.codigo}
            >
              <div className="font-medium text-gray-900">{mun.nome}</div>
              <div className="text-xs text-gray-500">Código: {mun.codigo}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
