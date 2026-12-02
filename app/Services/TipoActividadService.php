<?php

namespace App\Services;

use App\Models\Actividad;
use App\Models\ActividadTipo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

// Matriz parametrizable de tipos de actividad (show room, activación de marca, ...), con el concepto de
// GASTO MERCADEO en toolset control que lleva la autorización del presupuesto de sus actividades
class TipoActividadService
{
    private const POR_PAGINA = 15;

    public function __construct(private AutorizacionControlService $controlService)
    {
    }

    // Tabla con búsqueda, paginación y cuántas actividades usan cada tipo
    public function listar(Request $request): array
    {
        $busqueda = trim((string) $request->query('buscar', ''));

        $tipos = ActividadTipo::query()
            ->select(['id', 'nombre', 'activo', 'control_concepto_id'])
            ->selectSub(
                Actividad::query()->selectRaw('COUNT(*)')->whereColumn('actividades.actividad_tipo_id', 'actividad_tipos.id'),
                'total_actividades'
            )
            ->when($busqueda !== '', fn ($q) => $q->where('nombre', 'like', "%{$busqueda}%"))
            ->orderByDesc('id')
            ->paginate(self::POR_PAGINA)
            ->withQueryString();

        $tipos->through(fn (ActividadTipo $t) => [
            'id'               => $t->id,
            'nombre'           => $t->nombre,
            'activo'           => (bool) $t->activo,
            'totalActividades' => (int) $t->total_actividades,
            'conceptoId'       => $t->control_concepto_id === null ? null : (int) $t->control_concepto_id,
            'concepto'         => $this->controlService->nombreConcepto($t->control_concepto_id === null ? null : (int) $t->control_concepto_id),
        ]);

        return [
            'tipos'     => $tipos,
            'filtros'   => ['buscar' => $busqueda],
            // Conceptos de la categoría GASTO MERCADEO en toolset control
            'conceptos' => $this->controlService->conceptos(),
        ];
    }

    public function crear(Request $request): ActividadTipo
    {
        $datos = $this->validar($request);

        $tipo = new ActividadTipo();
        $tipo->nombre = $datos['nombre'];
        $tipo->activo = $datos['activo'] ? 1 : 0;
        $tipo->control_concepto_id = $datos['control_concepto_id'];
        $tipo->save();

        return $tipo;
    }

    public function actualizar(Request $request, ActividadTipo $tipo): void
    {
        $datos = $this->validar($request, $tipo);

        $tipo->nombre = $datos['nombre'];
        $tipo->activo = $datos['activo'] ? 1 : 0;
        $tipo->control_concepto_id = $datos['control_concepto_id'];
        $tipo->save();
    }

    // Solo se elimina si ninguna actividad lo usa; si ya se usó, se debe inactivar
    public function eliminar(ActividadTipo $tipo): void
    {
        $usos = Actividad::query()->where('actividad_tipo_id', $tipo->id)->count();

        if ($usos > 0) {
            throw new \DomainException(
                "No se puede eliminar «{$tipo->nombre}»: lo usan {$usos} actividad(es). Inactívelo para que no aparezca al programar."
            );
        }

        $tipo->delete();
    }

    // Nombre obligatorio, único y en mayúsculas (como los demás catálogos)
    private function validar(Request $request, ?ActividadTipo $tipo = null): array
    {
        $entrada = [
            'nombre' => mb_strtoupper(trim((string) $request->input('nombre', ''))),
            'activo' => $request->boolean('activo'),
            'control_concepto_id' => $request->filled('control_concepto_id') ? $request->input('control_concepto_id') : null,
        ];

        $validator = Validator::make($entrada, [
            'nombre' => ['required', 'string', 'max:100', Rule::unique('mysql.actividad_tipos', 'nombre')->ignore($tipo?->id)],
            'activo' => ['boolean'],
            // Concepto de GASTO MERCADEO en control; sin él, sus actividades con presupuesto no pueden pasar a FIN ACTIVIDAD
            'control_concepto_id' => ['nullable', 'integer', Rule::in(array_column($this->controlService->conceptos(), 'id'))],
        ], [
            'nombre.required' => 'El nombre del tipo de actividad es obligatorio.',
            'nombre.max'      => 'El nombre no puede tener más de 100 caracteres.',
            'nombre.unique'   => 'Ya existe un tipo de actividad con ese nombre.',
            'control_concepto_id.in' => 'El concepto no existe en la categoría GASTO MERCADEO de toolset control.',
        ]);

        if ($validator->fails()) {
            throw new ValidationException($validator);
        }

        return $validator->validated();
    }
}
