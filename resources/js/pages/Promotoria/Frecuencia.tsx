import { Head, router } from '@inertiajs/react';
import { Fragment } from 'react';
import { inputClass } from '@/components/Campo';
import { IconoPromotoria } from '@/components/Iconos';
import PestanasPromotoria from '@/components/promotoria/PestanasPromotoria';
import SelectBuscable from '@/components/SelectBuscable';
import AppLayout from '@/layouts/AppLayout';
import { url } from '@/lib/url';

interface VisitaReporte {
    id: number;
    fecha: string;
    periodo: 'MANANA' | 'TARDE';
    jornada: string; // franja horaria ("08:20 - 10:20"), o "Mañana" / "Tarde" en las visitas anteriores
    promotor: string;
    marca: string;
    lugar: string;
    satelite: boolean;
    observacion: string;
}

interface MarcaReporte {
    marca: string;
    visitas: number;
    porcentaje: number;
    promotores: { nombre: string; visitas: number }[];
}

interface Filtros {
    mes: string;
    regional: string;
    agencia: string;
}

interface Props {
    filtros: Filtros;
    opciones: {
        meses: { valor: string; etiqueta: string }[];
        regionales: string[];
        agencias: { codigo: string; nombre: string }[];
    };
    reporte: {
        agencia: string;
        mesEtiqueta: string;
        totalVisitas: number;
        marcas: MarcaReporte[];
        visitas: VisitaReporte[];
    } | null;
}

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const PERIODOS: { valor: VisitaReporte['periodo']; etiqueta: string }[] = [
    { valor: 'MANANA', etiqueta: 'Mañana' },
    { valor: 'TARDE', etiqueta: 'Tarde' },
];

const dos = (n: number) => String(n).padStart(2, '0');

// Semanas del mes empezando en lunes; null = día de otro mes
function semanasDelMes(mes: string): (string | null)[][] {
    const [anio, m] = mes.split('-').map(Number);
    const desfase = (new Date(anio, m - 1, 1).getDay() + 6) % 7; // getDay(): 0 = domingo
    const diasMes = new Date(anio, m, 0).getDate();
    const celdas: (string | null)[] = Array(desfase).fill(null);
    for (let d = 1; d <= diasMes; d++) celdas.push(`${mes}-${dos(d)}`);
    while (celdas.length % 7 !== 0) celdas.push(null);

    const semanas: (string | null)[][] = [];
    for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7));
    return semanas;
}

const formatoPorcentaje = (n: number) => `${n.toLocaleString('es-CO', { maximumFractionDigits: 1 })}%`;

const detalleVisita = (v: VisitaReporte) =>
    `${v.jornada} · ${v.promotor} · ${v.marca}${v.satelite ? ` · ${v.lugar}` : ''}${v.observacion ? ` · ${v.observacion}` : ''}`;

export default function Frecuencia({ filtros, opciones, reporte }: Props) {
    const filtrar = (cambios: Partial<Filtros>) => {
        const nuevos = { ...filtros, ...cambios };
        // Al cambiar de regional se vuelve a escoger la agencia
        if (cambios.regional !== undefined) nuevos.agencia = '';
        const params = Object.fromEntries(Object.entries(nuevos).filter(([, valor]) => valor !== ''));
        router.get(url('/promotoria/frecuencia'), params, { preserveState: true, replace: true });
    };

    const porCelda = (reporte?.visitas ?? []).reduce<Record<string, VisitaReporte[]>>((acc, v) => {
        (acc[`${v.fecha}|${v.periodo}`] ??= []).push(v);
        return acc;
    }, {});

    const celda = 'border border-slate-200 px-2 py-1';

    return (
        <AppLayout titulo="Promotoría › Frecuencia de visitas" icono={<IconoPromotoria />}>
            <Head title="Promotoría · Frecuencia de visitas" />

            <PestanasPromotoria />

            <div className="rounded-lg border border-slate-200 bg-white p-6">
                {/* Filtros */}
                <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_1.5fr]">
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
                        <select value={filtros.mes} onChange={(e) => filtrar({ mes: e.target.value })} className={inputClass}>
                            {opciones.meses.map((m) => (
                                <option key={m.valor} value={m.valor}>
                                    {m.etiqueta}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Regional</label>
                        <select value={filtros.regional} onChange={(e) => filtrar({ regional: e.target.value })} className={inputClass}>
                            <option value="">SELECCIONE</option>
                            {opciones.regionales.map((r) => (
                                <option key={r} value={r}>
                                    {r}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-slate-500">Agencia</label>
                        <SelectBuscable
                            opciones={opciones.agencias.map((a) => ({ valor: a.codigo, etiqueta: a.nombre }))}
                            valor={filtros.agencia}
                            onChange={(v) => filtrar({ agencia: v })}
                            disabled={filtros.regional === ''}
                        />
                    </div>
                </div>

                {!reporte ? (
                    <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                        Seleccione la regional y la agencia para ver la frecuencia de visitas de los promotores.
                    </p>
                ) : (
                    <>
                        <h2 className="mb-3 text-lg font-semibold text-blue-800">
                            {reporte.agencia} · {reporte.mesEtiqueta}
                        </h2>

                        <div className="grid gap-6 xl:grid-cols-[1fr_auto]">
                            {/* Calendario del mes: quién estuvo cada día en la mañana y en la tarde */}
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[760px] border-collapse text-xs">
                                    <thead>
                                        <tr className="bg-slate-100 text-slate-700">
                                            <th className={`${celda} w-20`}>Jornada</th>
                                            {DIAS_SEMANA.map((d) => (
                                                <th key={d} className={celda}>
                                                    {d}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {semanasDelMes(filtros.mes).map((semana, i) => (
                                            <Fragment key={i}>
                                                <tr className="bg-blue-50 font-semibold text-blue-800">
                                                    <td className={celda} />
                                                    {semana.map((fecha, j) => (
                                                        <td key={j} className={`${celda} text-center`}>
                                                            {fecha ? Number(fecha.slice(8)) : ''}
                                                        </td>
                                                    ))}
                                                </tr>
                                                {PERIODOS.map((p) => (
                                                    <tr key={p.valor}>
                                                        <td className={`${celda} font-medium text-slate-600`}>{p.etiqueta}</td>
                                                        {semana.map((fecha, j) => (
                                                            <td key={j} className={`${celda} align-top ${fecha ? '' : 'bg-slate-50'}`}>
                                                                {fecha &&
                                                                    (porCelda[`${fecha}|${p.valor}`] ?? []).map((v) => (
                                                                        <p key={v.id} className="truncate text-slate-700" title={detalleVisita(v)}>
                                                                            <span className="font-semibold">{v.marca}</span> · {v.promotor}
                                                                            {v.satelite && <span className="text-slate-400"> (satélite)</span>}
                                                                        </p>
                                                                    ))}
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </Fragment>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Resumen: visitas por promotor y % de apoyo de cada marca */}
                            <div className="overflow-x-auto">
                                <table className="w-full border-collapse text-xs xl:w-auto">
                                    <thead>
                                        <tr className="bg-slate-100 text-slate-700">
                                            <th className={celda}>Marca</th>
                                            <th className={celda}>Promotor</th>
                                            <th className={celda}>Visitas</th>
                                            <th className={celda}>Total</th>
                                            <th className={celda}>Apoyo de marca</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {reporte.marcas.length === 0 && (
                                            <tr>
                                                <td colSpan={5} className={`${celda} py-4 text-center text-slate-500`}>
                                                    La agencia no tiene promotores asignados ni visitas en el mes.
                                                </td>
                                            </tr>
                                        )}
                                        {reporte.marcas.map((m) =>
                                            m.promotores.map((p, i) => (
                                                <tr key={`${m.marca}-${p.nombre}`}>
                                                    {i === 0 && (
                                                        <td rowSpan={m.promotores.length} className={`${celda} text-center font-bold text-slate-800`}>
                                                            {m.marca}
                                                        </td>
                                                    )}
                                                    <td className={`${celda} whitespace-nowrap`}>{p.nombre}</td>
                                                    <td className={`${celda} text-right`}>{p.visitas}</td>
                                                    {i === 0 && (
                                                        <>
                                                            <td rowSpan={m.promotores.length} className={`${celda} text-center font-bold`}>
                                                                {m.visitas}
                                                            </td>
                                                            <td rowSpan={m.promotores.length} className={`${celda} min-w-32`}>
                                                                <div className="flex items-center gap-2">
                                                                    <div className="h-2 flex-1 rounded-full bg-slate-100">
                                                                        <div className="h-2 rounded-full bg-blue-600" style={{ width: `${m.porcentaje}%` }} />
                                                                    </div>
                                                                    <span className="w-12 text-right font-semibold">{formatoPorcentaje(m.porcentaje)}</span>
                                                                </div>
                                                            </td>
                                                        </>
                                                    )}
                                                </tr>
                                            )),
                                        )}
                                    </tbody>
                                    <tfoot>
                                        <tr className="bg-slate-100 font-bold text-slate-800">
                                            <td colSpan={3} className={`${celda} text-right`}>
                                                TOTAL VISITAS
                                            </td>
                                            <td className={`${celda} text-center`}>{reporte.totalVisitas}</td>
                                            <td className={`${celda} text-right`}>{reporte.totalVisitas > 0 ? '100%' : '0%'}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                                <p className="mt-2 max-w-sm text-[11px] text-slate-500">
                                    Cada jornada visitada cuenta como una visita. Las visitas a los puntos satélite suman a la agencia principal.
                                </p>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </AppLayout>
    );
}
