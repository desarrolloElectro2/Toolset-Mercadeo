<?php

namespace App\Services;

use App\Models\Agencia;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Presupuesto autorizado por Regional -> Agencia -> Lugar (tipo "Presupuesto por regional" del reporte de actividades).
 * Toma las actividades cuya fecha está en el rango, sin las ANULADAS (su presupuesto no se ejecuta).
 *  - Lugar: el punto satélite donde se hizo la actividad o, si no tiene, la agencia de la programación.
 *  - % de la regional: presupuesto autorizado del lugar / presupuesto autorizado de su regional.
 *  - % del total:      presupuesto autorizado del lugar (o de la regional en su subtotal) / total del reporte.
 *  - Promedio por actividad: presupuesto autorizado / actividades con presupuesto autorizado.
 * El SUBTOTAL de cada regional es la suma de sus lugares (su % de la regional da 100 %) y el TOTAL la de las regionales.
 */
class ReportePresupuestoRegionalService
{
    private const COLUMNAS = [
        'Regional', 'Agencia', 'Lugar', 'Tipo de lugar', 'Actividades', 'Actividades con presupuesto autorizado',
        'Presupuesto autorizado', '% de la regional', '% del total', 'Promedio por actividad',
    ];

    /** Resumen en CSV (separado por ";" y con BOM para Excel en español); rango y filtros ya validados */
    public function exportar(Carbon $desde, Carbon $hasta, array $filtros): StreamedResponse
    {
        $filas = $this->filas($desde, $hasta, $filtros);
        $nombre = "presupuesto_regional_{$desde->format('Ymd')}_{$hasta->format('Ymd')}.csv";

        return response()->streamDownload(function () use ($filas) {
            $salida = fopen('php://output', 'w');
            fwrite($salida, "\xEF\xBB\xBF");
            fputcsv($salida, self::COLUMNAS, ';');

            $total = $this->sumar($filas);
            $linea = fn (array $f, ?float $base) => fputcsv($salida, [
                $f['regional'], $f['agencia'], $f['lugar'], $f['tipo'],
                $f['actividades'], $f['conPresupuesto'],
                $this->numero($f['autorizado']),
                $this->numero($this->porcentaje($f['autorizado'], $base)),
                $this->numero($this->porcentaje($f['autorizado'], $total['autorizado'])),
                $this->numero($f['conPresupuesto'] > 0 ? round($f['autorizado'] / $f['conPresupuesto'], 2) : null),
            ], ';');

            foreach ($filas->groupBy('regional') as $regional => $deLaRegional) {
                $subtotal = $this->sumar($deLaRegional);
                foreach ($deLaRegional as $f) {
                    $linea($f, $subtotal['autorizado']);
                }
                $linea(['regional' => $regional, 'agencia' => 'SUBTOTAL', 'lugar' => '', 'tipo' => ''] + $subtotal, $subtotal['autorizado']);
            }
            fputcsv($salida, [], ';');
            $linea(['regional' => 'TOTAL', 'agencia' => '', 'lugar' => '', 'tipo' => ''] + $total, null);

            fclose($salida);
        }, $nombre, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** Una fila por lugar (agencia o punto satélite), ordenadas por regional, agencia y lugar (la agencia primero) */
    private function filas(Carbon $desde, Carbon $hasta, array $filtros): Collection
    {
        // Presupuesto del checklist sumado por actividad, para no multiplicar el conteo de actividades
        $presupuesto = DB::connection('mysql')->table('actividad_checklist')
            ->groupBy('actividad_id')
            ->selectRaw('actividad_id, sum(presupuesto_autorizado) as autorizado');

        $filas = DB::connection('mysql')->table('actividad_programaciones as p')
            ->join('actividades as a', 'a.programacion_id', '=', 'p.id')
            ->leftJoinSub($presupuesto, 'c', 'c.actividad_id', '=', 'a.id')
            ->whereBetween('a.fecha', [$desde->toDateString(), $hasta->toDateString()])
            ->where('a.estado', '<>', EstadoActividadService::ANULADA)
            ->when($filtros['regional'] !== '', fn ($q) => $q->where('p.regional', $filtros['regional']))
            ->when($filtros['agencia'] !== '', fn ($q) => $q->where('p.agencia_id', $filtros['agencia']))
            ->selectRaw("p.regional, p.agencia_id, coalesce(nullif(trim(a.punto_satelite), ''), p.agencia_id) as lugar_id")
            ->selectRaw('count(*) as actividades')
            ->selectRaw('sum(case when c.autorizado > 0 then 1 else 0 end) as con_presupuesto')
            ->selectRaw('coalesce(sum(c.autorizado), 0) as autorizado')
            ->groupBy('p.regional', 'p.agencia_id', 'lugar_id')
            ->get();

        // Un lugar es punto satélite si pertenece a otra agencia (agencias.agenpertenece); va bajo esa agencia principal
        // (también cuando la actividad se programó directamente en el punto)
        $agencias = Agencia::query()
            ->whereIn('codagen', $filas->pluck('lugar_id')->unique())
            ->get(['codagen', 'agennom', 'agenpertenece'])
            ->keyBy(fn (Agencia $a) => trim((string) $a->codagen));
        $principal = function (string $codigo) use ($agencias): ?string {
            $padre = trim((string) $agencias->get($codigo)?->agenpertenece);

            return $padre !== '' && $padre !== $codigo ? $padre : null;
        };
        $padres = $agencias->map(fn (Agencia $a) => trim((string) $a->agenpertenece))->filter()->unique()->values();
        $nombres = $agencias->map(fn (Agencia $a) => (string) $a->agennom)
            ->union(Agencia::query()->whereIn('codagen', $padres)->pluck('agennom', 'codagen')
                ->mapWithKeys(fn ($nombre, $codigo) => [trim((string) $codigo) => (string) $nombre]));

        return $filas->map(function ($f) use ($nombres, $principal) {
            $lugar = trim((string) $f->lugar_id);
            $padre = $principal($lugar);

            return [
                'regional'       => (string) $f->regional,
                'agencia'        => $nombres[$padre ?? $lugar] ?? ($padre ?? $lugar),
                'lugar'          => $nombres[$lugar] ?? $lugar,
                'tipo'           => $padre === null ? 'Agencia' : 'Punto satélite',
                'actividades'    => (int) $f->actividades,
                'conPresupuesto' => (int) $f->con_presupuesto,
                'autorizado'     => (float) $f->autorizado,
            ];
        })
            // Programada en la agencia y en uno de sus puntos pueden caer en el mismo lugar: se juntan
            ->groupBy(fn ($f) => "{$f['regional']}|{$f['agencia']}|{$f['lugar']}")
            ->map(fn (Collection $g) => array_merge($g->first(), [
                'actividades'    => $g->sum('actividades'),
                'conPresupuesto' => $g->sum('conPresupuesto'),
                'autorizado'     => (float) $g->sum('autorizado'),
            ]))
            ->sortBy([['regional', 'asc'], ['agencia', 'asc'], fn ($a, $b) => ($a['tipo'] !== 'Agencia') <=> ($b['tipo'] !== 'Agencia'), ['lugar', 'asc']])
            ->values();
    }

    private function sumar(Collection $filas): array
    {
        return [
            'actividades'    => $filas->sum('actividades'),
            'conPresupuesto' => $filas->sum('conPresupuesto'),
            'autorizado'     => (float) $filas->sum('autorizado'),
        ];
    }

    // null si la base es 0 o no aplica (el TOTAL no tiene "% de la regional")
    private function porcentaje(float $valor, ?float $base): ?float
    {
        return $base !== null && $base > 0 ? round($valor * 100 / $base, 2) : null;
    }

    // Coma decimal para que Excel en español lo tome como número; vacío si no aplica
    private function numero(?float $valor): string
    {
        return $valor === null ? '' : number_format($valor, 2, ',', '');
    }
}
