export function PanoramaTab() {
  return (
    <div className="absolute top-6 left-1/2 transform -translate-x-1/2 w-full max-w-2xl px-4 pointer-events-none">
      <div className="card pointer-events-auto">
        <h2 className="text-xl font-bold mb-3">Onde a dengue vai subir nos próximos meses?</h2>
        
        <div className="grid grid-cols-3 gap-4 mb-4">
          <div className="text-center">
            <div className="text-3xl font-bold text-primary-600">12</div>
            <div className="text-sm text-gray-600">Municípios em alto risco</div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-bold text-orange-600">+45%</div>
            <div className="text-sm text-gray-600">Aumento projetado (MG)</div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-bold text-gray-700">8.5k</div>
            <div className="text-sm text-gray-600">Casos proj. (3 meses)</div>
          </div>
        </div>

        <p className="text-sm text-gray-600">
          <strong>Municípios com maior projeção destacados no mapa.</strong> Clique em um município para ver detalhes.
        </p>
      </div>
    </div>
  );
}
