/**
 * Estado compartido entre las islas (navegador). Nunca se escribe durante el render
 * del servidor: cada isla recibe su foto inicial por props y la vuelca acá en un efecto.
 */
import { atom } from 'nanostores';
import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import { actions, isActionError } from 'astro:actions';
import type { Caja, Panel, Ticket } from '../lib/tipos';
import type { PagoAbono } from './tickets/Impresos';

export const $panel = atom<Panel | null>(null);
export const $offset = atom(0); // hora del servidor − hora del dispositivo
export const $ahora = atom(Date.now());
/** false mientras no se llega al servidor (se cortó internet): la cabecera lo muestra fijo hasta que vuelve */
export const $conectado = atom(true);

export type Hoja =
  | { tipo: 'ticket'; id: number }
  | { tipo: 'buscar' }
  | { tipo: 'mas' }
  | { tipo: 'anular'; id: number }
  | { tipo: 'revisar'; id: number; patente: string }
  | { tipo: 'movimiento'; mov: 'gasto' | 'retiro' | 'ingreso' }
  | { tipo: 'cerrarCaja' }
  | { tipo: 'reiniciar' }
  | { tipo: 'abonado'; id: number | null } // alta (null) o edición
  | { tipo: 'cuota'; id: number }
  // Ficha que se abre al tocar un cobro de la caja: por ticket o por abonado (cuota)
  | { tipo: 'ficha'; ticketId?: number; abonadoId?: number }
  // Sin cargo: desde un ingreso por confirmar (lecturaId), desde un ticket ya emitido (ticketId) o desde el ingreso manual (solo patente)
  | { tipo: 'sinCargo'; patente: string; lecturaId?: number; ticketId?: number }
  | { tipo: 'comprobante'; titulo: string; sub?: string; doc: Documento };

export type Documento =
  | { tipo: 'ingreso'; ticket: Ticket }
  | { tipo: 'cobro'; ticket: Ticket }
  | { tipo: 'cierre'; caja: Caja }
  | { tipo: 'abono'; pago: PagoAbono };

export const $hoja = atom<Hoja | null>(null);
export const $imprimir = atom<{ doc: Documento; n: number } | null>(null);
export const $seleccion = atom<number | null>(null); // ticket elegido en el panel lateral (pantallas grandes)

export interface Aviso {
  id: number;
  texto: string;
  tono: 'ok' | 'warn' | 'error';
}
export const $avisos = atom<Aviso[]>([]);
let nAviso = 0;
export function avisar(texto: string, tono: Aviso['tono'] = 'ok') {
  const id = ++nAviso;
  $avisos.set([{ id, texto, tono }]);
  setTimeout(() => $avisos.set($avisos.get().filter((a) => a.id !== id)), 3800);
}

export function fijarPanel(p: Panel) {
  $offset.set(p.ahora - Date.now());
  $ahora.set(p.ahora);
  $panel.set(p);
}

/**
 * true recién después de hidratar. Cada isla hidrata por separado: si una tarda (PC lenta) y mientras tanto
 * otra ya actualizó el panel, su primer render tiene que seguir siendo igual al HTML del servidor.
 * Si no, React descarta el HTML y lo rehace (y los botones no responden durante ese momento).
 */
function useHidratado() {
  const [listo, setListo] = useState(false);
  useEffect(() => setListo(true), []);
  return listo;
}

/** Devuelve el panel vivo; en el primer render (y en el servidor) usa la foto inicial. */
export function usePanel(inicial: Panel): Panel {
  const vivo = useStore($panel);
  const listo = useHidratado();
  useEffect(() => {
    const actual = $panel.get();
    if (!actual || actual.ahora < inicial.ahora) fijarPanel(inicial);
    iniciarRelojYSondeo();
  }, [inicial]);
  return listo ? (vivo ?? inicial) : inicial;
}

/** Hora actual según el servidor, actualizada cada segundo. */
export function useAhora(inicial: number) {
  const a = useStore($ahora);
  const listo = useHidratado();
  return listo && $panel.get() ? a : inicial;
}

let iniciado = false;
function iniciarRelojYSondeo() {
  if (iniciado || typeof window === 'undefined') return;
  iniciado = true;
  setInterval(() => $ahora.set(Date.now() + $offset.get()), 1000);
  // Refresca los datos cada 5 s (si la pestaña está visible) y al volver a la app:
  // así los ingresos que lee la cámara aparecen enseguida en la cabina
  setInterval(() => document.visibilityState === 'visible' && refrescar(), 5_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refrescar());
}

let refrescando = false;
export async function refrescar() {
  if (refrescando) return;
  refrescando = true;
  try {
    const { data, error } = await actions.panel();
    $conectado.set(!!data || !!error?.status);
    if (data) fijarPanel(data);
    else if (error?.code === 'UNAUTHORIZED') location.href = '/login';
  } catch {
    $conectado.set(false);
  } finally {
    refrescando = false;
  }
}

/**
 * Ejecuta una acción, muestra el error si lo hay y actualiza el panel con lo que devuelve.
 * Devuelve los datos o null.
 */
export async function ejecutar<T>(llamada: Promise<{ data?: T; error?: unknown }>): Promise<T | null> {
  try {
    const { data, error } = await llamada;
    $conectado.set(true);
    if (error) {
      if (isActionError(error)) {
        if (error.code === 'UNAUTHORIZED') {
          location.href = '/login';
          return null;
        }
        avisar(error.code === 'BAD_REQUEST' && 'fields' in error ? 'Revisá los datos ingresados.' : error.message, 'error');
      } else avisar('No se pudo completar la operación.', 'error');
      return null;
    }
    const d = data as T & { panel?: Panel };
    if (d && typeof d === 'object' && 'panel' in d && d.panel) fijarPanel(d.panel);
    return data as T;
  } catch {
    $conectado.set(false);
    avisar('Sin conexión. Revisá internet e intentá de nuevo.', 'error');
    return null;
  }
}

export function imprimir(doc: Documento) {
  $imprimir.set({ doc, n: Date.now() });
}

/** Abre el detalle de un ticket: panel lateral en pantallas grandes (en Playa), hoja en el resto. */
export function abrirTicket(id: number) {
  if (window.matchMedia('(min-width: 1024px)').matches) {
    if (location.pathname !== '/playa') {
      location.href = `/playa?t=${id}`;
      return;
    }
    $hoja.set(null);
    $seleccion.set(id);
    return;
  }
  $hoja.set({ tipo: 'ticket', id });
}
