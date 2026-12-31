'use client';

/* La activación del Welcome de un comprador (tanda G del nivel 2, 2026-12-18): la página pública
 * `app.ariaia.com/welcome/activar/[token]`, el enlace que el Brief pone en la ficha de cliente 1.
 *
 *   · nuevo: primero la bienvenida (`Bienvenida.jsx`, 2026-12-30); «Empezar ahora» pasa, sin cambiar de página, a crear el
 *     acceso: «Hola [nombre], [empresa] te dio acceso». Pide el correo (sólo si el lead no tenía uno: si lo tenía, se
 *     muestra y no se edita) y la contraseña dos veces. «Activar» crea su cuenta y abre la sesión: el servidor responde
 *     el destino (`/welcome`) y la página va ahí;
 *   · ya activado: «Entrar», a la entrada con la vuelta a `/welcome`;
 *   · el correo ya es usuario: lo dice, y ofrece entrar con ese usuario y VOLVER a este enlace;
 *   · con una sesión abierta (volvió después de entrar): «Sumar a mi usuario», que vincula este Welcome a su usuario
 *     (`PATCH /api/welcome`, `vincularConSesion`). Si su usuario no puede (no es de esta empresa, o el correo no es el
 *     del lead), lo dice y lo deriva a la empresa;
 *   · inválido o vencido: lo dice, sin decir cuál de las dos.
 *
 * Usa el armazón del onboarding de F1 (`.ob-lienzo`, `.ob-pagina`, `.ob-tarjeta`) y los campos y botones del panel. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { pedir } from '../../lib/http/cliente.ts';
import { MINIMO_PASSWORD, problemaDeLaNueva } from '../../lib/autenticacion/politica.ts';
import { VIDEO_DE_LA_BIENVENIDA } from '../../lib/welcome/bienvenida.ts';
import { elegido } from '../../app/tema.ts';
import Bienvenida from './Bienvenida.jsx';

/* Los dos destinos, literales: la página no navega a nada que venga de la URL ni del servidor (prueba 12). */
const WELCOME = '/welcome';
const ENTRAR_AL_WELCOME = `/entrar?volver=${encodeURIComponent(WELCOME)}`;

/* La entrada que vuelve a ESTE enlace (para sumarlo a un usuario que ya existe). Es un enlace, no una navegación del
   script, y la entrada valida la vuelta con `destinoSeguro` (mismo origen). */
function entrarYVolver(token) {
  return `/entrar?volver=${encodeURIComponent(`/welcome/activar/${encodeURIComponent(token)}`)}`;
}

/* `/api/welcome` tiene un tope de 120 s (su envío escribe en GHL): quien la llama espera un poco más (prueba 133), aunque
   sumar el Welcome sea una escritura corta. */
const ESPERA_DEL_WELCOME_MS = 125_000;

/* Lo que se le dice si no se pudo sumar el Welcome a su usuario. */
const NO_SE_VINCULA = {
  ya_activado: 'Este Welcome ya está activo. Entra con el usuario con el que lo activaste.',
  otro_correo: 'Tu usuario tiene otro correo que el de este enlace. Pídele a quien te lo mandó que lo revise.',
  no_permitido: 'Tu usuario no puede recibir este Welcome. Pídele a quien te mandó el enlace que lo resuelva.',
};

function Lienzo({ children }) {
  return (
    <div className="ob-lienzo">
      <main className="ob-pagina">{children}</main>
    </div>
  );
}

function Entrar({ texto = 'Entrar', href = ENTRAR_AL_WELCOME }) {
  return (
    <div className="fd-acciones ob-acciones">
      <a className="fd-btn" href={href}>
        {texto}
      </a>
    </div>
  );
}

/** El texto para la persona según lo que pasó: este enlace, un error nuestro o sin conexión. */
function textoDelFallo(r) {
  if (r.tipo === 'rechazado' && r.estado === 404) return 'Este enlace ya no está disponible. Pide uno nuevo a quien te lo mandó.';
  if (r.tipo === 'rechazado' && r.estado === 429) return r.detalle ?? 'Espera unos minutos y vuelve a intentarlo.';
  if (r.tipo === 'rechazado') return 'Hubo un error de nuestro lado. Vuelve a intentarlo en unos minutos.';
  return 'No pudimos conectarnos. Revisa tu conexión y vuelve a intentarlo.';
}

export default function ActivarWelcome({ token }) {
  const [cargado, setCargado] = useState(null);
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [repetida, setRepetida] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [conSesion, setConSesion] = useState(false);
  const [empezo, setEmpezo] = useState(false);
  const titulo = useRef(null);
  const camino = `/api/welcome/activar/${encodeURIComponent(token)}`;

  useEffect(() => {
    let vigente = true;
    void (async () => {
      // La sesión, si hay: quien vuelve a este enlace después de entrar con su usuario puede sumarlo.
      const [r, s] = await Promise.all([pedir(camino), pedir('/api/auth/sesion')]);
      if (!vigente) return;
      setConSesion(s.tipo === 'datos' && s.datos?.autenticado === true && s.datos?.estado === 'activa');
      if (r.tipo === 'datos') setCargado(r.datos);
      else if (r.tipo === 'rechazado' && r.estado === 404) setCargado({ estado: 'invalido' });
      else setCargado({ estado: 'error', texto: textoDelFallo(r) });
    })();
    return () => {
      vigente = false;
    };
  }, [camino]);

  // La pantalla cambió entera sin recargar: el foco va a su título, para quien la escucha o usa el teclado.
  useEffect(() => {
    if (empezo) titulo.current?.focus();
  }, [empezo]);

  const activar = useCallback(
    async (e) => {
      e.preventDefault();
      setAviso(null);
      // El servidor vuelve a comprobar todo; esto sólo evita el viaje y dice qué falta (`lib/autenticacion/politica.ts`).
      const problema = problemaDeLaNueva(contrasena, repetida);
      if (problema) {
        setAviso(problema);
        return;
      }
      setEnviando(true);
      const r = await pedir(camino, {
        metodo: 'POST',
        cuerpo: { correo: cargado?.correo ? undefined : correo.trim(), contrasena, repetida, tema: elegido() ?? undefined },
      });
      if (r.tipo === 'datos' && r.datos?.activado) {
        // La sesión ya está abierta (la cookie vino con la respuesta). Si su estado pide algo antes (el segundo factor),
        // la entrada lo resuelve y después vuelve al Welcome. Una navegación completa: el proxy tiene que ver la cookie.
        window.location.replace(r.datos.estado === 'activa' ? WELCOME : ENTRAR_AL_WELCOME);
        return;
      }
      setEnviando(false);
      if (r.tipo === 'datos' && (r.datos?.estado === 'ya_activado' || r.datos?.estado === 'ya_tiene_usuario')) {
        setCargado((antes) => ({ ...antes, estado: r.datos.estado }));
        return;
      }
      if (r.tipo === 'datos') {
        setAviso(r.datos?.motivo ?? 'Revisa los datos y vuelve a intentarlo.');
        return;
      }
      if (r.tipo === 'rechazado' && r.estado === 404) {
        setCargado({ estado: 'invalido' });
        return;
      }
      setAviso(textoDelFallo(r));
    },
    [camino, cargado, contrasena, correo, repetida],
  );

  const vincular = useCallback(async () => {
    setAviso(null);
    setEnviando(true);
    const r = await pedir('/api/welcome', { metodo: 'PATCH', cuerpo: { token }, espera: ESPERA_DEL_WELCOME_MS });
    if (r.tipo === 'datos' && r.datos?.vinculado) {
      window.location.replace(WELCOME);
      return;
    }
    setEnviando(false);
    if (r.tipo === 'datos') setAviso(NO_SE_VINCULA[r.datos?.estado] ?? NO_SE_VINCULA.no_permitido);
    else if (r.tipo === 'rechazado' && r.estado === 403) setAviso(NO_SE_VINCULA.no_permitido);
    else if (r.tipo === 'rechazado' && r.estado === 404) setCargado({ estado: 'invalido' });
    else setAviso(textoDelFallo(r));
  }, [token]);

  if (cargado === null) {
    return (
      <Lienzo>
        <p className="aj-ayuda" role="status">
          Cargando…
        </p>
      </Lienzo>
    );
  }

  if (cargado.estado === 'invalido' || cargado.estado === 'error') {
    return (
      <Lienzo>
        <div className="ob-tarjeta">
          <h1 className="ob-titulo">{cargado.estado === 'invalido' ? 'Este enlace no está disponible' : 'No pudimos abrir tu acceso'}</h1>
          <p className="aj-ayuda">
            {cargado.estado === 'invalido'
              ? 'Puede que haya vencido o que esté incompleto. Pide uno nuevo a quien te lo mandó.'
              : cargado.texto}
          </p>
        </div>
      </Lienzo>
    );
  }

  if (cargado.estado === 'ya_activado') {
    return (
      <Lienzo>
        <div className="ob-tarjeta">
          <h1 className="ob-titulo">Tu acceso ya está activo</h1>
          <p className="aj-ayuda">Entra con tu correo y la contraseña que elegiste para ver tu Welcome.</p>
          <Entrar />
        </div>
      </Lienzo>
    );
  }

  // Con sesión, el Welcome se suma a su usuario (también si el enlace dijo que su correo ya era usuario).
  if (conSesion && (cargado.estado === 'nuevo' || cargado.estado === 'ya_tiene_usuario')) {
    return (
      <Lienzo>
        <div className="ob-tarjeta">
          <h1 className="ob-titulo">Suma este Welcome a tu usuario</h1>
          <p className="aj-ayuda">
            Ya entraste con tu usuario. {cargado.empresa || 'Tu proveedor'} te dio acceso a un Welcome nuevo: súmalo y
            lo verás al entrar. Si este no es tu usuario, cierra la sesión y vuelve a abrir el enlace.
          </p>
          {aviso ? (
            <div className="fd-aviso mal" role="alert">
              {aviso}
            </div>
          ) : null}
          <div className="fd-acciones ob-acciones">
            <button type="button" className="fd-btn" disabled={enviando} onClick={() => void vincular()}>
              {enviando ? 'Sumando…' : 'Sumar a mi usuario'}
            </button>
          </div>
        </div>
      </Lienzo>
    );
  }

  if (cargado.estado === 'ya_tiene_usuario') {
    return (
      <Lienzo>
        <div className="ob-tarjeta">
          <h1 className="ob-titulo">Ese correo ya tiene usuario</h1>
          <p className="aj-ayuda">
            Ya hay una cuenta en la plataforma con ese correo. Entra con ella: volverás a este enlace y podrás sumar este
            Welcome a tu usuario. Si no es tuya o no recuerdas la contraseña, pídele ayuda a quien te mandó el enlace.
          </p>
          <Entrar texto="Entrar y volver a este enlace" href={entrarYVolver(token)} />
        </div>
      </Lienzo>
    );
  }

  if (!empezo) {
    return <Bienvenida nombre={cargado.nombre} alEmpezar={() => setEmpezo(true)} video={VIDEO_DE_LA_BIENVENIDA} />;
  }

  const nombre = cargado.nombre ? `Hola ${cargado.nombre}` : 'Hola';
  const empresa = cargado.empresa || 'Tu proveedor';
  return (
    <Lienzo>
      <header className="ob-cabeza">
        <p className="ob-ceja">WELCOME</p>
        <h1 className="ob-titulo" ref={titulo} tabIndex={-1}>
          {nombre}, {empresa} te dio acceso
        </h1>
        <p className="aj-ayuda">Elige tu contraseña para entrar a tu Welcome. La usarás cada vez que vuelvas.</p>
      </header>
      <form className="ob-tarjeta" onSubmit={(e) => void activar(e)} noValidate>
        <div className="fd-campo">
          <label htmlFor="waCorreo">Tu correo</label>
          {cargado.correo ? (
            <input id="waCorreo" type="email" value={cargado.correo} readOnly autoComplete="username" />
          ) : (
            <input
              id="waCorreo"
              type="email"
              value={correo}
              required
              autoComplete="email"
              onChange={(e) => setCorreo(e.target.value)}
            />
          )}
        </div>
        <div className="fd-campo">
          <label htmlFor="waContrasena">Contraseña</label>
          <input
            id="waContrasena"
            type="password"
            value={contrasena}
            required
            minLength={MINIMO_PASSWORD}
            autoComplete="new-password"
            aria-describedby="waAyuda"
            onChange={(e) => setContrasena(e.target.value)}
          />
          <p className="aj-ayuda" id="waAyuda">
            Al menos {MINIMO_PASSWORD} caracteres.
          </p>
        </div>
        <div className="fd-campo">
          <label htmlFor="waRepetida">Repite la contraseña</label>
          <input
            id="waRepetida"
            type="password"
            value={repetida}
            required
            autoComplete="new-password"
            onChange={(e) => setRepetida(e.target.value)}
          />
        </div>
        {aviso ? (
          <div className="fd-aviso mal" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="fd-acciones ob-acciones">
          <button type="submit" className="fd-btn" disabled={enviando}>
            {enviando ? 'Activando…' : 'Activar'}
          </button>
        </div>
      </form>
    </Lienzo>
  );
}
