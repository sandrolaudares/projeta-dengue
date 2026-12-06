export function VulnerabilidadeTab() {
  return (
    <div className="absolute top-6 right-6 w-80 pointer-events-none">
      <div className="card pointer-events-auto">
        <h3 className="font-semibold mb-3">Vulnerabilidade estrutural</h3>
        <div className="space-y-3 text-sm">
          <div>
            <div className="text-xs text-gray-600 mb-1">Indicadores do Censo 2022:</div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <span>Cobertura de esgoto</span>
                <span className="font-medium">75%</span>
              </div>
              <div className="flex justify-between">
                <span>Água tratada</span>
                <span className="font-medium">88%</span>
              </div>
              <div className="flex justify-between">
                <span>Coleta de lixo</span>
                <span className="font-medium">92%</span>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-gray-200">
            <div className="text-xs text-gray-600 mb-2">Mapa bivariado:</div>
            <select className="input text-sm">
              <option>Incidência × Saneamento</option>
              <option>Incidência × Densidade</option>
              <option>Casos × Idade 60+</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
