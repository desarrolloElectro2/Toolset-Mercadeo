<?php

namespace App\Services;

use App\Models\Actividad;
use App\Models\ActividadTipo;
use App\Models\Agencia;
use App\Models\Ciudad;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Gastos de la actividad en toolset control (autorización: tablas cotizaciones / cotizaciones_detalle).
 *
 *  - Al pasar una actividad a FIN ACTIVIDAD se crea en control una autorización PENDIENTE POR CADA elemento del
 *    checklist con valor (el autorizado o, si no tiene, el asignado), con una sola fila: en control solo se puede
 *    autorizar una fila por autorización. Todas llevan la agencia de la programación, tipo de gasto GE (COMP. EGRESO),
 *    categoría GASTO MERCADEO y el concepto configurado en el tipo de actividad. Cada elemento queda enlazado a su
 *    autorización (actividad_checklist.control_cotizacion_id). Las crea el usuario que finaliza la actividad.
 *    Si el checklist no tiene valores, no se crea nada.
 *  - Control no cambia el estado de la actividad: el estado de cada autorización y sus datos de causación (tipo y
 *    número de documento, factura) se muestran en la Legalización de Gasto de mercadeo.
 *  - Si mercadeo anula la actividad (o la saca de FIN ACTIVIDAD), se anulan en control las que sigan PENDIENTE.
 *
 * Las dos BD están en el mismo servidor: se usa la conexión 'mysql' con el nombre completo de la tabla para que la
 * actividad y sus autorizaciones queden en una sola transacción.
 */
class AutorizacionControlService
{
    public const TIPO_GASTO = 'GE';              // tipo_gastos.tipo: COMP. EGRESO, para todas las agencias
    public const CATEGORIA  = 'GASTO MERCADEO';  // categoria_gastos.nombre

    // cotizacion_estados de control
    public const PENDIENTE = 1;
    public const ANULADO   = 3;
    public const RECHAZADO = 7;

    // Marca de las filas que crea mercadeo
    private const MARCA_FILA = 'Elemento del checklist de mercadeo';

    private ?array $conceptos = null;

    // ---------------------------------------------------------------- Catálogos de control

    /**
     * Conceptos de la categoría GASTO MERCADEO en control (para el mapeo de los tipos de actividad).
     *
     * @return array<int, array{id: int, nombre: string}>
     */
    public function conceptos(): array
    {
        return $this->conceptos ??= DB::connection('mysql')->table($this->tabla('categoria_gasto_conceptos').' as c')
            ->join($this->tabla('categoria_gastos').' as g', 'g.id', '=', 'c.categoria_gasto_id')
            ->where('g.nombre', self::CATEGORIA)
            ->orderBy('c.nombre')
            ->get(['c.id', 'c.nombre'])
            ->map(fn ($c) => ['id' => (int) $c->id, 'nombre' => $c->nombre])
            ->all();
    }

    public function nombreConcepto(?int $id): ?string
    {
        return $id === null ? null : (collect($this->conceptos())->firstWhere('id', $id)['nombre'] ?? null);
    }

    // ---------------------------------------------------------------- Gastos de la actividad

    /**
     * Elementos del checklist enlazados a una autorización de control.
     *
     * @return array<int, array{checklist: int, nombre: string, autorizacion: int}>
     */
    public function gastos(Actividad $actividad): array
    {
        return DB::connection('mysql')->table('actividad_checklist')
            ->where('actividad_id', $actividad->id)
            ->whereNotNull('control_cotizacion_id')
            ->orderBy('id')->get(['id', 'nombre', 'control_cotizacion_id'])
            ->map(fn ($c) => ['checklist' => (int) $c->id, 'nombre' => (string) $c->nombre, 'autorizacion' => (int) $c->control_cotizacion_id])
            ->all();
    }

    public function tieneGastos(Actividad $actividad): bool
    {
        return $this->gastos($actividad) !== [];
    }

    /**
     * Motivo por el que la actividad no se puede finalizar (sus gastos no se pueden enviar a control); null = se puede.
     * Solo aplica si el checklist tiene valores (sin valores no hay gasto que enviar).
     */
    public function motivoNoEnviable(Actividad $actividad): ?string
    {
        if ($this->tieneGastos($actividad) || $this->elementos($actividad) === []) {
            return null;
        }

        $tipo = ActividadTipo::query()->find($actividad->actividad_tipo_id);
        if ($tipo === null || $tipo->control_concepto_id === null) {
            return 'su tipo de actividad no tiene concepto en toolset control (Configuración › Tipos actividad)';
        }
        if ($this->nombreConcepto((int) $tipo->control_concepto_id) === null) {
            return "el concepto en toolset control del tipo «{$tipo->nombre}» ya no existe en la categoría ".self::CATEGORIA;
        }

        return null;
    }

    /**
     * Motivo por el que la actividad no puede salir de FIN ACTIVIDAD: algún gasto ya avanzó en control (no está
     * PENDIENTE ni anulado/rechazado); null = puede salir.
     */
    public function motivoNoAnulable(Actividad $actividad): ?string
    {
        $avanzados = [];
        foreach ($this->gastos($actividad) as $g) {
            $estado = $this->estadoEnControl($g['autorizacion']);
            if (! in_array($estado, [self::PENDIENTE, self::ANULADO, self::RECHAZADO], true)) {
                $avanzados[] = "#{$g['autorizacion']} ({$g['nombre']})";
            }
        }

        return $avanzados === []
            ? null
            : 'sus gastos '.implode(', ', $avanzados).' ya no están PENDIENTES en toolset control';
    }

    // ---------------------------------------------------------------- Mercadeo -> control

    /**
     * Crea un gasto (autorización PENDIENTE) en control por cada elemento del checklist con valor y lo enlaza al
     * elemento. Debe llamarse dentro de la transacción del cambio de estado.
     *
     * @return int[] ids de las autorizaciones creadas; vacío si el checklist no tiene valores o ya tenía gastos
     */
    public function crear(Actividad $actividad, string $coduser): array
    {
        if ($this->tieneGastos($actividad)) {
            return [];
        }
        $elementos = $this->elementos($actividad);
        if ($elementos === []) {
            return [];
        }

        $motivo = $this->motivoNoEnviable($actividad);
        if ($motivo !== null) {
            throw new \DomainException("El gasto de la actividad #{$actividad->id} no se puede enviar a toolset control: {$motivo}.");
        }

        $tipoGasto = DB::connection('mysql')->table($this->tabla('tipo_gastos'))->where('tipo', self::TIPO_GASTO)->value('id');
        $categoria = DB::connection('mysql')->table($this->tabla('categoria_gastos'))->where('nombre', self::CATEGORIA)->value('id');
        if ($tipoGasto === null || $categoria === null) {
            throw new \DomainException('En toolset control no existe el tipo de gasto '.self::TIPO_GASTO.' o la categoría '.self::CATEGORIA.'.');
        }

        $concepto = (int) ActividadTipo::query()->whereKey($actividad->actividad_tipo_id)->value('control_concepto_id');
        $agencia = (string) $actividad->programacion->agencia_id;
        $ahora = now();
        $ids = [];

        foreach ($elementos as $e) {
            $id = DB::connection('mysql')->table($this->tabla('cotizaciones'))->insertGetId([
                'descripcion'                 => $this->descripcion($actividad, $e['nombre']),
                'estado_id'                   => self::PENDIENTE,
                'tipo_gasto_id'               => (int) $tipoGasto,
                'categoria_gasto_id'          => (int) $categoria,
                'categoria_gasto_concepto_id' => $concepto,
                'gasto_ecommerce'             => 1, // "Gasto Mercadeo: Sí"
                'agencia_id'                  => $agencia,
                'date_new'                    => $ahora->toDateString(),
                'user_new'                    => $coduser,
                'user_update'                 => $coduser,
                'created_at'                  => $ahora,
                'updated_at'                  => $ahora,
            ]);

            DB::connection('mysql')->table($this->tabla('cotizaciones_detalle'))->insert([
                'cotizacion_id' => $id,
                'nombre'        => mb_substr($e['nombre'], 0, 300),
                'descripcion'   => self::MARCA_FILA." (actividad #{$actividad->id})",
                'valor'         => $e['valor'],
                'autorizado'    => 0,
                'date_new'      => $ahora->toDateString(),
                'user_new'      => $coduser,
                'user_update'   => $coduser,
                'created_at'    => $ahora,
                'updated_at'    => $ahora,
            ]);

            DB::connection('mysql')->table('actividad_checklist')->where('id', $e['id'])->update(['control_cotizacion_id' => $id]);
            $ids[] = $id;
        }

        return $ids;
    }

    /**
     * Mercadeo anula la actividad o la saca de FIN ACTIVIDAD: las autorizaciones que sigan PENDIENTE se anulan en
     * control (como el botón Anular de control: estado ANULADO + histórico de causación).
     * $desenlazar: al volver a otro estado se quitan los enlaces de las anuladas, para que al finalizar de nuevo se
     * creen otras; al anular se conservan, para saber cuáles fueron.
     *
     * @return string|null Mensaje para el usuario (anuladas allá, o aviso si alguna ya cambió de estado)
     */
    public function anular(Actividad $actividad, string $coduser, string $motivo, bool $desenlazar = false): ?string
    {
        $anuladas = [];
        $avanzadas = [];
        $ahora = now();

        foreach ($this->gastos($actividad) as $g) {
            $id = $g['autorizacion'];
            $estado = $this->estadoEnControl($id);

            if ($estado === self::PENDIENTE) {
                DB::connection('mysql')->table($this->tabla('cotizaciones'))->where('id', $id)
                    ->update(['estado_id' => self::ANULADO, 'user_update' => $coduser, 'updated_at' => $ahora]);
                DB::connection('mysql')->table($this->tabla('cotizacion_historicos'))->insert([
                    'cotizacion_id' => $id,
                    'tipo'          => 'CAUSACION',
                    'estado_antes'  => self::PENDIENTE,
                    'estado_ahora'  => self::ANULADO,
                    'obs'           => mb_substr("Anulada desde mercadeo (actividad #{$actividad->id}): {$motivo}", 0, 1000),
                    'date_new'      => $ahora->toDateString(),
                    'user_new'      => $coduser,
                    'created_at'    => $ahora,
                ]);
                $anuladas[] = "#{$id}";
            } elseif ($estado !== self::ANULADO && $estado !== self::RECHAZADO) {
                $avanzadas[] = "#{$id}";
                continue; // sigue viva allá: no se desenlaza
            }

            if ($desenlazar) {
                DB::connection('mysql')->table('actividad_checklist')->where('id', $g['checklist'])->update(['control_cotizacion_id' => null]);
            }
        }

        $mensajes = [];
        if ($anuladas !== []) {
            $mensajes[] = (count($anuladas) === 1 ? 'Se anuló la autorización ' : 'Se anularon las autorizaciones ')
                .implode(', ', $anuladas).' en toolset control.';
        }
        if ($avanzadas !== []) {
            $mensajes[] = (count($avanzadas) === 1 ? 'La autorización ' : 'Las autorizaciones ')
                .implode(', ', $avanzadas).' de toolset control ya no están PENDIENTES; revíselas allá.';
        }

        return $mensajes === [] ? null : implode(' ', $mensajes);
    }

    // ---------------------------------------------------------------- Control -> mercadeo (solo consulta)

    /**
     * Estado de cada autorización en control y sus datos de causación, para la Legalización de Gasto (una por
     * elemento del checklist). Si control no responde, se informa sin romper la pantalla.
     *
     * @return array<int, array{elemento: string, valor: float, autorizacion: int, estado: string, color: string, tipoDocumento: ?string, numeroDocumento: ?string, numeroFactura: ?string}>
     */
    public function datosLegalizacion(Actividad $actividad): array
    {
        $gastos = $this->gastos($actividad);
        if ($gastos === []) {
            return [];
        }

        try {
            $filas = DB::connection('mysql')->table($this->tabla('cotizaciones').' as c')
                ->leftJoin($this->tabla('cotizacion_estados').' as e', 'e.id', '=', 'c.estado_id')
                ->leftJoin($this->tabla('cotizaciones_detalle').' as d', 'd.cotizacion_id', '=', 'c.id')
                ->whereIn('c.id', array_column($gastos, 'autorizacion'))
                ->get(['c.id', 'e.nombre', 'e.color', 'd.valor', 'c.tipo_doc_causacion', 'c.num_doc_causacion', 'c.num_factura_causacion'])
                ->keyBy('id');
        } catch (\Throwable $e) {
            Log::error("No se pudieron consultar las autorizaciones de la actividad {$actividad->id} en toolset control: ".$e->getMessage());
            $filas = collect();
        }
        $texto = fn ($valor) => trim((string) $valor) !== '' ? trim((string) $valor) : null;

        return array_map(function ($g) use ($filas, $texto) {
            $fila = $filas->get($g['autorizacion']);

            return [
                'elemento'        => $g['nombre'],
                'valor'           => (float) ($fila?->valor ?? 0),
                'autorizacion'    => $g['autorizacion'],
                'estado'          => $fila?->nombre ?? 'NO DISPONIBLE',
                'color'           => $fila?->color ?? '#64748b',
                'tipoDocumento'   => $texto($fila?->tipo_doc_causacion),
                'numeroDocumento' => $texto($fila?->num_doc_causacion),
                'numeroFactura'   => $texto($fila?->num_factura_causacion),
            ];
        }, $gastos);
    }

    public function estadoEnControl(int $autorizacion): ?int
    {
        $estado = DB::connection('mysql')->table($this->tabla('cotizaciones'))->where('id', $autorizacion)->value('estado_id');

        return $estado === null ? null : (int) $estado;
    }

    // ---------------------------------------------------------------- Internos

    /**
     * Elementos del checklist con valor: el presupuesto autorizado o, si no tiene, el asignado.
     *
     * @return array<int, array{id: int, nombre: string, valor: float}>
     */
    private function elementos(Actividad $actividad): array
    {
        return DB::connection('mysql')->table('actividad_checklist')
            ->where('actividad_id', $actividad->id)
            ->whereRaw('coalesce(presupuesto_autorizado, presupuesto_asignado) > 0')
            ->orderBy('id')->get(['id', 'nombre', 'presupuesto_asignado', 'presupuesto_autorizado'])
            ->map(fn ($c) => [
                'id'     => (int) $c->id,
                'nombre' => (string) $c->nombre,
                'valor'  => (float) ($c->presupuesto_autorizado ?? $c->presupuesto_asignado),
            ])
            ->all();
    }

    // "MERCADEO · Actividad #52 · DECORACION · ACTIVIDAD EN AGENCIA · 10/12/2026 · BUESACO · PTO SAT BUESACO"
    private function descripcion(Actividad $actividad, string $elemento): string
    {
        $partes = [
            'MERCADEO',
            "Actividad #{$actividad->id}",
            $elemento,
            ActividadTipo::query()->whereKey($actividad->actividad_tipo_id)->value('nombre'),
            $actividad->fecha->format('d/m/Y'),
            Ciudad::query()->whereKey($actividad->ciudad_id)->value('ciudad'),
            $actividad->punto_satelite ? Agencia::query()->whereKey($actividad->punto_satelite)->value('agennom') : null,
        ];

        return implode(' · ', array_filter($partes));
    }

    private function tabla(string $tabla): string
    {
        return config('database.control').'.'.$tabla;
    }
}
