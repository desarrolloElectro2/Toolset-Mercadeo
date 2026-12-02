import { Link } from '@inertiajs/react';
import { useCallback, useEffect, useState } from 'react';
import EstadoActividad from '@/components/actividades/EstadoActividad';
import { IconoAlertas } from '@/components/Iconos';
import Modal from '@/components/Modal';
import { url } from '@/lib/url';
import { EstadoCatalogo } from '@/types/actividades';

interface Alerta {
    id: number;
    fecha: string;
    /** Días hasta la fecha: negativo = días de retraso, 0 = hoy */
    dias: number;
    agencia: string;
    municipio: string;
    tipo: string;
    estado: string;
    /** Lo que le falta: sin presupuesto, presupuesto sin autorizar, sin iniciar, sin finalizar… */
    pendiente: string;
}

interface Grupo {
    total: number;
    filas: Alerta[];
}

interface DatosAlertas {
    dias: number;
    estados: EstadoCatalogo[];
    vencidas: Grupo;
    hoy: Grupo;
    proximas: Grupo;
}

// "2026-10-02" -> "02/10/2026 · viernes"
function formatearFecha(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    const diaSemana = new Date(anio, mes - 1, dia).toLocaleDateString('es-CO', { weekday: 'long' });
    return `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${anio} · ${diaSemana}`;
}

function textoDias(dias: number): string {
    if (dias === 0) return 'Hoy';
    if (dias === 1) return 'Mañana';
    if (dias > 1) return `En ${dias} días`;
    return dias === -1 ? 'Venció ayer' : `Vencida hace ${-dias} días`;
}

const SECCIONES: { clave: 'vencidas' | 'hoy' | 'proximas'; titulo: (dias: number) => string; color: string; punto: string }[] = [
    { clave: 'vencidas', titulo: () => 'Vencidas sin finalizar', color: 'text-red-700', punto: 'bg-red-500' },
    { clave: 'hoy', titulo: () => 'Para hoy', color: 'text-amber-700', punto: 'bg-amber-500' },
    { clave: 'proximas', titulo: (dias) => `Próximos ${dias} días`, color: 'text-blue-700', punto: 'bg-blue-500' },
];

/**
 * Botón de alertas del módulo Actividades: el número es la cantidad de actividades pendientes
 * (sin finalizar ni anular) vencidas, de hoy o de los próximos días; el modal las lista con lo que les falta.
 */
export default function AlertasActividades() {
    const [datos, setDatos] = useState<DatosAlertas | null>(null);
    const [error, setError] = useState(false);
    const [abierto, setAbierto] = useState(false);

    const cargar = useCallback(() => {
        setError(false);
        fetch(url('/actividades/alertas'), { headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } })
            .then((r) => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.json();
            })
            .then(setDatos)
            .catch(() => setError(true));
    }, []);

    useEffect(cargar, [cargar]);

    const abrir = () => {
        setAbierto(true);
        cargar(); // al abrir se actualiza por si algo cambió
    };

    const total = datos ? datos.vencidas.total + datos.hoy.total + datos.proximas.total : 0;
    const hayVencidas = (datos?.vencidas.total ?? 0) > 0;

    return (
        <>
            <button
                type="button"
                onClick={abrir}
                title="Actividades vencidas y próximas a vencer"
                className={`relative inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                    hayVencidas
                        ? 'border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'
                }`}
            >
                <IconoAlertas />
                Alertas
                {total > 0 && (
                    <span
                        className={`ml-0.5 min-w-5 rounded-full px-1.5 py-0.5 text-center text-xs leading-none font-bold text-white ${hayVencidas ? 'bg-red-600' : 'bg-blue-600'}`}
                    >
                        {total > 99 ? '99+' : total}
                    </span>
                )}
            </button>

            <Modal abierto={abierto} titulo="Alertas de actividades" onCerrar={() => setAbierto(false)} ancho="max-w-3xl">
                <div className="-mx-6 -my-6 max-h-[70vh] overflow-y-auto px-6 py-5">
                    {error ? (
                        <p className="py-6 text-center text-sm text-red-600">No se pudieron cargar las alertas. Intente de nuevo.</p>
                    ) : !datos ? (
                        <p className="py-6 text-center text-sm text-slate-400">Cargando…</p>
                    ) : total === 0 ? (
                        <p className="py-6 text-center text-sm text-slate-500">
                            No hay actividades vencidas ni próximas a vencer en los próximos {datos.dias} días.
                        </p>
                    ) : (
                        <div className="space-y-5">
                            <p className="text-xs text-slate-500">Actividades sin finalizar ni anular. Haga clic en una para abrirla.</p>
                            {SECCIONES.map((s) => {
                                const grupo = datos[s.clave];
                                if (grupo.total === 0) return null;
                                return (
                                    <section key={s.clave}>
                                        <h4 className={`mb-2 flex items-center gap-2 text-sm font-semibold ${s.color}`}>
                                            <span className={`h-2 w-2 rounded-full ${s.punto}`} />
                                            {s.titulo(datos.dias)} ({grupo.total})
                                        </h4>
                                        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                                            {grupo.filas.map((a) => (
                                                <li key={a.id}>
                                                    <Link
                                                        href={url(`/actividades/${a.id}/editar`)}
                                                        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 hover:bg-slate-50"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <p className="truncate text-sm font-medium text-slate-800">
                                                                #{a.id} · {a.tipo}
                                                            </p>
                                                            <p className="truncate text-xs text-slate-500">
                                                                {a.agencia} · {a.municipio}
                                                            </p>
                                                        </div>
                                                        <div className="text-right">
                                                            <p className="text-xs text-slate-600 capitalize">{formatearFecha(a.fecha)}</p>
                                                            <p className={`text-xs font-semibold ${s.color}`}>{textoDias(a.dias)}</p>
                                                        </div>
                                                        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-44 sm:justify-end">
                                                            <EstadoActividad estado={a.estado} estados={datos.estados} />
                                                            <span className="text-xs text-slate-500">{a.pendiente}</span>
                                                        </div>
                                                    </Link>
                                                </li>
                                            ))}
                                        </ul>
                                        {grupo.total > grupo.filas.length && (
                                            <p className="mt-1 text-xs text-slate-400">
                                                Se muestran {grupo.filas.length} de {grupo.total}.
                                            </p>
                                        )}
                                    </section>
                                );
                            })}
                        </div>
                    )}
                </div>
            </Modal>
        </>
    );
}
