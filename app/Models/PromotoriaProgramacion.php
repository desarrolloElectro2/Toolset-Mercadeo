<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

// Programación mensual de visitas de un promotor (Electromillonaria o Interelec)
class PromotoriaProgramacion extends Model
{
    public const ELECTROMILLONARIA = 'ELECTROMILLONARIA';
    public const INTERELEC = 'INTERELEC';

    // Estado del plan de trabajo: el promotor lo cierra con foto y ubicación, y ya no se puede reabrir
    public const ABIERTA = 'ABIERTA';
    public const CERRADA = 'CERRADA';

    protected $connection = 'mysql';
    protected $table = 'promotoria_programaciones';

    protected $casts = [
        'cierre_fecha' => 'datetime',
    ];

    public function cerrada(): bool
    {
        return $this->estado === self::CERRADA;
    }

    public function visitas(): HasMany
    {
        return $this->hasMany(PromotoriaVisita::class, 'programacion_id');
    }
}
