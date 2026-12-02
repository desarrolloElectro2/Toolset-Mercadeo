// Datos del tablero de gráficos de Reportes (TableroReportesService)

export interface FiltrosTablero {
    desde: string; // "YYYY-MM"
    hasta: string;
    regional: string;
}

export interface EmbudoActividad {
    id: number;
    etiqueta: string;
    prospectos: number;
    perfilados: number;
    perfilaciones: number;
    posibles: number;
    ventas: number;
}

export interface Comercial {
    embudo: EmbudoActividad[];
    porTipo: { tipo: string; actividades: number; prospectos: number; perfilaciones: number }[];
    asesores: {
        asesor: string;
        actividades: number;
        prospectos: number;
        perfilaciones: number;
        ventas: number;
        posibles: number;
        enEspera: number;
        otras: number;
    }[];
    porLugar: { lugar: string; actividades: number; ventas: number; posibles: number }[];
}

export interface Presupuesto {
    porMes: { mes: string; etiqueta: string; asignado: number; legalizado: number }[];
    distribucion: { tipo: string; total: number; lugares: { lugar: string; total: number }[] }[];
    legalizaciones: { responsable: string; alDia: number; pendientes: number; retrasadas: number }[];
    diasLegalizacion: number;
}

export interface PuntoMapa {
    id: number;
    latitud: number;
    longitud: number;
    precision: number | null;
    lugar: string;
    fecha: string;
    tipo: string;
    agencia: string;
    municipio: string;
    estado: string;
}

export interface Operacion {
    estados: { codigo: string; estado: string; color: string; cantidad: number }[];
    mapa: { iniciadas: number; puntos: PuntoMapa[] };
    tiempos: { mes: string; etiqueta: string; autorizacion: number | null; inicio: number | null; cierre: number | null }[];
}

export interface Cumplimiento {
    programadas: number;
    cumplidas: number;
}

export interface Promotoria {
    corte: string;
    total: Cumplimiento;
    regionales: ({ regional: string } & Cumplimiento)[];
    lugares: string[];
    marcas: ({ marca: string; lugares: Record<string, Cumplimiento> } & Cumplimiento)[];
}

export interface Tablero {
    filtros: FiltrosTablero;
    regionales: string[];
    comercial: Comercial;
    presupuesto: Presupuesto;
    operacion: Operacion;
    promotoria: Promotoria;
}
