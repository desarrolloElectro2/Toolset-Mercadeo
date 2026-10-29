import { Head, Link, useForm } from '@inertiajs/react';
import { ChangeEvent, FormEvent, useState } from 'react';
import Campo, { inputClass } from '@/components/Campo';
import { IconoPromotoria } from '@/components/Iconos';
import ModalConfirmar from '@/components/ModalConfirmar';
import PestanasPromotoria from '@/components/promotoria/PestanasPromotoria';
import Seccion from '@/components/Seccion';
import { camposUbicacion, textoUbicacion, useUbicacion } from '@/hooks/useUbicacion';
import AppLayout from '@/layouts/AppLayout';
import { url } from '@/lib/url';

interface Cierre {
    fecha: string | null; // "2026-10-29 17:45"
    usuario: string;
    latitud: number | null;
    longitud: number | null;
    precision: number | null;
    observacion: string;
    tieneFoto: boolean;
}

interface Props {
    plan: {
        id: number;
        mes: string;
        dependencia: string;
        promotor: string;
        cargo: string;
        regional: string;
        agencia: string;
        estado: 'ABIERTA' | 'CERRADA';
        puedeCerrar: boolean;
        cierre: Cierre | null;
    };
    visitas: { id: number; fecha: string; jornada: string; lugar: string; observacion: string; estado: string }[];
}

interface FormCierre {
    foto: File | null;
    observacion: string;
}

const claseArchivo =
    'block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-blue-700 hover:file:bg-blue-100';

// "2026-11-03" -> ["03/11/2026", "martes"]
function formatearFecha(fecha: string): [string, string] {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    const diaSemana = new Date(anio, mes - 1, dia).toLocaleDateString('es-CO', { weekday: 'long' });
    return [`${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${anio}`, diaSemana];
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string | null }) {
    return (
        <div>
            <p className="text-xs font-medium text-slate-500">{etiqueta}</p>
            <p className="mt-0.5 text-sm text-slate-800">{valor || '—'}</p>
        </div>
    );
}

export default function Show({ plan, visitas }: Props) {
    const { data, setData, post, processing, errors, transform } = useForm<FormCierre>({ foto: null, observacion: '' });
    const errores = errors as Record<string, string>;
    const [vista, setVista] = useState<string | null>(null);
    const [confirmando, setConfirmando] = useState(false);
    // La ubicación solo se pide a quien puede cerrar el plan
    const ubicacion = useUbicacion(plan.puedeCerrar);

    const elegirFoto = (e: ChangeEvent<HTMLInputElement>) => {
        const archivo = e.target.files?.[0] ?? null;
        setData('foto', archivo);
        setVista(archivo ? URL.createObjectURL(archivo) : null);
    };

    // Antes de cerrar se confirma: el cierre no se puede deshacer
    const pedirConfirmacion = (e: FormEvent) => {
        e.preventDefault();
        setConfirmando(true);
    };

    const cerrar = () => {
        transform((d) => ({ ...d, ...camposUbicacion(ubicacion) }));
        post(url(`/promotoria/cierre/${plan.id}`), {
            forceFormData: true,
            preserveScroll: true,
            onFinish: () => setConfirmando(false),
        });
    };

    const cierre = plan.cierre;
    const enlaceMapa = cierre?.latitud != null && cierre.longitud != null ? `https://www.google.com/maps?q=${cierre.latitud},${cierre.longitud}` : null;

    return (
        <AppLayout titulo={`Promotoría › Plan de trabajo #${plan.id}`} icono={<IconoPromotoria />}>
            <Head title={`Plan de trabajo #${plan.id}`} />

            <PestanasPromotoria />

            <div className="space-y-4">
                <Seccion
                    titulo="Plan de trabajo"
                    acciones={
                        plan.estado === 'CERRADA' ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Cerrado</span>
                        ) : (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">Abierto</span>
                        )
                    }
                >
                    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
                        <Dato etiqueta="Mes" valor={plan.mes} />
                        <Dato etiqueta="Dependencia" valor={plan.dependencia} />
                        <Dato etiqueta="Promotor" valor={plan.cargo ? `${plan.promotor} (${plan.cargo})` : plan.promotor} />
                        {plan.agencia && (
                            <>
                                <Dato etiqueta="Regional" valor={plan.regional} />
                                <Dato etiqueta="Agencia principal" valor={plan.agencia} />
                            </>
                        )}
                    </div>
                </Seccion>

                <Seccion titulo="Visitas del plan" acciones={<span className="text-xs font-medium text-blue-700">{visitas.length} visita(s)</span>}>
                    {visitas.length === 0 ? (
                        <p className="py-6 text-center text-sm text-slate-400">El plan no tiene visitas.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                                        <th className="w-36 py-2 pr-3 font-medium">Fecha</th>
                                        <th className="w-32 py-2 pr-3 font-medium">Franja horaria</th>
                                        <th className="py-2 pr-3 font-medium">{plan.agencia ? 'Agencia / punto satélite' : 'Zona'}</th>
                                        <th className="py-2 pr-3 font-medium">Observación</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visitas.map((v) => {
                                        const [fecha, dia] = formatearFecha(v.fecha);
                                        return (
                                            <tr key={v.id} className="border-b border-slate-100 align-top last:border-0">
                                                <td className="py-2 pr-3">
                                                    <p className="font-medium text-slate-700">{fecha}</p>
                                                    <p className="text-xs text-slate-400 capitalize">{dia}</p>
                                                </td>
                                                <td className="py-2 pr-3 text-slate-700">{v.jornada}</td>
                                                <td className="py-2 pr-3 text-slate-700">{v.lugar || '—'}</td>
                                                <td className="py-2 pr-3 text-slate-600">{v.observacion || '—'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Seccion>

                {cierre ? (
                    <Seccion titulo="Cierre del plan de trabajo">
                        <div className="grid gap-6 sm:grid-cols-[1fr_280px]">
                            <div className="grid content-start gap-x-6 gap-y-4 sm:grid-cols-2">
                                <Dato etiqueta="Fecha y hora del cierre" valor={cierre.fecha ? `${formatearFecha(cierre.fecha.slice(0, 10))[0]} ${cierre.fecha.slice(11)}` : null} />
                                <Dato etiqueta="Cerrado por" valor={cierre.usuario} />
                                <div>
                                    <p className="text-xs font-medium text-slate-500">Ubicación del cierre</p>
                                    {enlaceMapa ? (
                                        <a href={enlaceMapa} target="_blank" rel="noreferrer" className="mt-0.5 inline-block text-sm font-medium text-blue-700 hover:underline">
                                            {cierre.latitud?.toFixed(5)}, {cierre.longitud?.toFixed(5)}
                                            {cierre.precision != null && ` (±${cierre.precision} m)`} · Ver en el mapa
                                        </a>
                                    ) : (
                                        <p className="mt-0.5 text-sm text-slate-800">—</p>
                                    )}
                                </div>
                                <Dato etiqueta="Observación" valor={cierre.observacion} />
                            </div>
                            {cierre.tieneFoto && (
                                <a href={url(`/promotoria/cierre/${plan.id}/foto`)} target="_blank" rel="noreferrer" title="Abrir la foto">
                                    <img
                                        src={url(`/promotoria/cierre/${plan.id}/foto`)}
                                        alt="Foto del cierre"
                                        className="w-full rounded-lg border border-slate-200 object-cover"
                                    />
                                </a>
                            )}
                        </div>
                    </Seccion>
                ) : plan.puedeCerrar ? (
                    <form onSubmit={pedirConfirmacion}>
                        <Seccion titulo="Cerrar plan de trabajo">
                            <div className="grid gap-6 sm:grid-cols-[1fr_280px]">
                                <div className="space-y-4">
                                    <Campo etiqueta="Foto del cierre" obligatorio error={errores.foto}>
                                        <input type="file" accept="image/jpeg,image/png" onChange={elegirFoto} className={claseArchivo} />
                                    </Campo>
                                    <Campo etiqueta="Observación" error={errores.observacion}>
                                        <textarea
                                            value={data.observacion}
                                            onChange={(e) => setData('observacion', e.target.value)}
                                            maxLength={1000}
                                            rows={3}
                                            className={inputClass}
                                        />
                                    </Campo>
                                    {/* La ubicación es obligatoria: se guarda con el cierre y se escribe sobre la foto */}
                                    <p className={`text-xs ${ubicacion.estado === 'ok' ? 'text-slate-500' : 'text-amber-700'}`}>
                                        {ubicacion.estado === 'ok' || ubicacion.estado === 'buscando'
                                            ? textoUbicacion(ubicacion)
                                            : 'No se tiene la ubicación del dispositivo. Para cerrar el plan permita el acceso a la ubicación en el navegador y recargue la página.'}
                                    </p>
                                    {(errores.latitud || errores.longitud) && <p className="text-xs text-red-600">{errores.latitud ?? errores.longitud}</p>}
                                </div>
                                {vista && <img src={vista} alt="Vista previa de la foto" className="w-full rounded-lg border border-slate-200 object-cover" />}
                            </div>
                        </Seccion>

                        <div className="mt-4 flex justify-end gap-2">
                            <Link href={url('/promotoria/cierre')} className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-300">
                                Cancelar
                            </Link>
                            <button
                                type="submit"
                                disabled={processing || !data.foto || ubicacion.estado !== 'ok'}
                                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                            >
                                Cerrar plan de trabajo
                            </button>
                        </div>
                    </form>
                ) : (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                        El plan de trabajo aún no ha sido cerrado por el promotor.
                    </p>
                )}

                {(cierre || !plan.puedeCerrar) && (
                    <div className="flex justify-end">
                        <Link href={url('/promotoria/cierre')} className="rounded-lg bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-300">
                            Regresar
                        </Link>
                    </div>
                )}
            </div>

            <ModalConfirmar
                abierto={confirmando}
                titulo="Cerrar plan de trabajo"
                textoConfirmar="Cerrar plan"
                procesando={processing}
                onConfirmar={cerrar}
                onCancelar={() => setConfirmando(false)}
            >
                ¿Seguro que desea cerrar el plan de trabajo #{plan.id} de {plan.mes}? Después de cerrarlo no se puede reabrir ni modificar.
            </ModalConfirmar>
        </AppLayout>
    );
}
