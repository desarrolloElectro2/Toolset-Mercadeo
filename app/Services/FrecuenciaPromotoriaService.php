<?php

namespace App\Services;

use App\Models\Agencia;
use App\Models\PromotoriaProgramacion;
use App\Models\PromotoriaVisita;
use App\Models\Rol;
use App\Models\Usuario;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Reporte de frecuencia de visitas de los promotores a una agencia (Electromillonaria) en un mes.
 *  - Promotores de la agencia: usuarios activos con perfil PROMOTOR cuya agencia (toolset_perf.usuarios.agencia)
 *    es la agencia o uno de sus puntos satélite; salen aunque no tengan visitas.
 *  - Marca del promotor: usuarios.marca_id -> toolset_perf.marcas.
 *  - Cada visita del plan de trabajo (una jornada) cuenta 1; las de los puntos satélite suman a la agencia principal.
 *  - % de apoyo de la marca = visitas de la marca / total de visitas de la agencia.
 */
class FrecuenciaPromotoriaService
{
    private const SIN_MARCA = 'SIN MARCA';

    public function __construct(private PromotoriaService $promotoriaService)
    {
    }

    public function reporte(Request $request): array
    {
        $mes = (string) $request->query('mes', '');
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $mes) !== 1) {
            $mes = now()->format('Y-m');
        }
        $regional = (string) $request->query('regional', '');
        $agencia = (string) $request->query('agencia', '');

        $agencias = $regional !== '' ? $this->promotoriaService->agenciasPrincipales($regional) : [];
        // La agencia debe ser una principal de la regional escogida
        if (! collect($agencias)->contains('codigo', $agencia)) {
            $agencia = '';
        }

        return [
            'filtros'  => ['mes' => $mes, 'regional' => $regional, 'agencia' => $agencia],
            'opciones' => [
                'meses'      => $this->meses($mes),
                'regionales' => $this->promotoriaService->regionales(),
                'agencias'   => $agencias,
            ],
            'reporte'  => $agencia !== '' ? $this->calcular($agencia, $mes) : null,
        ];
    }

    private function calcular(string $codagen, string $mes): array
    {
        [$anio, $numeroMes] = array_map('intval', explode('-', $mes));

        // La agencia principal y sus puntos satélite
        $lugares = collect($this->promotoriaService->lugares($codagen));
        $codigos = $lugares->pluck('codigo')->map(fn ($c) => trim((string) $c))->all();
        $nombresLugares = $lugares->mapWithKeys(fn ($l) => [trim((string) $l['codigo']) => $l['nombre']]);

        $visitas = PromotoriaVisita::query()
            ->from('promotoria_visitas as v')
            ->join('promotoria_programaciones as p', 'p.id', '=', 'v.programacion_id')
            ->where('p.dependencia', PromotoriaProgramacion::ELECTROMILLONARIA)
            ->where('p.anio', $anio)->where('p.mes', $numeroMes)
            ->whereIn('v.agencia_id', $codigos)
            ->orderBy('v.fecha')->orderBy('v.jornada')
            ->get(['v.id', 'v.fecha', 'v.jornada', 'v.agencia_id', 'v.observacion', 'v.estado', 'p.promotor_cedula', 'p.promotor_nombre']);

        $promotores = $this->promotores($codigos, $visitas);
        $conteo = $visitas->countBy(fn ($v) => trim((string) $v->promotor_cedula));
        $total = $visitas->count();

        $marcas = $promotores
            ->map(fn ($p) => $p + ['visitas' => (int) ($conteo[$p['cedula']] ?? 0)])
            ->groupBy('marca')
            ->map(function (Collection $deLaMarca, string $marca) use ($total) {
                $visitasMarca = $deLaMarca->sum('visitas');

                return [
                    'marca'      => $marca,
                    'visitas'    => $visitasMarca,
                    'porcentaje' => $total > 0 ? round($visitasMarca * 100 / $total, 1) : 0,
                    'promotores' => $deLaMarca->sortBy('nombre')->map(fn ($p) => ['nombre' => $p['nombre'], 'visitas' => $p['visitas']])->values()->all(),
                ];
            })
            // Las que más apoyan primero; "sin marca" al final
            ->sortBy([fn ($a, $b) => ($a['marca'] === self::SIN_MARCA) <=> ($b['marca'] === self::SIN_MARCA), ['visitas', 'desc'], ['marca', 'asc']])
            ->values();

        $marcaPorCedula = $promotores->pluck('marca', 'cedula');

        return [
            'agencia'      => (string) ($nombresLugares[trim($codagen)] ?? $codagen),
            'mesEtiqueta'  => $this->promotoriaService->etiquetaMes($mes),
            'totalVisitas' => $total,
            'marcas'       => $marcas,
            'visitas'      => $visitas->map(fn ($v) => [
                'id'          => $v->id,
                'fecha'       => $v->fecha->format('Y-m-d'),
                'periodo'     => $this->periodo((string) $v->jornada),
                'jornada'     => PromotoriaService::etiquetaJornada((string) $v->jornada),
                'promotor'    => $v->promotor_nombre,
                'marca'       => $marcaPorCedula[trim((string) $v->promotor_cedula)] ?? self::SIN_MARCA,
                'lugar'       => (string) ($nombresLugares[trim((string) $v->agencia_id)] ?? $v->agencia_id),
                'satelite'    => trim((string) $v->agencia_id) !== trim($codagen),
                'observacion' => (string) $v->observacion,
            ])->values(),
        ];
    }

    /**
     * Promotores asignados a la agencia (o a sus puntos satélite) más los que la visitaron sin estar asignados,
     * con su marca. Se identifican por cédula, como en las programaciones.
     *
     * @return Collection<int, array{cedula: string, nombre: string, marca: string}>
     */
    private function promotores(array $codigos, Collection $visitas): Collection
    {
        $perfiles = Rol::query()->where('nombre', PromotoriaService::PERFIL_PROMOTOR)->pluck('id');
        $cedulasVisitas = $visitas->pluck('promotor_cedula')->map(fn ($c) => trim((string) $c))->unique()->values()->all();

        $usuarios = Usuario::query()
            ->leftJoin('marcas as m', 'm.id', '=', 'usuarios.marca_id')
            ->where(fn ($q) => $q
                ->where(fn ($a) => $a->whereIn('usuarios.nivel_mercadeo', $perfiles)->where('usuarios.useractivo', '1')->whereIn(DB::raw('trim(usuarios.agencia)'), $codigos))
                ->orWhereIn(DB::raw('trim(usuarios.cedula)'), $cedulasVisitas))
            ->orderBy('usuarios.nombre')
            ->get([DB::raw('trim(usuarios.cedula) as cedula'), 'usuarios.nombre', 'm.nommarca as marca'])
            // Una persona puede tener más de un usuario: se prefiere el que tiene marca
            ->sortBy(fn ($u) => trim((string) $u->marca) === '' ? 1 : 0)
            ->unique('cedula')
            ->mapWithKeys(fn ($u) => [(string) $u->cedula => [
                'cedula' => (string) $u->cedula,
                'nombre' => trim((string) $u->nombre),
                'marca'  => trim((string) $u->marca) !== '' ? mb_strtoupper(trim((string) $u->marca)) : self::SIN_MARCA,
            ]]);

        // Quien visitó y ya no existe como usuario sigue contando, sin marca
        foreach ($visitas as $v) {
            $cedula = trim((string) $v->promotor_cedula);
            if (! $usuarios->has($cedula)) {
                $usuarios[$cedula] = ['cedula' => $cedula, 'nombre' => trim((string) $v->promotor_nombre), 'marca' => self::SIN_MARCA];
            }
        }

        return $usuarios->values();
    }

    /** Mañana o tarde según la franja: las que empiezan antes de las 12:00 son de la mañana */
    private function periodo(string $jornada): string
    {
        if ($jornada === PromotoriaVisita::MANANA || $jornada === PromotoriaVisita::TARDE) {
            return $jornada;
        }

        return (int) substr($jornada, 0, 2) < 12 ? PromotoriaVisita::MANANA : PromotoriaVisita::TARDE;
    }

    private function meses(string $actual): Collection
    {
        return PromotoriaProgramacion::query()->select(['anio', 'mes'])->distinct()->get()->toBase()
            ->map(fn ($p) => sprintf('%04d-%02d', $p->anio, $p->mes))
            ->push(now()->format('Y-m'), $actual)
            ->unique()->sortDesc()->values()
            ->map(fn ($valor) => ['valor' => $valor, 'etiqueta' => $this->promotoriaService->etiquetaMes($valor)]);
    }
}
