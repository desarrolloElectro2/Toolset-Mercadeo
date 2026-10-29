import { Head, Link, router } from '@inertiajs/react';
import { inputClass } from '@/components/Campo';
import { IconoPromotoria } from '@/components/Iconos';
import Paginacion from '@/components/Paginacion';
import PestanasPromotoria from '@/components/promotoria/PestanasPromotoria';
import SelectBuscable from '@/components/SelectBuscable';
import AppLayout from '@/layouts/AppLayout';
import { url } from '@/lib/url';
import { Paginado } from '@/types';

interface PlanFila {
    id: number;
    mes: string;
    dependencia: string;
    promotor: string;
    lugar: string;
    visitas: number;
    desde: string | null;
    hasta: string | null;
    estado: 'ABIERTA' | 'CERRADA';
    cierreFecha: string | null;
    puedeCerrar: boolean;
}

interface Filtros {
    mes: string;
    estado: string;
    promotor: string;
}

interface Props {
    planes: Paginado<PlanFila>;
    filtros: Filtros;
    /** true = ve los planes de todos los promotores (vis_cierre_todos); false = solo los propios */
    todos: boolean;
    opciones: {
        meses: { valor: string; etiqueta: string }[];
        estados: { valor: string; etiqueta: string }[];
        promotores: { cedula: string; nombre: string }[];
    };
}

// "2026-11-03" -> "03/11/2026"; "2026-11-03 17:45" -> "03/11/2026 17:45"
function formatearFecha(fecha: string): string {
    const [dia, hora] = fecha.split(' ');
    const [anio, mes, d] = dia.split('-');
    return `${d}/${mes}/${anio}${hora ? ` ${hora}` : ''}`;
}

const botonAccion = 'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm transition-all duration-150';

export default function Index({ planes, filtros, todos, opciones }: Props) {
    const filtrar = (cambios: Partial<Filtros>) => {
        const nuevos = { ...filtros, ...cambios };
        const params = Object.fromEntries(Object.entries(nuevos).filter(([, valor]) => valor !== ''));
        router.get(url('/promotoria/cierre'), params, { preserveState: true, replace: true });
    };

    return (
        <AppLayout titulo="Promotoría › Cierre plan de trabajo" icono={<IconoPromotoria />}>
            <Head title="Cierre plan de trabajo" />

            <PestanasPromotoria />

            <div className="rounded-lg border border-slate-200 bg-white p-6">
                {!todos && (
                    <p className="mb-4 text-sm text-slate-500">
                        Sus planes de trabajo. Al cerrar uno se pide una foto y la ubicación del dispositivo; un plan cerrado no se puede reabrir.
                    </p>
                )}

                <div className={`mb-4 grid gap-3 sm:items-end ${todos ? 'sm:grid-cols-[1fr_1fr_1.5fr]' : 'sm:max-w-xl sm:grid-cols-2'}`}>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
                        <select value={filtros.mes} onChange={(e) => filtrar({ mes: e.target.value })} className={inputClass}>
                            <option value="">TODOS</option>
                            {opciones.meses.map((m) => (
                                <option key={m.valor} value={m.valor}>
                                    {m.etiqueta}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Estado</label>
                        <select value={filtros.estado} onChange={(e) => filtrar({ estado: e.target.value })} className={inputClass}>
                            <option value="">TODOS</option>
                            {opciones.estados.map((e) => (
                                <option key={e.valor} value={e.valor}>
                                    {e.etiqueta}
                                </option>
                            ))}
                        </select>
                    </div>
                    {todos && (
                        <div>
                            <label className="mb-1 block text-xs font-medium text-slate-500">Promotor</label>
                            <SelectBuscable
                                opciones={[{ valor: '', etiqueta: 'TODOS' }, ...opciones.promotores.map((p) => ({ valor: p.cedula, etiqueta: p.nombre }))]}
                                valor={filtros.promotor}
                                onChange={(v) => filtrar({ promotor: v })}
                                placeholder="TODOS"
                            />
                        </div>
                    )}
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-slate-200 text-left text-slate-500">
                                <th className="py-2 pr-3 font-medium">Plan</th>
                                <th className="py-2 pr-3 font-medium">Mes</th>
                                {todos && <th className="py-2 pr-3 font-medium">Promotor</th>}
                                <th className="py-2 pr-3 font-medium">Dependencia</th>
                                <th className="py-2 pr-3 font-medium">Agencia / zonas</th>
                                <th className="py-2 pr-3 font-medium">Visitas</th>
                                <th className="py-2 pr-3 font-medium">Estado</th>
                                <th className="py-2"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {planes.data.map((p) => (
                                <tr key={p.id} className="border-b border-slate-100 align-top last:border-0 hover:bg-slate-50/60">
                                    <td className="py-3 pr-3 font-medium text-slate-700">#{p.id}</td>
                                    <td className="py-3 pr-3 whitespace-nowrap text-slate-700">{p.mes}</td>
                                    {todos && <td className="py-3 pr-3 text-slate-700">{p.promotor}</td>}
                                    <td className="py-3 pr-3 text-slate-600">{p.dependencia}</td>
                                    <td className="py-3 pr-3 text-slate-700">{p.lugar}</td>
                                    <td className="py-3 pr-3 text-slate-600">
                                        {p.visitas}
                                        {p.desde && p.hasta && (
                                            <span className="block text-xs text-slate-400">
                                                {formatearFecha(p.desde)} – {formatearFecha(p.hasta)}
                                            </span>
                                        )}
                                    </td>
                                    <td className="py-3 pr-3">
                                        {p.estado === 'CERRADA' ? (
                                            <>
                                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Cerrado</span>
                                                {p.cierreFecha && <span className="mt-1 block text-xs text-slate-400">{formatearFecha(p.cierreFecha)}</span>}
                                            </>
                                        ) : (
                                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">Abierto</span>
                                        )}
                                    </td>
                                    <td className="py-3">
                                        <div className="flex justify-end">
                                            {p.puedeCerrar ? (
                                                <Link
                                                    href={url(`/promotoria/cierre/${p.id}`)}
                                                    className={`${botonAccion} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`}
                                                >
                                                    Cerrar plan
                                                </Link>
                                            ) : (
                                                <Link
                                                    href={url(`/promotoria/cierre/${p.id}`)}
                                                    className={`${botonAccion} border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100`}
                                                >
                                                    Ver
                                                </Link>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {planes.data.length === 0 && (
                    <div className="flex flex-col items-center py-10 text-center">
                        <div className="mb-3 text-slate-300">
                            <IconoPromotoria tamano={40} />
                        </div>
                        <p className="text-sm text-slate-400">{todos ? 'No hay planes de trabajo con estos filtros.' : 'No tiene planes de trabajo con estos filtros.'}</p>
                    </div>
                )}

                <Paginacion datos={planes} />
            </div>
        </AppLayout>
    );
}
