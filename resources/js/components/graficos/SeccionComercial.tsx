import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Comercial } from '@/types/tablero';
import {
    CajaTooltip,
    Leyenda,
    RAMPA_AZUL,
    SERIES,
    TarjetaGrafico,
    TINTA_SECUNDARIA,
    TituloSeccion,
    ejeProps,
    numero,
    porcentaje,
    rejillaProps,
    tooltipSeries,
} from './comunes';

const SIN_FINALIZADAS = 'No hay actividades finalizadas en el periodo.';

/** 1. Efectividad comercial e impacto en ventas */
export default function SeccionComercial({ datos }: { datos: Comercial }) {
    return (
        <>
            <TituloSeccion numero={1} titulo="Efectividad comercial e impacto en ventas" />
            <div className="grid gap-4 lg:grid-cols-2">
                <Embudo datos={datos.embudo} />
                <PorTipo datos={datos.porTipo} />
                <Asesores datos={datos.asesores} />
                <PorLugar datos={datos.porLugar} />
            </div>
        </>
    );
}

// Embudo: barras centradas de un solo tono (más oscuro = más avanzado), con la conversión frente a la etapa anterior
function Embudo({ datos }: { datos: Comercial['embudo'] }) {
    const [actividad, setActividad] = useState('');
    const fuente = actividad === '' ? datos : datos.filter((d) => String(d.id) === actividad);
    const suma = (campo: keyof Omit<Comercial['embudo'][number], 'id' | 'etiqueta'>) => fuente.reduce((s, d) => s + d[campo], 0);

    const etapas = [
        { nombre: 'Prospectos levantados', valor: suma('prospectos') },
        { nombre: 'Prospectos perfilados', valor: suma('perfilados') },
        { nombre: 'Perfilaciones', valor: suma('perfilaciones') },
        { nombre: 'Posibles ventas (VIABLE)', valor: suma('posibles') },
        { nombre: 'Ventas concretadas (factura)', valor: suma('ventas') },
    ];
    const maximo = Math.max(1, ...etapas.map((e) => e.valor));
    const sinDatos = etapas.every((e) => e.valor === 0);

    return (
        <TarjetaGrafico
            titulo="Embudo de conversión por evento"
            descripcion="Actividades finalizadas cruzadas con toolset perfilaciones: lo que registraron sus asesores el día del evento y su estado actual."
            vacio={datos.length === 0 ? SIN_FINALIZADAS : false}
            acciones={
                <select
                    value={actividad}
                    onChange={(e) => setActividad(e.target.value)}
                    className="max-w-56 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700"
                    aria-label="Actividad del embudo"
                >
                    <option value="">Todas las finalizadas ({datos.length})</option>
                    {datos.map((d) => (
                        <option key={d.id} value={d.id}>
                            {d.etiqueta}
                        </option>
                    ))}
                </select>
            }
            tabla={{
                columnas: ['Etapa', 'Cantidad', 'Frente a la etapa anterior'],
                filas: etapas.map((e, i) => [e.nombre, numero(e.valor), i === 0 ? '—' : porcentaje(e.valor, etapas[i - 1].valor)]),
            }}
        >
            {sinDatos ? (
                <p className="rounded-lg bg-slate-50 px-4 py-10 text-center text-sm text-slate-400">Los asesores no registraron prospectos ni perfilaciones.</p>
            ) : (
                <div className="space-y-2 py-2">
                    {etapas.map((e, i) => (
                        <div key={e.nombre} className="grid grid-cols-[150px_1fr] items-center gap-3 text-xs">
                            <span className="text-right text-slate-600">{e.nombre}</span>
                            <div className="group relative flex items-center justify-center" title={`${e.nombre}: ${numero(e.valor)}`}>
                                <div
                                    className="h-7 rounded-[4px]"
                                    style={{ width: `${(e.valor * 100) / maximo}%`, backgroundColor: RAMPA_AZUL[i] }}
                                />
                                <span className="absolute text-xs font-semibold text-slate-800">
                                    <span className="rounded bg-white/90 px-1.5 py-0.5">
                                        {numero(e.valor)}
                                        {i > 0 && <span className="ml-1 font-normal text-slate-500">({porcentaje(e.valor, etapas[i - 1].valor)})</span>}
                                    </span>
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </TarjetaGrafico>
    );
}

// Barras agrupadas (horizontales por lo largo de los nombres): prospectos y perfilaciones por tipo de evento
function PorTipo({ datos }: { datos: Comercial['porTipo'] }) {
    const series = [
        { clave: 'prospectos', nombre: 'Prospectos', color: SERIES[0] },
        { clave: 'perfilaciones', nombre: 'Perfilaciones', color: SERIES[1] },
    ];

    return (
        <TarjetaGrafico
            titulo="Generación de prospectos por tipo de evento"
            descripcion="Qué formato (ferias, radio, experiencias de marca…) genera más prospectos y perfilaciones en sus actividades finalizadas."
            vacio={datos.length === 0 ? SIN_FINALIZADAS : false}
            tabla={{
                columnas: ['Tipo de evento', 'Actividades', 'Prospectos', 'Perfilaciones', 'Perfilaciones por actividad'],
                filas: datos.map((d) => [d.tipo, d.actividades, numero(d.prospectos), numero(d.perfilaciones), (d.perfilaciones / Math.max(1, d.actividades)).toFixed(1)]),
            }}
        >
            <ResponsiveContainer width="100%" height={Math.max(180, datos.length * 56 + 40)}>
                <BarChart data={datos} layout="vertical" margin={{ left: 8, right: 32 }} barGap={2}>
                    <CartesianGrid {...rejillaProps} horizontal={false} vertical />
                    <XAxis type="number" allowDecimals={false} {...ejeProps} />
                    <YAxis type="category" dataKey="tipo" width={150} {...ejeProps} />
                    <Tooltip content={tooltipSeries(numero)} cursor={{ fill: '#f1f5f9' }} />
                    {series.map((s) => (
                        <Bar key={s.clave} dataKey={s.clave} name={s.nombre} fill={s.color} barSize={14} radius={[0, 4, 4, 0]}>
                            <LabelList dataKey={s.clave} position="right" fill={TINTA_SECUNDARIA} fontSize={11} />
                        </Bar>
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={series} />
        </TarjetaGrafico>
    );
}

const RESULTADOS = [
    { clave: 'ventas', nombre: 'Venta concretada', color: SERIES[0] },
    { clave: 'posibles', nombre: 'Posible venta (VIABLE)', color: SERIES[1] },
    { clave: 'enEspera', nombre: 'En espera', color: SERIES[2] },
    { clave: 'otras', nombre: 'Otro estado', color: SERIES[3] },
] as const;

// Barras horizontales apiladas: perfilaciones de cada asesor según su resultado
function Asesores({ datos }: { datos: Comercial['asesores'] }) {
    return (
        <TarjetaGrafico
            titulo="Desempeño comercial por asesor"
            descripcion="Perfilaciones de los asesores que asistieron a las actividades finalizadas, según el estado al que llegaron (los 15 con más perfilaciones)."
            vacio={datos.length === 0 ? 'Los asesores de las actividades finalizadas no registraron prospectos ni perfilaciones.' : false}
            tabla={{
                columnas: ['Asesor', 'Actividades', 'Prospectos', 'Perfilaciones', ...RESULTADOS.map((r) => r.nombre)],
                filas: datos.map((d) => [d.asesor, d.actividades, d.prospectos, d.perfilaciones, ...RESULTADOS.map((r) => d[r.clave])]),
            }}
        >
            <ResponsiveContainer width="100%" height={Math.max(160, datos.length * 34 + 40)}>
                <BarChart data={datos.map((d) => ({ ...d, etiqueta: `${d.asesor} (${d.perfilaciones})` }))} layout="vertical" margin={{ left: 8, right: 32 }}>
                    <CartesianGrid {...rejillaProps} horizontal={false} vertical />
                    <XAxis type="number" allowDecimals={false} {...ejeProps} />
                    <YAxis type="category" dataKey="etiqueta" width={170} {...ejeProps} tick={{ ...ejeProps.tick, fontSize: 11 }} />
                    <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        content={({ active, payload, label }: any) =>
                            active && payload?.length ? (
                                <CajaTooltip
                                    titulo={String(label)}
                                    filas={[
                                        { nombre: 'Prospectos', valor: numero(payload[0].payload.prospectos) },
                                        ...RESULTADOS.map((r) => ({ nombre: r.nombre, valor: numero(payload[0].payload[r.clave]), color: r.color })),
                                    ]}
                                />
                            ) : null
                        }
                    />
                    {RESULTADOS.map((r, i) => (
                        <Bar
                            key={r.clave}
                            dataKey={r.clave}
                            name={r.nombre}
                            stackId="resultado"
                            fill={r.color}
                            stroke="#ffffff"
                            strokeWidth={2}
                            barSize={18}
                            radius={i === RESULTADOS.length - 1 ? [0, 4, 4, 0] : 0}
                        >
                        </Bar>
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={[...RESULTADOS]} />
        </TarjetaGrafico>
    );
}

// Columnas apiladas: ventas concretadas y posibles ventas según dónde se hizo la actividad
function PorLugar({ datos }: { datos: Comercial['porLugar'] }) {
    const series = [
        { clave: 'ventas', nombre: 'Venta concretada', color: SERIES[0] },
        { clave: 'posibles', nombre: 'Posible venta sin factura', color: SERIES[1] },
    ];

    return (
        <TarjetaGrafico
            titulo="Impacto por punto de atención"
            descripcion="Posibles ventas y ventas concretadas según si la actividad se hizo en agencia, punto satélite o correría."
            vacio={datos.every((d) => d.actividades === 0) ? SIN_FINALIZADAS : false}
            tabla={{
                columnas: ['Lugar', 'Actividades finalizadas', 'Ventas concretadas', 'Posibles ventas sin factura'],
                filas: datos.map((d) => [d.lugar, d.actividades, d.ventas, d.posibles]),
            }}
        >
            <ResponsiveContainer width="100%" height={260}>
                <BarChart data={datos.map((d) => ({ ...d, etiqueta: `${d.lugar} (${d.ventas + d.posibles})` }))} margin={{ top: 20, right: 8 }}>
                    <CartesianGrid {...rejillaProps} />
                    <XAxis dataKey="etiqueta" {...ejeProps} />
                    <YAxis allowDecimals={false} width={40} {...ejeProps} axisLine={false} />
                    <Tooltip content={tooltipSeries(numero)} cursor={{ fill: '#f1f5f9' }} />
                    {series.map((s, i) => (
                        <Bar
                            key={s.clave}
                            dataKey={s.clave}
                            name={s.nombre}
                            stackId="lugar"
                            fill={s.color}
                            stroke="#ffffff"
                            strokeWidth={2}
                            barSize={24}
                            radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                        >
                        </Bar>
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={series} />
        </TarjetaGrafico>
    );
}
