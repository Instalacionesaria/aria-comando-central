// El onboarding del comprador de una empresa (tanda F del nivel 2, 2026-12-17). Pública (`CAMINOS_PUBLICOS`): la abre el
// comprador desde el enlace que le manda el Brief, sin sesión. El token del enlace dice de qué empresa, cuenta y lead es;
// la página no muestra nada hasta que la API lo valida.

import FormularioDeOnboarding from '@/components/onboarding/FormularioDeOnboarding';

export const metadata = { title: 'Onboarding', robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FormularioDeOnboarding token={token} />;
}
