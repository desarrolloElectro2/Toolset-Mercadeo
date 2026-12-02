import { router } from '@inertiajs/react';
import { useState } from 'react';
import { inputClass } from '@/components/Campo';
import { url } from '@/lib/url';
import { FiltrosTablero, Tablero } from '@/types/tablero';
import SeccionComercial from './SeccionComercial';
import SeccionOperacion from './SeccionOperacion';
import SeccionPresupuesto from './SeccionPresupuesto';
import SeccionPromotoria from './SeccionPromotoria';

/** Gráficos de la página Principal (anexo "Reportes mercadeo") con sus filtros */
export default function TableroGraficos({ tablero }: { tablero: Tablero }) {
    const { filtros } = tablero;
    const [cargando, setCargando] = useState(false);

    const filtrar = (cambios: Partial<FiltrosTablero>) =>
        router.get(
            url('/'),
            { ...filtros, ...cambios },
            {
                preserveScroll: true,
                preserveState: true,
                replace: true,
                onStart: () => setCargando(true),
                onFinish: () => setCargando(false),
            },
        );

    return (
        <>
            <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
                <label className="text-xs font-medium text-slate-600">
                    Desde
                    <input
                        type="month"
                        value={filtros.desde}
                        max={filtros.hasta}
                        onChange={(e) => e.target.value && filtrar({ desde: e.target.value })}
                        className={`${inputClass} mt-1`}
                    />
                </label>
                <label className="text-xs font-medium text-slate-600">
                    Hasta
                    <input
                        type="month"
                        value={filtros.hasta}
                        min={filtros.desde}
                        onChange={(e) => e.target.value && filtrar({ hasta: e.target.value })}
                        className={`${inputClass} mt-1`}
                    />
                </label>
                <label className="text-xs font-medium text-slate-600">
                    Regional
                    <select value={filtros.regional} onChange={(e) => filtrar({ regional: e.target.value })} className={`${inputClass} mt-1`}>
                        <option value="">Todas</option>
                        {tablero.regionales.map((r) => (
                            <option key={r} value={r}>
                                {r}
                            </option>
                        ))}
                    </select>
                </label>
                <p className="ml-auto text-xs text-slate-400">{cargando ? 'Actualizando…' : 'Actividades por fecha programada · máximo 12 meses'}</p>
            </div>

            <div className={`mt-4 space-y-4 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
                <SeccionComercial datos={tablero.comercial} />
                <SeccionPresupuesto datos={tablero.presupuesto} />
                <SeccionOperacion datos={tablero.operacion} />
                <SeccionPromotoria datos={tablero.promotoria} />
            </div>
        </>
    );
}
