import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis } from 'recharts';
import { Presupuesto } from '@/types/tablero';
import {
    CajaTooltip,
    ESTADO,
    Leyenda,
    SERIES,
    TarjetaGrafico,
    TituloSeccion,
    ejeProps,
    numero,
    pesos,
    pesosCompactos,
    porcentaje,
    rejillaProps,
    tooltipSeries,
} from './comunes';

/** 2. Gestión presupuestal y legalización de gastos */
export default function SeccionPresupuesto({ datos }: { datos: Presupuesto }) {
    return (
        <>
            <TituloSeccion numero={2} titulo="Gestión presupuestal y legalización de gastos" />
            <div className="grid gap-4 lg:grid-cols-2">
                <AsignadoVsLegalizado datos={datos.porMes} />
                <Legalizaciones datos={datos.legalizaciones} dias={datos.diasLegalizacion} />
                <Distribucion datos={datos.distribucion} />
            </div>
        </>
    );
}

// Columnas comparativas por mes: presupuesto asignado vs. lo legalizado
function AsignadoVsLegalizado({ datos }: { datos: Presupuesto['porMes'] }) {
    const series = [
        { clave: 'asignado', nombre: 'Presupuesto asignado', color: SERIES[0] },
        { clave: 'legalizado', nombre: 'Gasto legalizado', color: SERIES[1] },
    ];
    const filas = datos.map((d) => ({ ...d, corto: d.etiqueta.slice(0, 3) + ' ' + d.mes.slice(2, 4) }));

    return (
        <TarjetaGrafico
            titulo="Presupuesto asignado vs. gasto legalizado"
            descripcion="Por mes de la actividad (sin anuladas): monto asignado frente al valor reportado en la legalización al cerrar el evento."
            vacio={datos.every((d) => d.asignado === 0 && d.legalizado === 0) ? 'No hay presupuesto asignado en el periodo.' : false}
            tabla={{
                columnas: ['Mes', 'Asignado', 'Legalizado', '% legalizado'],
                filas: datos.map((d) => [d.etiqueta, pesos(d.asignado), pesos(d.legalizado), porcentaje(d.legalizado, d.asignado)]),
            }}
        >
            <ResponsiveContainer width="100%" height={260}>
                <BarChart data={filas} margin={{ top: 20, right: 8 }} barGap={2}>
                    <CartesianGrid {...rejillaProps} />
                    <XAxis dataKey="corto" {...ejeProps} />
                    <YAxis width={64} tickFormatter={pesosCompactos} {...ejeProps} axisLine={false} />
                    <Tooltip content={tooltipSeries(pesos, (corto) => filas.find((f) => f.corto === corto)?.etiqueta ?? corto)} cursor={{ fill: '#f1f5f9' }} />
                    {series.map((s) => (
                        <Bar key={s.clave} dataKey={s.clave} name={s.nombre} fill={s.color} barSize={18} radius={[4, 4, 0, 0]} />
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={series} />
        </TarjetaGrafico>
    );
}

// Barras apiladas por responsable con los colores de estado (siempre con su etiqueta en la leyenda)
function Legalizaciones({ datos, dias }: { datos: Presupuesto['legalizaciones']; dias: number }) {
    const estados = [
        { clave: 'alDia', nombre: '✓ Al día', color: ESTADO.bien },
        { clave: 'pendientes', nombre: `◷ Pendiente (≤ ${dias} días)`, color: ESTADO.alerta },
        { clave: 'retrasadas', nombre: `! Con retraso (> ${dias} días)`, color: ESTADO.critico },
    ];

    return (
        <TarjetaGrafico
            titulo="Control de legalizaciones pendientes por responsable"
            descripcion={`Actividades finalizadas con presupuesto autorizado: al día si lo legalizado cubre lo autorizado; con retraso si pasaron más de ${dias} días desde que se finalizó.`}
            vacio={datos.length === 0 ? 'No hay actividades finalizadas con presupuesto autorizado en el periodo.' : false}
            tabla={{
                columnas: ['Responsable del evento', 'Al día', 'Pendientes', 'Con retraso'],
                filas: datos.map((d) => [d.responsable, d.alDia, d.pendientes, d.retrasadas]),
            }}
        >
            <ResponsiveContainer width="100%" height={Math.max(160, datos.length * 34 + 40)}>
                <BarChart data={datos} layout="vertical" margin={{ left: 8, right: 24 }}>
                    <CartesianGrid {...rejillaProps} horizontal={false} vertical />
                    <XAxis type="number" allowDecimals={false} {...ejeProps} />
                    <YAxis type="category" dataKey="responsable" width={170} {...ejeProps} tick={{ ...ejeProps.tick, fontSize: 11 }} />
                    <Tooltip content={tooltipSeries(numero)} cursor={{ fill: '#f1f5f9' }} />
                    {estados.map((e, i) => (
                        <Bar
                            key={e.clave}
                            dataKey={e.clave}
                            name={e.nombre}
                            stackId="legalizacion"
                            fill={e.color}
                            stroke="#ffffff"
                            strokeWidth={2}
                            barSize={18}
                            radius={i === estados.length - 1 ? [0, 4, 4, 0] : 0}
                        />
                    ))}
                </BarChart>
            </ResponsiveContainer>
            <Leyenda items={estados} />
        </TarjetaGrafico>
    );
}

const MAX_TIPOS = SERIES.length - 1; // el resto se agrupa en "OTROS" (nunca se inventa un color)

// Treemap: cada rectángulo es un tipo de evento en un lugar; el color identifica el tipo
function Distribucion({ datos }: { datos: Presupuesto['distribucion'] }) {
    const principales = datos.slice(0, MAX_TIPOS);
    const resto = datos.slice(MAX_TIPOS);
    const tipos = resto.length
        ? [
              ...principales,
              {
                  tipo: 'OTROS',
                  total: resto.reduce((s, t) => s + t.total, 0),
                  lugares: Object.entries(
                      resto.flatMap((t) => t.lugares).reduce<Record<string, number>>((acc, l) => ({ ...acc, [l.lugar]: (acc[l.lugar] ?? 0) + l.total }), {}),
                  ).map(([lugar, total]) => ({ lugar, total })),
              },
          ]
        : principales;
    const total = tipos.reduce((s, t) => s + t.total, 0);
    const color = (tipo: string) => SERIES[Math.max(0, tipos.findIndex((t) => t.tipo === tipo))];

    const hojas = tipos.flatMap((t) => t.lugares.map((l) => ({ name: `${t.tipo} · ${l.lugar}`, tipo: t.tipo, lugar: l.lugar, size: l.total })));

    return (
        <TarjetaGrafico
            ancho
            titulo="Distribución de inversión por canal y actividad"
            descripcion="Presupuesto asignado (sin anuladas) por tipo de evento y, dentro de cada uno, entre agencias, puntos satélite y correrías. El área es proporcional al valor."
            vacio={datos.length === 0 ? 'No hay presupuesto asignado en el periodo.' : false}
            tabla={{
                columnas: ['Tipo de evento', 'Lugar', 'Presupuesto asignado', '% del total'],
                filas: hojas.map((h) => [h.tipo, h.lugar, pesos(h.size), porcentaje(h.size, total)]),
            }}
        >
            <ResponsiveContainer width="100%" height={320}>
                <Treemap
                    data={hojas}
                    dataKey="size"
                    nameKey="name"
                    isAnimationActive={false}
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    content={(props: any) => <Rectangulo {...props} color={color(props.tipo)} />}
                >
                    <Tooltip
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        content={({ active, payload }: any) => {
                            const h = active && payload?.[0]?.payload;
                            return h ? (
                                <CajaTooltip
                                    titulo={h.tipo}
                                    filas={[
                                        { nombre: h.lugar, valor: pesos(h.size), color: color(h.tipo) },
                                        { nombre: '% del total', valor: porcentaje(h.size, total) },
                                    ]}
                                />
                            ) : null;
                        }}
                    />
                </Treemap>
            </ResponsiveContainer>
            <Leyenda items={tipos.map((t) => ({ nombre: `${t.tipo} · ${porcentaje(t.total, total)}`, color: color(t.tipo) }))} />
        </TarjetaGrafico>
    );
}

// Rectángulo del treemap con 2 px de separación; el texto solo se pone si cabe (blanco sobre el color, oscuro sobre el amarillo)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Rectangulo({ x, y, width, height, color, tipo, lugar, size }: any) {
    if (!width || !height || width < 0 || height < 0) return null;
    const texto = color === SERIES[3] ? '#0b0b0b' : '#ffffff';
    const cabe = width > 90 && height > 40;

    return (
        <g>
            <rect x={x} y={y} width={width} height={height} rx={4} fill={color} stroke="#ffffff" strokeWidth={2} />
            {cabe && (
                <>
                    <text x={x + 8} y={y + 18} fill={texto} fontSize={11} fontWeight={600}>
                        {String(tipo).length * 6.5 > width - 16 ? String(tipo).slice(0, Math.floor((width - 16) / 6.5) - 1) + '…' : tipo}
                    </text>
                    <text x={x + 8} y={y + 33} fill={texto} fontSize={11}>
                        {lugar} · {pesosCompactos(size)}
                    </text>
                </>
            )}
        </g>
    );
}
