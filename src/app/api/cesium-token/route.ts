// Entrega ao navegador o token do Cesium ion lido da variável de ambiente (segredo do Fly) em tempo de execução.
// Tokens do ion são feitos para o navegador; este está restrito às URLs do app no painel do ion.
// Nada disso fica no repositório nem na imagem.
export const dynamic = 'force-dynamic';

export async function GET() {
  const token = process.env.CESIUM_ION_TOKEN;
  if (!token) return Response.json({ token: null }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  return Response.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
}
