// O app também é servido em https://crossgeo.com.br/dengue-mg/ (proxy do crossgeo-site) e em projeta-dengue.fly.dev/dengue-mg.
// BASE precisa ser igual ao basePath do next.config.ts. Links <a>, fetch() e arquivos de /public não recebem o prefixo
// automaticamente (só next/link e o roteador), então tudo que começa com "/" passa por bp().
export const BASE = '/dengue-mg';
export const bp = (p: string) => (p === '/' ? BASE : BASE + p);

// Página de publicações em inglês (linha de pesquisa CrossVirus/Crossgeo), no site principal.
export const PUBLICATIONS_URL = 'https://crossgeo.com.br/crossvirus-public';
