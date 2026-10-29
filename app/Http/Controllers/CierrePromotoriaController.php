<?php

namespace App\Http\Controllers;

use App\Models\PromotoriaProgramacion;
use App\Services\CierrePromotoriaService;
use Illuminate\Http\Request;
use Inertia\Inertia;

// El controlador solo recibe la petición, llama al servicio y responde.
class CierrePromotoriaController extends Controller
{
    public function __construct(private CierrePromotoriaService $cierreService)
    {
    }

    // Planes de trabajo: los propios (vis_cierre) o los de todos los promotores (vis_cierre_todos)
    public function index(Request $request)
    {
        return Inertia::render('Promotoria/Cierre/Index', $this->cierreService->listar($request));
    }

    // Detalle del plan con sus visitas, y el formulario de cierre o los datos del cierre
    public function show(Request $request, PromotoriaProgramacion $programacion)
    {
        return Inertia::render('Promotoria/Cierre/Show', $this->cierreService->detalle($request, $programacion));
    }

    public function store(Request $request, PromotoriaProgramacion $programacion)
    {
        try {
            $this->cierreService->cerrar($request, $programacion);
        } catch (\DomainException $e) {
            return back()->with('alerta', $e->getMessage());
        }

        return back()->with('mensaje', "Plan de trabajo #{$programacion->id} cerrado.");
    }

    // Foto del cierre (ruta protegida; el archivo está en el disco del servidor)
    public function foto(Request $request, PromotoriaProgramacion $programacion)
    {
        return $this->cierreService->foto($request, $programacion);
    }
}
