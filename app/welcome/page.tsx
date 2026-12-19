// El Welcome del comprador (tanda G del nivel 2, 2026-12-18): `app.ariaia.com/welcome`, con sesión. Las 52 preguntas que
// el comprador de una empresa responde después de pagar, prerrellenadas con lo de su llamada.
//
// `Guardia` lo envuelve como envuelve al panel en `/mcp`: no se monta nada hasta que el servidor confirmó que la sesión
// está ACTIVA (sin sesión, a `/entrar?volver=/welcome`). La guarda va ACÁ y no en un `layout` de `app/welcome/`: un
// layout envolvería también la activación (`/welcome/activar/[token]`), que es pública. Nada del Welcome viaja en el
// HTML: lo pide la página a `/api/welcome`, donde decide el portero y el vínculo de la sesión.

import Welcome from '@/components/welcome/Welcome';
import Guardia from '../guardia.tsx';

export const metadata = { title: 'Welcome', robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Guardia>
      <Welcome />
    </Guardia>
  );
}
