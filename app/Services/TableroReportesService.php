<?php

namespace App\Services;

use App\Models\Actividad;
use App\Models\ActividadTipo;
use App\Models\Agencia;
use App\Models\Ciudad;
use App\Models\PromotoriaVisita;
use App\Models\Usuario;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Gráficos de la página Principal (anexo "Reportes mercadeo", cambio 21-11-2026), entre dos meses y por regional.
 * Las actividades se toman por su fecha programada; las anuladas no cuentan salvo en el estatus del plan.
 *
 * 1. Efectividad comercial: con las actividades FINALIZADAS y lo que sus asesores registraron en toolset_perf el día
 *    de la actividad (ProspectosActividadService). Posible venta = perfilación que llegó a un estado VIABLE;
 *    venta concretada = perfilación con número de factura.
 * 2. Presupuesto: asignado vs. legalizado por mes, inversión (presupuesto asignado) por tipo de evento y lugar, y
 *    legalizaciones de las actividades finalizadas con presupuesto: al día, pendiente (hasta DIAS_LEGALIZACION días
 *    desde que se finalizó) o con retraso.
 * 3. Operación: actividades por estado, mapa con la ubicación de la foto de inicio y tiempos de gestión según el
 *    historial de estados (solicitud = PRESUPUESTO ASIGNADO, autorización = PRESUPUESTO AUTORIZADO, inicio = EN
 *    PROCESO, cierre = FIN ACTIVIDAD).
 * 4. Promotoría: visitas del plan de trabajo ya vencidas (fecha <= hoy) vs. las marcadas cumplidas, por regional y
 *    por marca del promotor según el lugar (agencia, punto satélite o ruta).
 */
class TableroReportesService
{
    public const DIAS_LEGALIZACION = 5;
    private const MAX_MESES = 12;
    private const MAX_ASESORES = 15;
    private const MAX_RESPONSABLES = 15;

    public const AGENCIA = 'Agencia';
    public const SATELITE = 'Punto satélite';
    public const CORRERIA = 'Correría';
    public const RUTA = 'Ruta';

    public function __construct(
        private ProspectosActividadService $prospectosService,
        private EstadoActividadService $estadoService,
        private ResponsableAgenciaService $responsableService,
        private PromotoriaService $promotoriaService,
    ) {
    }

    public function tablero(Request $request): array
    {
        $filtros = $this->filtros($request);
        $desde = Carbon::createFromFormat('Y-m-d', $filtros['desde'].'-01')->startOfMonth();
        $hasta = Carbon::createFromFormat('Y-m-d', $filtros['hasta'].'-01')->endOfMonth();

        $actividades = $this->actividades($desde, $hasta, $filtros['regional']);
        $validas = $actividades->where('estado', '<>', EstadoActividadService::ANULADA)->values();
        $finalizadas = $validas->filter(fn ($a) => $this->esFinalizada($a->estado))->values();
        $presupuesto = $this->presupuestoPorActividad($actividades->pluck('id')->all());
        $conteos = $this->prospectosService->conteosPorActividad($finalizadas);

        return [
            'filtros'    => $filtros,
            'regionales' => $this->promotoriaService->regionales(),
            'comercial'  => [
                'embudo'   => $this->embudo($finalizadas, $conteos),
                'porTipo'  => $this->prospectosPorTipo($finalizadas, $conteos),
                'asesores' => $this->desempenoAsesores($conteos),
                'porLugar' => $this->impactoPorLugar($finalizadas, $conteos),
            ],
            'presupuesto' => [
                'porMes'         => $this->asignadoVsLegalizado($validas, $presupuesto, $desde, $hasta),
                'distribucion'   => $this->distribucion($validas, $presupuesto),
                'legalizaciones' => $this->legalizaciones($finalizadas, $presupuesto),
                'diasLegalizacion' => self::DIAS_LEGALIZACION,
            ],
            'operacion' => [
                'estados' => $this->estatus($actividades),
                'mapa'    => $this->mapa($validas),
                'tiempos' => $this->tiempos($validas, $desde, $hasta),
            ],
            'promotoria' => $this->promotoria($desde, $hasta, $filtros['regional']),
        ];
    }

    // Meses "YYYY-MM": por defecto los últimos 6 hasta el actual; máximo MAX_MESES y desde <= hasta
    private function filtros(Request $request): array
    {
        $mes = fn ($valor) => is_string($valor) && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $valor) === 1 ? $valor : null;
        $hasta = $mes($request->query('hasta')) ?? now()->format('Y-m');
        $desde = $mes($request->query('desde')) ?? Carbon::createFromFormat('Y-m-d', "{$hasta}-01")->subMonths(5)->format('Y-m');

        if ($desde > $hasta) {
            [$desde, $hasta] = [$hasta, $desde];
        }
        $limite = Carbon::createFromFormat('Y-m-d', "{$hasta}-01")->subMonths(self::MAX_MESES - 1)->format('Y-m');
        if ($desde < $limite) {
            $desde = $limite;
        }

        return ['desde' => $desde, 'hasta' => $hasta, 'regional' => (string) $request->query('regional', '')];
    }

    /** @return Collection<int, Actividad> con agencia_id, regional y responsable_id de la programación */
    private function actividades(Carbon $desde, Carbon $hasta, string $regional): Collection
    {
        return Actividad::query()
            ->from('actividades as a')
            ->join('actividad_programaciones as p', 'p.id', '=', 'a.programacion_id')
            ->select(['a.*', 'p.agencia_id', 'p.regional', 'p.responsable_id'])
            ->whereBetween('a.fecha', [$desde->toDateString(), $hasta->toDateString()])
            ->when($regional !== '', fn ($q) => $q->where('p.regional', $regional))
            ->orderBy('a.fecha')->orderBy('a.id')
            ->get();
    }

    private function esFinalizada(string $estado): bool
    {
        return (bool) $this->estadoService->catalogo()->get($estado)?->requiere_fin;
    }

    /** id => [asignado, autorizado, legalizado] */
    private function presupuestoPorActividad(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        $checklist = DB::connection('mysql')->table('actividad_checklist')->whereIn('actividad_id', $ids)
            ->groupBy('actividad_id')
            ->selectRaw('actividad_id, coalesce(sum(presupuesto_asignado), 0) as asignado, coalesce(sum(presupuesto_autorizado), 0) as autorizado')
            ->get()->keyBy('actividad_id');
        $legalizado = DB::connection('mysql')->table('actividad_legalizaciones as l')
            ->join('actividad_legalizacion_archivos as f', 'f.legalizacion_id', '=', 'l.id')
            ->whereIn('l.actividad_id', $ids)
            ->groupBy('l.actividad_id')
            ->selectRaw('l.actividad_id, coalesce(sum(f.valor), 0) as total')
            ->pluck('total', 'actividad_id');

        return collect($ids)->mapWithKeys(fn ($id) => [$id => [
            'asignado'   => (float) ($checklist[$id]->asignado ?? 0),
            'autorizado' => (float) ($checklist[$id]->autorizado ?? 0),
            'legalizado' => (float) ($legalizado[$id] ?? 0),
        ]])->all();
    }

    /** Agencia, punto satélite o correría según el tipo de responsable (o, si no tiene, el tipo de actividad y el punto) */
    private function lugar(Actividad $a, Collection $tipos): string
    {
        return match ((string) $a->tipo_responsable) {
            'EVENTO_CORRERIA'     => self::CORRERIA,
            'EVENTO_PTO_SATELITE' => self::SATELITE,
            'EVENTO_AGENCIA'      => self::AGENCIA,
            default               => match (true) {
                str_contains(mb_strtoupper((string) ($tipos[$a->actividad_tipo_id] ?? '')), 'CORRER') => self::CORRERIA,
                (bool) $a->punto_satelite                                                             => self::SATELITE,
                default                                                                               => self::AGENCIA,
            },
        };
    }

    private function tipos(): Collection
    {
        return ActividadTipo::query()->pluck('nombre', 'id');
    }

    // ---------------------------------------------------------------- 1. Efectividad comercial

    /** Una fila por actividad finalizada; la pantalla suma todas o muestra la escogida */
    private function embudo(Collection $finalizadas, array $conteos): array
    {
        $tipos = $this->tipos();
        $agencias = Agencia::query()->whereIn('codagen', $finalizadas->pluck('agencia_id')->unique())->pluck('agennom', 'codagen');

        return $finalizadas->map(fn ($a) => [
            'id'            => $a->id,
            'etiqueta'      => "#{$a->id} · {$a->fecha->format('d/m/Y')} · ".($tipos[$a->actividad_tipo_id] ?? '').' · '.($agencias[$a->agencia_id] ?? $a->agencia_id),
            'prospectos'    => $conteos[$a->id]['prospectos'],
            'perfilados'    => $conteos[$a->id]['perfilados'],
            'perfilaciones' => $conteos[$a->id]['perfilaciones'],
            'posibles'      => $conteos[$a->id]['posibles'],
            'ventas'        => $conteos[$a->id]['ventas'],
        ])->values()->all();
    }

    private function prospectosPorTipo(Collection $finalizadas, array $conteos): array
    {
        $tipos = $this->tipos();

        return $finalizadas->groupBy(fn ($a) => $tipos[$a->actividad_tipo_id] ?? 'SIN TIPO')
            ->map(fn (Collection $g, string $tipo) => [
                'tipo'          => $tipo,
                'actividades'   => $g->count(),
                'prospectos'    => $g->sum(fn ($a) => $conteos[$a->id]['prospectos']),
                'perfilaciones' => $g->sum(fn ($a) => $conteos[$a->id]['perfilaciones']),
            ])
            ->sortByDesc('perfilaciones')->values()->all();
    }

    /** Asesores con más perfilaciones (sumadas en todas las actividades finalizadas), con el resultado de cada una */
    private function desempenoAsesores(array $conteos): array
    {
        return collect($conteos)->pluck('asesores')->flatten(1)
            ->groupBy('nombre')
            ->map(fn (Collection $g, string $nombre) => [
                'asesor'        => $nombre,
                'actividades'   => $g->count(),
                'prospectos'    => $g->sum('prospectos'),
                'perfilaciones' => $g->sum('perfilaciones'),
                'ventas'        => $g->sum('ventas'),
                'posibles'      => $g->sum('posibles'),
                'enEspera'      => $g->sum('enEspera'),
                'otras'         => $g->sum('otras'),
            ])
            ->filter(fn ($a) => $a['perfilaciones'] > 0 || $a['prospectos'] > 0)
            ->sortByDesc(fn ($a) => [$a['perfilaciones'], $a['prospectos']])
            ->take(self::MAX_ASESORES)->values()->all();
    }

    private function impactoPorLugar(Collection $finalizadas, array $conteos): array
    {
        $tipos = $this->tipos();
        $porLugar = $finalizadas->groupBy(fn ($a) => $this->lugar($a, $tipos));

        return collect([self::AGENCIA, self::SATELITE, self::CORRERIA])->map(function ($lugar) use ($porLugar, $conteos) {
            $asesores = collect($porLugar->get($lugar, collect()))->flatMap(fn ($a) => $conteos[$a->id]['asesores']);

            return [
                'lugar'       => $lugar,
                'actividades' => collect($porLugar->get($lugar, collect()))->count(),
                'ventas'      => $asesores->sum('ventas'),
                'posibles'    => $asesores->sum('posibles'), // posibles ventas aún sin factura
            ];
        })->all();
    }

    // ---------------------------------------------------------------- 2. Presupuesto y legalización

    private function asignadoVsLegalizado(Collection $validas, array $presupuesto, Carbon $desde, Carbon $hasta): array
    {
        $porMes = $validas->groupBy(fn ($a) => $a->fecha->format('Y-m'));

        return collect($this->meses($desde, $hasta))->map(fn ($mes) => [
            'mes'        => $mes,
            'etiqueta'   => $this->promotoriaService->etiquetaMes($mes),
            'asignado'   => (float) collect($porMes->get($mes, []))->sum(fn ($a) => $presupuesto[$a->id]['asignado']),
            'legalizado' => (float) collect($porMes->get($mes, []))->sum(fn ($a) => $presupuesto[$a->id]['legalizado']),
        ])->all();
    }

    /** Presupuesto asignado por tipo de evento y, dentro de cada uno, por lugar (treemap) */
    private function distribucion(Collection $validas, array $presupuesto): array
    {
        $tipos = $this->tipos();

        return $validas->filter(fn ($a) => $presupuesto[$a->id]['asignado'] > 0)
            ->groupBy(fn ($a) => $tipos[$a->actividad_tipo_id] ?? 'SIN TIPO')
            ->map(fn (Collection $g, string $tipo) => [
                'tipo'   => $tipo,
                'total'  => (float) $g->sum(fn ($a) => $presupuesto[$a->id]['asignado']),
                'lugares' => $g->groupBy(fn ($a) => $this->lugar($a, $tipos))
                    ->map(fn (Collection $l, string $lugar) => ['lugar' => $lugar, 'total' => (float) $l->sum(fn ($a) => $presupuesto[$a->id]['asignado'])])
                    ->sortByDesc('total')->values()->all(),
            ])
            ->sortByDesc('total')->values()->all();
    }

    /** Por responsable del evento: finalizadas con presupuesto autorizado al día, pendientes a tiempo o con retraso */
    private function legalizaciones(Collection $finalizadas, array $presupuesto): array
    {
        $conPresupuesto = $finalizadas->filter(fn ($a) => $presupuesto[$a->id]['autorizado'] > 0);
        if ($conPresupuesto->isEmpty()) {
            return [];
        }

        // Fecha en que se finalizó: el último paso a un estado de fin en el historial
        $fines = $this->estadoService->catalogo()->filter(fn ($e) => $e->requiere_fin)->keys()->all();
        $finalizo = DB::connection('mysql')->table('actividad_historial')
            ->whereIn('actividad_id', $conPresupuesto->pluck('id'))->whereIn('estado', $fines)
            ->groupBy('actividad_id')->selectRaw('actividad_id, max(created_at) as fecha')
            ->pluck('fecha', 'actividad_id');
        $nombres = $this->responsableService->nombres($conPresupuesto->pluck('responsable_evento_id')->filter()->all());
        $hoy = today();

        return $conPresupuesto
            ->groupBy(fn ($a) => $a->responsable_evento_id ? ($nombres[$a->responsable_evento_id] ?? $a->responsable_evento_id) : 'SIN RESPONSABLE')
            ->map(function (Collection $g, string $responsable) use ($presupuesto, $finalizo, $hoy) {
                $fila = ['responsable' => $responsable, 'alDia' => 0, 'pendientes' => 0, 'retrasadas' => 0];
                foreach ($g as $a) {
                    $p = $presupuesto[$a->id];
                    $desde = Carbon::parse($finalizo[$a->id] ?? $a->fecha)->startOfDay();
                    $fila[match (true) {
                        $p['legalizado'] >= $p['autorizado']                          => 'alDia',
                        $desde->diffInDays($hoy) <= self::DIAS_LEGALIZACION           => 'pendientes',
                        default                                                       => 'retrasadas',
                    }]++;
                }

                return $fila;
            })
            ->sortByDesc(fn ($f) => [$f['retrasadas'], $f['pendientes'], $f['alDia']])
            ->take(self::MAX_RESPONSABLES)->values()->all();
    }

    // ---------------------------------------------------------------- 3. Operación

    /** Actividades por estado (incluidas las anuladas), en el orden y color del catálogo */
    private function estatus(Collection $actividades): array
    {
        $conteo = $actividades->countBy('estado');

        return $this->estadoService->catalogo()->values()->map(fn ($e) => [
            'codigo'   => $e->codigo,
            'estado'   => $e->nombre,
            'color'    => $e->color ?: 'gris', // nombre de EstadoActividadService::COLORES
            'cantidad' => (int) ($conteo[$e->codigo] ?? 0),
        ])->all();
    }

    /** Actividades con la ubicación capturada al cargar la foto de inicio */
    private function mapa(Collection $validas): array
    {
        $conUbicacion = $validas->filter(fn ($a) => $a->inicio_latitud !== null && $a->inicio_longitud !== null);
        $tipos = $this->tipos();
        $lugares = Agencia::query()
            ->whereIn('codagen', $conUbicacion->pluck('agencia_id')->merge($conUbicacion->pluck('punto_satelite'))->filter()->unique())
            ->pluck('agennom', 'codagen');
        $municipios = Ciudad::query()->whereIn('id', $conUbicacion->pluck('ciudad_id')->unique())->pluck('ciudad', 'id');

        return [
            'iniciadas' => $validas->filter(fn ($a) => $a->foto_inicio)->count(),
            'puntos'    => $conUbicacion->map(fn ($a) => [
                'id'        => $a->id,
                'latitud'   => (float) $a->inicio_latitud,
                'longitud'  => (float) $a->inicio_longitud,
                'precision' => $a->inicio_precision === null ? null : (int) $a->inicio_precision,
                'lugar'     => $this->lugar($a, $tipos),
                'fecha'     => $a->fecha->format('d/m/Y'),
                'tipo'      => (string) ($tipos[$a->actividad_tipo_id] ?? ''),
                'agencia'   => (string) ($lugares[$a->punto_satelite ?: $a->agencia_id] ?? $a->agencia_id),
                'municipio' => (string) ($municipios[$a->ciudad_id] ?? ''),
                'estado'    => $this->estadoService->nombre($a->estado),
            ])->values()->all(),
        ];
    }

    /** Promedio en días de cada tramo, por mes de la actividad (solo las actividades que pasaron por ambos estados) */
    private function tiempos(Collection $validas, Carbon $desde, Carbon $hasta): array
    {
        $fines = $this->estadoService->catalogo()->filter(fn ($e) => $e->requiere_fin)->keys()->all();
        $historial = $validas->isEmpty() ? collect() : DB::connection('mysql')->table('actividad_historial')
            ->whereIn('actividad_id', $validas->pluck('id'))
            ->groupBy('actividad_id', 'estado')
            ->selectRaw('actividad_id, estado, min(created_at) as primero, max(created_at) as ultimo')
            ->get()->groupBy('actividad_id');

        $tramos = $validas->map(function ($a) use ($historial, $fines) {
            $pasos = collect($historial->get($a->id, []))->keyBy('estado');
            $momento = fn (string $estado, string $cual = 'primero') => isset($pasos[$estado]) ? Carbon::parse($pasos[$estado]->{$cual}) : null;
            $fin = collect($fines)->map(fn ($f) => $momento($f, 'ultimo'))->filter()->max();
            $dias = fn (?Carbon $a, ?Carbon $b) => $a && $b && $b->gte($a) ? $a->diffInMinutes($b) / 1440 : null;

            $solicitud = $momento(EstadoActividadService::PRESUPUESTO_ASIGNADO);
            $autorizacion = $momento(EstadoActividadService::PRESUPUESTO_AUTORIZADO);
            $inicio = $momento('EN_PROCESO');

            return [
                'mes'          => $a->fecha->format('Y-m'),
                'autorizacion' => $dias($solicitud, $autorizacion),
                'inicio'       => $dias($autorizacion, $inicio),
                'cierre'       => $dias($inicio, $fin),
            ];
        })->groupBy('mes');

        $promedio = fn ($filas, $tramo) => ($valores = collect($filas)->pluck($tramo)->filter(fn ($v) => $v !== null))->isEmpty()
            ? null : round($valores->avg(), 1);

        return collect($this->meses($desde, $hasta))->map(fn ($mes) => [
            'mes'          => $mes,
            'etiqueta'     => $this->promotoriaService->etiquetaMes($mes),
            'autorizacion' => $promedio($tramos->get($mes, []), 'autorizacion'),
            'inicio'       => $promedio($tramos->get($mes, []), 'inicio'),
            'cierre'       => $promedio($tramos->get($mes, []), 'cierre'),
        ])->all();
    }

    // ---------------------------------------------------------------- 4. Promotoría

    private function promotoria(Carbon $desde, Carbon $hasta, string $regional): array
    {
        // Solo cuentan las visitas cuyo día ya llegó: las futuras aún no se pueden cumplir
        $corte = $hasta->copy()->min(today()->endOfDay());
        $visitas = $desde->gt($corte) ? collect() : PromotoriaVisita::query()
            ->from('promotoria_visitas as v')
            ->join('promotoria_programaciones as p', 'p.id', '=', 'v.programacion_id')
            ->whereBetween('v.fecha', [$desde->toDateString(), $corte->toDateString()])
            ->when($regional !== '', fn ($q) => $q->where('p.regional', $regional))
            ->get(['v.id', 'v.agencia_id', 'v.ruta_id', 'v.cumplimiento_fecha', 'p.regional', 'p.promotor_cedula']);

        $resumen = fn (Collection $g) => [
            'programadas' => $g->count(),
            'cumplidas'   => $g->whereNotNull('cumplimiento_fecha')->count(),
        ];

        // Lugar de la visita: ruta, punto satélite (pertenece a otra agencia) o agencia
        $satelites = Agencia::query()->whereIn('codagen', $visitas->pluck('agencia_id')->filter()->unique())
            ->get(['codagen', 'agenpertenece'])
            ->filter(fn ($a) => trim((string) $a->agenpertenece) !== '' && trim((string) $a->agenpertenece) !== trim((string) $a->codagen))
            ->map(fn ($a) => trim((string) $a->codagen))->flip();
        $lugar = fn ($v) => $v->ruta_id ? self::RUTA : ($satelites->has(trim((string) $v->agencia_id)) ? self::SATELITE : self::AGENCIA);

        // Marca del promotor (toolset_perf.usuarios.marca_id); una persona puede tener varios usuarios: se prefiere el que tiene marca
        $marcas = Usuario::query()
            ->leftJoin('marcas as m', 'm.id', '=', 'usuarios.marca_id')
            ->whereIn(DB::raw('trim(usuarios.cedula)'), $visitas->pluck('promotor_cedula')->map(fn ($c) => trim((string) $c))->unique()->values())
            ->get([DB::raw('trim(usuarios.cedula) as cedula'), 'm.nommarca as marca'])
            ->sortBy(fn ($u) => trim((string) $u->marca) === '' ? 1 : 0)
            ->unique('cedula')
            ->mapWithKeys(fn ($u) => [(string) $u->cedula => trim((string) $u->marca) !== '' ? mb_strtoupper(trim((string) $u->marca)) : 'SIN MARCA']);

        $lugares = $visitas->pluck('ruta_id')->filter()->isNotEmpty() ? [self::AGENCIA, self::SATELITE, self::RUTA] : [self::AGENCIA, self::SATELITE];

        return [
            'corte'      => $corte->format('d/m/Y'),
            'total'      => $resumen($visitas),
            'regionales' => $visitas->groupBy('regional')
                ->map(fn (Collection $g, string $r) => ['regional' => $r] + $resumen($g))
                ->sortBy('regional')->values()->all(),
            'lugares'    => $lugares,
            'marcas'     => $visitas->groupBy(fn ($v) => $marcas[trim((string) $v->promotor_cedula)] ?? 'SIN MARCA')
                ->map(fn (Collection $g, string $marca) => [
                    'marca'   => $marca,
                    'lugares' => collect($lugares)->mapWithKeys(fn ($l) => [$l => $resumen($g->filter(fn ($v) => $lugar($v) === $l))])->all(),
                ] + $resumen($g))
                ->sortByDesc('programadas')->values()->all(),
        ];
    }

    /** @return string[] "YYYY-MM" de cada mes del rango */
    private function meses(Carbon $desde, Carbon $hasta): array
    {
        $meses = [];
        for ($m = $desde->copy()->startOfMonth(); $m->lte($hasta); $m->addMonth()) {
            $meses[] = $m->format('Y-m');
        }

        return $meses;
    }
}
