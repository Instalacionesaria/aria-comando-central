// El panel de ARIA MCP (F0, 2026-12-01): la única pantalla de la aplicación mientras `SOLO_PANEL_MCP` esté prendido
// (`lib/autorizacion/frente.ts`). El login lleva acá, y el proxy manda acá cualquier pantalla vieja.
//
// `Guardia` envuelve el panel como envuelve al centro de mando en `/`: no se monta nada hasta que el servidor confirmó
// que la sesión está ACTIVA. Nada sensible viaja en el HTML: los datos se piden por API, donde decide el portero.

import PanelMcp from '@/components/mcp/PanelMcp';
import Guardia from '../guardia.tsx';

export const metadata = { title: 'ARIA MCP' };

export default function Page() {
  return (
    <Guardia>
      <PanelMcp />
    </Guardia>
  );
}
