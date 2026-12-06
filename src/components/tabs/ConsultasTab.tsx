export function ConsultasTab() {
  return (
    <div className="absolute top-6 right-6 w-96 max-h-[80vh] overflow-y-auto pointer-events-none">
      <div className="card pointer-events-auto">
        <h3 className="font-semibold mb-3">Consultar dados</h3>
        
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-600 block mb-1">Indicador</label>
            <select className="input text-sm">
              <option>Incidência projetada (por 100k)</option>
              <option>Casos projetados (absoluto)</option>
              <option>Internações projetadas</option>
              <option>Nível de risco</option>
              <option>Taxa de crescimento (%)</option>
            </select>
          </div>

          <div>
            <label className="text-xs text-gray-600 block mb-1">Faixa de valores</label>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" placeholder="Mínimo" className="input text-sm" />
              <input type="number" placeholder="Máximo" className="input text-sm" />
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-600 block mb-1">Horizonte</label>
            <select className="input text-sm">
              <option>3 meses</option>
              <option>6 meses</option>
              <option>1 ano</option>
              <option>2 anos</option>
            </select>
          </div>

          <button className="btn btn-primary w-full text-sm">
            🔍 Buscar
          </button>

          <div className="text-xs text-gray-500 text-center pt-2 border-t border-gray-200">
            Resultados na tabela abaixo • Municípios destacados no mapa
          </div>

          <button className="btn btn-secondary w-full text-sm">
            📥 Exportar CSV
          </button>
        </div>
      </div>
    </div>
  );
}
