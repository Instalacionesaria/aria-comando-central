// Lo que siembran las pruebas del rediseño del panel (2026-12-31): empresas, personas, leads y corridas, y cómo se borran.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { unaFila } from './conexiones.ts';
import { sesionDe } from './closer.ts';

export interface EmpresaDePrueba {
  org: string;
  cuenta: string;
}

export function sembrador(admin: () => Client, marca: string) {
  const orgs: string[] = [];
  const personas: string[] = [];
  const leads: string[] = [];
  const uno = async <T extends object>(q: string, v: unknown[] = []): Promise<T> => {
    const f = await unaFila<T>(admin(), q, v);
    assert.ok(f, q);
    return f;
  };
  return {
    uno,
    async empresa(slug: string): Promise<EmpresaDePrueba> {
      const { id: org } = await uno<{ id: string }>(`insert into identidad.organizaciones (nombre, slug, zona_horaria) values ($1, $1, 'America/Lima') returning id`, [`${slug}-${marca}`]);
      orgs.push(org);
      return { org, cuenta: (await uno<{ id: string }>(`select id from identidad.cuentas where org_id = $1 and es_por_omision`, [org])).id };
    },
    principal: () => uno<EmpresaDePrueba>(`select o.id as org, c.id as cuenta from identidad.organizaciones o join identidad.cuentas c on c.org_id = o.id and c.es_por_omision where o.es_principal`),
    /** La cuenta de un cliente y, con `contacto`, su compra. */
    async cliente(e: EmpresaDePrueba, nombre: string, contacto: string | null): Promise<string> {
      const { id } = await uno<{ id: string }>(`insert into identidad.cuentas (org_id, nombre, slug, zona_horaria) values ($1, $2, $3, 'America/Lima') returning id`, [e.org, nombre, `c-${randomUUID().slice(0, 8)}`]);
      if (contacto) await admin().query(`insert into identidad.compradores (org_id, cuenta_id, cuenta_vendedora_id, contacto_id) values ($1, $2, $3, $4)`, [e.org, id, e.cuenta, contacto]);
      return id;
    },
    /** El token de una persona nueva. Con `cuentas`, limitada a ellas. */
    async persona(org: string, rol: string, cuentas: string[] = []): Promise<string> {
      const { id } = await uno<{ id: string }>(`insert into identidad.usuarios (org_id, nombre, limitado_a_cuentas) values ($1, $2, $3) returning id`, [org, `Persona ${marca}`, cuentas.length > 0]);
      personas.push(id);
      await admin().query(`insert into identidad.usuarios_roles (usuario_id, rol_id) select $1, id from identidad.roles where clave = $2 and org_id is null`, [id, rol]);
      if (cuentas.length) await admin().query(`insert into identidad.usuarios_secciones (usuario_id, seccion) values ($1, 'mcp')`, [id]);
      for (const c of cuentas) await admin().query(`insert into identidad.usuarios_cuentas (org_id, usuario_id, cuenta_id) values ($1, $2, $3)`, [org, id, c]);
      return sesionDe(id);
    },
    async lead(e: EmpresaDePrueba, nombre: string, email: string | null = null): Promise<string> {
      const { id } = await uno<{ id: string }>(`insert into negocio.contactos (org_id, cuenta_id, ghl_contact_id, nombre, email, alta_en_el_crm) values ($1, $2, $3, $4, $5, now() - interval '3 days') returning id`, [e.org, e.cuenta, `pn${randomUUID().slice(0, 13)}`, nombre, email]);
      leads.push(id);
      return id;
    },
    /** Una corrida. Con `columna`, queda como lo vigente de ese agente para el lead. */
    async corrida(e: EmpresaDePrueba, contacto: string, agente: string, o: { estado?: string; hace?: string; sujeto?: string; columna?: string; salida?: unknown; error?: string } = {}): Promise<string> {
      const estado = o.estado ?? 'lista';
      const { id } = await uno<{ id: string }>(
        `insert into negocio.corridas_de_agente (org_id, cuenta_id, agente, sujeto_clave, clave_de_idempotencia, entrada_huella, contacto_id, estado, abierta_el, terminada_el, ultimo_error, salida)
         values ($1, $2, $3, $4, $5, 'h', $6, $7::text, now() - $8::interval, case when $7::text = 'abierta' then null else now() end, $9, $10::jsonb) returning id`,
        [e.org, e.cuenta, agente, o.sujeto ?? `contacto:${contacto}`, `pn:${randomUUID()}`, contacto, estado, o.hace ?? '1 hour', o.error ?? null, estado === 'lista' ? JSON.stringify(o.salida ?? { html: '<p>f</p>', ...(o.columna ? { columna: o.columna } : {}) }) : null],
      );
      if (o.columna) {
        await admin().query(
          `insert into negocio.respuestas_de_los_agentes (org_id, cuenta_id, contacto_id, ${o.columna}, procedencia) values ($1, $2, $3, '<p>f</p>', jsonb_build_object($4::text, jsonb_build_object('corrida_id', $5::text)))
           on conflict (org_id, cuenta_id, contacto_id) do update set ${o.columna} = excluded.${o.columna}, procedencia = negocio.respuestas_de_los_agentes.procedencia || excluded.procedencia`,
          [e.org, e.cuenta, contacto, o.columna, id],
        );
      }
      return id;
    },
    async limpiar(): Promise<void> {
      const n = ['corridas_de_agente', 'citas', 'formularios_de_cliente', 'onboardings', 'pedidos_a_los_agentes', 'respuestas_de_los_agentes'];
      await admin().query(`delete from identidad.empresas_compradoras where contacto_id = any($1::uuid[]) or org_id = any($2::uuid[])`, [leads, orgs]);
      for (const x of n) await admin().query(`delete from negocio.${x} where contacto_id = any($1::uuid[])`, [leads]);
      await admin().query(`delete from negocio.contactos where id = any($1::uuid[]) or org_id = any($2::uuid[])`, [leads, orgs]);
      const deQuien = `(select id from identidad.usuarios where id = any($1::uuid[]) or org_id = any($2::uuid[]))`;
      for (const x of ['sesiones', 'usuarios_roles', 'usuarios_secciones', 'usuarios_cuentas']) await admin().query(`delete from identidad.${x} where usuario_id in ${deQuien}`, [personas, orgs]);
      await admin().query(`delete from identidad.usuarios where id = any($1::uuid[]) or org_id = any($2::uuid[])`, [personas, orgs]);
      await admin().query(`delete from identidad.organizaciones where id = any($1::uuid[])`, [orgs]);
    },
  };
}
