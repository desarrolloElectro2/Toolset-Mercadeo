import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Cumplimiento, Promotoria } from '@/types/tablero';
import { CajaTooltip, Leyenda, SERIES, TarjetaGrafico, TituloSeccion, ejeProps, numero, porcentaje, rejillaProps } from './comunes';

const SIN_VISITAS = 'No hay visitas del plan de trabajo con fecha cumplida en el periodo.';
const pct = (c: Cumplimiento) => (c.programadas > 0 ? (c.cumplidas * 100) / c.programadas : 0);

/** 4. Cumplimiento de promotoría */
export default function SeccionPromotoria({ datos }: { datos: Promotoria }) {
    return (
        <>
            <TituloSeccion numero={4} titulo="Cumplimiento de promotoría" />
            <div className="grid gap-4 lg:grid-cols-2">
                <PlanDeTrabajo datos={datos} />
                <PorMarca datos={datos} />
            </div>
        </>
    );
}

// Medidor: la barra llena es el % cumplido y la pista es un tono más claro del mismo azul
function Medidor({ valor }: { valor: number }) {
    return (
        <div className="h-2.5 w-full rounded-full bg-[#cce3fd]" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(valor)}>
            <div className="h-2.5 rounded-full bg-[#257de0]" style={{ width: `${Math.min(100, valor)}%` }} />
        </div>
    );
}

function PlanDeTrabajo({ datos }: { datos: Promotoria }) {
    const filaTabla = (nombre: string, c: Cumplimiento) => [nombre, c.programadas, c.cumplidas, porcentaje(c.cumplidas, c.programadas)];

    return (
        <TarjetaGrafico
            titulo="Cumplimiento del plan de trabajo"
            descripcion={`Visitas del plan de trabajo de los promotores con fecha hasta el ${datos.corte} frente a las que el promotor marcó cumplidas en el sistema.`}
            vacio={datos.total.programadas === 0 ? SIN_VISITAS : false}
            tabla={{
                columnas: ['Regional', 'Visitas programadas', 'Cumplidas', '% cumplimiento'],
                filas: [...datos.regionales.map((r) => filaTabla(r.regional || 'SIN REGIONAL', r)), filaTabla('TOTAL', datos.total)],
            }}
        >
            <div className="mb-5">
                <p className="text-3xl font-semibold text-slate-800">{porcentaje(datos.total.cumplidas, datos.total.programadas)}</p>
                <p className="mb-2 text-xs text-slate-500">
                    {numero(datos.total.cumplidas)} de {numero(datos.total.programadas)} visitas cumplidas
                </p>
                <Medidor valor={pct(datos.total)} />
            </div>
            <div className="space-y-3">
                {datos.regionales.map((r) => (
                    <div key={r.regional} className="grid grid-cols-[110px_1fr_88px] items-center gap-3 text-xs">
                        <span className="truncate text-slate-600">{r.regional || 'SIN REGIONAL'}</span>
                        <Medidor valor={pct(r)} />
                        <span className="text-right text-slate-700 tabular-nums">
                            {porcentaje(r.cumplidas, r.programadas)} <span className="text-slate-400">({r.cumplidas}/{r.programadas})</span>
                        </span>
                    </div>
                ))}
            </div>
        </TarjetaGrafico>
    );
}

// Barras agrupadas por marca: % de cumplimiento en cada tipo de lugar
function PorMarca({ datos }: { datos: Promotoria }) {
    const series = datos.lugares.map((lugar, i) => ({ clave: lugar, nombre: lugar, color: SERIES[i] }));
    const filas = datos.marcas.map((m) => ({
        marca: m.marca,
        ...Object.fromEntries(datos.lugares.map((l) => [l, m.lugares[l].programadas > 0 ? Math.round(pct(m.lugares[l]) * 10) / 10 : null])),
        detalle: m.lugares,
    }));

    return (
        <TarjetaGrafico
            titulo="Cumplimiento por marca y ubicación"
            descripcion="% de visitas cumplidas de los promotores de cada marca, según si la visita era en agencia, punto satélite o ruta."
            vacio={datos.marcas.length === 0 ? SIN_VISITAS : false}
            tabla={{
                columnas: ['Marca', ...datos.lugares.flatMap((l) => [`${l} (cumplidas/programadas)`, `${l} %`])],
                filas: datos.marcas.map((m) => [
                    m.marca,
                    ...datos.lugares.flatMap((l) => [`${m.lugares[l].cumplidas}/${m.lugares[l].programadas}`, porcentaje(m.lugares[l].cumplidas, m.lugares[l].programadas)]),
                ]),
            }}
        >
            <ResponsiveContainer width="100%" height={Math.max(180, filas.length * (series.length * 18 + 20) + 40)}>
                <BarChart data={filas} layout="vertical" margin={{ left: 8, right: 24 }} barGap={2}>
                    <CartesianGrid {...rejillaProps} horizontal={false} vertical />
                    <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v} %`} {...ejeProps} />
                    <YAxis type="category" dataKey="marca" width={120} {...ejeProps} tick={{ ...ejeProps.tick, fontSize: 11 }} />
                    <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        content={({ active, payload, label }: any) =>
                            active && payload?.length ? (
                                <CajaTooltip
                                    titulo={String(label)}
                                    filas={series.map((s) => {
                                        const c: Cumplimiento = payload[0].payload.detalle[s.clave];
                                        return { nombre: s.nombre, valor: c.programadas ? `${porcentaje(c.cumplidas, c.programadas)} (${c.cumplidas}/${c.programadas})` : 'sin visitas', color: s.color };
                                    })}
                                />
                            ) : null
                        }
                    />
                    {series.map((s) => (
                        <Bar key={s.clave} dataKey={s.clave} name={s.nombre} fill={s.color} barSize={14} radius={[0, 4, 4, 0]} minPointSize={2} />
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={series} />
        </TarjetaGrafico>
    );
}
