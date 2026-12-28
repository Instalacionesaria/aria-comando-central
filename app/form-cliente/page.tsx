// El formulario de cliente (2026-12-28): `app.ariaia.com/form-cliente`, con sesión. Lo llena el equipo cuando un lead paga.
//
// `Guardia` lo envuelve como al panel en `/mcp`: no se monta nada hasta que el servidor confirmó que la sesión está
// ACTIVA. Quién puede enviarlo lo decide `/api/panel-mcp/form-cliente`.

import FormCliente from '@/components/formCliente/FormCliente';
import Guardia from '../guardia.tsx';

export const metadata = { title: 'Form cliente' };

export default function Page() {
  return (
    <Guardia>
      <FormCliente />
    </Guardia>
  );
}
