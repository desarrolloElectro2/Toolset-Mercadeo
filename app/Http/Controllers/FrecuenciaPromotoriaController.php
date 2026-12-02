<?php

namespace App\Http\Controllers;

use App\Services\FrecuenciaPromotoriaService;
use Illuminate\Http\Request;
use Inertia\Inertia;

// El controlador solo recibe la petición, llama al servicio y responde.
class FrecuenciaPromotoriaController extends Controller
{
    public function __construct(private FrecuenciaPromotoriaService $frecuenciaService)
    {
    }

    // Frecuencia de visitas de los promotores a una agencia en el mes y % de apoyo de cada marca
    public function index(Request $request)
    {
        return Inertia::render('Promotoria/Frecuencia', $this->frecuenciaService->reporte($request));
    }
}
