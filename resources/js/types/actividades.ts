// Tipos compartidos del módulo Actividades

export interface Item {
    id: number;
    nombre: string;
}

export interface Persona {
    coduser: string;
    nombre: string;
    /** Código de vendedor en Manager (asesores de planta / externos) */
    vendedor?: string | null;
}

/** Asesores de Manager por grupo; null si Manager no respondió */
export type AsesoresManager = Record<string, Persona[] | null>;

/** Título de la lista de asesores según su fuente */
export const TITULOS_ASESORES: Record<string, string> = { planta: 'Asesores de planta', externos: 'Asesores externos', satelite: 'Asesor del punto satélite' };

/** Grupo de asesores de la "Actividad en pto satélite": solo el asesor de planta del punto escogido */
export const GRUPO_SATELITE = 'satelite';

/** En una actividad en punto satélite el tipo de responsable es fijo */
export const TIPO_RESPONSABLE_SATELITE = 'EVENTO_PTO_SATELITE';

/** Punto satélite de la agencia con su municipio y sus asesores de planta activos en Manager (null = Manager no respondió) */
export interface PuntoSatelite {
    codigo: string;
    nombre: string;
    ciudad: Item | null;
    asesores: Persona[] | null;
}

/** Campos de la actividad que dependen de si es en punto satélite */
export interface CamposSatelite {
    punto_satelite: string;
    tipo_responsable: string;
    responsable_evento_id: string;
    asesores: string[];
    ciudad_id: string;
}

/**
 * Cambios al pasar de un tipo de actividad a otro: con otra lista de asesores se quitan los escogidos;
 * al entrar a punto satélite el tipo de responsable queda fijo y al salir se limpia junto con el punto.
 */
export function cambiosPorTipo(grupoAnterior: string | undefined, grupoNuevo: string | undefined): Partial<CamposSatelite> {
    const cambios: Partial<CamposSatelite> = grupoAnterior === grupoNuevo ? {} : { asesores: [] };
    if (grupoNuevo === GRUPO_SATELITE && grupoAnterior !== GRUPO_SATELITE) {
        return { ...cambios, punto_satelite: '', tipo_responsable: TIPO_RESPONSABLE_SATELITE, responsable_evento_id: '' };
    }
    if (grupoAnterior === GRUPO_SATELITE && grupoNuevo !== GRUPO_SATELITE) {
        return { ...cambios, punto_satelite: '', tipo_responsable: '', responsable_evento_id: '' };
    }
    return cambios;
}

/** Al escoger el punto: sus asesores de planta quedan asignados, el responsable se vuelve a escoger y se toma su municipio */
export function cambiosPorPunto(punto: PuntoSatelite | undefined): Partial<CamposSatelite> {
    return {
        punto_satelite: punto?.codigo ?? '',
        responsable_evento_id: '',
        asesores: (punto?.asesores ?? []).map((a) => a.coduser),
        ...(punto?.ciudad ? { ciudad_id: String(punto.ciudad.id) } : {}),
    };
}

/** Responsables de la actividad en punto satélite (los asesores de planta del punto), con la forma de ResponsableEvento */
export function responsablesDelPunto(punto: PuntoSatelite | undefined): Record<string, EmpleadoManager[]> | null {
    return punto?.asesores ? { [TIPO_RESPONSABLE_SATELITE]: punto.asesores.map((a) => ({ cedula: a.coduser, nombre: a.nombre })) } : null;
}

/** Aviso en lugar de la lista de asesores / responsables de una actividad en punto satélite (undefined = se puede escoger) */
export function mensajePunto(punto: PuntoSatelite | undefined): string | undefined {
    if (!punto) return 'Seleccione el punto satélite.';
    if (punto.asesores === null) return 'No se pudieron consultar los asesores del punto en Manager. Intente de nuevo en unos minutos.';
    if (punto.asesores.length === 0) return 'El punto satélite no tiene asesor de planta activo en Manager.';
    return undefined;
}

export interface ProductoInventario {
    producto: string;
    nombre: string;
    referencia: string | null;
    saldo: number;
}

export interface ProductoDia {
    producto: string;
    nombre: string;
    referencia: string | null;
    cantidad: string;
}

/** Elemento del checklist mercadeo de un día: fijo (checklist_item_id) o agregado con nombre libre (id null) */
export interface ItemChecklist {
    checklist_item_id: number | null;
    nombre: string;
    presupuesto_asignado: string;
    /** Lo pone la autorización del presupuesto; no se digita */
    presupuesto_autorizado: number | null;
}

/** Lo que se planea para un día además del tipo y el municipio */
export interface DetalleDia {
    productos: ProductoDia[];
    asesores: string[];
    checklist: ItemChecklist[];
}

/** Estado de la matriz parametrizable (Configuración › Estados actividad) */
export interface EstadoCatalogo {
    codigo: string;
    nombre: string;
    color: string;
    requiereInicio: boolean; // hora + foto de inicio
    requiereFin: boolean; // archivo de finalización
    requiereObservacion: boolean; // motivo obligatorio al pasar a este estado
    permiso: string; // permiso para asignarlo
}

/** Empleado de la nómina de Manager (responsable evento); se identifica por cédula */
export interface EmpleadoManager {
    cedula: string;
    nombre: string;
}
