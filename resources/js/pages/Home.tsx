import { Head } from '@inertiajs/react';
import { lazy, Suspense } from 'react';
import AppLayout from '@/layouts/AppLayout';
import { Tablero } from '@/types/tablero';

// Aparte: quien no ve los gráficos no descarga la librería
const TableroGraficos = lazy(() => import('@/components/graficos/TableroGraficos'));

interface Props {
    /** null si el usuario no tiene acc_reportes o no se pudieron consultar */
    tablero: Tablero | null;
    error: boolean;
}

/** Principal: gráficos de mercadeo; a los módulos se entra por el menú lateral */
export default function Home({ tablero, error }: Props) {
    return (
        <AppLayout titulo="Principal">
            <Head title="Principal" />

            {tablero ? (
                <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-slate-100" />}>
                    <TableroGraficos tablero={tablero} />
                </Suspense>
            ) : (
                <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
                    {error ? 'No se pudieron cargar los gráficos. Intente de nuevo más tarde.' : 'Seleccione un módulo en el menú para comenzar.'}
                </p>
            )}
        </AppLayout>
    );
}
