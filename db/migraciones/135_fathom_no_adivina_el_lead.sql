-- 135 · Fathom no adivina el lead: el estado «ambiguo» y el nombre del título como desempate.
--
-- ═════════════════════════════════════════════════════════════════════════════
-- POR QUÉ (decisión del usuario del 2026-12-03)
--
-- Hasta ahora, cuando una llamada de venta casaba con más de un contacto (varios correos de clientes en la reunión, o el
-- mismo correo en dos contactos) y la cita no desempataba, se guardaba en el de alta más reciente con `ambiguo = true`.
-- Es decir, se adivinaba. Una transcripción en el lead equivocado es peor que ninguna: los agentes (Sales Coach, Brief)
-- la leen como de ese lead.
--
-- Ahora (`lib/fathom/guardar.ts` y `lib/fathom/ghl.ts`):
--
--   · desempata también el NOMBRE del título de venta, «{{contact.name}} - ARIA»: gana el único contacto que se llama
--     igual (mismas palabras, sin importar mayúsculas, tildes ni orden). Vale en la base, en GHL y en la cita;
--   · si aun así no queda UNO, la llamada NO se guarda: queda en el estado nuevo `ambiguo`, con los candidatos en el
--     motivo, para mirarla a mano;
--   · si ningún correo está en la base, se buscan en GHL ANTES que la cita (un correo es más seguro que una cita), y
--     la cita sólo vale con el nombre del título.
--
-- Así `ambiguo = true` ya no quiere decir «se guardó adivinando» sino «no se guardó porque había más de uno».
--
-- Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

alter table negocio.recepciones_de_fathom drop constraint if exists recepciones_de_fathom_estado_check;
alter table negocio.recepciones_de_fathom add constraint recepciones_de_fathom_estado_check
  check (estado in ('guardada', 'no_es_venta', 'sin_correo_externo', 'sin_lead', 'ambiguo', 'sin_transcripcion', 'error'));

comment on column negocio.recepciones_de_fathom.estado is
  'guardada (venta con lead y transcripción), no_es_venta (el título no es «<nombre> - ARIA»), sin_correo_externo (ni correo ni cita con el nombre del título), sin_lead (había correo y ningún contacto casó, ni en GHL, ni cita con el nombre), ambiguo (135: quedó más de un contacto posible y no se guardó; los candidatos en el motivo), sin_transcripcion o error.';
comment on column negocio.recepciones_de_fathom.ambiguo is
  'Quedó más de un contacto posible (por correo o por cita) y ni la cita ni el nombre del título desempataron: NO se guardó (135). Antes de la 135 quería decir «se guardó en el de alta más reciente».';
comment on column negocio.recepciones_de_fathom.vinculada_por is
  'Cómo se encontró al lead: correo (un invitado; si casaron varios, desempató la cita o el nombre del título) o cita (su cita a ±12 h y su nombre igual al del título, cuando ningún correo casó ni en la base ni en GHL).';
comment on column negocio.recepciones_de_fathom.titulo_del_calendario is
  'El título del evento de calendario (meeting_title). Es el primero que se mira para reconocer la venta («<nombre> - ARIA»), y su nombre desempata entre contactos.';
comment on column negocio.recepciones_de_fathom.resultado_en_ghl is
  'Qué pasó en GoHighLevel con esta grabación (123): «traido_de_ghl: …» si el lead no estaba en la base y se trajo de GHL por su correo, «no_esta_en_ghl» si tampoco estaba allí, «ambiguo_en_ghl: …» (135) si GHL tenía varios y el nombre del título no eligió uno, «busqueda_fallo: …», «etiqueta_puesta: asistio» o «etiqueta_fallo: …» al etiquetar el contacto, «sin_acceso: …» si no hay token de GHL. Nula = no hizo falta ir a GHL.';
