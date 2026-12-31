'use client';

/* El botón de modo claro y oscuro, al lado del engranaje en el pie de la barra (2026-12-29).
 *
 * El color cambia en el acto y recién después se guarda: el efecto se ve y se deshace con otro clic, y un interruptor que
 * tarda medio segundo se aprieta de nuevo. Si no se pudo guardar, no se revierte —la persona lo está viendo—: se dice que
 * no va a durar, que es lo único que falló. Dónde vive la preferencia y qué guarda el navegador: `app/tema.ts`.
 *
 * Con `sinSesion` (la bienvenida del Welcome) no hay a quién guardársela: parte del tema que se está viendo y sólo deja la
 * copia del navegador, que viaja al crear la cuenta. */

import { useCallback, useEffect, useState } from 'react';
import { pedir } from '../lib/http/cliente.ts';
import { aplicar, recordar, temaValido } from '../app/tema.ts';

const NO_SE_GUARDO = 'El modo cambió, pero no se pudo guardar: al volver a entrar verás el anterior.';

export default function BotonDeTema({ guardado, sinSesion = false }) {
  const [tema, setTema] = useState(temaValido(guardado));
  const [guardando, setGuardando] = useState(false);
  const [fallo, setFallo] = useState(false);

  /* Cuando llega la sesión manda la base: es lo que hace que el cambio hecho en otra máquina se vea acá. */
  useEffect(() => {
    if (sinSesion) setTema(temaValido(document.documentElement.dataset.tema));
    if (guardado === undefined) return;
    const suyo = temaValido(guardado);
    setTema(suyo);
    aplicar(suyo);
    recordar(suyo);
  }, [guardado, sinSesion]);

  const cambiar = useCallback(async () => {
    const nuevo = tema === 'claro' ? 'oscuro' : 'claro';
    setTema(nuevo);
    aplicar(nuevo);
    recordar(nuevo);
    if (sinSesion) return;
    setGuardando(true);
    const r = await pedir('/api/auth/tema', { metodo: 'PUT', cuerpo: { tema: nuevo } });
    setGuardando(false);
    setFallo(r.tipo !== 'datos' || r.datos?.guardado !== true);
  }, [sinSesion, tema]);

  /* El dibujo y el nombre dicen A DÓNDE lleva el botón. */
  const accion = tema === 'claro' ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro';
  return (
    <>
      <button type="button" className="nb-tema" aria-label={accion} title={fallo ? NO_SE_GUARDO : accion} aria-disabled={guardando} onClick={() => (guardando ? undefined : void cambiar())}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {tema === 'claro' ? (
            <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
          ) : (
            <>
              <circle cx="12" cy="12" r="4.2" />
              <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5" />
            </>
          )}
        </svg>
      </button>
      <span className="para-lectores" role="status">
        {fallo ? NO_SE_GUARDO : ''}
      </span>
    </>
  );
}
