import Campo, { inputClass } from '@/components/Campo';
import SelectBuscable from '@/components/SelectBuscable';
import { PuntoSatelite } from '@/types/actividades';

interface Props {
    /** Puntos satélite de la agencia; null mientras no se puedan mostrar (sin agencia o cargando) */
    puntos: PuntoSatelite[] | null;
    valor: string;
    onChange: (punto: PuntoSatelite | undefined) => void;
    error?: string;
    soloLectura?: boolean;
}

/** Punto satélite de una "Actividad en pto satélite": de él salen el responsable evento y el asesor. Se usa al crear y al editar. */
export default function PuntoSateliteCampo({ puntos, valor, onChange, error, soloLectura = false }: Props) {
    if (soloLectura) {
        return (
            <Campo etiqueta="Punto satélite">
                <input value={puntos?.find((p) => p.codigo === valor)?.nombre ?? (valor || '—')} disabled className={inputClass} />
            </Campo>
        );
    }

    return (
        <Campo etiqueta="Punto satélite" obligatorio error={error}>
            <SelectBuscable
                opciones={(puntos ?? []).map((p) => ({ valor: p.codigo, etiqueta: p.nombre, detalle: p.ciudad?.nombre }))}
                valor={valor}
                onChange={(v) => onChange(puntos?.find((p) => p.codigo === v))}
                placeholder={puntos === null ? 'Seleccione la agencia' : 'SELECCIONE'}
                disabled={puntos === null}
                conError={!!error}
            />
            {puntos !== null && puntos.length === 0 && <p className="mt-1 text-xs text-amber-700">La agencia no tiene puntos satélite activos.</p>}
        </Campo>
    );
}
