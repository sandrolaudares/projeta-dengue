import type { TabId } from '@/types';

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  mobile?: boolean;
}

const tabs = [
  { id: 'panorama' as TabId, label: 'Panorama', icon: '📊' },
  { id: 'projecoes' as TabId, label: 'Projeções', icon: '📈' },
  { id: 'internacoes' as TabId, label: 'Internações', icon: '🏥' },
  { id: 'vulnerabilidade' as TabId, label: 'Vulnerabilidade', icon: '⚠️' },
  { id: 'comparar' as TabId, label: 'Comparar', icon: '⚖️' },
  { id: 'consultas' as TabId, label: 'Consultas', icon: '🔍' },
  { id: 'metodologia' as TabId, label: 'Metodologia', icon: '📖' },
];

export function TabBar({ activeTab, onTabChange, mobile = false }: TabBarProps) {
  if (mobile) {
    // Mobile: Scrollable horizontal tabs
    return (
      <div className="overflow-x-auto scrollbar-hide">
        <div className="flex gap-1 p-2 min-w-max">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`flex flex-col items-center justify-center px-3 py-2 rounded-lg text-xs font-medium transition-colors min-w-[72px] ${
                activeTab === tab.id
                  ? 'bg-primary-100 text-primary-700'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <span className="text-lg mb-1">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Desktop: Full-width tabs
  return (
    <nav className="container mx-auto px-4" aria-label="Navegação principal">
      <div className="flex gap-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`flex items-center gap-2 px-4 py-3 font-medium transition-all border-b-2 ${
              activeTab === tab.id
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
            }`}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            <span className="text-lg" aria-hidden="true">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
