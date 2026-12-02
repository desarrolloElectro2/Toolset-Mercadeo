<?php

namespace App\Services;

use App\Models\Agencia;
use App\Models\PromotoriaProgramacion;
use App\Models\PromotoriaVisita;
use App\Models\Rol;
use App\Models\Usuario;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Promotoría: programación mensual de visitas de un promotor (como "Programación zonas" de Interelec).
 *  - Electromillonaria: regional -> agencia principal; cada visita es en la agencia o en uno de sus puntos satélite.
 *  - Interelec: cada visita es en una zona (toolset_inter.rutas).
 * Cada día puede tener una visita por franja horaria de dos horas (antes: mañana / tarde).
 */
class PromotoriaService
{
    private const POR_PAGINA = 20;

    private const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

    public const DEPENDENCIAS = [
        PromotoriaProgramacion::ELECTROMILLONARIA => 'ELECTROMILLONARIA',
        PromotoriaProgramacion::INTERELEC         => 'INTERELEC',
    ];

    /** Franjas horarias de dos horas que se pueden escoger para una visita */
    public const JORNADAS = [
        '0820-1020' => '08:20 - 10:20',
        '1020-1220' => '10:20 - 12:20',
        '1220-1420' => '12:20 - 14:20',
        '1420-1620' => '14:20 - 16:20',
        '1620-1820' => '16:20 - 18:20',
    ];

    /** Jornadas de las visitas guardadas antes de las franjas: se siguen mostrando y aceptando al editar */
    private const JORNADAS_ANTERIORES = [PromotoriaVisita::MANANA => 'Mañana', PromotoriaVisita::TARDE => 'Tarde'];

    public function __construct(private CumplimientoVisitaService $cumplimientoService)
    {
    }

    public static function etiquetaJornada(string $jornada): string
    {
        return self::JORNADAS[$jornada] ?? self::JORNADAS_ANTERIORES[$jornada] ?? $jornada;
    }

    /** Nombre del perfil de mercadeo (roles.nombre) cuyos usuarios se listan como promotores */
    public const PERFIL_PROMOTOR = 'PROMOTOR';

    // ---------------------------------------------------------------- Lista

    public function listar(Request $request): array
    {
        $filtros = [
            // Sin el parámetro se muestra el mes actual; con mes=todos no se filtra por mes
            'mes'         => $request->has('mes') ? (string) $request->query('mes') : now()->format('Y-m'),
            'dependencia' => (string) $request->query('dependencia', ''),
            'promotor'    => (string) $request->query('promotor', ''),
        ];

        // La más reciente primero
        $visitas = $this->consultaVisitas($filtros)->orderByDesc('v.id')->paginate(self::POR_PAGINA)->withQueryString();

        $agencias = $this->nombresAgencias(collect($visitas->items()));

        $visitas->through(fn (PromotoriaVisita $v) => [
            'id'             => $v->id,
            'programacionId' => $v->programacion_id,
            'fecha'          => $v->fecha->format('Y-m-d'),
            'jornada'        => self::etiquetaJornada($v->jornada),
            'dependencia'    => self::DEPENDENCIAS[$v->dependencia] ?? $v->dependencia,
            'promotor'       => $v->promotor_nombre,
            'cargo'          => $v->promotor_cargo,
            'lugar'          => $this->lugarVisita($v, $agencias),
            'observacion'    => (string) $v->observacion,
            'estado'         => $v->estado,
            // Cumplimiento de la visita (cuándo y dónde) y si el usuario la puede marcar
            'cumplimiento'   => $this->cumplimientoService->paraLista($v),
            'puedeCumplir'   => $this->cumplimientoService->puedeCumplir($request->user(), $v, (string) $v->promotor_cedula),
        ]);

        return [
            'visitas'  => $visitas,
            'filtros'  => $filtros,
            'opciones' => $this->opcionesFiltros(),
        ];
    }

    // ---------------------------------------------------------------- Calendario

    /** Visitas de un mes para la vista de calendario (sin paginar: es un solo mes) */
    public function calendario(Request $request): array
    {
        $mes = (string) $request->query('mes', '');
        // El calendario siempre muestra un mes: con mes=todos o un mes inválido se usa el actual
        if (preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $mes) !== 1) {
            $mes = now()->format('Y-m');
        }

        $filtros = [
            'mes'         => $mes,
            'dependencia' => (string) $request->query('dependencia', ''),
            'promotor'    => (string) $request->query('promotor', ''),
        ];

        $visitas = $this->consultaVisitas($filtros)
            ->orderBy('v.fecha')
            // Por hora de la franja; las jornadas anteriores van en la franja donde empiezan
            ->orderByRaw("CASE v.jornada WHEN 'MANANA' THEN '0820-1020' WHEN 'TARDE' THEN '1420-1620' ELSE v.jornada END")
            ->orderBy('p.promotor_nombre')
            ->get();
        $agencias = $this->nombresAgencias($visitas);

        return [
            'mes'      => $mes,
            'filtros'  => $filtros,
            'opciones' => $this->opcionesFiltros(),
            'visitas'  => $visitas->map(fn (PromotoriaVisita $v) => [
                'id'             => $v->id,
                'programacionId' => $v->programacion_id,
                'fecha'          => $v->fecha->format('Y-m-d'),
                'jornada'        => self::etiquetaJornada($v->jornada),
                'dependencia'    => $v->dependencia,
                'promotor'       => $v->promotor_nombre,
                'lugar'          => $this->lugarVisita($v, $agencias),
                'observacion'    => (string) $v->observacion,
                'estado'         => $v->estado,
            ])->values(),
        ];
    }

    /** Visitas con los datos de su programación, filtradas por mes ("YYYY-MM"; otro valor no filtra), dependencia y promotor */
    private function consultaVisitas(array $filtros)
    {
        return PromotoriaVisita::query()
            ->from('promotoria_visitas as v')
            ->join('promotoria_programaciones as p', 'p.id', '=', 'v.programacion_id')
            ->select(['v.*', 'p.dependencia', 'p.promotor_cedula', 'p.promotor_nombre', 'p.promotor_cargo', 'p.anio', 'p.mes'])
            ->when(preg_match('/^\d{4}-\d{2}$/', $filtros['mes']) === 1, function ($q) use ($filtros) {
                [$anio, $mes] = array_map('intval', explode('-', $filtros['mes']));
                $q->where('p.anio', $anio)->where('p.mes', $mes);
            })
            ->when($filtros['dependencia'] !== '', fn ($q) => $q->where('p.dependencia', $filtros['dependencia']))
            ->when($filtros['promotor'] !== '', fn ($q) => $q->where('p.promotor_cedula', $filtros['promotor']));
    }

    // codagen => nombre de las agencias de las visitas
    public function nombresAgencias($visitas)
    {
        return Agencia::query()->whereIn('codagen', collect($visitas)->pluck('agencia_id')->filter()->unique())->pluck('agennom', 'codagen');
    }

    // Electromillonaria visita una agencia; Interelec, una zona
    public function lugarVisita(PromotoriaVisita $v, $agencias): string
    {
        return $v->agencia_id ? (string) ($agencias[$v->agencia_id] ?? $v->agencia_id) : (string) $v->ruta_nombre;
    }

    private function opcionesFiltros(): array
    {
        $meses = PromotoriaProgramacion::query()->select(['anio', 'mes'])->distinct()->get()->toBase()
            ->map(fn ($p) => sprintf('%04d-%02d', $p->anio, $p->mes))
            ->push(now()->format('Y-m'))
            ->unique()->sortDesc()->values()
            ->map(fn ($valor) => ['valor' => $valor, 'etiqueta' => $this->etiquetaMes($valor)]);

        return [
            'meses'        => $meses,
            'dependencias' => collect(self::DEPENDENCIAS)->map(fn ($e, $v) => ['valor' => $v, 'etiqueta' => $e])->values(),
            'promotores'   => PromotoriaProgramacion::query()->select(['promotor_cedula', 'promotor_nombre'])->distinct()->orderBy('promotor_nombre')->get()
                ->map(fn ($p) => ['cedula' => $p->promotor_cedula, 'nombre' => $p->promotor_nombre]),
        ];
    }

    // ---------------------------------------------------------------- Consulta desde Actividades

    /**
     * Promotores de Electromillonaria programados en la agencia en el mes ("YYYY-MM"), como información
     * al programar actividades: la agencia es la principal de la programación o uno de sus lugares de visita.
     */
    public function promotoresDeAgencia(string $codagen, string $mes): array
    {
        if ($codagen === '' || preg_match('/^\d{4}-\d{2}$/', $mes) !== 1) {
            return [];
        }
        [$anio, $numeroMes] = array_map('intval', explode('-', $mes));

        return PromotoriaProgramacion::query()
            ->where('dependencia', PromotoriaProgramacion::ELECTROMILLONARIA)
            ->where('anio', $anio)->where('mes', $numeroMes)
            ->where(fn ($q) => $q->where('agencia_id', $codagen)->orWhereHas('visitas', fn ($v) => $v->where('agencia_id', $codagen)))
            ->orderBy('promotor_nombre')
            ->get(['id', 'promotor_nombre', 'promotor_cargo'])
            ->map(fn (PromotoriaProgramacion $p) => ['id' => $p->id, 'nombre' => $p->promotor_nombre, 'cargo' => (string) $p->promotor_cargo])
            ->all();
    }

    // ---------------------------------------------------------------- Formulario

    /** Datos del formulario de crear / editar / consultar una programación */
    public function datosFormulario(?PromotoriaProgramacion $programacion = null): array
    {
        $promotores = $this->promotores();
        $sinPromotores = $promotores === [];

        // El promotor de la programación sigue apareciendo aunque ya no tenga el perfil o esté inactivo
        if ($programacion && ! collect($promotores)->contains('cedula', $programacion->promotor_cedula)) {
            $promotores[] = ['cedula' => $programacion->promotor_cedula, 'nombre' => $programacion->promotor_nombre, 'cargo' => (string) $programacion->promotor_cargo];
        }

        return [
            'dependencias'    => collect(self::DEPENDENCIAS)->map(fn ($e, $v) => ['valor' => $v, 'etiqueta' => $e])->values(),
            'jornadas'        => collect(self::JORNADAS)->map(fn ($e, $v) => ['valor' => $v, 'etiqueta' => $e])->values(),
            // Para mostrar también las visitas guardadas con las jornadas anteriores (mañana / tarde)
            'etiquetasJornada' => self::JORNADAS + self::JORNADAS_ANTERIORES,
            'regionales'      => $this->regionales(),
            'promotores'      => $promotores,
            'promotoresError' => $sinPromotores ? 'No hay usuarios activos con perfil de promotor. Asigne el perfil en Configuración > Usuarios.' : null,
            'zonas'           => $this->zonas(),
            'programacion'    => $programacion ? $this->paraFormulario($programacion) : null,
        ];
    }

    /**
     * Usuarios activos con el perfil de mercadeo PROMOTOR asignado.
     * Se identifican por cédula (como en las programaciones guardadas) y el cargo sale de toolset_perf.cargos.
     *
     * @return array<int, array{cedula: string, nombre: string, cargo: string}>
     */
    private function promotores(): array
    {
        $perfiles = Rol::query()->where('nombre', self::PERFIL_PROMOTOR)->pluck('id');

        return Usuario::query()
            ->leftJoin('cargos as c', 'c.id', '=', 'usuarios.cargo')
            ->whereIn('usuarios.nivel_mercadeo', $perfiles)
            ->where('usuarios.useractivo', '1')
            ->orderBy('usuarios.nombre')
            ->get([DB::raw('trim(usuarios.cedula) as cedula'), 'usuarios.nombre', 'c.nomcargo as cargo'])
            ->map(fn ($u) => ['cedula' => (string) $u->cedula, 'nombre' => trim((string) $u->nombre), 'cargo' => trim((string) $u->cargo)])
            ->unique('cedula') // una persona puede tener más de un usuario
            ->values()->all();
    }

    private function paraFormulario(PromotoriaProgramacion $p): array
    {
        return [
            'id'              => $p->id,
            'mes'             => sprintf('%04d-%02d', $p->anio, $p->mes),
            'dependencia'     => $p->dependencia,
            'promotor_cedula' => $p->promotor_cedula,
            'regional'        => (string) $p->regional,
            'agencia_id'      => (string) $p->agencia_id,
            // Un plan de trabajo cerrado por el promotor ya no se edita
            'cerrada'         => $p->cerrada(),
            // Los lugares de la agencia principal (para el select de cada día)
            'lugares'         => $p->agencia_id ? $this->lugares((string) $p->agencia_id) : [],
            'agencias'        => $p->regional ? $this->agenciasPrincipales((string) $p->regional) : [],
            'visitas'         => $p->visitas()->orderBy('fecha')->get()->map(fn (PromotoriaVisita $v) => [
                'id'          => $v->id,
                'fecha'       => $v->fecha->format('Y-m-d'),
                'jornada'     => $v->jornada,
                'agencia_id'  => (string) $v->agencia_id,
                'ruta_id'     => $v->ruta_id ? (string) $v->ruta_id : '',
                'observacion' => (string) $v->observacion,
                'estado'      => $v->estado,
            ])->values(),
        ];
    }

    /** Agencias principales activas de la regional (las que no son punto satélite de otra) */
    public function agenciasPrincipales(string $regional): array
    {
        return Agencia::query()
            ->where('activo', 1)
            ->where('agenreg', $regional)
            ->where(fn ($q) => $q->whereNull('agenpertenece')->orWhere('agenpertenece', '')->orWhereColumn('agenpertenece', 'codagen'))
            ->orderBy('agennom')
            ->get(['codagen', 'agennom'])
            ->map(fn (Agencia $a) => ['codigo' => $a->codagen, 'nombre' => $a->agennom])
            ->all();
    }

    /** La agencia principal y sus puntos satélite activos (agencias.agenpertenece) */
    public function lugares(string $codagen): array
    {
        $principal = Agencia::query()->find($codagen);
        if (! $principal) {
            return [];
        }

        $satelites = Agencia::query()
            ->where('activo', 1)
            ->where('agenpertenece', $codagen)
            ->where('codagen', '<>', $codagen)
            ->orderBy('agennom')
            ->get(['codagen', 'agennom'])
            ->map(fn (Agencia $a) => ['codigo' => $a->codagen, 'nombre' => $a->agennom, 'satelite' => true]);

        return collect([['codigo' => $principal->codagen, 'nombre' => $principal->agennom, 'satelite' => false]])->merge($satelites)->all();
    }

    // Zonas de Interelec (toolset_inter.rutas) con sus departamentos y ciudades (toolset_inter.ruta_zonas)
    private function zonas(): array
    {
        $conexion = DB::connection('toolset_inter');

        $municipios = $conexion->table('ruta_zonas as z')
            ->join('departamentos as d', 'd.id', '=', 'z.departamento_id')
            ->join('ciudades as c', 'c.id', '=', 'z.ciudad_id')
            ->orderBy('d.nombre')->orderBy('c.nombre')
            ->get(['z.ruta_id', 'd.nombre as departamento', 'c.nombre as ciudad'])
            ->groupBy('ruta_id');

        return $conexion->table('rutas')->orderBy('nombre')->get(['id', 'nombre'])
            ->map(fn ($r) => [
                'id'            => (string) $r->id,
                'nombre'        => $r->nombre,
                'departamentos' => collect($municipios[$r->id] ?? [])->groupBy('departamento')
                    ->map(fn ($ciudades, $departamento) => ['nombre' => $departamento, 'ciudades' => $ciudades->pluck('ciudad')->unique()->values()->all()])
                    ->values()->all(),
            ])->all();
    }

    public function regionales(): array
    {
        return Agencia::query()->where('activo', 1)->whereNotNull('agenreg')->where('agenreg', '<>', '')
            ->distinct()->orderBy('agenreg')->pluck('agenreg')->all();
    }

    // ---------------------------------------------------------------- Guardar

    public function crear(Request $request): PromotoriaProgramacion
    {
        return $this->guardar($request, new PromotoriaProgramacion());
    }

    public function actualizar(Request $request, PromotoriaProgramacion $programacion): PromotoriaProgramacion
    {
        $this->exigirAbierta($programacion);

        return $this->guardar($request, $programacion);
    }

    private function guardar(Request $request, PromotoriaProgramacion $programacion): PromotoriaProgramacion
    {
        $nueva = ! $programacion->exists;
        $datos = $this->validar($request, $programacion);
        [$anio, $mes] = array_map('intval', explode('-', $datos['mes']));
        $electro = $datos['dependencia'] === PromotoriaProgramacion::ELECTROMILLONARIA;
        $coduser = (string) $request->user()->coduser;

        $promotor = collect($this->promotores())->firstWhere('cedula', $datos['promotor_cedula'])
            ?? ['nombre' => $programacion->promotor_nombre, 'cargo' => $programacion->promotor_cargo];
        $zonas = collect($this->zonas())->pluck('nombre', 'id');

        return DB::connection('mysql')->transaction(function () use ($programacion, $nueva, $datos, $anio, $mes, $electro, $coduser, $promotor, $zonas) {
            $programacion->anio            = $anio;
            $programacion->mes             = $mes;
            $programacion->dependencia     = $datos['dependencia'];
            $programacion->promotor_cedula = $datos['promotor_cedula'];
            $programacion->promotor_nombre = mb_substr((string) $promotor['nombre'], 0, 200);
            $programacion->promotor_cargo  = $promotor['cargo'] ? mb_substr((string) $promotor['cargo'], 0, 100) : null;
            $programacion->regional        = $electro ? $datos['regional'] : null;
            $programacion->agencia_id      = $electro ? $datos['agencia_id'] : null;
            $programacion->user_update     = $coduser;
            if ($nueva) {
                $programacion->user_new = $coduser;
            }
            $programacion->save();

            // Se conservan las visitas que siguen (mismo día y jornada) y se quitan las que ya no vienen
            $existentes = $programacion->visitas()->get()->keyBy(fn ($v) => $v->fecha->format('Y-m-d').'|'.$v->jornada);
            $vienen = [];

            foreach ($datos['visitas'] ?? [] as $v) {
                $clave = $v['fecha'].'|'.$v['jornada'];
                $vienen[] = $clave;

                $visita = $existentes[$clave] ?? new PromotoriaVisita();
                $visita->programacion_id = $programacion->id;
                $visita->fecha           = $v['fecha'];
                $visita->jornada         = $v['jornada'];
                $visita->agencia_id      = $electro ? $v['agencia_id'] : null;
                $visita->ruta_id         = $electro ? null : (int) $v['ruta_id'];
                $visita->ruta_nombre     = $electro ? null : mb_substr((string) ($zonas[(string) $v['ruta_id']] ?? ''), 0, 100);
                $visita->observacion     = isset($v['observacion']) && trim($v['observacion']) !== '' ? trim($v['observacion']) : null;
                $visita->user_update     = $coduser;
                if (! $visita->exists) {
                    $visita->estado   = PromotoriaVisita::PROGRAMADA;
                    $visita->user_new = $coduser;
                }
                $visita->save();
            }

            // toBase(): en una colección de Eloquent except() filtra por id del modelo, no por la clave "fecha|jornada"
            $existentes->toBase()->except($vienen)->each->delete();

            return $programacion;
        });
    }

    private function validar(Request $request, PromotoriaProgramacion $programacion): array
    {
        $electro = $request->input('dependencia') === PromotoriaProgramacion::ELECTROMILLONARIA;

        $validator = Validator::make($request->all(), [
            'mes'                   => ['required', 'date_format:Y-m'],
            'dependencia'           => ['required', Rule::in(array_keys(self::DEPENDENCIAS))],
            'promotor_cedula'       => ['required', 'string', 'max:20'],
            'regional'              => [$electro ? 'required' : 'nullable', 'string', 'max:10'],
            'agencia_id'            => [$electro ? 'required' : 'nullable', 'string', 'max:6'],
            'visitas'               => ['required', 'array', 'min:1'],
            'visitas.*.fecha'       => ['required', 'date_format:Y-m-d'],
            'visitas.*.jornada'     => ['required', Rule::in([...array_keys(self::JORNADAS), ...array_keys(self::JORNADAS_ANTERIORES)])],
            'visitas.*.agencia_id'  => [$electro ? 'required' : 'nullable', 'string', 'max:6'],
            'visitas.*.ruta_id'     => [$electro ? 'nullable' : 'required', 'integer'],
            'visitas.*.observacion' => ['nullable', 'string', 'max:1000'],
        ], [
            'mes.required'                  => 'Seleccione el mes de la visita.',
            'dependencia.required'          => 'Seleccione la dependencia.',
            'promotor_cedula.required'      => 'Seleccione el promotor.',
            'regional.required'             => 'Seleccione la regional.',
            'agencia_id.required'           => 'Seleccione la agencia.',
            'visitas.required'              => 'Programe al menos una visita (escoja el lugar en algún día).',
            'visitas.min'                   => 'Programe al menos una visita (escoja el lugar en algún día).',
            'visitas.*.agencia_id.required' => 'Seleccione la agencia o el punto satélite.',
            'visitas.*.ruta_id.required'    => 'Seleccione la zona.',
            'visitas.*.observacion.max'     => 'La observación no puede tener más de 1000 caracteres.',
        ]);
        if ($validator->fails()) {
            throw new ValidationException($validator);
        }
        $datos = $validator->validated();

        $errores = [];
        [$anio, $mes] = array_map('intval', explode('-', $datos['mes']));

        if ($programacion->exists) {
            // Al editar no cambian mes, dependencia ni promotor
            if (sprintf('%04d-%02d', $programacion->anio, $programacion->mes) !== $datos['mes']
                || $programacion->dependencia !== $datos['dependencia'] || $programacion->promotor_cedula !== $datos['promotor_cedula']) {
                $errores['mes'] = 'No se pueden cambiar el mes, la dependencia ni el promotor de una programación.';
            }
        } else {
            if (Carbon::create($anio, $mes, 1)->lt(now()->startOfMonth())) {
                $errores['mes'] = 'No se puede programar un mes que ya pasó.';
            }

            if (! collect($this->promotores())->contains('cedula', $datos['promotor_cedula'])) {
                $errores['promotor_cedula'] = 'El promotor no es válido.';
            }

            $existente = PromotoriaProgramacion::query()->where('promotor_cedula', $datos['promotor_cedula'])
                ->where('anio', $anio)->where('mes', $mes)->where('dependencia', $datos['dependencia'])->value('id');
            if ($existente) {
                $errores['promotor_cedula'] = "El promotor ya tiene la programación #{$existente} de este mes en esa dependencia; edítela.";
            }
        }

        // Lugares válidos: la agencia principal y sus puntos satélite (Electromillonaria) o las zonas (Interelec)
        if ($electro) {
            if (! collect($this->agenciasPrincipales($datos['regional']))->contains('codigo', $datos['agencia_id'])) {
                $errores['agencia_id'] = 'La agencia no pertenece a la regional seleccionada.';
            }
            $validos = collect($this->lugares($datos['agencia_id']))->pluck('codigo')->map('strval')->all();
        } else {
            $validos = collect($this->zonas())->pluck('id')->all();
        }

        $vistas = [];
        foreach ($datos['visitas'] as $i => $v) {
            $fecha = Carbon::createFromFormat('Y-m-d', $v['fecha']);
            $clave = $v['fecha'].'|'.$v['jornada'];

            if ($fecha->year !== $anio || $fecha->month !== $mes) {
                $errores["visitas.$i.fecha"] = 'La fecha no pertenece al mes seleccionado.';
            } elseif (in_array($clave, $vistas, true)) {
                $errores["visitas.$i.fecha"] = 'Ya hay una visita en esa fecha y franja horaria.';
            }
            $vistas[] = $clave;

            $lugar = (string) ($electro ? $v['agencia_id'] : $v['ruta_id']);
            if (! in_array($lugar, $validos, true)) {
                $errores[$electro ? "visitas.$i.agencia_id" : "visitas.$i.ruta_id"] = $electro
                    ? 'El lugar no es la agencia ni uno de sus puntos satélite.'
                    : 'La zona no es válida.';
            }
        }

        if ($errores !== []) {
            throw ValidationException::withMessages($errores);
        }

        return $datos;
    }

    // ---------------------------------------------------------------- Eliminar

    public function eliminarVisita(PromotoriaVisita $visita): void
    {
        if ($visita->programacion) {
            $this->exigirAbierta($visita->programacion);
        }

        DB::connection('mysql')->transaction(function () use ($visita) {
            $programacion = $visita->programacion;
            $visita->delete();

            // Una programación sin visitas no tiene sentido: se elimina también
            if ($programacion && ! $programacion->visitas()->exists()) {
                $programacion->delete();
            }
        });
    }

    public function eliminarProgramacion(PromotoriaProgramacion $programacion): void
    {
        $this->exigirAbierta($programacion);

        DB::connection('mysql')->transaction(function () use ($programacion) {
            $programacion->visitas()->delete();
            $programacion->delete();
        });
    }

    // El plan de trabajo cerrado por el promotor no se puede modificar ni eliminar (no se reabre)
    private function exigirAbierta(PromotoriaProgramacion $programacion): void
    {
        if ($programacion->cerrada()) {
            throw new \DomainException("El plan de trabajo #{$programacion->id} ya fue cerrado por el promotor y no se puede modificar.");
        }
    }

    public function etiquetaMes(string $valor): string
    {
        return self::MESES[(int) substr($valor, 5, 2) - 1].' '.substr($valor, 0, 4);
    }
}
