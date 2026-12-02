<?php

namespace App\Services;

use App\Models\PromotoriaVisita;
use App\Models\Usuario;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * Cumplimiento de cada visita de Promotoría: el promotor dueño del plan (vis_cierre) la marca cumplida
 * el día de la visita, y queda el reporte de cuándo, quién y dónde (ubicación del dispositivo). No se deshace.
 */
class CumplimientoVisitaService
{
    // Si se puede marcar: plan propio y abierto, visita del día de hoy y aún sin cumplir
    public function puedeCumplir(Usuario $usuario, PromotoriaVisita $visita, string $promotorCedula): bool
    {
        $cedula = trim((string) $usuario->cedula);

        return $visita->cumplimiento_fecha === null
            && $visita->estado !== PromotoriaVisita::CERRADA
            && $visita->fecha->isToday()
            && $cedula !== '' && $cedula === $promotorCedula
            && $usuario->tienePermiso('vis_cierre');
    }

    // Datos del cumplimiento para la lista (null si la visita no se ha marcado)
    public function paraLista(PromotoriaVisita $visita): ?array
    {
        if ($visita->cumplimiento_fecha === null) {
            return null;
        }

        return [
            'fecha'     => substr((string) $visita->cumplimiento_fecha, 0, 16),
            'latitud'   => $visita->cumplimiento_latitud === null ? null : (float) $visita->cumplimiento_latitud,
            'longitud'  => $visita->cumplimiento_longitud === null ? null : (float) $visita->cumplimiento_longitud,
            'precision' => $visita->cumplimiento_precision === null ? null : (int) $visita->cumplimiento_precision,
        ];
    }

    public function cumplir(Request $request, PromotoriaVisita $visita): void
    {
        $usuario = $request->user();
        $cedula = (string) $visita->programacion()->value('promotor_cedula');
        abort_unless($usuario->tienePermiso('vis_cierre') && trim((string) $usuario->cedula) !== '' && trim((string) $usuario->cedula) === $cedula, 403);

        $datos = $this->validar($request);
        $coduser = (string) $usuario->coduser;

        DB::connection('mysql')->transaction(function () use ($visita, $datos, $coduser, $usuario, $cedula) {
            // Doble clic o dos pestañas: solo vale el primero
            $actual = PromotoriaVisita::query()->lockForUpdate()->findOrFail($visita->id);

            if ($actual->cumplimiento_fecha !== null) {
                throw new \DomainException("La visita del {$actual->fecha->format('d/m/Y')} ya está marcada como cumplida.");
            }
            if (! $this->puedeCumplir($usuario, $actual, $cedula)) {
                throw new \DomainException($actual->estado === PromotoriaVisita::CERRADA
                    ? 'El plan de trabajo de esta visita ya está cerrado.'
                    : "Solo se puede marcar el cumplimiento el día de la visita ({$actual->fecha->format('d/m/Y')}).");
            }

            $actual->cumplimiento_fecha     = now();
            $actual->cumplimiento_user      = $coduser;
            $actual->cumplimiento_latitud   = $datos['latitud'];
            $actual->cumplimiento_longitud  = $datos['longitud'];
            $actual->cumplimiento_precision = isset($datos['precision']) ? (int) round((float) $datos['precision']) : null;
            $actual->user_update            = $coduser;
            $actual->save();
        });
    }

    // La ubicación del dispositivo es obligatoria: es la evidencia de dónde se cumplió la visita
    private function validar(Request $request): array
    {
        $validator = Validator::make($request->all(), [
            'latitud'   => ['required', 'numeric', 'between:-90,90'],
            'longitud'  => ['required', 'numeric', 'between:-180,180'],
            'precision' => ['nullable', 'numeric', 'min:0'],
        ], [
            'latitud.required'  => 'No se tiene la ubicación del dispositivo. Permita el acceso a la ubicación e intente de nuevo.',
            'longitud.required' => 'No se tiene la ubicación del dispositivo. Permita el acceso a la ubicación e intente de nuevo.',
        ]);

        if ($validator->fails()) {
            throw new ValidationException($validator);
        }

        return $validator->validated();
    }
}
