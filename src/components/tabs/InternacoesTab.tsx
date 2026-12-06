interface InternacoesTabProps {
  horizon: string;
}

export function InternacoesTab({ horizon }: InternacoesTabProps) {
  return (
    <div className="absolute top-6 right-6 w-80 pointer-events-none">
      <div className="card pointer-events-auto">
        <h3 className="font-semibold mb-3">Internações projetadas</h3>
        <div className="space-y-3">
          <div>
            <div className="flex justify-between text-sm mb-1">
              <span className="text-gray-600">Total projetado ({horizon}):</span>
              <span className="font-bold">425 internações</span>
            </div>
            <div className="text-xs text-gray-500">Taxa média: 5% dos casos</div>
          </div>
          
          <div className="bg-orange-50 border border-orange-200 rounded p-2">
            <div className="text-sm font-medium text-orange-900 mb-1">⚠️ Alerta de leitos</div>
            <div className="text-xs text-orange-700">
              3 municípios podem ter demanda acima da capacidade habitual
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <div className="text-gray-600 text-xs">Custo estimado</div>
              <div className="font-medium">R$ 1,2 M</div>
            </div>
            <div>
              <div className="text-gray-600 text-xs">Tempo médio</div>
              <div className="font-medium">5,2 dias</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
