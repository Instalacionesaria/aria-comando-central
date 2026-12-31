-- 160 · Pedir otra versión del Research y de la Estrategia (rediseño del panel, V6, 2026-12-31).
--
-- Los pedidos de una persona a un agente viven en `negocio.pedidos_a_los_agentes` (155), que hasta hoy era sólo del Funnel
-- Builder y del Copywriter. El Research y el Estratega suman el suyo: `version`, el documento entero otra vez, con una nota. No
-- lleva secciones: no se elige una pieza.
--
-- Cambia sólo qué tipos se aceptan. Va ANTES que el código; el de antes no escribe ese tipo. Reaplicable.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
declare
  v_nombre text;
begin
  -- Por lo que dice y no por su nombre: la 155 no se lo puso, y con otro nombre quedarían las dos y seguiría rechazando.
  for v_nombre in
    select conname from pg_constraint
     where conrelid = 'negocio.pedidos_a_los_agentes'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%''anuncios_nuevos''%'
  loop
    execute format('alter table negocio.pedidos_a_los_agentes drop constraint %I', v_nombre);
  end loop;
end $$;

alter table negocio.pedidos_a_los_agentes drop constraint if exists pedidos_a_los_agentes_tipo_check;
alter table negocio.pedidos_a_los_agentes
  add constraint pedidos_a_los_agentes_tipo_check check (tipo in ('siguiente', 'cambios', 'anuncios_nuevos', 'version'));

comment on table negocio.pedidos_a_los_agentes is
  'Cada arranque del Funnel Builder y del Copywriter (155): el que deja la cadena al terminar el agente anterior, y los cambios o anuncios nuevos que pide una persona desde Comando Central. Y otra versión del Research o de la Estrategia, que pide una persona (160). De la fila sale la clave de la corrida.';
