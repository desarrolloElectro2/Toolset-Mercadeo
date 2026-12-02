import { Link, usePage } from '@inertiajs/react';
import { useCan } from '@/hooks/useCan';
import { rutaSinBase, url } from '@/lib/url';

// permiso: con varios, basta con tener uno
const pestanas: { label: string; href: string; permiso: string | string[] }[] = [
    { label: 'Nueva programación', href: '/promotoria/crear', permiso: 'vis_create' },
    { label: 'Lista Promotorias', href: '/promotoria', permiso: 'vis_show' },
    { label: 'Calendario', href: '/promotoria/calendario', permiso: 'vis_show' },
    { label: 'Frecuencia de visitas', href: '/promotoria/frecuencia', permiso: 'vis_show' },
    { label: 'Cierre plan de trabajo', href: '/promotoria/cierre', permiso: ['vis_cierre', 'vis_cierre_todos'] },
];

export default function PestanasPromotoria() {
    const can = useCan();
    const ruta = rutaSinBase(usePage().url);

    return (
        <nav className="mb-4 flex flex-wrap gap-2">
            {pestanas
                .filter((p) => ([] as string[]).concat(p.permiso).some((codigo) => can(codigo)))
                .map((p) => (
                    <Link
                        key={p.href}
                        href={url(p.href)}
                        className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                            // El detalle de un cierre (/promotoria/cierre/5) también marca su pestaña
                            ruta === p.href || (p.href === '/promotoria/cierre' && ruta.startsWith('/promotoria/cierre/'))
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'
                        }`}
                    >
                        {p.label}
                    </Link>
                ))}
        </nav>
    );
}
