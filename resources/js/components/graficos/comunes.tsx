import { ReactNode, useState } from 'react';

/**
 * Piezas comunes de los gráficos de Reportes: paleta validada (orden fijo de las series, nunca rotado),
 * colores de estado, tarjeta con vista de tabla, tooltip y formatos de número.
 */

// Paleta categórica: el orden es el mecanismo de seguridad para daltonismo; se asigna en este orden y no se rota
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

// Rampa de un solo tono (azul) para etapas ordenadas, como el embudo: de claro (>= 2:1 sobre blanco) a oscuro
export const RAMPA_AZUL = ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'];

// Colores de estado (reservados: siempre con etiqueta, nunca como "serie 4")
export const ESTADO = { bien: '#0aac23', alerta: '#fbb315', critico: '#dc3c3d' };

export const TINTA = '#191919';
export const TINTA_SECUNDARIA = '#666666';
export const REJILLA = '#e7e7e7';
export const EJE = '#c2c2c2';

// Ejes y rejilla discretos, iguales en todos los gráficos
export const ejeProps = { stroke: EJE, tick: { fill: TINTA_SECUNDARIA, fontSize: 12 }, tickLine: false } as const;
export const rejillaProps = { stroke: REJILLA, strokeDasharray: undefined, vertical: false } as const;

const entero = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 1 });
const compacto = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });

export const numero = (v: number) => entero.format(v);
export const pesos = (v: number) => `$ ${entero.format(v)}`;
export const pesosCompactos = (v: number) => `$ ${compacto.format(v)}`;
export const dias = (v: number) => `${decimal.format(v)} d`;
export const porcentaje = (parte: number, total: number) => (total > 0 ? `${decimal.format((parte * 100) / total)} %` : '—');

export interface Tabla {
    columnas: string[];
    filas: (string | number)[][];
}

/** Tarjeta de un gráfico: título, explicación, botón para verlo como tabla y mensaje cuando no hay datos */
export function TarjetaGrafico({
    titulo,
    descripcion,
    tabla,
    vacio,
    acciones,
    children,
    ancho = false,
}: {
    titulo: string;
    descripcion: string;
    tabla: Tabla;
    /** Texto en lugar del gráfico cuando no hay datos */
    vacio?: string | false;
    acciones?: ReactNode;
    children: ReactNode;
    /** Ocupa las dos columnas */
    ancho?: boolean;
}) {
    const [verTabla, setVerTabla] = useState(false);

    return (
        <section className={`flex flex-col rounded-lg border border-slate-200 bg-white p-5 ${ancho ? 'lg:col-span-2' : ''}`}>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-800">{titulo}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">{descripcion}</p>
                </div>
                <div className="flex items-center gap-2">
                    {acciones}
                    {!vacio && (
                        <button
                            type="button"
                            onClick={() => setVerTabla((v) => !v)}
                            className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                            {verTabla ? 'Ver gráfico' : 'Ver tabla'}
                        </button>
                    )}
                </div>
            </div>

            {vacio ? (
                <p className="flex flex-1 items-center justify-center rounded-lg bg-slate-50 px-4 py-10 text-center text-sm text-slate-400">{vacio}</p>
            ) : verTabla ? (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                                {tabla.columnas.map((c, i) => (
                                    <th key={c} className={`py-2 pr-3 font-medium ${i > 0 ? 'text-right' : ''}`}>
                                        {c}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {tabla.filas.map((fila, i) => (
                                <tr key={i} className="border-b border-slate-100 last:border-0">
                                    {fila.map((celda, j) => (
                                        <td key={j} className={`py-1.5 pr-3 text-slate-700 ${j > 0 ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>
                                            {celda}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                children
            )}
        </section>
    );
}

/** Leyenda: muestra de color + nombre en tinta normal (el texto nunca lleva el color de la serie) */
export function Leyenda({ items }: { items: { nombre: string; color: string }[] }) {
    return (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {items.map((i) => (
                <span key={i.nombre} className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: i.color }} />
                    {i.nombre}
                </span>
            ))}
        </div>
    );
}

interface FilaTooltip {
    nombre: string;
    valor: string;
    color?: string;
}

/** Contenido del tooltip: título y una fila por serie */
export function CajaTooltip({ titulo, filas }: { titulo: string; filas: FilaTooltip[] }) {
    return (
        <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
            <p className="mb-1 font-semibold text-slate-800">{titulo}</p>
            {filas.map((f) => (
                <p key={f.nombre} className="flex items-center justify-between gap-4 text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                        {f.color && <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: f.color }} />}
                        {f.nombre}
                    </span>
                    <span className="font-medium text-slate-800 tabular-nums">{f.valor}</span>
                </p>
            ))}
        </div>
    );
}

/** Tooltip genérico de Recharts: usa el nombre y color de cada serie y el formato dado */
export function tooltipSeries(formato: (v: number) => string, titulo?: (etiqueta: string) => string) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return function Contenido({ active, payload, label }: any) {
        if (!active || !payload?.length) return null;
        return (
            <CajaTooltip
                titulo={titulo ? titulo(String(label)) : String(label)}
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                filas={payload.map((p: any) => ({ nombre: String(p.name), valor: p.value === null || p.value === undefined ? '—' : formato(Number(p.value)), color: p.color }))}
            />
        );
    };
}

/** Título de cada bloque del tablero */
export function TituloSeccion({ numero: n, titulo }: { numero: number; titulo: string }) {
    return (
        <h2 className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs text-white">{n}</span>
            {titulo}
        </h2>
    );
}
