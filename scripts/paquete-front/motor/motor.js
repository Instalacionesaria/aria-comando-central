// El motor del HTML del front: compila los bloques, imita el navegador de la aplicación (direcciones, API) y dibuja la
// barra de abajo. Corre dentro del HTML exportado, comprimido junto con React y lo que no se edita. No es parte de la app.
//
// Lo recibe todo por argumento: `P` es el paquete que armó `exportar.mjs`.

/* eslint-disable no-new-func */
(function motor(P) {
  // El HTML tal como llegó, antes de dibujar nada: sobre esta copia se escriben los cambios al descargar.
  const PRISTINO = P.pristino;
  const bloques = new Map();
  for (const s of document.querySelectorAll('script[data-archivo]')) {
    bloques.set(s.dataset.archivo, { base: s.dataset.base, texto: s.textContent.replace(/^\n/, '') });
  }
  P.datos = Object.fromEntries([...document.querySelectorAll('script[data-ejemplo]')].map((s) => [s.dataset.ejemplo, s.textContent]));
  const originales = new Map([...bloques].map(([r, b]) => [r, b.texto]));

  const guardado = {
    leer(k, d) { try { return sessionStorage.getItem(`paquete.${k}`) ?? d; } catch { return d; } },
    poner(k, v) { try { sessionStorage.setItem(`paquete.${k}`, v); } catch { /* sin almacenamiento, no se recuerda */ } },
  };

  // ── La dirección imitada ───────────────────────────────────────────────────
  let actual = P.pantallas.find((p) => p.clave === guardado.leer('pantalla', '')) ?? P.pantallas[0];
  let persona = guardado.leer('persona', actual.persona);
  let camino = actual.camino;
  let busqueda = '';
  let hash = actual.hash ?? '';
  /** La pantalla de esta dirección. Dos pueden compartirla: se queda en la que se eligió, y si no, en la que ve esta persona. */
  function laDeAhora() {
    const mismas = P.pantallas.filter((p) => p.camino === camino && (p.hash ?? '') === hash);
    const suyas = mismas.filter((p) => p.personas.includes(persona));
    return suyas.find((p) => p === actual) ?? suyas[0] ?? mismas[0] ?? null;
  }

  function irA(url) {
    const u = new URL(url, `https://app.example${camino}`);
    if (u.origin !== 'https://app.example') {
      avisar(u.host ? `Aquí la aplicación saldría a ${u.host}.` : u.protocol === 'otpauth:' ? 'Aquí se abriría la aplicación de códigos del teléfono.' : 'Aquí se abriría otra pestaña.');
      return;
    }
    camino = u.pathname;
    busqueda = u.search;
    hash = u.hash;
    actual = laDeAhora() ?? P.pantallas.find((x) => x.camino === camino && x.personas.includes(persona)) ?? actual;
    montar();
  }
  function ponerHash(h) {
    const nuevo = h === '' || h === '#' ? '' : `#${String(h).replace(/^#/, '')}`;
    if (nuevo === hash) return;
    hash = nuevo;
    window.dispatchEvent(new Event('hashchange'));
    pintarBarra();
  }
  const location = {
    origin: 'https://app.example', protocol: 'https:', host: 'app.example', hostname: 'app.example', port: '',
    get pathname() { return camino; }, set pathname(v) { irA(v); },
    get search() { return busqueda; },
    get hash() { return hash; }, set hash(v) { ponerHash(v); },
    get href() { return `https://app.example${camino}${busqueda}${hash}`; }, set href(v) { irA(v); },
    assign: irA, replace: irA, reload: () => montar(),
    toString() { return this.href; },
  };
  const escribirDireccion = (_estado, _titulo, url) => {
    if (url == null) return;
    const u = new URL(url, location.href);
    camino = u.pathname;
    busqueda = u.search;
    hash = u.hash;
    pintarBarra();
  };
  const history = { replaceState: escribirDireccion, pushState: escribirDireccion, back() {}, forward() {}, state: null, length: 1 };

  // Lo que la aplicación guarda en el navegador (el modo claro u oscuro). En memoria: abierto como archivo, el de verdad lo
  // comparten todos los HTML de la carpeta.
  const guardadoDeLaApp = new Map();
  const localStorage = {
    getItem: (k) => guardadoDeLaApp.get(String(k)) ?? null,
    setItem: (k, v) => void guardadoDeLaApp.set(String(k), String(v)),
    removeItem: (k) => void guardadoDeLaApp.delete(String(k)),
  };

  /** Sube con cada pantalla que se dibuja. */
  let vuelta = 0;

  // ── El servidor imitado ────────────────────────────────────────────────────
  let rutas = [];
  let sesion = {};
  function reiniciarDatos() {
    for (const k of [...modulos.keys()]) if (k.startsWith('datos/')) modulos.delete(k);
    // El modo que se eligió se conserva al cambiar de pantalla: así se revisan todas en claro sin tocarlo en cada una.
    sesion = { tema: sesion.tema };
    rutas = Object.entries(P.archivosDeDatos.filter((r) => r !== 'datos/comun.js').reduce((t, r) => Object.assign(t, cargar(r).default), {})).map(([clave, hacer]) => {
      const [metodo, ruta] = clave.split(' ');
      const nombres = [];
      const patron = ruta.replace(/\[([^\]]+)\]/g, (_, n) => (nombres.push(n), '([^/]+)'));
      return { metodo, nombres, patron: new RegExp(`^${patron}$`), hacer };
    }).sort((a, b) => a.nombres.length - b.nombres.length);
    const { ORG, CUENTA_DE } = cargar('datos/comun.js');
    Object.assign(sesion, {
      orgId: persona === 'aria' ? ORG.principal.id : ORG.clinica.id,
      cuentaId: CUENTA_DE[persona]?.id ?? null,
    });
  }
  async function responderDeEjemplo(url, opciones = {}) {
    const u = new URL(url, location.href);
    const metodo = (opciones.method ?? 'GET').toUpperCase();
    const pedidoEn = vuelta;
    await new Promise((r) => setTimeout(r, 120));
    // Se cambió de pantalla mientras tanto: la que preguntó ya no existe, y no debe enterarse (podría navegar).
    if (pedidoEn !== vuelta) return new Promise(() => {});
    // En la entrada y en la activación todavía no hay sesión.
    sesion.entrada = camino === '/entrar' || camino.startsWith('/welcome/activar/');
    const responder = (estado, cuerpo) =>
      new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } });
    for (const r of rutas) {
      const m = r.metodo === metodo && r.patron.exec(u.pathname);
      if (!m) continue;
      const partes = Object.fromEntries(r.nombres.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
      const cuerpo = typeof opciones.body === 'string' ? JSON.parse(opciones.body) : undefined;
      const res = r.hacer({ metodo, camino: u.pathname, partes, consulta: Object.fromEntries(u.searchParams), cuerpo, persona, sesion });
      return responder(res.estado, res.cuerpo);
    }
    console.warn(`[paquete] sin datos de ejemplo para ${metodo} ${u.pathname}`);
    avisar(`Sin datos de ejemplo para ${metodo} ${u.pathname}.`);
    return responder(404, { codigo: 'sin_datos_de_ejemplo', detalle: 'Esta acción no tiene datos de ejemplo en el paquete.' });
  }

  // ── Los módulos ────────────────────────────────────────────────────────────
  const modulos = new Map();
  const ventana = new Proxy(window, {
    get(t, k) {
      if (k === 'location') return location;
      if (k === 'history') return history;
      if (k === 'localStorage') return localStorage;
      if (k === 'fetch') return responderDeEjemplo;
      if (k === 'window' || k === 'self' || k === 'globalThis') return ventana;
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' && !/^[A-Z]/.test(String(k)) ? v.bind(t) : v;
    },
    set: (t, k, v) => Reflect.set(t, k, v, t),
  });

  function fuente(ruta) {
    return bloques.get(ruta)?.texto ?? P.datos[ruta] ?? P.fijos[ruta];
  }
  function resolver(pedido, desde) {
    if (P.externos[pedido]) return pedido;
    let base;
    if (pedido.startsWith('@/')) base = pedido.slice(2);
    else if (pedido.startsWith('.')) {
      const partes = desde.split('/').slice(0, -1);
      for (const x of pedido.split('/')) {
        if (x === '..') partes.pop();
        else if (x !== '.') partes.push(x);
      }
      base = partes.join('/');
    } else throw new Error(`${desde} importa «${pedido}», que no está en el paquete. No se pueden agregar librerías.`);
    for (const f of ['', '.jsx', '.js', '.tsx', '.ts']) if (fuente(base + f) !== undefined) return base + f;
    throw new Error(`${desde} importa «${pedido}», que no existe en el paquete.`);
  }
  function compilar(ruta, texto) {
    try {
      return Sucrase.transform(texto, {
        transforms: [...(/x$|\.js$/.test(ruta) ? ['jsx'] : []), ...(/\.tsx?$/.test(ruta) ? ['typescript'] : []), 'imports'],
        jsxRuntime: 'automatic', production: true, filePath: ruta,
      }).code;
    } catch (e) {
      throw new Error(`No se puede leer ${ruta}: ${e.message.replace(`Error transforming ${ruta}: `, '')}`);
    }
  }
  function cargar(ruta) {
    if (modulos.has(ruta)) return modulos.get(ruta).exports;
    const m = { exports: {} };
    modulos.set(ruta, m);
    try {
      if (ruta.endsWith('.css')) return m.exports;
      if (P.externos[ruta]) {
        new Function('require', 'module', 'exports', 'process', P.externos[ruta])((x) => cargar(x), m, m.exports, { env: { NODE_ENV: 'production' } });
        return m.exports;
      }
      let codigo = compilar(ruta, fuente(ruta));
      // Las imágenes de la marca, que en la aplicación sirve el servidor.
      codigo = codigo.replace(/(['"])(\/brand\/[^'"]+)\1/g, (todo, c, img) => (P.imagenes[img] ? JSON.stringify(P.imagenes[img]) : todo));
      new Function('require', 'module', 'exports', 'window', 'location', 'history', 'fetch', `${codigo}\n//# sourceURL=paquete/${ruta}`)(
        (x) => cargar(resolver(x, ruta)), m, m.exports, ventana, location, history, responderDeEjemplo,
      );
      return m.exports;
    } catch (e) {
      modulos.delete(ruta);
      throw e;
    }
  }

  // ── Las hojas de estilo ────────────────────────────────────────────────────
  function ponerEstilos() {
    const hoja = (id, css, antesDe) => {
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('style');
        el.id = id;
        document.head.insertBefore(el, antesDe ?? null);
      }
      if (el.textContent !== css) el.textContent = css;
    };
    const conImagenes = (css) => css.replace(/url\((['"]?)(\/brand\/[^'")]+)\1\)/g, (todo, _c, img) => (P.imagenes[img] ? `url("${P.imagenes[img]}")` : todo));
    // El mismo orden que `app/globals.css`: `mcp.css` va casi al final de su capa, y `temas.css` cierra.
    hoja('css-antes', P.css.antes);
    hoja('css-mcp', `@layer components {\n${conImagenes(fuente('app/mcp.css'))}\n}`);
    hoja('css-despues', conImagenes(P.css.despues));
    // La que importa una sola página (la entrada, la bienvenida) se carga sólo en ella.
    const suya = laPagina()?.hoja;
    hoja('css-de-la-pagina', suya ? conImagenes(fuente(suya)) : '');
  }
  const laPagina = () => P.paginas.map((p) => ({ ...p, m: new RegExp(`^${p.camino.replace(/\[[^\]]+\]/g, '([^/]+)')}$`).exec(camino) })).find((p) => p.m);

  /** Lo mismo que `GUION_DE_ARRANQUE` (`app/tema.ts`): lo elegido o, sin nada elegido, claro en la bienvenida y oscuro en lo demás. */
  function ponerTema() {
    guardadoDeLaApp.clear();
    if (sesion.tema) guardadoDeLaApp.set('aios:tema', sesion.tema);
    const claro = (sesion.tema ?? (camino.startsWith('/welcome/activar/') ? 'claro' : 'oscuro')) === 'claro';
    const raizDelTema = document.documentElement;
    raizDelTema.dataset.tema = claro ? 'claro' : 'oscuro';
    raizDelTema.dataset.theme = claro ? 'light' : 'dark';
    raizDelTema.style.colorScheme = claro ? 'light' : 'dark';
  }

  // ── Dibujar ────────────────────────────────────────────────────────────────
  let raiz = null;
  function mostrarError(e) {
    const caja = document.getElementById('app');
    raiz?.unmount();
    raiz = null;
    const pre = document.createElement('pre');
    pre.id = 'paquete-error';
    pre.style.cssText = 'margin:0;padding:32px;min-height:100vh;white-space:pre-wrap;font:14px/1.6 ui-monospace,monospace;color:#ffb4b4;background:#1a0b0e';
    pre.textContent = `La pantalla no se pudo dibujar.\n\n${e?.message ?? e}\n\nCopia este mensaje y pásaselo a tu IA, o deshaz el último cambio.`;
    caja.replaceChildren(pre);
    console.error(e);
  }
  function montar() {
    guardado.poner('pantalla', actual.clave);
    guardado.poner('persona', persona);
    pintarBarra();
    const esta = ++vuelta;
    // Después de este turno: `reload()` se llama desde un manejador de React, y ahí no se puede desmontar.
    setTimeout(() => {
      if (esta !== vuelta) return;
      try {
        ponerTema();
        ponerEstilos();
        raiz?.unmount();
        raiz = null;
        const React = cargar('react');
        const { createRoot } = cargar('react-dom/client');
        const h = React.createElement;
        class Red extends React.Component {
          constructor(p) { super(p); this.state = { e: null }; }
          static getDerivedStateFromError(e) { return { e }; }
          render() { return this.state.e ? null : this.props.children; }
          componentDidCatch(e) { setTimeout(() => mostrarError(e)); }
        }
        const ruta = laPagina();
        const caja = document.createElement('div');
        document.getElementById('app').replaceChildren(caja);
        if (!ruta) throw new Error(`La dirección ${camino} no está en el paquete.`);
        const Pagina = cargar(ruta.archivo).default;
        const adentro = h(Pagina, ruta.parametro ? { [ruta.parametro]: decodeURIComponent(ruta.m[1]) } : {});
        raiz = createRoot(caja);
        raiz.render(h(Red, null, ruta.guardia ? h(cargar('app/guardia.tsx').default, null, adentro) : adentro));
        window.scrollTo(0, 0);
      } catch (e) {
        mostrarError(e);
      }
    });
  }
  function recompilar() {
    modulos.clear();
    try {
      reiniciarDatos();
      montar();
    } catch (e) {
      mostrarError(e);
    }
  }

  // Los enlaces de la aplicación (`/mcp`, `/welcome`, `#personas`) navegan aquí dentro.
  window.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented) return;
    const destino = a.getAttribute('href');
    if (/^(mailto|tel|blob):/.test(destino) || a.hasAttribute('download')) return;
    e.preventDefault();
    if (destino.startsWith('#')) ponerHash(destino);
    else irA(destino);
  });

  // ── La barra de abajo ──────────────────────────────────────────────────────
  const anfitrion = document.createElement('div');
  anfitrion.id = 'paquete-barra';
  document.body.appendChild(anfitrion);
  const barra = anfitrion.attachShadow({ mode: 'open' });
  barra.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font: 13px/1.4 system-ui, sans-serif; }
      /* A la derecha y sin llegar a la barra lateral de la aplicación, que abajo tiene el menú de la cuenta. */
      .pie { position: fixed; z-index: 2147483000; right: 12px; bottom: 12px; max-width: calc(100vw - 24px); display: flex; flex-direction: column; gap: 8px; align-items: flex-end; pointer-events: none; }
      .pie > * { pointer-events: auto; }
      @media (min-width: 700px) { .pie { max-width: calc(100vw - 284px); } }
      .barra { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end;
        padding: 8px 10px; border-radius: 10px; background: #fff; color: #16181d; border: 1px solid #c9ced8; box-shadow: 0 6px 24px rgb(0 0 0 / .35); }
      .barra.cerrada > :not(#plegar) { display: none; }
      select, button, textarea { color: #16181d; background: #fff; border: 1px solid #b8bfcb; border-radius: 6px; padding: 5px 9px; }
      select { max-width: 230px; }
      button { cursor: pointer; } button:hover { background: #eef1f6; } button:disabled { opacity: .45; cursor: default; }
      button.principal { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
      :focus-visible { outline: 2px solid #1d4ed8; outline-offset: 2px; }
      dialog { width: min(720px, calc(100vw - 32px)); border: 1px solid #c9ced8; border-radius: 12px; padding: 20px; color: #16181d; background: #fff; }
      dialog::backdrop { background: rgb(0 0 0 / .55); }
      h2 { font-size: 16px; font-weight: 600; margin: 0 0 6px; } p { margin: 0 0 12px; }
      textarea { width: 100%; height: 260px; font: 12px/1.5 ui-monospace, monospace; resize: vertical; }
      .fila { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
      .error { color: #b42318; white-space: pre-wrap; } .error:empty { display: none; }
      .aviso { background: #16181d; color: #fff; border: 1px solid #4a5160; border-radius: 8px; padding: 8px 14px; }
      .aviso[hidden] { display: none; }
    </style>
    <div class="pie">
    <div class="aviso" role="status" hidden></div>
    <div class="barra" role="toolbar" aria-label="Herramientas del paquete">
      <select id="pantalla" aria-label="Pantalla"></select>
      <select id="persona" aria-label="Quién la mira"></select>
      <button id="copiar" type="button" title="Copia el código de esta pantalla con las reglas, para pegarlo en tu IA">Copiar para la IA</button>
      <button id="pegar" type="button" title="Pega aquí lo que te devolvió tu IA">Pegar cambio</button>
      <button id="deshacer" type="button">Deshacer</button>
      <button id="descargar" type="button" class="principal">Descargar HTML</button>
      <button id="plegar" type="button" aria-label="Ocultar o mostrar la barra">–</button>
    </div>
    </div>
    <dialog aria-labelledby="t">
      <h2 id="t">Pegar cambio</h2>
      <p>Pega la respuesta de tu IA con los bloques completos. Se ve al instante; para conservarlo, usa «Descargar HTML».</p>
      <textarea aria-label="Respuesta de la IA" spellcheck="false"></textarea>
      <p class="error" role="alert"></p>
      <div class="fila"><button id="cancelar" type="button">Cancelar</button><button id="aplicar" type="button" class="principal">Aplicar</button></div>
    </dialog>`;
  const $ = (s) => barra.querySelector(s);
  let reloj;
  function avisar(texto) {
    $('.aviso').textContent = texto;
    $('.aviso').hidden = false;
    clearTimeout(reloj);
    reloj = setTimeout(() => { $('.aviso').hidden = true; }, 5000);
  }
  $('#pantalla').append(...P.pantallas.map((p) => new Option(p.nombre, p.clave)));
  $('#persona').append(...Object.entries(P.personas).map(([k, n]) => new Option(n, k)));

  const historial = [];
  // Lo pegado vive en esta pestaña hasta que se descarga: cerrarla o recargarla sin eso lo pierde.
  const descargados = new Map(originales);
  window.addEventListener('beforeunload', (e) => {
    if ([...bloques].some(([r, b]) => b.texto !== descargados.get(r))) e.preventDefault();
  });
  function pintarBarra() {
    actual = laDeAhora() ?? actual;
    $('#pantalla').value = actual.clave;
    $('#persona').value = persona;
    $('#deshacer').disabled = historial.length === 0;
  }
  $('#pantalla').onchange = (e) => {
    actual = P.pantallas.find((p) => p.clave === e.target.value);
    camino = actual.camino;
    busqueda = '';
    hash = actual.hash ?? '';
    // Cada pantalla se abre con quien la usa, salvo que quien está ya la vea.
    if (!actual.personas.includes(persona)) persona = actual.persona;
    reiniciarDatos();
    montar();
  };
  $('#persona').onchange = (e) => {
    persona = e.target.value;
    // Hay pantallas que no ve todo el mundo: se pasa a una que sí, para que la barra diga lo que se está mirando.
    if (!actual.personas.includes(persona)) {
      actual = P.pantallas.find((p) => p.camino === actual.camino && p.personas.includes(persona)) ?? P.pantallas.find((p) => p.personas.includes(persona));
      camino = actual.camino;
      busqueda = '';
      hash = actual.hash ?? '';
    }
    reiniciarDatos();
    montar();
  };
  const plegar = () => {
    const cerrada = $('.barra').classList.toggle('cerrada');
    $('#plegar').textContent = cerrada ? 'Herramientas' : '–';
  };
  $('#plegar').onclick = plegar;
  // En un ancho de teléfono taparía media pantalla.
  if (window.innerWidth < 700) plegar();
  // Lo último de cada pantalla se tiene que poder desplazar por encima de la barra.
  const espacio = document.head.appendChild(document.createElement('style'));
  new ResizeObserver(() => {
    const alto = $('.barra').classList.contains('cerrada') ? 0 : $('.barra').offsetHeight + 24;
    // En la aplicación no se desplaza la página, sino la columna principal.
    espacio.textContent = alto === 0 ? '' : `.mcp-main::after, .ob-lienzo::after, .bv::after { content: ''; display: block; height: ${alto}px; }`;
  }).observe($('.barra'));

  const enBloque = (ruta) =>
    `<script type="text/plain" data-archivo="${ruta}" data-base="${bloques.get(ruta).base}">\n${bloques.get(ruta).texto.trimEnd()}\n</${'script'}>`;
  $('#copiar').onclick = async () => {
    const rutasDeLaPantalla = actual.archivos.filter((r) => bloques.has(r));
    const texto = [
      P.guia, `\nPANTALLA: ${actual.nombre}\nQUÉ QUIERO CAMBIAR: (escribe aquí tu pedido)\n\nVariables de color y letra disponibles: ${P.variables.join(' ')}\n`, ...rutasDeLaPantalla.map(enBloque),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const t = document.createElement('textarea');
      t.value = texto;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    avisar(`Copiado: ${rutasDeLaPantalla.length} archivos de «${actual.nombre}» (${Math.round(texto.length / 1024)} KB). Pégalo en tu IA y escribe tu pedido.`);
  };

  // Lee los bloques de una respuesta. Un bloque sin cierre llegó cortado: no se aplica nada.
  function leerRespuesta(texto) {
    const t = texto.replace(/\r\n/g, '\n');
    const salida = [];
    const abre = /<script\b([^>]*\bdata-archivo=["']([^"']+)["'][^>]*)>/g;
    for (let m; (m = abre.exec(t)); ) {
      const desde = m.index + m[0].length;
      const cierre = t.indexOf('</' + 'script>', desde);
      const otro = t.slice(desde).search(/<script\b[^>]*\bdata-archivo=/);
      if (cierre === -1 || (otro !== -1 && desde + otro < cierre)) throw new Error(`${m[2]} llegó cortado. Pídele a tu IA que devuelva ese bloque completo.`);
      // Un chat a veces mete las marcas ``` dentro del bloque.
      salida.push([m[2], `${t.slice(desde, cierre).trim().replace(/^```[\w-]*\n/, '').replace(/\n```$/, '').trimEnd()}\n`]);
      abre.lastIndex = cierre;
    }
    if (salida.length === 0) throw new Error('No hay ningún bloque en ese texto. Cada archivo tiene que venir entre <script … data-archivo="…"> y su cierre.');
    for (const [ruta, codigo] of salida) {
      const nuevo = !bloques.has(ruta);
      if (nuevo && !P.carpetas.some((c) => new RegExp(`^${c}/[A-Za-z0-9]+\\.jsx$`).test(ruta))) throw new Error(`${ruta} no se puede cambiar desde aquí.`);
      // Un «resto igual» sólo importa si además falta código: también se usa para rotular una sección.
      const largo = (x) => x.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').replace(/\s/g, '').length;
      if (!nuevo && largo(codigo) < largo(bloques.get(ruta).texto) * 0.98 && P.recortes.some((r) => new RegExp(r, 'i').test(codigo))) {
        throw new Error(`${ruta} trae un «resto igual» en vez del código. Pídele a tu IA el archivo completo.`);
      }
      if (!ruta.endsWith('.css')) {
        try {
          compilar(ruta, codigo);
        } catch (e) {
          throw new Error(`${e.message}\n\nNo se aplicó nada. Pásale este mensaje a tu IA.`);
        }
      }
    }
    return salida;
  }
  $('#pegar').onclick = () => {
    $('.error').textContent = '';
    $('textarea').value = '';
    $('dialog').showModal();
  };
  $('#cancelar').onclick = () => $('dialog').close();
  $('#aplicar').onclick = () => {
    try {
      const cambios = leerRespuesta($('textarea').value);
      const base = [...bloques.values()][0].base;
      historial.push(cambios.map(([r]) => [r, bloques.get(r)?.texto]));
      for (const [r, texto] of cambios) bloques.set(r, { base: bloques.get(r)?.base ?? base, texto });
      $('dialog').close();
      recompilar();
      avisar(`Aplicado: ${cambios.map(([r]) => r.split('/').at(-1)).join(', ')}. Falta «Descargar HTML» para guardarlo.`);
    } catch (e) {
      $('.error').textContent = e.message;
    }
  };
  $('#deshacer').onclick = () => {
    for (const [r, texto] of historial.pop() ?? []) {
      if (texto === undefined) bloques.delete(r);
      else bloques.set(r, { ...bloques.get(r), texto });
    }
    recompilar();
    avisar('Se deshizo el último cambio.');
  };

  function htmlConCambios() {
    let html = PRISTINO;
    const nuevos = [];
    for (const [ruta] of bloques) {
      const abre = html.indexOf(`<script type="text/plain" data-archivo="${ruta}"`);
      if (abre === -1) {
        nuevos.push(enBloque(ruta));
        continue;
      }
      const fin = html.indexOf('</' + 'script>', abre) + 9;
      html = html.slice(0, abre) + enBloque(ruta) + html.slice(fin);
    }
    if (nuevos.length > 0) html = html.replace('<!-- FIN DE LO EDITABLE -->', () => `${nuevos.join('\n\n')}\n\n<!-- FIN DE LO EDITABLE -->`);
    return `<!doctype html>\n${html}\n`;
  }
  $('#descargar').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([htmlConCambios()], { type: 'text/html' }));
    a.download = P.nombre;
    a.click();
    for (const [r, b] of bloques) descargados.set(r, b.texto);
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    const n = [...bloques].filter(([r, b]) => b.texto !== originales.get(r)).length;
    avisar(n === 0 ? 'Descargado, sin cambios respecto del archivo que abriste.' : `Descargado con ${n} archivo(s) cambiados. Ese es el que hay que devolver.`);
  };

  // La mascota de la marca, que en la aplicación registra `app/layout.js`.
  (0, eval)(P.mascota);

  // Para las pruebas del paquete.
  window.__paquete = { P, bloques, ir: (clave, quien) => { if (quien) persona = quien; $('#pantalla').value = clave; $('#pantalla').onchange({ target: { value: clave } }); if (quien && persona !== quien) { persona = quien; reiniciarDatos(); montar(); } }, htmlConCambios, leerRespuesta };

  recompilar();
});
