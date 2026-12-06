interface ProjecoesTabProps {
  horizon: string;
}

export function ProjecoesTab({ horizon }: ProjecoesTabProps) {
  return (
    <div className="absolute top-6 right-6 w-80 pointer-events-none">
      <div className="card pointer-events-auto">
        <h3 className="font-semibold mb-3">Projeções - {horizon}</h3>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-600">Cenário base:</span>
            <span className="font-medium">8.500 casos</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Cenário otimista:</span>
            <span className="font-medium text-green-600">6.200 casos</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-600">Cenário crítico:</span>
            <span className="font-medium text-red-600">12.800 casos</span>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-gray-200 text-xs text-gray-500">
          Intervalo de confiança: 95%
        </div>
      </div>
    </div>
  );
}
