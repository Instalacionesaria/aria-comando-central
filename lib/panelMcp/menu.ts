// El menú del panel por áreas (rediseño, 2026-12-30): qué ve cada quien, cómo se llama y con qué dirección se abre.
//
// ═══════════════════════════════════════════════════════════════════════════════
// Las cinco áreas son las del programa: Estrategia, Sistemas, Marketing, Ventas y Escala. Cada elemento es un agente, un
// flujo o un formulario, y su sección muestra lo que hizo. Lo que antes era la pestaña «Actividad» quedó repartido acá.
// «Ajustes» se abre desde el nombre de la persona: Conexiones, Instrucciones, Empresas y Personas.
//
// QUIÉN VE QUÉ (lo mismo que antes; el servidor lo vuelve a decidir en cada ruta):
//   · ARIA y la administración de una empresa: las cinco áreas;
//   · el cliente final, y quien entró a su cuenta: sin Escala ni Form cliente, y en Ajustes sólo Conexiones;
//   · una persona limitada a la cuenta de la empresa: sólo Conexiones;
//   · quien sólo tiene su Welcome, o compró y todavía no lo envió (159): nada. Su página es `/welcome`.
//
// LA DIRECCIÓN va en el `#` (`/mcp#estrategia/brief`), así cada elemento es un enlace común desde cualquier página y volver
// atrás funciona. Las de antes (`#conexiones`, `#actividad`…) se traducen: están en correos y en marcadores.
//
// Un elemento entra a esta lista cuando tiene pantalla: nada en gris ni «próximamente».
// ═══════════════════════════════════════════════════════════════════════════════

import { administraLasSuyas, clienteQueSeMira, esElPanelDeUnCliente, type CuentaEnElPanel } from '../foco.ts';

export type ClaveDeArea = 'estrategia' | 'sistemas' | 'marketing' | 'ventas' | 'escala' | 'ajustes';

/** Cómo se dibuja: la mascota de un agente, la que conversa (con auricular) o un ícono. */
export type FiguraDelMenu = 'agente' | 'conversa' | 'formulario' | 'lista' | 'personas' | null;

export interface ElementoDelMenu {
  clave: string;
  nombre: string;
  bajada: string;
  figura: FiguraDelMenu;
  /** La clave del agente (`lib/mcp/cascaron.ts`), si lo es. */
  agente?: string;
  /** Tiene su propia página, fuera de `/mcp`. */
  pagina?: '/form-cliente';
  pestanas?: { clave: string; nombre: string }[];
}

export interface AreaDelMenu {
  clave: ClaveDeArea;
  nombre: string;
  bajada: string;
  elementos: ElementoDelMenu[];
}

export interface Destino {
  area: ClaveDeArea;
  elemento: string;
  pestana: string | null;
}

/** Lo que el menú mira de la sesión (`GET /api/auth/sesion`). */
export interface SesionDelMenu {
  secciones?: readonly { clave: string }[];
  organizacion?: { nombre?: string; esPrincipal?: boolean } | null;
  cuentas?: { limitado: boolean; activa: string | null; visibles: readonly CuentaEnElPanel[] };
  mirandoOtraOrganizacion?: boolean;
  tieneWelcome?: boolean;
  welcomePendiente?: boolean;
  puedeAdministrarElMcp?: boolean;
  puedeCambiarDeEmpresa?: boolean;
  puedeCrearEmpresas?: boolean;
  puedeCrearPersonas?: boolean;
  puedeVerPersonas?: boolean;
}

/** ¿Es alguien que sólo tiene su Welcome? (Un comprador activado antes del 2026-12-23: la sección `welcome` y no la del panel.) */
export function soloTieneElWelcome(sesion: SesionDelMenu | null | undefined): boolean {
  return sesion?.tieneWelcome === true && !(sesion.secciones ?? []).some((s) => s.clave === 'mcp');
}

/** ¿Ve lo que hicieron los agentes? La misma regla que las rutas (`veLaActividad`, `alcance.ts`). */
export function veActividad(sesion: SesionDelMenu | null | undefined): boolean {
  return Boolean(sesion?.cuentas) && (!sesion!.cuentas!.limitado || administraLasSuyas(sesion!.cuentas!));
}

export function menuDelPanel(sesion: SesionDelMenu | null | undefined): AreaDelMenu[] {
  if (!sesion?.cuentas || sesion.welcomePendiente === true || soloTieneElWelcome(sesion) || !veActividad(sesion)) return [];
  const deUnCliente = esElPanelDeUnCliente(sesion.cuentas);
  // Dentro de la cuenta de otro se habla de él.
  const t = (propio: string, ajeno: string): string => (clienteQueSeMira(sesion.cuentas!) ? ajeno : propio);
  const areas: AreaDelMenu[] = [
    {
      clave: 'estrategia',
      nombre: 'Estrategia',
      bajada: t('A quién le vendes y qué le ofreces.', 'A quién le vende y qué le ofrece.'),
      elementos: [
        { clave: 'brief', nombre: 'Brief', bajada: t('Quién eres y a dónde vas', 'Quién es y a dónde va'), figura: 'agente', agente: 'brief' },
        { clave: 'research', nombre: 'Research', bajada: t('Tu nicho y tus competidores', 'Su mercado y su competencia'), figura: 'agente', agente: 'research' },
        { clave: 'estratega', nombre: 'Estratega', bajada: t('Tu cliente ideal y tu oferta', 'Su cliente ideal y su oferta'), figura: 'agente', agente: 'estratega' },
      ],
    },
    {
      clave: 'sistemas',
      nombre: 'Sistemas',
      bajada: t('Lo que trabaja solo en tu GoHighLevel.', 'Lo que trabaja solo en su GoHighLevel.'),
      elementos: [
        { clave: 'leadflow', nombre: 'Leadflow', bajada: 'Del formulario a la cita', figura: 'conversa' },
        { clave: 'appflow', nombre: 'Appflow', bajada: 'De la cita a la llamada', figura: 'conversa' },
      ],
    },
    {
      clave: 'marketing',
      nombre: 'Marketing',
      bajada: t('Tu landing, tu VSL y tus anuncios.', 'Su landing, su VSL y sus anuncios.'),
      elementos: [
        { clave: 'funnel_builder', nombre: 'Funnel Builder', bajada: t('Tu landing y sus agentes', 'Su landing y sus agentes'), figura: 'agente', agente: 'funnel_builder' },
        { clave: 'copywriter', nombre: 'Copywriter', bajada: t('Tu VSL y tus anuncios', 'Su VSL y sus anuncios'), figura: 'agente', agente: 'copywriter' },
      ],
    },
    {
      clave: 'ventas',
      nombre: 'Ventas',
      bajada: 'De quién llegó a quién pagó.',
      elementos: [
        // No es un agente: la calificación la pone un flujo de GoHighLevel.
        { clave: 'leads', nombre: 'Leads', bajada: t('Quién te llegó', 'Quién le llegó'), figura: 'lista' },
        { clave: 'sales_assistant', nombre: 'Sales Assistant', bajada: 'Prepara cada llamada', figura: 'agente', agente: 'sales_assistant' },
        { clave: 'sales_coach', nombre: 'Sales Coach', bajada: 'Revisa cada llamada', figura: 'agente', agente: 'sales_coach' },
      ],
    },
  ];
  // Lo de quien le vende a otros: el cliente final, y quien entró a su cuenta, no lo ven.
  if (!deUnCliente) {
    areas[3]!.elementos.push({ clave: 'form-cliente', nombre: 'Form cliente', bajada: 'Cuando un lead paga', figura: 'formulario', pagina: '/form-cliente' });
    areas.push({
      clave: 'escala',
      nombre: 'Escala',
      bajada: 'Tus clientes y cómo empiezan.',
      elementos: [
        { clave: 'clientes', nombre: 'Clientes', bajada: 'Qué tiene listo cada uno', figura: 'personas' },
        {
          clave: 'onboarding',
          nombre: 'Form de onboarding',
          bajada: 'Lo que responde tu cliente al empezar',
          figura: 'formulario',
          // Las preguntas (149): cada empresa, las suyas. Las de ARIA no se ajustan.
          pestanas: [{ clave: 'clientes', nombre: 'Tus clientes' }, ...(sesion.organizacion?.esPrincipal === true ? [] : [{ clave: 'preguntas', nombre: 'Preguntas' }])],
        },
      ],
    });
  }
  return areas;
}

export function ajustesDelPanel(sesion: SesionDelMenu | null | undefined): ElementoDelMenu[] {
  if (!sesion || sesion.welcomePendiente === true || soloTieneElWelcome(sesion)) return [];
  const lista: ElementoDelMenu[] = [
    { clave: 'conexiones', nombre: 'Conexiones e integraciones', bajada: 'Sigue los pasos en orden para que tus agentes de GoHighLevel trabajen con ARIA.', figura: null },
  ];
  if (!sesion.cuentas || esElPanelDeUnCliente(sesion.cuentas)) return lista;
  if (sesion.puedeAdministrarElMcp === true) {
    lista.push({
      clave: 'instrucciones',
      nombre: 'Instrucciones y skills',
      bajada: 'Lo que recibe cada agente cuando pide sus instrucciones. Subes el .md y el agente lo usa en su próxima corrida, sin tocar código.',
      figura: null,
    });
  }
  if (sesion.puedeCambiarDeEmpresa === true && sesion.puedeCrearEmpresas === true) {
    lista.push({ clave: 'empresas', nombre: 'Empresas', bajada: 'Tus clientes. Crea una empresa y entra a ella para darle sus personas y su integración.', figura: null });
  }
  if (sesion.puedeCambiarDeEmpresa === true || sesion.puedeCrearPersonas === true || sesion.puedeVerPersonas === true) {
    lista.push({
      clave: 'personas',
      nombre: 'Personas',
      bajada: 'Quién entra a la empresa que estás mirando: crea su acceso, restablece su contraseña o desactívalo.',
      figura: null,
    });
  }
  return lista;
}

/** Las direcciones de antes del rediseño. */
const DE_ANTES: readonly (readonly [string, string])[] = [
  ['conexiones', 'ajustes/conexiones'],
  ['instrucciones', 'ajustes/instrucciones'],
  ['empresas', 'ajustes/empresas'],
  ['personas', 'ajustes/personas'],
  ['preguntas', 'escala/onboarding/preguntas'],
  ['actividad', 'estrategia/brief'],
];

/** El destino de un `#`, o `null` si no existe o no le toca a esta sesión. */
export function destinoDelHash(hash: string, areas: readonly AreaDelMenu[], ajustes: readonly ElementoDelMenu[]): Destino | null {
  const pedida = hash.replace(/^#/, '');
  const [area, elemento, pestana] = (DE_ANTES.find(([vieja]) => vieja === pedida)?.[1] ?? pedida).split('/');
  const elementos = area === 'ajustes' ? ajustes : areas.find((a) => a.clave === area)?.elementos;
  const e = elementos?.find((x) => x.clave === elemento && !x.pagina);
  if (!e) return null;
  if (pestana !== undefined && !e.pestanas?.some((p) => p.clave === pestana)) return null;
  return { area: area as ClaveDeArea, elemento: e.clave, pestana: pestana ?? e.pestanas?.[0]?.clave ?? null };
}

export function direccionDe(d: { area: ClaveDeArea; elemento: string; pestana?: string | null }): string {
  return `#${d.area}/${d.elemento}${d.pestana ? `/${d.pestana}` : ''}`;
}

/** Dónde se abre el panel sin nada pedido, siempre adentro de `/mcp`: en los leads quien vende (tiene Escala); en la cuenta de
 *  un cliente, en su Brief. */
export function destinoInicial(areas: readonly AreaDelMenu[], ajustes: readonly ElementoDelMenu[]): Destino {
  const primero = areas.some((a) => a.clave === 'escala') ? '#ventas/leads' : '#estrategia/brief';
  return destinoDelHash(primero, areas, ajustes) ?? { area: 'ajustes', elemento: 'conexiones', pestana: null };
}
