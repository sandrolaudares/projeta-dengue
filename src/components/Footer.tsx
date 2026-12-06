export function Footer() {
  return (
    <footer className="bg-gray-800 text-gray-300 py-6 px-4 no-print">
      <div className="container mx-auto">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="text-center md:text-left">
            <p className="text-sm">
              <strong className="text-white">Financiamento:</strong>{' '}
              <span className="text-gray-100">
                FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais
              </span>
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Projeto APQ-04929-26
            </p>
          </div>
          
          <div className="flex items-center gap-6 text-sm">
            <a 
              href="#metodologia" 
              className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary-400 rounded px-2 py-1"
            >
              Metodologia
            </a>
            <a 
              href="#fontes" 
              className="hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary-400 rounded px-2 py-1"
            >
              Fontes de dados
            </a>
            <span className="text-gray-500">•</span>
            <span className="text-xs text-gray-400">
              Dados públicos: DATASUS, IBGE
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
