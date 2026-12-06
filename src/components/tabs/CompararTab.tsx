export function CompararTab() {
  return (
    <div className="absolute top-6 right-6 w-96 pointer-events-none">
      <div className="card pointer-events-auto">
        <h3 className="font-semibold mb-3">Comparar municípios</h3>
        
        <div className="space-y-3">
          <div>
            <label className="text-xs text-gray-600 block mb-1">Município 1</label>
            <input type="text" placeholder="Ex: Belo Horizonte" className="input text-sm" />
          </div>
          
          <div>
            <label className="text-xs text-gray-600 block mb-1">Município 2</label>
            <input type="text" placeholder="Ex: Contagem" className="input text-sm" />
          </div>

          <button className="btn btn-primary w-full text-sm">
            Comparar
          </button>

          <div className="pt-3 border-t border-gray-200">
            <button className="text-sm text-primary-600 hover:text-primary-700 font-medium">
              🔍 Encontrar municípios similares
            </button>
            <p className="text-xs text-gray-500 mt-1">
              Baseado em população, densidade e perfil do Censo 2022
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
