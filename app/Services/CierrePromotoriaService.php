<?php

namespace App\Services;

use App\Models\Agencia;
use App\Models\PromotoriaProgramacion;
use App\Models\PromotoriaVisita;
use App\Models\Usuario;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Cierre del plan de trabajo (programación mensual de Promotoría).
 *  - vis_cierre: el promotor ve y cierra sus propios planes (por su cédula).
 *  - vis_cierre_todos: ve los planes y cierres de todos los promotores (solo consulta).
 * El cierre lleva una foto (marcada con fecha, hora y ubicación) y la ubicación del dispositivo; no se puede reabrir.
 */
class CierrePromotoriaService
{
    private const POR_PAGINA = 20;

    private const MODULO_ARCHIVOS = 'PROMOTORIA';

    // Las jornadas anteriores (mañana / tarde) se ordenan en la franja donde empiezan
    private const INICIO_ANTERIORES = [PromotoriaVisita::MANANA => '0820-1020', PromotoriaVisita::TARDE => '1420-1620'];

    public const ESTADOS = [
        PromotoriaProgramacion::ABIERTA => 'ABIERTO',
        PromotoriaProgramacion::CERRADA => 'CERRADO',
    ];

    public function __construct(
        private PromotoriaService $promotoriaService,
        private ArchivoService $archivoService,
        private MarcaFotoService $marcaFotoService,
    ) {
    }

    // ---------------------------------------------------------------- Lista

    public function listar(Request $request): array
    {
        $usuario = $request->user();
        $todos = $this->verTodos($usuario);
        abort_unless($todos || $usuario->tienePermiso('vis_cierre'), 403);

        $filtros = [
            'mes'      => (string) $request->query('mes', ''),
            'estado'   => (string) $request->query('estado', ''),
            'promotor' => $todos ? (string) $request->query('promotor', '') : '',
        ];

        $planes = PromotoriaProgramacion::query()
            ->withCount('visitas')
            ->withMin('visitas', 'fecha')
            ->withMax('visitas', 'fecha')
            ->when(! $todos, fn ($q) => $q->where('promotor_cedula', $this->cedula($usuario)))
            ->when(preg_match('/^\d{4}-\d{2}$/', $filtros['mes']) === 1, function ($q) use ($filtros) {
                [$anio, $mes] = array_map('intval', explode('-', $filtros['mes']));
                $q->where('anio', $anio)->where('mes', $mes);
            })
            ->when(isset(self::ESTADOS[$filtros['estado']]), fn ($q) => $q->where('estado', $filtros['estado']))
            ->when($filtros['promotor'] !== '', fn ($q) => $q->where('promotor_cedula', $filtros['promotor']))
            ->orderByDesc('id') // el más reciente primero
            ->paginate(self::POR_PAGINA)
            ->withQueryString();

        $agencias = Agencia::query()->whereIn('codagen', collect($planes->items())->pluck('agencia_id')->filter()->unique())->pluck('agennom', 'codagen');

        $planes->through(fn (PromotoriaProgramacion $p) => [
            'id'          => $p->id,
            'mes'         => $this->promotoriaService->etiquetaMes(sprintf('%04d-%02d', $p->anio, $p->mes)),
            'dependencia' => PromotoriaService::DEPENDENCIAS[$p->dependencia] ?? $p->dependencia,
            'promotor'    => $p->promotor_nombre,
            'lugar'       => $p->agencia_id ? (string) ($agencias[$p->agencia_id] ?? $p->agencia_id) : 'Zonas Interelec',
            'visitas'     => (int) $p->visitas_count,
            'desde'       => $p->visitas_min_fecha ? substr((string) $p->visitas_min_fecha, 0, 10) : null,
            'hasta'       => $p->visitas_max_fecha ? substr((string) $p->visitas_max_fecha, 0, 10) : null,
            'estado'      => $p->estado,
            'cierreFecha' => $p->cierre_fecha?->format('Y-m-d H:i'),
            'puedeCerrar' => $this->puedeCerrar($usuario, $p),
        ]);

        return [
            'planes'   => $planes,
            'filtros'  => $filtros,
            'todos'    => $todos,
            'opciones' => [
                'meses'      => PromotoriaProgramacion::query()->select(['anio', 'mes'])->distinct()
                    ->when(! $todos, fn ($q) => $q->where('promotor_cedula', $this->cedula($usuario)))
                    ->orderByDesc('anio')->orderByDesc('mes')->get()->toBase()
                    ->map(fn ($p) => sprintf('%04d-%02d', $p->anio, $p->mes))
                    ->map(fn ($valor) => ['valor' => $valor, 'etiqueta' => $this->promotoriaService->etiquetaMes($valor)])->values(),
                'estados'    => collect(self::ESTADOS)->map(fn ($e, $v) => ['valor' => $v, 'etiqueta' => $e])->values(),
                'promotores' => $todos
                    ? PromotoriaProgramacion::query()->select(['promotor_cedula', 'promotor_nombre'])->distinct()->orderBy('promotor_nombre')->get()
                        ->map(fn ($p) => ['cedula' => $p->promotor_cedula, 'nombre' => $p->promotor_nombre])
                    : [],
            ],
        ];
    }

    // ---------------------------------------------------------------- Detalle

    public function detalle(Request $request, PromotoriaProgramacion $programacion): array
    {
        $usuario = $request->user();
        $this->autorizarVer($usuario, $programacion);

        $visitas = $programacion->visitas()->orderBy('fecha')->get();
        $agencias = $this->promotoriaService->nombresAgencias($visitas);

        return [
            'plan' => [
                'id'          => $programacion->id,
                'mes'         => $this->promotoriaService->etiquetaMes(sprintf('%04d-%02d', $programacion->anio, $programacion->mes)),
                'dependencia' => PromotoriaService::DEPENDENCIAS[$programacion->dependencia] ?? $programacion->dependencia,
                'promotor'    => $programacion->promotor_nombre,
                'cargo'       => (string) $programacion->promotor_cargo,
                'regional'    => (string) $programacion->regional,
                'agencia'     => $programacion->agencia_id
                    ? (string) (Agencia::query()->where('codagen', $programacion->agencia_id)->value('agennom') ?? $programacion->agencia_id)
                    : '',
                'estado'      => $programacion->estado,
                'puedeCerrar' => $this->puedeCerrar($usuario, $programacion),
                'cierre'      => $programacion->cerrada() ? [
                    'fecha'       => $programacion->cierre_fecha?->format('Y-m-d H:i'),
                    'usuario'     => (string) (Usuario::query()->where('coduser', $programacion->cierre_user)->value('nombre') ?? $programacion->cierre_user),
                    'latitud'     => $programacion->cierre_latitud !== null ? (float) $programacion->cierre_latitud : null,
                    'longitud'    => $programacion->cierre_longitud !== null ? (float) $programacion->cierre_longitud : null,
                    'precision'   => $programacion->cierre_precision,
                    'observacion' => (string) $programacion->cierre_observacion,
                    'tieneFoto'   => (bool) $programacion->cierre_foto,
                ] : null,
            ],
            // Visitas ordenadas por fecha y hora de la franja
            'visitas' => $visitas->sortBy(fn (PromotoriaVisita $v) => $v->fecha->format('Y-m-d').'|'.(self::INICIO_ANTERIORES[$v->jornada] ?? $v->jornada))
                ->map(fn (PromotoriaVisita $v) => [
                    'id'          => $v->id,
                    'fecha'       => $v->fecha->format('Y-m-d'),
                    'jornada'     => PromotoriaService::etiquetaJornada($v->jornada),
                    'lugar'       => $this->promotoriaService->lugarVisita($v, $agencias),
                    'observacion' => (string) $v->observacion,
                    'estado'      => $v->estado,
                ])->values(),
        ];
    }

    // ---------------------------------------------------------------- Cerrar

    public function cerrar(Request $request, PromotoriaProgramacion $programacion): void
    {
        $usuario = $request->user();
        abort_unless($this->esPropia($usuario, $programacion) && $usuario->tienePermiso('vis_cierre'), 403);
        if ($programacion->cerrada()) {
            throw new \DomainException("El plan de trabajo #{$programacion->id} ya está cerrado.");
        }

        $datos = $this->validar($request);
        $coduser = (string) $usuario->coduser;

        // Fecha, hora, ubicación y plan escritos sobre la foto antes de guardarla
        $referencia = "Plan de trabajo #{$programacion->id} · {$programacion->promotor_nombre} · "
            .$this->promotoriaService->etiquetaMes(sprintf('%04d-%02d', $programacion->anio, $programacion->mes));
        $this->marcaFotoService->marcarConReferencia($request->file('foto'), $request, 'Cierre plan de trabajo', $referencia);
        $ruta = $this->archivoService->guardar($request->file('foto'), self::MODULO_ARCHIVOS, $programacion->id, 'CIERRE');

        try {
            DB::connection('mysql')->transaction(function () use ($programacion, $datos, $coduser, $ruta) {
                // Otro cierre al mismo tiempo (doble clic, dos pestañas): solo vale el primero
                $actual = PromotoriaProgramacion::query()->lockForUpdate()->findOrFail($programacion->id);
                if ($actual->cerrada()) {
                    throw new \DomainException("El plan de trabajo #{$programacion->id} ya está cerrado.");
                }

                $actual->estado             = PromotoriaProgramacion::CERRADA;
                $actual->cierre_fecha       = now();
                $actual->cierre_user        = $coduser;
                $actual->cierre_foto        = $ruta;
                $actual->cierre_latitud     = $datos['latitud'];
                $actual->cierre_longitud    = $datos['longitud'];
                $actual->cierre_precision   = isset($datos['precision']) ? (int) round((float) $datos['precision']) : null;
                $actual->cierre_observacion = isset($datos['observacion']) && trim($datos['observacion']) !== '' ? trim($datos['observacion']) : null;
                $actual->user_update        = $coduser;
                $actual->save();

                $actual->visitas()->update(['estado' => PromotoriaVisita::CERRADA, 'user_update' => $coduser]);
            });
        } catch (\Throwable $e) {
            // No se dejan archivos huérfanos en el disco
            $this->archivoService->eliminar($ruta);
            throw $e;
        }
    }

    // Foto del cierre (ruta protegida; el archivo está en el disco del servidor)
    public function foto(Request $request, PromotoriaProgramacion $programacion): BinaryFileResponse
    {
        $this->autorizarVer($request->user(), $programacion);
        abort_unless($programacion->cierre_foto, 404);

        return $this->archivoService->respuesta($programacion->cierre_foto);
    }

    // ---------------------------------------------------------------- Permisos

    private function verTodos(Usuario $usuario): bool
    {
        return $usuario->tienePermiso('vis_cierre_todos');
    }

    private function cedula(Usuario $usuario): string
    {
        return trim((string) $usuario->cedula);
    }

    private function esPropia(Usuario $usuario, PromotoriaProgramacion $programacion): bool
    {
        return $this->cedula($usuario) !== '' && $this->cedula($usuario) === $programacion->promotor_cedula;
    }

    private function autorizarVer(Usuario $usuario, PromotoriaProgramacion $programacion): void
    {
        abort_unless($this->verTodos($usuario) || ($usuario->tienePermiso('vis_cierre') && $this->esPropia($usuario, $programacion)), 403);
    }

    private function puedeCerrar(Usuario $usuario, PromotoriaProgramacion $programacion): bool
    {
        return ! $programacion->cerrada() && $usuario->tienePermiso('vis_cierre') && $this->esPropia($usuario, $programacion);
    }

    private function validar(Request $request): array
    {
        $validator = Validator::make($request->all(), [
            'foto'        => ['required', 'file', 'image', 'mimes:jpg,jpeg,png', 'max:5120'],
            // La ubicación del dispositivo es obligatoria: es la evidencia de dónde se hizo el cierre
            'latitud'     => ['required', 'numeric', 'between:-90,90'],
            'longitud'    => ['required', 'numeric', 'between:-180,180'],
            'precision'   => ['nullable', 'numeric', 'min:0'],
            'observacion' => ['nullable', 'string', 'max:1000'],
        ], [
            'foto.required'     => 'La foto del cierre es obligatoria.',
            'foto.image'        => 'El archivo debe ser una imagen.',
            'foto.mimes'        => 'La foto debe ser JPG o PNG.',
            'foto.max'          => 'La foto no puede pesar más de 5 MB.',
            'foto.uploaded'     => 'No se pudo subir la foto; puede que supere el tamaño permitido por el servidor.',
            'latitud.required'  => 'No se tiene la ubicación del dispositivo. Permita el acceso a la ubicación e intente de nuevo.',
            'longitud.required' => 'No se tiene la ubicación del dispositivo. Permita el acceso a la ubicación e intente de nuevo.',
            'observacion.max'   => 'La observación no puede tener más de 1000 caracteres.',
        ]);

        if ($validator->fails()) {
            throw new ValidationException($validator);
        }

        return $validator->validated();
    }
}
