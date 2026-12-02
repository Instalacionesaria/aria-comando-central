// La aprobación de una conexión del ARIA MCP (Paso 1): GoHighLevel trae acá a la persona, que entra con su usuario de
// Comando Central, elige la subcuenta y aprueba. `Guardia` pide la sesión activa antes de montar nada (y si no la hay
// manda a entrar, que vuelve acá). Nada sensible en el HTML: el pedido se lee por API.

import Conectar from '@/components/mcp/ConectarPedido';
import Guardia from '../../guardia.tsx';

export const metadata = { title: 'Conectar ARIA MCP' };

export default async function Page({ params }: PageProps<'/conectar/[pedido]'>) {
  const { pedido } = await params;
  return (
    <Guardia>
      <Conectar pedido={pedido} />
    </Guardia>
  );
}
