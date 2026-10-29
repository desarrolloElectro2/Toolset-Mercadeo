import { Head, router } from '@inertiajs/react';
import { inputClass } from '@/components/Campo';
import { IconoPromotoria } from '@/components/Iconos';
import PestanasPromotoria from '@/components/promotoria/PestanasPromotoria';
import SelectBuscable from '@/components/SelectBuscable';
import AppLayout from '@/layouts/AppLayout';
import { url } from '@/lib/url';

interface VisitaCalendario {
    id: number;
    fecha: string;
    jornada: string; // franja horaria ("08:20 - 10:20"), o "Mañana" / "Tarde" en las visitas anteriores
    dependencia: string;
    promotor: string;
    lugar: string;
    observacion: string;
    estado: string;
    programacionId: number;
}

interface Filtros {
    mes: string;
    dependencia: string;
    promotor: string;
}

interface Props {
    mes: string; // "YYYY-MM"
    filtros: Filtros;
    opciones: {
        meses: { valor: string; etiqueta: string }[];
        dependencias: { valor: string; etiqueta: string }[];
        promotores: { cedula: string; nombre: string }[];
    };
    visitas: VisitaCalendario[];
}

const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MAX_POR_DIA = 3;

// Color del chip según la dependencia
const COLORES: Record<string, string> = {
    ELECTROMILLONARIA: 'bg-blue-100 text-blue-800 border-blue-200',
    INTERELEC: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

const dos = (n: number) => String(n).padStart(2, '0');

// "2026-11-03" -> "03/11/2026"
function formatearFecha(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-');
    return `${dia}/${mes}/${anio}`;
}

// "2026-11" + 1 -> "2026-12"
function sumarMes(mes: string, cantidad: number): string {
    const [anio, m] = mes.split('-').map(Number);
    const fecha = new Date(anio, m - 1 + cantidad, 1);
    return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}`;
}

// "2026-11" -> "Noviembre de 2026"
function nombreMes(mes: string): string {
    const [anio, m] = mes.split('-').map(Number);
    const texto = new Date(anio, m - 1, 1).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Celdas del mes empezando en lunes; null = hueco antes del día 1 o después del último día
function celdasDelMes(mes: string): (string | null)[] {
    const [anio, m] = mes.split('-').map(Number);
    const desfase = (new Date(anio, m - 1, 1).getDay() + 6) % 7; // getDay(): 0 = domingo
    const diasMes = new Date(anio, m, 0).getDate();
    const celdas: (string | null)[] = Array(desfase).fill(null);
    for (let d = 1; d <= diasMes; d++) celdas.push(`${mes}-${dos(d)}`);
    while (celdas.length % 7 !== 0) celdas.push(null);
    return celdas;
}

const textoChip = (v: VisitaCalendario) => `${v.jornada} · ${v.promotor} · ${v.lugar}`;
const detalleChip = (v: VisitaCalendario) =>
    `${formatearFecha(v.fecha)} ${v.jornada} · ${v.promotor} · ${v.lugar}${v.observacion ? ` · ${v.observacion}` : ''} · Estado: ${v.estado}`;

export default function Calendario({ mes, filtros, opciones, visitas }: Props) {
    const hoy = new Date();
    const fechaHoy = `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`;

    // El mes consultado puede no tener programaciones (al navegar con ‹ ›): igual debe aparecer en el select
    const meses = opciones.meses.some((m) => m.valor === mes) ? opciones.meses : [{ valor: mes, etiqueta: nombreMes(mes).toUpperCase() }, ...opciones.meses];

    const porDia = visitas.reduce<Record<string, VisitaCalendario[]>>((acc, v) => {
        (acc[v.fecha] ??= []).push(v);
        return acc;
    }, {});

    const filtrar = (cambios: Partial<Filtros>) => {
        const nuevos = { ...filtros, mes, ...cambios };
        // Solo viajan los filtros con valor; el mes siempre
        const params = Object.fromEntries(Object.entries(nuevos).filter(([clave, valor]) => valor !== '' || clave === 'mes'));
        router.get(url('/promotoria/calendario'), params, { preserveState: true, replace: true });
    };

    const botonMes = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:border-blue-300 hover:text-blue-700';

    return (
        <AppLayout titulo="Promotoría › Calendario" icono={<IconoPromotoria />}>
            <Head title="Promotoría · Calendario" />

            <PestanasPromotoria />

            <div className="rounded-lg border border-slate-200 bg-white p-6">
                {/* Filtros */}
                <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_1.5fr]">
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
                        <select value={mes} onChange={(e) => filtrar({ mes: e.target.value })} className={inputClass}>
                            {meses.map((m) => (
                                <option key={m.valor} value={m.valor}>
                                    {m.etiqueta}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Dependencia</label>
                        <select value={filtros.dependencia} onChange={(e) => filtrar({ dependencia: e.target.value })} className={inputClass}>
                            <option value="">TODAS</option>
                            {opciones.dependencias.map((d) => (
                                <option key={d.valor} value={d.valor}>
                                    {d.etiqueta}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Promotor</label>
                        <SelectBuscable
                            opciones={[{ valor: '', etiqueta: 'TODOS' }, ...opciones.promotores.map((p) => ({ valor: p.cedula, etiqueta: p.nombre }))]}
                            valor={filtros.promotor}
                            onChange={(v) => filtrar({ promotor: v })}
                            placeholder="TODOS"
                        />
                    </div>
                </div>

                {/* Navegación entre meses */}
                <div className="mb-3 flex items-center justify-between gap-3">
                    <button type="button" onClick={() => filtrar({ mes: sumarMes(mes, -1) })} className={botonMes} title="Mes anterior">
                        ‹
                    </button>
                    <h2 className="text-lg font-semibold text-blue-800">{nombreMes(mes)}</h2>
                    <button type="button" onClick={() => filtrar({ mes: sumarMes(mes, 1) })} className={botonMes} title="Mes siguiente">
                        ›
                    </button>
                </div>

                {/* Grid del mes (en móvil se desplaza horizontalmente dentro de la tarjeta) */}
                <div className="overflow-x-auto">
                    <div className="grid min-w-[760px] grid-cols-7 border-t border-l border-slate-200">
                        {DIAS_SEMANA.map((d) => (
                            <div key={d} className="border-r border-b border-slate-200 bg-slate-50 py-2 text-center text-xs font-semibold text-slate-500">
                                {d}
                            </div>
                        ))}

                        {celdasDelMes(mes).map((fecha, i) => {
                            if (!fecha) return <div key={`vacio-${i}`} className="min-h-28 border-r border-b border-slate-200 bg-slate-50/50" />;

                            const delDia = porDia[fecha] ?? [];
                            const resto = delDia.slice(MAX_POR_DIA);
                            const esHoy = fecha === fechaHoy;

                            return (
                                <div key={fecha} className={`min-h-28 border-r border-b border-slate-200 p-1.5 ${esHoy ? 'bg-blue-50' : ''}`}>
                                    <p className={`mb-1 text-right text-xs font-semibold ${esHoy ? 'text-blue-700' : 'text-slate-500'}`}>{Number(fecha.slice(8))}</p>
                                    <div className="space-y-1">
                                        {delDia.slice(0, MAX_POR_DIA).map((v) => (
                                            <button
                                                key={v.id}
                                                type="button"
                                                title={detalleChip(v)}
                                                onClick={() => router.visit(url(`/promotoria/${v.programacionId}/editar`))}
                                                className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[11px] leading-tight hover:brightness-95 ${
                                                    COLORES[v.dependencia] ?? 'border-slate-200 bg-slate-100 text-slate-700'
                                                }`}
                                            >
                                                {textoChip(v)}
                                            </button>
                                        ))}
                                        {resto.length > 0 && (
                                            <p className="cursor-default px-1 text-[11px] font-medium text-slate-500" title={resto.map(detalleChip).join('\n')}>
                                                +{resto.length} más
                                            </p>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Convenciones */}
                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                        <span className="h-3 w-3 rounded-full border border-blue-200 bg-blue-100" />
                        Electromillonaria
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="h-3 w-3 rounded-full border border-emerald-200 bg-emerald-100" />
                        Interelec
                    </span>
                </div>
            </div>
        </AppLayout>
    );
}
