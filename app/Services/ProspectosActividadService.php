<?php

namespace App\Services;

use App\Models\Actividad;
use App\Models\Usuario;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Prospectos y perfilaciones (toolset_perf) que crearon, el día de la actividad, los asesores asignados a ella.
 *
 * Los asesores se guardan por coduser (toolset_perf) o por cédula + código de vendedor (Manager), así que se buscan:
 *  - prospectos.user_new                         = coduser del asesor
 *  - perfilacion.user_new / vendedor_id          = coduser del asesor
 *  - perfilacion.pervende                        = código de vendedor del asesor
 * Para los de Manager, el coduser se busca en toolset_perf.usuarios por cédula.
 */
class ProspectosActividadService
{
    /**
     * @return array{prospectos: array, perfilaciones: array, error: ?string}
     */
    public function delDia(Actividad $actividad): array
    {
        $asesores = DB::connection('mysql')->table('actividad_asesores')->where('actividad_id', $actividad->id)->get(['coduser', 'nombre', 'vendedor_cod']);
        if ($asesores->isEmpty()) {
            return ['prospectos' => [], 'perfilaciones' => [], 'error' => null];
        }

        try {
            [$codusers, $vendedores, $nombres] = $this->identificar($asesores);
            $dia = [Carbon::parse($actividad->fecha)->startOfDay(), Carbon::parse($actividad->fecha)->endOfDay()];

            return [
                'prospectos'    => $this->prospectos($codusers, $dia, $nombres),
                'perfilaciones' => $this->perfilaciones($codusers, $vendedores, $dia, $nombres),
                'error'         => null,
            ];
        } catch (\Throwable $e) {
            Log::error("No se pudieron consultar prospectos y perfilaciones de la actividad #{$actividad->id}: ".$e->getMessage());

            return ['prospectos' => [], 'perfilaciones' => [], 'error' => 'No se pudieron consultar los prospectos y perfilaciones. Intente de nuevo.'];
        }
    }

    /**
     * Estados de perfilación (estadoper.estadonom) que cuenta el reporte de actividades: clave de la columna => nombre.
     */
    public const ESTADOS_PERFILACION = [
        'viableTradicional' => 'VIABLE TRADICIONAL',
        'viableVirtual'     => 'VIABLE VIRTUAL',
        'viablePresencial'  => 'VIABLE PRESENCIAL + FIRMA',
        'enEspera'          => 'EN ESPERA',
    ];

    /**
     * Para el reporte de actividades, por lote. Por cada actividad, con lo que crearon sus asesores el día de la
     * actividad (mismo criterio que delDia):
     *  - prospectos / perfilados: prospectos y cuántos están HOY en un estado de seguimiento "perfilado"
     *    (toolset_perf no guarda cuándo cambió el estado del prospecto).
     *  - perfilaciones y, por cada estado de ESTADOS_PERFILACION, cuántas pasaron ALGUNA VEZ a ese estado
     *    (histórico perfila_historicos, tipo 'analisis', más el estado actual). Una perfilación que estuvo EN ESPERA
     *    y luego quedó VIABLE suma en las dos columnas.
     *
     * Además, para los gráficos de Reportes:
     *  - posibles: perfilaciones que llegaron a algún estado VIABLE (posible venta).
     *  - ventas:   perfilaciones con número de factura en toolset_perf (venta concretada).
     *  - asesores: por cada asesor de la actividad, sus prospectos y perfilaciones por resultado (una perfilación
     *    se atribuye al primer asesor que la creó, la tiene asignada o la vendió).
     *
     * @param  Collection<int, Actividad>  $actividades
     * @return array<int, array<string, mixed>> por id de actividad: prospectos, perfilados, perfilaciones, posibles, ventas,
     *                                          las claves de ESTADOS_PERFILACION y asesores
     */
    public function conteosPorActividad(Collection $actividades): array
    {
        $vacio = ['prospectos' => 0, 'perfilados' => 0, 'perfilaciones' => 0, 'posibles' => 0, 'ventas' => 0]
            + array_fill_keys(array_keys(self::ESTADOS_PERFILACION), 0) + ['asesores' => []];
        $resultado = $actividades->mapWithKeys(fn ($a) => [$a->id => $vacio])->all();

        $asesores = $this->asesoresPorActividad($actividades);
        if ($asesores === []) {
            return $resultado;
        }

        $dias = $actividades->mapWithKeys(fn ($a) => [$a->id => Carbon::parse($a->fecha)->toDateString()]);
        $rango = [Carbon::parse($dias->min())->startOfDay(), Carbon::parse($dias->max())->endOfDay()];
        $codusers = collect($asesores)->pluck('codusers')->flatten()->unique()->values()->all();
        $vendedores = collect($asesores)->pluck('vendedores')->flatten()->unique()->values()->all();

        $prospectos = $this->prospectosPorAsesorYDia($codusers, $rango);
        [$perfilaciones, $estados] = $this->perfilacionesDelRango($codusers, $vendedores, $rango);
        $viables = ['viableTradicional', 'viableVirtual', 'viablePresencial'];

        foreach ($asesores as $id => $actividad) {
            $dia = $dias[$id];
            $porAsesor = [];

            foreach ($actividad['asesores'] as $clave => $asesor) {
                $porAsesor[$clave] = ['nombre' => $asesor['nombre'], 'prospectos' => 0, 'perfilaciones' => 0, 'ventas' => 0, 'posibles' => 0, 'enEspera' => 0, 'otras' => 0];
                foreach ($asesor['codusers'] as $coduser) {
                    $p = $prospectos->get("{$coduser}|{$dia}");
                    $porAsesor[$clave]['prospectos'] += (int) ($p->total ?? 0);
                    $resultado[$id]['prospectos'] += (int) ($p->total ?? 0);
                    $resultado[$id]['perfilados'] += (int) ($p->perfilados ?? 0);
                }
            }

            // Una perfilación es de la actividad si la creó, tiene asignada o vendió alguno de sus asesores ese día
            foreach ($perfilaciones as $p) {
                if ($p->perfecnew !== $dia) {
                    continue;
                }
                $clave = collect($actividad['asesores'])->search(fn ($a) => in_array((string) $p->user_new, $a['codusers'], true)
                    || in_array((string) $p->vendedor_id, $a['codusers'], true)
                    || in_array(trim((string) $p->pervende), $a['vendedores'], true));
                if ($clave === false) {
                    continue;
                }

                $pasoPor = $estados[$p->codper] ?? [];
                $resultado[$id]['perfilaciones']++;
                foreach ($pasoPor as $estado) {
                    $resultado[$id][$estado]++;
                }
                $esVenta = trim((string) $p->factura) !== '';
                $esPosible = array_intersect($pasoPor, $viables) !== [];
                $resultado[$id]['ventas'] += $esVenta ? 1 : 0;
                $resultado[$id]['posibles'] += $esPosible ? 1 : 0;

                // Resultado de la perfilación para el asesor: venta > posible venta > en espera > otro estado
                $porAsesor[$clave]['perfilaciones']++;
                $porAsesor[$clave][match (true) {
                    $esVenta                         => 'ventas',
                    $esPosible                       => 'posibles',
                    in_array('enEspera', $pasoPor, true) => 'enEspera',
                    default                          => 'otras',
                }]++;
            }
            $resultado[$id]['asesores'] = array_values($porAsesor);
        }

        return $resultado;
    }

    /**
     * Asesores de cada actividad llevados a coduser de toolset_perf (se guardan por coduser o por cédula de Manager)
     * y sus códigos de vendedor; en total de la actividad y por asesor.
     *
     * @return array<int, array{codusers: string[], vendedores: string[], asesores: array<string, array{nombre: string, codusers: string[], vendedores: string[]}>}>
     *         solo las actividades con asesores identificados
     */
    private function asesoresPorActividad(Collection $actividades): array
    {
        if ($actividades->isEmpty()) {
            return [];
        }

        $asesores = DB::connection('mysql')->table('actividad_asesores')
            ->whereIn('actividad_id', $actividades->pluck('id'))->get(['actividad_id', 'coduser', 'nombre', 'vendedor_cod']);
        if ($asesores->isEmpty()) {
            return [];
        }

        $codigos = $asesores->pluck('coduser')->map('strval')->unique();
        $usuarios = Usuario::query()
            ->where(fn ($q) => $q->whereIn('coduser', $codigos)->orWhereIn('cedula', $codigos))
            ->get(['coduser', 'cedula', 'cod_vendedor']);
        $porCodigo = $usuarios->keyBy(fn ($u) => (string) $u->coduser)
            ->union($usuarios->filter(fn ($u) => $u->cedula)->keyBy(fn ($u) => (string) $u->cedula));

        return $asesores->groupBy('actividad_id')->map(function ($filas) use ($porCodigo) {
            $porAsesor = $filas->mapWithKeys(function ($f) use ($porCodigo) {
                $usuario = $porCodigo[(string) $f->coduser] ?? null;

                return [(string) ($usuario->coduser ?? $f->coduser) => [
                    'nombre'     => trim((string) $f->nombre) !== '' ? trim((string) $f->nombre) : (string) $f->coduser,
                    'codusers'   => $usuario ? [(string) $usuario->coduser] : [],
                    'vendedores' => collect([$f->vendedor_cod, $usuario->cod_vendedor ?? null])
                        ->map(fn ($v) => trim((string) $v))->filter()->unique()->values()->all(),
                ]];
            })->filter(fn ($a) => $a['codusers'] !== [] || $a['vendedores'] !== []);

            return [
                'codusers'   => $porAsesor->pluck('codusers')->flatten()->unique()->values()->all(),
                'vendedores' => $porAsesor->pluck('vendedores')->flatten()->unique()->values()->all(),
                'asesores'   => $porAsesor->all(),
            ];
        })->filter(fn ($a) => $a['asesores'] !== [])->all();
    }

    /** Prospectos por asesor y día ("coduser|Y-m-d"): total y cuántos están hoy en un estado "perfilado" */
    private function prospectosPorAsesorYDia(array $codusers, array $rango): Collection
    {
        if ($codusers === []) {
            return collect();
        }

        $perfilado = DB::connection('toolset_perf')->table('seguimiento_estados')->where('perfilado', 1)->pluck('id')
            ->map(fn ($id) => (int) $id)->all();

        return DB::connection('toolset_perf')->table('prospectos')
            ->whereIn('user_new', $codusers)
            ->whereBetween('created_at', $rango)
            ->selectRaw('user_new, date(created_at) as dia, count(*) as total')
            ->selectRaw($perfilado !== [] ? 'sum(seguimiento_estado_id in ('.implode(',', $perfilado).')) as perfilados' : '0 as perfilados')
            ->groupBy('user_new', 'dia')
            ->get()
            ->keyBy(fn ($c) => "{$c->user_new}|{$c->dia}");
    }

    /**
     * Perfilaciones del rango de los asesores y, por codper, las claves de ESTADOS_PERFILACION por las que pasó.
     *
     * @return array{0: Collection, 1: array<int, string[]>}
     */
    private function perfilacionesDelRango(array $codusers, array $vendedores, array $rango): array
    {
        if ($codusers === [] && $vendedores === []) {
            return [collect(), []];
        }

        $perfilaciones = DB::connection('toolset_perf')->table('perfilacion')
            ->whereBetween('perfecnew', [$rango[0]->toDateString(), $rango[1]->toDateString()]) // tiene índice
            ->where(fn ($q) => $q
                ->when($codusers !== [], fn ($q) => $q->whereIn('user_new', $codusers)->orWhereIn('vendedor_id', $codusers))
                ->when($vendedores !== [], fn ($q) => $q->orWhereIn('pervende', $vendedores)))
            ->get(['codper', 'perfecnew', 'user_new', 'vendedor_id', 'pervende', 'estadocod', 'factura'])
            ->unique('codper')->values();
        if ($perfilaciones->isEmpty()) {
            return [$perfilaciones, []];
        }

        // código de estadoper => clave de la columna
        $claves = DB::connection('toolset_perf')->table('estadoper')
            ->whereIn('estadonom', self::ESTADOS_PERFILACION)->pluck('estadonom', 'estadocod')
            ->map(fn ($nombre) => array_search($nombre, self::ESTADOS_PERFILACION, true))->all();

        $estados = [];
        $marcar = function (int $codper, $codigo) use ($claves, &$estados) {
            $clave = $claves[(int) $codigo] ?? null;
            if ($clave !== null && ! in_array($clave, $estados[$codper] ?? [], true)) {
                $estados[$codper][] = $clave;
            }
        };

        // Estado actual (por si llegó a él sin dejar histórico) + cada estado al que cambió según el histórico
        foreach ($perfilaciones as $p) {
            $marcar((int) $p->codper, $p->estadocod);
        }
        foreach ($perfilaciones->pluck('codper')->chunk(1000) as $lote) {
            DB::connection('toolset_perf')->table('perfila_historicos')
                ->whereIn('perfilacion_id', $lote->all())
                ->where('tipo', 'analisis')
                ->whereIn('estado_despues', array_map('strval', array_keys($claves)))
                ->distinct()->get(['perfilacion_id', 'estado_despues'])
                ->each(fn ($h) => $marcar((int) $h->perfilacion_id, $h->estado_despues));
        }

        return [$perfilaciones, $estados];
    }

    /**
     * Usuarios (coduser) y códigos de vendedor de los asesores, y el nombre de cada asesor por coduser.
     *
     * @return array{0: string[], 1: string[], 2: array<string, string>}
     */
    private function identificar(Collection $asesores): array
    {
        $codigos = $asesores->pluck('coduser')->map('strval');
        $usuarios = Usuario::query()
            ->where(fn ($q) => $q->whereIn('coduser', $codigos)->orWhereIn('cedula', $codigos))
            ->get(['coduser', 'cedula', 'cod_vendedor', 'nombre']);

        $codusers = $usuarios->pluck('coduser')->map('strval')->unique()->values()->all();
        $vendedores = $asesores->pluck('vendedor_cod')->merge($usuarios->pluck('cod_vendedor'))
            ->map(fn ($v) => trim((string) $v))->filter()->unique()->values()->all();

        // Nombre del asesor tal como se guardó en la actividad
        $porCodigo = $asesores->pluck('nombre', 'coduser');
        $nombres = $usuarios->mapWithKeys(fn ($u) => [(string) $u->coduser => $porCodigo[$u->coduser] ?? $porCodigo[$u->cedula] ?? $u->nombre])->all();

        return [$codusers, $vendedores, $nombres];
    }

    private function prospectos(array $codusers, array $dia, array $nombres): array
    {
        if ($codusers === []) {
            return [];
        }

        $estados = DB::connection('toolset_perf')->table('seguimiento_estados')->pluck('nombre', 'id');

        return DB::connection('toolset_perf')->table('prospectos')
            ->whereIn('user_new', $codusers)
            ->whereBetween('created_at', $dia)
            ->orderBy('created_at')
            ->get(['id', 'identificacion', 'nombre', 'celular', 'agencia_id', 'seguimiento_estado_id', 'user_new', 'created_at'])
            ->map(fn ($p) => [
                'id'            => (int) $p->id,
                'hora'          => substr((string) $p->created_at, 11, 5),
                'nombre'        => $p->nombre,
                'identificacion' => $p->identificacion,
                'celular'       => $p->celular,
                'estado'        => $estados[$p->seguimiento_estado_id] ?? '',
                'asesor'        => $nombres[$p->user_new] ?? $p->user_new,
            ])->all();
    }

    private function perfilaciones(array $codusers, array $vendedores, array $dia, array $nombres): array
    {
        if ($codusers === [] && $vendedores === []) {
            return [];
        }

        $filas = DB::connection('toolset_perf')->table('perfilacion as p')
            ->leftJoin('vinculado as v', 'v.vinced', '=', 'p.vinced')
            ->leftJoin('estadoper as e', 'e.estadocod', '=', 'p.estadocod')
            ->where('p.perfecnew', $dia[0]->toDateString()) // fecha de la perfilación (tiene índice; created_at no)
            ->where(fn ($q) => $q
                ->when($codusers !== [], fn ($q) => $q->whereIn('p.user_new', $codusers)->orWhereIn('p.vendedor_id', $codusers))
                ->when($vendedores !== [], fn ($q) => $q->orWhereIn('p.pervende', $vendedores)))
            ->orderBy('p.created_at')
            ->get(['p.codper', 'p.vinced', 'p.pervlrcred', 'p.pervende', 'p.pervendenom', 'p.user_new', 'p.created_at',
                'v.vinnom', 'v.vinape', 'v.vinape2', 'e.estadonom']);

        return $filas->unique('codper')->map(fn ($p) => [
            'codper'  => (int) $p->codper,
            'hora'    => substr((string) $p->created_at, 11, 5),
            'cedula'  => $p->vinced,
            'cliente' => trim(implode(' ', array_filter([$p->vinnom, $p->vinape, $p->vinape2]))),
            'valor'   => (float) $p->pervlrcred,
            'estado'  => $p->estadonom && $p->estadonom !== '.' ? $p->estadonom : '',
            // "NOMBRE :: LISTA 2" -> "NOMBRE"
            'asesor'  => $nombres[$p->user_new] ?? trim(explode('::', (string) $p->pervendenom)[0]),
        ])->values()->all();
    }
}
