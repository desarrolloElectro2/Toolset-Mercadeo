<?php

namespace App\Http\Controllers;

use App\Models\PromotoriaProgramacion;
use App\Models\PromotoriaVisita;
use App\Services\CumplimientoVisitaService;
use App\Services\PromotoriaService;
use Illuminate\Http\Request;
use Inertia\Inertia;

// El controlador solo recibe la petición, llama al servicio y responde.
class PromotoriaController extends Controller
{
    public function __construct(private PromotoriaService $promotoriaService, private CumplimientoVisitaService $cumplimientoService)
    {
    }

    // Lista de visitas programadas
    public function index(Request $request)
    {
        return Inertia::render('Promotoria/Index', $this->promotoriaService->listar($request));
    }

    // Calendario mensual de las visitas programadas
    public function calendario(Request $request)
    {
        return Inertia::render('Promotoria/Calendario', $this->promotoriaService->calendario($request));
    }

    public function create()
    {
        return Inertia::render('Promotoria/Form', $this->promotoriaService->datosFormulario());
    }

    public function store(Request $request)
    {
        $programacion = $this->promotoriaService->crear($request);

        return redirect()->route('promotoria.index', ['mes' => sprintf('%04d-%02d', $programacion->anio, $programacion->mes)])
            ->with('mensaje', "Programación #{$programacion->id} de {$programacion->promotor_nombre} creada con {$programacion->visitas()->count()} visita(s).");
    }

    // Editar (o consultar, si no tiene vis_edit) la programación del mes
    public function edit(PromotoriaProgramacion $programacion)
    {
        return Inertia::render('Promotoria/Form', $this->promotoriaService->datosFormulario($programacion));
    }

    public function update(Request $request, PromotoriaProgramacion $programacion)
    {
        try {
            $this->promotoriaService->actualizar($request, $programacion);
        } catch (\DomainException $e) {
            return back()->with('alerta', $e->getMessage());
        }

        return back()->with('mensaje', "Programación #{$programacion->id} actualizada.");
    }

    public function destroy(PromotoriaProgramacion $programacion)
    {
        try {
            $this->promotoriaService->eliminarProgramacion($programacion);
        } catch (\DomainException $e) {
            return back()->with('alerta', $e->getMessage());
        }

        return redirect()->route('promotoria.index')->with('mensaje', "Programación #{$programacion->id} eliminada.");
    }

    public function destroyVisita(PromotoriaVisita $visita)
    {
        try {
            $this->promotoriaService->eliminarVisita($visita);
        } catch (\DomainException $e) {
            return back()->with('alerta', $e->getMessage());
        }

        return back()->with('mensaje', 'Visita eliminada.');
    }

    // Cumplimiento de la visita: guarda cuándo, quién y la ubicación del dispositivo
    public function cumplir(Request $request, PromotoriaVisita $visita)
    {
        try {
            $this->cumplimientoService->cumplir($request, $visita);
        } catch (\DomainException $e) {
            return back()->with('alerta', $e->getMessage());
        }

        return back()->with('mensaje', 'Cumplimiento de la visita registrado con su ubicación.');
    }

    // JSON: agencias principales de la regional (select dependiente)
    public function agencias(Request $request)
    {
        return response()->json($this->promotoriaService->agenciasPrincipales((string) $request->query('regional')));
    }

    // JSON: la agencia principal y sus puntos satélite (lugares de cada visita)
    public function lugares(string $codagen)
    {
        return response()->json($this->promotoriaService->lugares($codagen));
    }
}
