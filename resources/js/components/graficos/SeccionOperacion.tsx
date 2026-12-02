import { lazy, Suspense } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { colorEstado } from '@/lib/coloresEstado';
import { Operacion } from '@/types/tablero';
import { CajaTooltip, Leyenda, SERIES, TarjetaGrafico, TINTA_SECUNDARIA, TituloSeccion, dias, ejeProps, numero, porcentaje, rejillaProps, tooltipSeries } from './comunes';

const MapaEjecucion = lazy(() => import('./MapaEjecucion'));

// Tres tipos de lugar: los tres primeros colores de la paleta (los únicos que se distinguen todos entre sí en un mapa)
const COLORES_LUGAR: Record<string, string> = { Agencia: SERIES[0], 'Punto satélite': SERIES[1], Correría: SERIES[2] };

/** 3. Control operativo y flujo de ejecución */
export default function SeccionOperacion({ datos }: { datos: Operacion }) {
    return (
        <>
            <TituloSeccion numero={3} titulo="Control operativo y flujo de ejecución" />
            <div className="grid gap-4 lg:grid-cols-2">
                <Estatus datos={datos.estados} />
                <Tiempos datos={datos.tiempos} />
                <Mapa datos={datos.mapa} />
            </div>
        </>
    );
}

// Barras horizontales: actividades por estado, con el color de cada estado en la matriz de estados
function Estatus({ datos }: { datos: Operacion['estados'] }) {
    const total = datos.reduce((s, d) => s + d.cantidad, 0);

    return (
        <TarjetaGrafico
            titulo="Estatus del plan de actividades"
            descripcion="Cuántas actividades del periodo están en cada estado, de programada a finalizada."
            vacio={total === 0 ? 'No hay actividades en el periodo.' : false}
            tabla={{ columnas: ['Estado', 'Actividades', '% del total'], filas: datos.map((d) => [d.estado, d.cantidad, porcentaje(d.cantidad, total)]) }}
        >
            <ResponsiveContainer width="100%" height={datos.length * 38 + 30}>
                <BarChart data={datos} layout="vertical" margin={{ left: 8, right: 40 }}>
                    <CartesianGrid {...rejillaProps} horizontal={false} vertical />
                    <XAxis type="number" allowDecimals={false} {...ejeProps} />
                    <YAxis type="category" dataKey="estado" width={170} {...ejeProps} tick={{ ...ejeProps.tick, fontSize: 11 }} />
                    <Tooltip
                        cursor={{ fill: '#f1f5f9' }}
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        content={({ active, payload, label }: any) =>
                            active && payload?.length ? (
                                <CajaTooltip
                                    titulo={String(label)}
                                    filas={[{ nombre: 'Actividades', valor: `${numero(payload[0].value)} (${porcentaje(payload[0].value, total)})`, color: colorEstado(payload[0].payload.color).borde }]}
                                />
                            ) : null
                        }
                    />
                    <Bar dataKey="cantidad" name="Actividades" barSize={18} radius={[0, 4, 4, 0]}>
                        {datos.map((d) => (
                            <Cell key={d.codigo} fill={colorEstado(d.color).borde} />
                        ))}
                        <LabelList dataKey="cantidad" position="right" fill={TINTA_SECUNDARIA} fontSize={11} />
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </TarjetaGrafico>
    );
}

// Líneas por mes: días promedio de cada tramo (un solo eje: todos en días)
function Tiempos({ datos }: { datos: Operacion['tiempos'] }) {
    const series = [
        { clave: 'autorizacion', nombre: 'Solicitud → autorización de gerencia', color: SERIES[0] },
        { clave: 'inicio', nombre: 'Autorización → inicio', color: SERIES[1] },
        { clave: 'cierre', nombre: 'Inicio → cierre', color: SERIES[2] },
    ] as const;
    const filas = datos.map((d) => ({ ...d, corto: d.etiqueta.slice(0, 3) + ' ' + d.mes.slice(2, 4) }));
    const formato = (v: number | null) => (v === null ? '—' : dias(v));

    return (
        <TarjetaGrafico
            titulo="Trazabilidad de tiempos de gestión"
            descripcion="Días promedio, por mes de la actividad, entre la solicitud de presupuesto (asignado), la autorización de gerencia, el inicio y el cierre, según el historial de estados."
            vacio={datos.every((d) => d.autorizacion === null && d.inicio === null && d.cierre === null) ? 'Ninguna actividad del periodo ha pasado por dos estados del flujo.' : false}
            tabla={{
                columnas: ['Mes', ...series.map((s) => s.nombre)],
                filas: datos.map((d) => [d.etiqueta, ...series.map((s) => formato(d[s.clave]))]),
            }}
        >
            <ResponsiveContainer width="100%" height={260}>
                <LineChart data={filas} margin={{ top: 12, right: 16 }}>
                    <CartesianGrid {...rejillaProps} />
                    <XAxis dataKey="corto" {...ejeProps} />
                    <YAxis width={44} tickFormatter={(v) => `${v} d`} {...ejeProps} axisLine={false} />
                    <Tooltip content={tooltipSeries(dias, (corto) => filas.find((f) => f.corto === corto)?.etiqueta ?? corto)} cursor={{ stroke: '#c2c2c2' }} />
                    {series.map((s) => (
                        <Line
                            key={s.clave}
                            type="monotone"
                            dataKey={s.clave}
                            name={s.nombre}
                            stroke={s.color}
                            strokeWidth={2}
                            dot={{ r: 4, fill: s.color, stroke: '#ffffff', strokeWidth: 2 }}
                            activeDot={{ r: 6, stroke: '#ffffff', strokeWidth: 2 }}
                            connectNulls
                        />
                    ))}
                </LineChart>
            </ResponsiveContainer>
            <Leyenda items={[...series]} />
        </TarjetaGrafico>
    );
}

function Mapa({ datos }: { datos: Operacion['mapa'] }) {
    return (
        <TarjetaGrafico
            ancho
            titulo="Mapa geográfico de ejecución"
            descripcion={`Ubicación capturada al cargar la foto de inicio de la actividad: ${numero(datos.puntos.length)} de ${numero(datos.iniciadas)} actividades iniciadas en el periodo tienen ubicación.`}
            vacio={
                datos.puntos.length === 0
                    ? 'Aún no hay actividades con ubicación en el periodo. La ubicación se guarda desde ahora al cargar la foto de inicio; las iniciadas antes no la tienen.'
                    : false
            }
            tabla={{
                columnas: ['Actividad', 'Fecha', 'Lugar', 'Agencia / punto', 'Municipio', 'Latitud', 'Longitud'],
                filas: datos.puntos.map((p) => [`#${p.id} · ${p.tipo}`, p.fecha, p.lugar, p.agencia, p.municipio, p.latitud.toFixed(5), p.longitud.toFixed(5)]),
            }}
        >
            <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-slate-100" />}>
                <MapaEjecucion puntos={datos.puntos} colores={COLORES_LUGAR} />
            </Suspense>
            <Leyenda items={Object.entries(COLORES_LUGAR).map(([nombre, color]) => ({ nombre, color }))} />
        </TarjetaGrafico>
    );
}
