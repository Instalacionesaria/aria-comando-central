// La activación del Welcome de un comprador (tanda G del nivel 2, 2026-12-18). Pública (`CAMINOS_PUBLICOS`): la abre el
// comprador desde el enlace que le manda el Brief, todavía sin usuario. El token del enlace dice de qué empresa, cuenta y
// lead es; la página no muestra nada hasta que la API lo valida, y al activar la sesión la abre la API.

import ActivarWelcome from '@/components/welcome/ActivarWelcome';
import '../bienvenida.css';

export const metadata = { title: 'Welcome', robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ActivarWelcome token={token} />;
}
