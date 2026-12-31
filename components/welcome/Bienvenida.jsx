'use client';

/* La bienvenida del Welcome (rediseño del panel, V2, 2026-12-30): lo primero que ve un comprador al abrir su enlace, antes de
 * elegir la contraseña. A pantalla completa, sin barra ni acceso al panel. Los textos: `lib/welcome/bienvenida.ts`.
 *
 * Los colores son los de la marca, exactos (`data-marca="v2"`, `app/brand/tokens-scope.css`), y siguen al tema: abre en claro
 * (`GUION_DE_ARRANQUE`, `app/tema.ts`) y el botón sol/luna lo cambia sin sesión.
 *
 * Con `video` el titular comparte la fila con la caja de 16:9; sin él ocupa el ancho y la caja no se dibuja. */

import Mascota from '../marca/Mascota.jsx';
import BotonDeTema from '../BotonDeTema.jsx';
import { ENTREGABLES, TEXTOS_DE_LA_BIENVENIDA as T, saludoDe } from '../../lib/welcome/bienvenida.ts';

export default function Bienvenida({ nombre, alEmpezar, video = null }) {
  return (
    <div className="bv" data-marca="v2">
      <header className="bv-barra">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="nb-logo bv-logo" src="/brand/assets/logos/aria-wordmark-dark.svg" alt="ARIA" />
        <BotonDeTema sinSesion />
      </header>
      <main className="bv-pagina">
        <section className={video ? 'bv-inicio con-video' : 'bv-inicio'}>
          <div className="bv-texto">
            <Mascota diametro={56} estado="neutral" className="bv-mascota" />
            <p className="bv-ceja">{saludoDe(nombre)}</p>
            <h1 className="bv-titular">
              <span>{T.titular[0]}</span> <strong>{T.titular[1]}</strong>
            </h1>
            <p className="bv-bajada">
              {/* Cada frase entera en su renglón cuando no entran las dos. */}
              {T.bajada.split(/(?<=\.) /).map((frase) => (
                <span key={frase}>{frase} </span>
              ))}
            </p>
            <div className="bv-accion">
              <button type="button" className="bv-boton" onClick={alEmpezar}>
                {T.boton} <span aria-hidden="true">→</span>
              </button>
              <p className="bv-tiempo">{T.tiempo}</p>
            </div>
          </div>
          {video ? (
            <figure className="bv-video">
              <video src={video} controls preload="metadata" playsInline aria-label={T.video} />
              <figcaption>
                <span className="bv-ceja">Video · 1 min</span> {T.video}
              </figcaption>
            </figure>
          ) : null}
        </section>
        <section className="bv-entregables" aria-labelledby="bvEntregables">
          <h2 id="bvEntregables">{T.entregables}</h2>
          <ol>
            {ENTREGABLES.map((e, i) => (
              <li key={e.nombre}>
                <span className="bv-numero" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3>{e.nombre}</h3>
                <p>{e.explica}</p>
              </li>
            ))}
          </ol>
        </section>
        <p className="bv-pie">{T.pie}</p>
      </main>
    </div>
  );
}
