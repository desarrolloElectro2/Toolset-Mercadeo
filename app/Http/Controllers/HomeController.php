<?php

namespace App\Http\Controllers;

use App\Services\TableroReportesService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Inertia\Inertia;

// El controlador solo recibe la petición, llama al servicio y responde.
class HomeController extends Controller
{
    public function __construct(private TableroReportesService $tableroService)
    {
    }

    // Principal: gráficos de mercadeo, solo con acc_reportes (los demás usuarios entran sin ellos)
    public function index(Request $request)
    {
        $tablero = null;
        $error = false;

        if ($request->user()->can('acc_reportes')) {
            try {
                $tablero = $this->tableroService->tablero($request);
            } catch (\Throwable $e) {
                // Es la página de entrada: si una consulta falla (ej. toolset_perf), se puede seguir usando el menú
                Log::error('No se pudieron cargar los gráficos de Principal: '.$e->getMessage());
                $error = true;
            }
        }

        return Inertia::render('Home', ['tablero' => $tablero, 'error' => $error]);
    }
}
