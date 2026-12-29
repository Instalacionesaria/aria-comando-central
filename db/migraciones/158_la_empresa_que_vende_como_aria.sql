-- ═════════════════════════════════════════════════════════════════════════════
-- 158 · LA EMPRESA DE NIVEL 2 QUE VENDE CON LA MARCA ARIA (2026-12-29)
--
-- Decisión del usuario del 2026-12-29: ARIA va a tener su propia empresa de nivel 2, para atender a clientes finales a su
-- nombre. Las demás empresas de nivel 2 siguen sin poder nombrar a ARIA (148).
--
--   · identidad.organizaciones.vende_como_aria: falso para todas. No tiene botón ni ruta: es una sola empresa, y marcar otra
--     por error pondría la marca de ARIA en las fichas de un tercero. Se marca a mano, como postgres.
--   · agentes._nombra_a_aria: a la marcada se le permite «ARIA IA» en sus fichas (Sales Assistant, Sales Coach y Brief).
--     Le sigue rechazando «Comando Central», que es la herramienta, y «Accelerator», que es el programa para agencias y no lo
--     que esta empresa vende. Lo que se guarda por secciones (Research, Estratega, Funnel Builder y Copywriter) no cambia: es
--     del negocio del cliente y no lleva la marca de quien le vendió.
--
-- Para ARIA (la principal) y para las demás empresas el resultado es el mismo de antes.
-- ═════════════════════════════════════════════════════════════════════════════

alter table identidad.organizaciones
  add column if not exists vende_como_aria boolean not null default false;

comment on column identidad.organizaciones.vende_como_aria is
  'La empresa de nivel 2 de ARIA: sus fichas pueden decir «ARIA IA» (158). Se marca a mano; ninguna pantalla la escribe.';

create or replace function agentes._nombra_a_aria(p_org uuid, p_contenido text, p_solo_la_marca boolean default false) returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog, identidad, pg_temp
as $$
declare
  v_principal boolean;
  v_como_aria boolean;
  v_texto     text;
  v_palabras  text;
begin
  select o.es_principal, o.vende_como_aria into v_principal, v_como_aria from identidad.organizaciones o where o.id = p_org;
  -- Sin poder leer la organización no se bloquea a nadie: la limpieza de arriba ya corrió.
  if coalesce(v_principal, true) then
    return '[]'::jsonb;
  end if;
  -- Lo que se lee: sin etiquetas ni comentarios (una clase o un enlace no son texto).
  v_texto := regexp_replace(regexp_replace(coalesce(p_contenido, ''), '<!--.*?-->', ' ', 'g'), '<[^>]*>', ' ', 'g');
  select string_agg(distinct '«' || m[1] || '»', ', ') into v_palabras
    from regexp_matches(v_texto, case
      when p_solo_la_marca then '\m(ARIA[[:space:]]+IA|Comando[[:space:]]+Central|ARIA[[:space:]]+Accelerator)\M'
      when v_como_aria then '\m(Comando[[:space:]]+Central|(?:ARIA[[:space:]]+)?Accelerator)\M'
      else '\m(ARIA[[:space:]]+IA|Comando[[:space:]]+Central|(?:ARIA[[:space:]]+)?Accelerator)\M' end, 'gi') m;
  if v_palabras is null then
    return '[]'::jsonb;
  end if;
  if v_como_aria and not p_solo_la_marca then
    return jsonb_build_array(format(
      'la ficha nombra %s, y esta empresa vende con la marca ARIA IA pero no el programa para agencias: escribe «la oferta», «el servicio» o «ARIA IA» en su lugar', v_palabras));
  end if;
  return jsonb_build_array(format(
    'la ficha nombra %s, y esta empresa no es ARIA: escribe «la oferta», «el servicio» o «el equipo» en su lugar (no hace falta el nombre de la empresa)', v_palabras));
end $$;
comment on function agentes._nombra_a_aria(uuid, text, boolean) is
  'Los errores de una ficha que nombra a ARIA o su oferta en una organización que no es la principal; vacío para ARIA (148). La que vende como ARIA puede decir «ARIA IA» en sus fichas (158).';

-- create or replace conserva dueño y permisos; se repiten por si la función se creara de cero.
revoke all on function agentes._nombra_a_aria(uuid, text, boolean) from public;
grant execute on function agentes._nombra_a_aria(uuid, text, boolean) to app_inquilino, agente_mcp;
