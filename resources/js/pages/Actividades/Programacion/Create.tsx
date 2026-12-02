import { Head, Link, useForm } from '@inertiajs/react';
import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import DetalleActividad from '@/components/actividades/DetalleActividad';
import PuntoSateliteCampo from '@/components/actividades/PuntoSateliteCampo';
import ResponsableEvento from '@/components/actividades/ResponsableEvento';
import PestanasActividades from '@/components/actividades/PestanasActividades';
import Campo, { inputClass } from '@/components/Campo';
import { IconoActividades } from '@/components/Iconos';
import Seccion from '@/components/Seccion';
import SelectBuscable from '@/components/SelectBuscable';
import AppLayout from '@/layouts/AppLayout';
import { useCan } from '@/hooks/useCan';
import { url } from '@/lib/url';
import {
    AsesoresManager,
    cambiosPorPunto,
    cambiosPorTipo,
    DetalleDia,
    EmpleadoManager,
    GRUPO_SATELITE,
    Item,
    mensajePunto,
    Persona,
    ProductoInventario,
    PuntoSatelite,
    responsablesDelPunto,
    TITULOS_ASESORES,
} from '@/types/actividades';

interface DatosAgencia {
    coordinadoresRegionales: Persona[];
    municipios: Item[];
    /** 'correrias' = municipios de las correrías de la agencia; 'departamento' = no tiene correrías */
    municipiosOrigen: 'correrias' | 'departamento';
    asesores: Persona[];
    /** Asesores de Manager por grupo (planta / externos; coduser = cédula), para las actividades en agencia y en correría */
    asesoresManager: AsesoresManager;
    asesoresManagerError: string | null;
    /** Empleados activos de la agencia en Manager por tipo (EVENTO_CORRERIA, EVENTO_AGENCIA, EVENTO_PTO_SATELITE) */
    responsablesAgencia: Record<string, EmpleadoManager[]>;
    responsablesError: string | null;
    /** Puntos satélite de la agencia con su municipio y asesores de planta (actividad en punto satélite) */
    puntosSatelite: PuntoSatelite[];
    inventario: ProductoInventario[];
    inventarioError: string | null;
}

interface ActividadForm extends DetalleDia {
    fecha: string;
    actividad_tipo_id: string;
    ciudad_id: string;
    /** codagen del punto (solo en actividad en punto satélite) */
    punto_satelite: string;
    /** Estado mercadeo con el que se crea: PROGRAMADA o PRESUPUESTO ASIGNADO */
    estado: string;
    tipo_responsable: string;
    responsable_evento_id: string; // cédula del empleado en Manager
}

interface EstadoCreacion {
    codigo: string;
    nombre: string;
}

const PRESUPUESTO_ASIGNADO = 'PRESUPUESTO_ASIGNADO';

interface AgenciaOpcion {
    codigo: string;
    nombre: string;
}

// Programación que la agencia ya tiene en el mes: las actividades nuevas se suman a ella
interface ProgramacionExistente {
    id: number;
    coorRegional: Persona;
    responsable: Persona; // responsable mercadeo
    fechas: { fecha: string; id: number }[];
}

// Promotor de Promotoría (Electromillonaria) programado en la agencia ese mes; solo informativo
interface PromotorAsignado {
    id: number;
    nombre: string;
    cargo: string;
}

interface Props {
    regionales: string[];
    tipos: Item[];
    checklist: Item[];
    responsables: Persona[]; // responsable mercadeo
    tiposResponsable: { valor: string; nombre: string }[];
    /** Id del tipo de actividad => grupo de asesores de Manager ('planta' | 'externos'); los demás usan toolset_perf */
    gruposAsesores: Record<string, string>;
    /** Estados con los que se puede crear la actividad: el inicial (PROGRAMADA) y PRESUPUESTO ASIGNADO */
    estadosCreacion: EstadoCreacion[];
    /** Al llegar desde una actividad ("Agregar actividad a esta programación") */
    inicial: { regional: string; agencia_id: string; mes: string } | null;
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

// Mes actual y los 11 siguientes, en formato "YYYY-MM"
function mesesDisponibles() {
    const hoy = new Date();
    return Array.from({ length: 12 }, (_, i) => {
        const fecha = new Date(hoy.getFullYear(), hoy.getMonth() + i, 1);
        const valor = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
        return { valor, etiqueta: `${MESES[fecha.getMonth()]} ${fecha.getFullYear()}` };
    });
}

// Primer y último día del mes ("YYYY-MM"), para limitar el selector de fecha
function limitesMes(mes: string): { min: string; max: string } {
    const [anio, numeroMes] = mes.split('-').map(Number);
    const ultimoDia = new Date(anio, numeroMes, 0).getDate();
    return { min: `${mes}-01`, max: `${mes}-${String(ultimoDia).padStart(2, '0')}` };
}

// "2026-10-02" -> ["02/10/2026", "viernes"] (fecha local para evitar el corrimiento por zona horaria)
function formatearFecha(fecha: string): [string, string] {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    const diaSemana = new Date(anio, mes - 1, dia).toLocaleDateString('es-CO', { weekday: 'long' });
    return [`${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${anio}`, diaSemana];
}

async function obtenerJson<T>(ruta: string): Promise<T> {
    const respuesta = await fetch(ruta, { headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    return respuesta.json();
}

export default function Create({ regionales, tipos, checklist, responsables, tiposResponsable, gruposAsesores, estadosCreacion, inicial }: Props) {
    // Crear con presupuesto asignado pide el mismo permiso que asignarlo desde la lista
    const can = useCan();
    const estadosPermitidos = estadosCreacion.filter((e) => e.codigo !== PRESUPUESTO_ASIGNADO || can('act_edit'));
    const meses = useMemo(mesesDisponibles, []);
    const { data, setData, post, processing, errors, transform } = useForm({
        regional: '',
        agencia_id: '',
        mes: inicial?.mes ?? meses[0].valor,
        coor_regional_id: '',
        responsable_id: '',
        actividades: [] as ActividadForm[],
    });
    const errores = errors as Record<string, string>;

    const [agencias, setAgencias] = useState<AgenciaOpcion[]>([]);
    const [datosAgencia, setDatosAgencia] = useState<DatosAgencia | null>(null);
    const [cargando, setCargando] = useState<'agencias' | 'agencia' | null>(null);
    const [errorCarga, setErrorCarga] = useState<string | null>(null);
    const agenciaSolicitada = useRef('');
    const regionalSolicitada = useRef('');

    // Programación existente de la agencia en el mes (modo "agregar actividades")
    const [existente, setExistente] = useState<ProgramacionExistente | null>(null);
    const consultaExistente = useRef('');
    const [promotores, setPromotores] = useState<PromotorAsignado[] | null>(null);
    const etiquetaMes = meses.find((m) => m.valor === data.mes)?.etiqueta ?? data.mes;
    const nombreAgencia = agencias.find((a) => a.codigo === data.agencia_id)?.nombre ?? '';

    // Fila para agregar una actividad: fecha + tipo
    const [nuevaFecha, setNuevaFecha] = useState('');
    const [nuevoTipo, setNuevoTipo] = useState('');
    const [errorNueva, setErrorNueva] = useState<string | null>(null);
    const limites = limitesMes(data.mes);

    const consultarExistente = (agencia: string, mes: string) => {
        setExistente(null);
        setPromotores(null);
        const clave = `${agencia}|${mes}`;
        consultaExistente.current = clave;
        if (!agencia) return;

        obtenerJson<{ programacion: ProgramacionExistente | null; promotores?: PromotorAsignado[] }>(
            url(`/actividades/datos/programacion?agencia=${encodeURIComponent(agencia)}&mes=${mes}`),
        )
            .then((respuesta) => {
                if (consultaExistente.current !== clave) return; // respuesta de una consulta anterior
                setPromotores(Array.isArray(respuesta?.promotores) ? respuesta.promotores : []);
                // Solo cuenta como existente si trae sus fechas (nunca un objeto vacío)
                const programacion = respuesta?.programacion && Array.isArray(respuesta.programacion.fechas) ? respuesta.programacion : null;
                setExistente(programacion);
                if (programacion) {
                    // Se conservan los responsables de la programación existente
                    setData((prev) => ({
                        ...prev,
                        coor_regional_id: programacion.coorRegional.coduser,
                        responsable_id: programacion.responsable.coduser,
                    }));
                }
            })
            .catch(() => setErrorCarga('No se pudo verificar si la agencia ya tiene programación en el mes.'));
    };

    // Regional -> carga sus agencias; lo que dependía de la agencia anterior se limpia
    const cambiarRegional = (regional: string) => {
        setData((prev) => ({
            ...prev,
            regional,
            agencia_id: '',
            coor_regional_id: '',
            actividades: prev.actividades.map((a) => ({ ...a, ciudad_id: '', punto_satelite: '', responsable_evento_id: '', productos: [], asesores: [] })),
        }));
        setAgencias([]);
        setDatosAgencia(null);
        setErrorCarga(null);
        consultarExistente('', data.mes);
        agenciaSolicitada.current = '';
        regionalSolicitada.current = regional;
        if (!regional) return Promise.resolve();

        setCargando('agencias');
        return obtenerJson<AgenciaOpcion[]>(url(`/actividades/datos/agencias?regional=${encodeURIComponent(regional)}`))
            .then((lista) => {
                if (regionalSolicitada.current === regional) setAgencias(lista);
            })
            .catch(() => setErrorCarga('No se pudieron cargar las agencias. Intente de nuevo.'))
            .finally(() => setCargando(null));
    };

    // mes: se pasa explícito cuando se llama antes de que data.mes se actualice (carga inicial)
    const cambiarAgencia = (codigo: string, mes: string = data.mes) => {
        consultarExistente(codigo, mes);
        // Otra agencia = otro inventario, otros municipios y otros asesores
        setData((prev) => ({
            ...prev,
            agencia_id: codigo,
            coor_regional_id: '',
            actividades: prev.actividades.map((a) => ({ ...a, ciudad_id: '', punto_satelite: '', responsable_evento_id: '', productos: [], asesores: [] })),
        }));
        setDatosAgencia(null);
        setErrorCarga(null);
        agenciaSolicitada.current = codigo;
        if (!codigo) return;

        setCargando('agencia');
        obtenerJson<DatosAgencia>(url(`/actividades/datos/agencia/${encodeURIComponent(codigo)}`))
            .then((datos) => {
                if (agenciaSolicitada.current !== codigo) return; // llegó la respuesta de una agencia anterior
                setDatosAgencia(datos);
                if (datos.coordinadoresRegionales.length === 1) {
                    setData((prev) => ({ ...prev, coor_regional_id: prev.coor_regional_id || datos.coordinadoresRegionales[0].coduser }));
                }
            })
            .catch(() => setErrorCarga('No se pudieron cargar los datos de la agencia. Intente de nuevo.'))
            .finally(() => setCargando(null));
    };

    const cambiarMes = (mes: string) => {
        if (data.actividades.length > 0 && !window.confirm('Al cambiar el mes se quitan las actividades agregadas. ¿Desea continuar?')) {
            return;
        }
        setData((prev) => ({ ...prev, mes, actividades: [] }));
        setNuevaFecha('');
        setErrorNueva(null);
        consultarExistente(data.agencia_id, mes);
    };

    // Llegando desde una actividad: se cargan su regional, agencia y mes
    useEffect(() => {
        if (!inicial) return;
        cambiarRegional(inicial.regional).then(() => cambiarAgencia(inicial.agencia_id, inicial.mes));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir la página
    }, []);

    const agregarActividad = () => {
        if (!nuevaFecha || !nuevoTipo) {
            setErrorNueva('Escriba la fecha y seleccione el tipo de actividad.');
            return;
        }
        if (nuevaFecha < limites.min || nuevaFecha > limites.max) {
            setErrorNueva('La fecha debe estar dentro del mes seleccionado.');
            return;
        }
        if (data.actividades.some((a) => a.fecha === nuevaFecha)) {
            setErrorNueva('Ya hay una actividad agregada para esa fecha.');
            return;
        }
        const ocupada = existente?.fechas.find((f) => f.fecha === nuevaFecha);
        if (ocupada) {
            setErrorNueva(`Ya existe la actividad #${ocupada.id} en esa fecha para esta agencia.`);
            return;
        }

        const nueva: ActividadForm = {
            fecha: nuevaFecha,
            actividad_tipo_id: nuevoTipo,
            ciudad_id: '',
            punto_satelite: '',
            estado: estadosPermitidos[0]?.codigo ?? '',
            tipo_responsable: '',
            responsable_evento_id: '',
            productos: [],
            asesores: [],
            checklist: [],
            // En punto satélite el tipo de responsable queda fijo
            ...cambiosPorTipo(undefined, gruposAsesores[nuevoTipo]),
        };
        setData((prev) => ({
            ...prev,
            actividades: [...prev.actividades, nueva].sort((a, b) => a.fecha.localeCompare(b.fecha)),
        }));
        setNuevaFecha('');
        setErrorNueva(null);
    };

    // Enter en la fila de agregar agrega la actividad en vez de enviar el formulario
    const agregarConEnter = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            agregarActividad();
        }
    };

    const actualizarActividad = (fecha: string, cambios: Partial<ActividadForm>) => {
        setData((prev) => ({ ...prev, actividades: prev.actividades.map((a) => (a.fecha === fecha ? { ...a, ...cambios } : a)) }));
    };

    const quitarActividad = (fecha: string) => {
        setData((prev) => ({ ...prev, actividades: prev.actividades.filter((a) => a.fecha !== fecha) }));
    };

    const guardar = (e: FormEvent) => {
        e.preventDefault();

        // Solo los campos que espera el servidor (sin nombres ni referencias de productos)
        transform((d) => ({
            regional: d.regional,
            agencia_id: d.agencia_id,
            mes: d.mes,
            coor_regional_id: d.coor_regional_id,
            responsable_id: d.responsable_id,
            actividades: d.actividades.map((a) => ({
                fecha: a.fecha,
                actividad_tipo_id: a.actividad_tipo_id,
                ciudad_id: a.ciudad_id,
                punto_satelite: a.punto_satelite,
                estado: a.estado,
                tipo_responsable: a.tipo_responsable,
                responsable_evento_id: a.responsable_evento_id,
                productos: a.productos.map((p) => ({ producto: p.producto, cantidad: p.cantidad })),
                asesores: a.asesores,
                checklist: a.checklist.map((c) => ({
                    checklist_item_id: c.checklist_item_id,
                    nombre: c.nombre,
                    presupuesto_asignado: c.presupuesto_asignado,
                })),
            })),
        }));

        post(url('/actividades/programacion'), { preserveScroll: true });
    };

    const hayErrores = Object.keys(errores).length > 0;

    return (
        <AppLayout titulo={existente ? 'Actividades › Agregar actividades' : 'Actividades › Nueva programación'} icono={<IconoActividades />}>
            <Head title={existente ? 'Agregar actividades' : 'Nueva programación'} />

            <PestanasActividades />

            <form onSubmit={guardar} className="space-y-4">
                {hayErrores && (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        {errores.actividades ?? 'Hay campos por corregir. Revise los que están marcados en rojo.'}
                    </p>
                )}
                {errorCarga && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{errorCarga}</p>}

                <Seccion titulo="Información general">
                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
                        <Campo etiqueta="Regional" obligatorio error={errores.regional}>
                            <select value={data.regional} onChange={(e) => cambiarRegional(e.target.value)} className={inputClass}>
                                <option value="">SELECCIONE</option>
                                {regionales.map((r) => (
                                    <option key={r} value={r}>
                                        {r}
                                    </option>
                                ))}
                            </select>
                        </Campo>

                        <Campo etiqueta="Agencia" obligatorio error={errores.agencia_id}>
                            <SelectBuscable
                                opciones={agencias.map((a) => ({ valor: a.codigo, etiqueta: a.nombre }))}
                                valor={data.agencia_id}
                                onChange={(codigo) => cambiarAgencia(codigo)}
                                placeholder={cargando === 'agencias' ? 'Cargando...' : data.regional ? 'SELECCIONE' : 'Seleccione la regional'}
                                disabled={!data.regional || cargando === 'agencias'}
                                conError={!!errores.agencia_id}
                            />
                        </Campo>

                        <Campo etiqueta="Mes actividad" obligatorio error={errores.mes}>
                            <select value={data.mes} onChange={(e) => cambiarMes(e.target.value)} className={inputClass}>
                                {meses.map((m) => (
                                    <option key={m.valor} value={m.valor}>
                                        {m.etiqueta}
                                    </option>
                                ))}
                            </select>
                        </Campo>

                        {promotores !== null && (
                            <Campo etiqueta="Promotor asignado (Promotoría)">
                                <p className="py-2 text-sm text-slate-700">
                                    {promotores.length === 0 ? (
                                        <span className="text-slate-400">Sin promotor programado en {etiquetaMes}</span>
                                    ) : (
                                        promotores.map((p, i) => (
                                            <span key={p.id}>
                                                {i > 0 && ', '}
                                                <span className="font-medium">{p.nombre}</span>
                                                {p.cargo && <span className="text-xs text-slate-400"> ({p.cargo})</span>}
                                            </span>
                                        ))
                                    )}
                                </p>
                            </Campo>
                        )}
                    </div>
                </Seccion>

                {/* Mientras llegan coordinador, responsables, municipios, asesores e inventario de la agencia */}
                {cargando === 'agencia' && (
                    <div role="status" className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                        <svg className="h-4 w-4 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none">
                            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
                            <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                        </svg>
                        <p>
                            Cargando la información de <strong>{nombreAgencia || 'la agencia'}</strong>: responsables, municipios, asesores e inventario…
                        </p>
                    </div>
                )}

                {existente && (
                    <div className="flex gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                        <svg className="mt-0.5 shrink-0" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <circle cx="12" cy="12" r="10" />
                            <path d="M12 16v-4M12 8h.01" />
                        </svg>
                        <p>
                            <strong>{nombreAgencia || 'La agencia'}</strong> ya tiene programación en <strong>{etiquetaMes}</strong> con{' '}
                            {existente.fechas.length} actividad(es). Las actividades que agregue se sumarán a esa programación y se conservan sus
                            responsables.
                        </p>
                    </div>
                )}

                {existente ? (
                    <Seccion titulo="Responsables (de la programación existente)">
                        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                            <Campo etiqueta="Coordinador regional">
                                <input value={existente.coorRegional.nombre} disabled className={inputClass} />
                            </Campo>
                            <Campo etiqueta="Responsable mercadeo">
                                <input value={existente.responsable.nombre} disabled className={inputClass} />
                            </Campo>
                        </div>
                    </Seccion>
                ) : (
                    <Seccion titulo="Responsables">
                        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                            <Campo etiqueta="Coordinador regional" obligatorio error={errores.coor_regional_id}>
                                <SelectBuscable
                                    opciones={(datosAgencia?.coordinadoresRegionales ?? []).map((c) => ({ valor: c.coduser, etiqueta: c.nombre }))}
                                    valor={data.coor_regional_id}
                                    onChange={(v) => setData('coor_regional_id', v)}
                                    placeholder={cargando === 'agencia' ? 'Cargando...' : data.agencia_id ? 'SELECCIONE' : 'Seleccione la agencia'}
                                    disabled={!datosAgencia}
                                    conError={!!errores.coor_regional_id}
                                />
                                {datosAgencia && datosAgencia.coordinadoresRegionales.length === 0 && (
                                    <p className="mt-1 text-xs text-amber-700">La agencia no tiene coordinador regional asignado.</p>
                                )}
                            </Campo>

                            <Campo etiqueta="Responsable mercadeo" obligatorio error={errores.responsable_id}>
                                <SelectBuscable
                                    opciones={responsables.map((r) => ({ valor: r.coduser, etiqueta: r.nombre }))}
                                    valor={data.responsable_id}
                                    onChange={(v) => setData('responsable_id', v)}
                                    conError={!!errores.responsable_id}
                                />
                                {responsables.length === 0 && (
                                    <p className="mt-1 text-xs text-amber-700">
                                        Ningún usuario tiene un perfil con el permiso "Puede ser responsable de actividad".
                                    </p>
                                )}
                            </Campo>
                        </div>
                    </Seccion>
                )}

                <Seccion
                    titulo="Actividades del mes"
                    acciones={<span className="text-xs font-medium text-blue-700">{data.actividades.length} actividad(es) agregada(s)</span>}
                >
                    {datosAgencia?.municipiosOrigen === 'departamento' && (
                        <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            La agencia no tiene correrías registradas; se muestran los municipios de su departamento.
                        </p>
                    )}

                    {/* Agregar: fecha + tipo */}
                    <div className="grid gap-3 rounded-lg border border-dashed border-blue-200 bg-blue-50/40 p-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
                        <Campo etiqueta="Fecha actividad" obligatorio>
                            <input
                                type="date"
                                value={nuevaFecha}
                                min={limites.min}
                                max={limites.max}
                                onChange={(e) => setNuevaFecha(e.target.value)}
                                onKeyDown={agregarConEnter}
                                className={inputClass}
                            />
                        </Campo>

                        <Campo etiqueta="Tipo de actividad" obligatorio>
                            <select value={nuevoTipo} onChange={(e) => setNuevoTipo(e.target.value)} onKeyDown={agregarConEnter} className={inputClass}>
                                <option value="">SELECCIONE</option>
                                {tipos.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nombre}
                                    </option>
                                ))}
                            </select>
                        </Campo>

                        <button
                            type="button"
                            onClick={agregarActividad}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                        >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            Agregar
                        </button>
                    </div>
                    {errorNueva && <p className="mt-2 text-xs text-red-600">{errorNueva}</p>}

                    {/* Actividades agregadas */}
                    {data.actividades.length === 0 ? (
                        <p className="py-6 text-center text-sm text-slate-400">Aún no ha agregado actividades para este mes.</p>
                    ) : (
                        <div className="mt-4 space-y-3">
                            {data.actividades.map((actividad, i) => (
                                <TarjetaActividad
                                    key={actividad.fecha}
                                    actividad={actividad}
                                    error={(campo) => errores[`actividades.${i}.${campo}`]}
                                    tipos={tipos}
                                    tiposResponsable={tiposResponsable}
                                    gruposAsesores={gruposAsesores}
                                    estados={estadosPermitidos}
                                    checklist={checklist}
                                    datosAgencia={datosAgencia}
                                    agenciaSeleccionada={!!data.agencia_id}
                                    onChange={(cambios) => actualizarActividad(actividad.fecha, cambios)}
                                    onQuitar={() => quitarActividad(actividad.fecha)}
                                />
                            ))}
                        </div>
                    )}
                </Seccion>

                <div className="flex justify-end gap-2">
                    <Link href={url('/actividades')} className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-300">
                        Cancelar
                    </Link>
                    <button
                        type="submit"
                        disabled={processing}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                        {processing ? 'Guardando…' : existente ? 'Agregar a la programación' : 'Guardar programación'}
                    </button>
                </div>
            </form>
        </AppLayout>
    );
}

interface TarjetaActividadProps {
    actividad: ActividadForm;
    error: (campo: string) => string | undefined;
    tipos: Item[];
    tiposResponsable: { valor: string; nombre: string }[];
    gruposAsesores: Record<string, string>;
    estados: EstadoCreacion[];
    checklist: Item[];
    datosAgencia: DatosAgencia | null;
    agenciaSeleccionada: boolean;
    onChange: (cambios: Partial<ActividadForm>) => void;
    onQuitar: () => void;
}

// Una actividad agregada: fecha fija, tipo y municipio editables, y su detalle (productos, asesores, checklist)
function TarjetaActividad({
    actividad,
    error,
    tipos,
    tiposResponsable,
    gruposAsesores,
    estados,
    checklist,
    datosAgencia,
    agenciaSeleccionada,
    onChange,
    onQuitar,
}: TarjetaActividadProps) {
    const [fecha, diaSemana] = formatearFecha(actividad.fecha);

    // En agencia y en correría los asesores salen de Manager (planta / externos); en punto satélite, solo el asesor
    // de planta del punto escogido; en los demás tipos, de toolset_perf
    const grupo = gruposAsesores[actividad.actividad_tipo_id];
    const satelite = grupo === GRUPO_SATELITE;
    const punto = datosAgencia?.puntosSatelite.find((p) => p.codigo === actividad.punto_satelite);
    const cambiarTipo = (tipo: string) => onChange({ actividad_tipo_id: tipo, ...cambiosPorTipo(grupo, gruposAsesores[tipo]) });
    const totalAsignado = actividad.checklist.reduce((suma, c) => suma + (Number(c.presupuesto_asignado) || 0), 0);

    return (
        <div className="rounded-lg border border-blue-200 bg-white shadow-sm">
            <div className="grid gap-3 border-b border-slate-100 p-3 md:grid-cols-[150px_1fr_1fr_1fr_auto] md:items-start">
                <div className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5">
                    <p className="text-sm font-semibold text-slate-700">{fecha}</p>
                    <p className="text-xs text-slate-500 capitalize">{diaSemana}</p>
                    {error('fecha') && <p className="text-xs text-red-600">{error('fecha')}</p>}
                </div>

                <div>
                    <select
                        value={actividad.actividad_tipo_id}
                        onChange={(e) => cambiarTipo(e.target.value)}
                        className={`${inputClass} ${error('actividad_tipo_id') ? 'border-red-400' : ''}`}
                    >
                        {tipos.map((t) => (
                            <option key={t.id} value={t.id}>
                                {t.nombre}
                            </option>
                        ))}
                    </select>
                    {error('actividad_tipo_id') && <p className="mt-1 text-xs text-red-600">{error('actividad_tipo_id')}</p>}
                </div>

                <div>
                    <SelectBuscable
                        opciones={(datosAgencia?.municipios ?? []).map((m) => ({ valor: String(m.id), etiqueta: m.nombre }))}
                        valor={actividad.ciudad_id}
                        onChange={(v) => onChange({ ciudad_id: v })}
                        placeholder={datosAgencia ? 'MUNICIPIO' : 'Seleccione la agencia'}
                        disabled={!datosAgencia}
                        conError={!!error('ciudad_id')}
                    />
                    {error('ciudad_id') && <p className="mt-1 text-xs text-red-600">{error('ciudad_id')}</p>}
                </div>

                {/* Estado mercadeo con el que se crea; en PROGRAMADA el presupuesto se digita después editando la actividad */}
                <div>
                    <select
                        value={actividad.estado}
                        onChange={(e) => onChange({ estado: e.target.value })}
                        title="Estado mercadeo"
                        className={`${inputClass} ${error('estado') ? 'border-red-400' : ''}`}
                    >
                        {estados.map((e) => (
                            <option key={e.codigo} value={e.codigo}>
                                {e.nombre}
                            </option>
                        ))}
                    </select>
                    {error('estado') ? (
                        <p className="mt-1 text-xs text-red-600">{error('estado')}</p>
                    ) : actividad.estado === PRESUPUESTO_ASIGNADO ? (
                        totalAsignado > 0 ? (
                            <p className="mt-1 text-xs text-slate-500">Presupuesto: ${totalAsignado.toLocaleString('es-CO')}</p>
                        ) : (
                            <p className="mt-1 text-xs text-amber-700">Digite el presupuesto en el checklist.</p>
                        )
                    ) : (
                        <p className="mt-1 text-xs text-slate-500">El presupuesto se puede digitar después.</p>
                    )}
                </div>

                <button
                    type="button"
                    onClick={onQuitar}
                    title="Quitar esta actividad"
                    className="inline-flex h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition-colors hover:border-red-300 hover:bg-red-100"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18" />
                        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    </svg>
                    Quitar
                </button>
            </div>

            <div className="space-y-4 p-3">
                {/* Responsable evento del día (empleado de Manager según el tipo); en punto satélite, el asesor de planta del punto */}
                <div className={`grid gap-x-6 gap-y-4 ${satelite ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {satelite && (
                        <PuntoSateliteCampo
                            puntos={datosAgencia?.puntosSatelite ?? null}
                            valor={actividad.punto_satelite}
                            onChange={(p) => onChange(cambiosPorPunto(p))}
                            error={error('punto_satelite')}
                        />
                    )}
                    <ResponsableEvento
                        tipos={tiposResponsable}
                        responsables={
                            satelite
                                ? responsablesDelPunto(punto)
                                : datosAgencia && !datosAgencia.responsablesError
                                  ? datosAgencia.responsablesAgencia
                                  : null
                        }
                        mensaje={
                            !agenciaSeleccionada
                                ? 'Seleccione la agencia para ver los responsables.'
                                : satelite
                                  ? datosAgencia && mensajePunto(punto)
                                  : datosAgencia?.responsablesError
                        }
                        mensajeVacio={satelite ? mensajePunto(punto) : undefined}
                        tipo={actividad.tipo_responsable}
                        responsable={actividad.responsable_evento_id}
                        onChange={onChange}
                        error={error}
                        tipoFijo={satelite}
                    />
                </div>

                <DetalleActividad
                    valor={actividad}
                    onChange={onChange}
                    inventario={datosAgencia && !datosAgencia.inventarioError ? datosAgencia.inventario : null}
                    mensajeInventario={
                        !agenciaSeleccionada ? 'Seleccione la agencia para ver su inventario.' : (datosAgencia?.inventarioError ?? 'Cargando inventario...')
                    }
                    asesores={(satelite ? punto?.asesores : grupo ? datosAgencia?.asesoresManager[grupo] : datosAgencia?.asesores) ?? []}
                    tituloAsesores={grupo ? TITULOS_ASESORES[grupo] : 'Asesores'}
                    mensajeAsesores={
                        !agenciaSeleccionada
                            ? 'Seleccione la agencia para ver sus asesores.'
                            : satelite
                              ? datosAgencia
                                  ? mensajePunto(punto)
                                  : undefined
                              : grupo && datosAgencia && datosAgencia.asesoresManager[grupo] === null
                                ? datosAgencia.asesoresManagerError
                                : undefined
                    }
                    checklist={checklist}
                    error={error}
                />
            </div>
        </div>
    );
}
