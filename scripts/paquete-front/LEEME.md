# El paquete del front

Un solo HTML con las pantallas que hoy se ven en producción, para que el equipo de diseño las cambie con su IA sin tocar la aplicación. Lleva el código de verdad y datos inventados; no se conecta a nada.

## Mandarlo

```powershell
git fetch
node scripts/paquete-front/exportar.mjs
```

Deja `docs/paquete-front/front-aria.html`, que es lo que se manda. Sale de `origin/main` (lo que está en producción), no de la carpeta.

Expórtalo de nuevo cada vez que empiece una ronda de cambios: así no trabajan sobre una versión vieja.

## Qué hace el equipo

1. Abre el HTML con doble clic. En la barra de abajo elige la pantalla y quién la mira: el equipo de la plataforma, el administrador de una empresa, un cliente final o un cliente que compró y todavía no llena su Welcome (no tiene menú).
2. «Copiar para la IA»: copia las reglas y el código de esa pantalla. Lo pega en su IA y escribe qué quiere cambiar.
3. «Pegar cambio»: pega la respuesta completa de la IA. Se ve al instante; «Deshacer» vuelve atrás.
4. «Descargar HTML»: ese archivo es el que devuelve.

Si su IA edita archivos (Claude Code, Cursor), puede trabajar directo sobre el HTML.

## Recibirlo

```powershell
node scripts/paquete-front/importar.mjs "ruta\al\front-aria.html"
```

Sólo revisa y dice, archivo por archivo:

- **LISTO**: sólo cambiaron textos, clases, estilos o cajas. Lista los textos nuevos y los que se fueron: conviene leerlos.
- **REVISAR**: cambió algo más, y muestra qué: lo que hace un botón, una condición, un texto que pasó a otro lugar, un estilo que esconde algo, una regla que puede tocar otras pantallas. Un componente nuevo siempre cae aquí.
- **RECHAZADO**: tocó una llamada al servidor, trajo algo de internet, llegó cortado, no compila o no es un archivo editable. No se escribe nunca.

Para escribir los cambios, en una rama:

```powershell
node scripts/paquete-front/importar.mjs "ruta\al\front-aria.html" --aplicar
```

Escribe los LISTOS y corre las pruebas de código que miran el front, antes y después, para mostrar sólo lo que rompió el cambio (unos tres minutos). Con `--con-revisar` escribe también los otros, después de haberlos leído. No hace commit ni sube nada.

Antes de subir faltan dos cosas que el comando no hace: `npm run build` y mirar las pantallas en local.

## Cómo funciona

- El código viaja **sin comentarios**: cuentan historia interna. Al volver, el cambio se aplica sobre el archivo original, que los conserva.
- Cada bloque dice de qué commit salió. Si el archivo cambió aquí mientras tanto, los dos cambios se juntan; si chocan, se rechaza.
- El exportador se niega a armar el paquete si encuentra un correo, un teléfono, una clave o un identificador que no sea de ejemplo. Los nombres que tampoco deben salir se anotan, uno por línea, en `docs/_privado/nombres-que-no-salen.txt`, que no se sube.
- Los comentarios que agregue el equipo no se escriben en el repositorio.
- `motor/` trae lo que el HTML necesita para andar solo: el compilador de JSX (sucrase 3.35.0, licencia MIT), las letras Geist (licencia OFL) y `motor.js`.
- `datos/` son las respuestas inventadas del servidor. Una pantalla que llame a una ruta nueva necesita su dato aquí; si falta, la prueba falla y el HTML lo avisa. Que además tenga la FORMA de hoy no lo mira nadie: al cambiar lo que responde una ruta, cambia su dato.
- Una pantalla nueva se agrega en `pantallas.mjs`: las direcciones en `PAGINAS` y lo que ofrece la barra en `PANTALLAS`. Las del panel llevan la dirección de `lib/panelMcp/menu.ts`.
- El modo claro u oscuro que se elija con el botón se conserva al cambiar de pantalla. Sin elegir, la bienvenida del Welcome abre en claro y lo demás en oscuro, como en la aplicación.

Lo prueba `pruebas/codigo/537-el-paquete-del-front.test.ts`.
