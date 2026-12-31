'use client';

/* El tema que se está viendo, y sus cambios: el botón sol/luna lo escribe en el `<html>` (`app/tema.ts`), y un documento dentro de
 * un marco no se entera solo. */

import { useSyncExternalStore } from 'react';
import { temaValido } from '../../app/tema.ts';

function suscribir(avisar) {
  const mira = new MutationObserver(avisar);
  mira.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
  return () => mira.disconnect();
}

export function usarTema() {
  return useSyncExternalStore(suscribir, () => temaValido(document.documentElement.dataset.tema), () => 'oscuro');
}
