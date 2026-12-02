import { latLngBounds } from 'leaflet';
import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import { PuntoMapa } from '@/types/tablero';

// Centro de respaldo (Pasto) si no hay puntos
const CENTRO: [number, number] = [1.2136, -77.2811];

/** Mapa de puntos (OpenStreetMap) con la ubicación de la foto de inicio; el color identifica el tipo de lugar */
export default function MapaEjecucion({ puntos, colores }: { puntos: PuntoMapa[]; colores: Record<string, string> }) {
    const limites = puntos.length ? latLngBounds(puntos.map((p) => [p.latitud, p.longitud] as [number, number])) : null;

    return (
        <MapContainer
            bounds={limites ?? undefined}
            boundsOptions={{ padding: [30, 30], maxZoom: 14 }}
            center={limites ? undefined : CENTRO}
            zoom={limites ? undefined : 8}
            scrollWheelZoom={false}
            className="h-96 w-full rounded-lg"
        >
            <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {puntos.map((p) => (
                <CircleMarker
                    key={p.id}
                    center={[p.latitud, p.longitud]}
                    radius={7}
                    pathOptions={{ color: '#ffffff', weight: 2, fillColor: colores[p.lugar] ?? '#666666', fillOpacity: 1 }}
                >
                    <Popup>
                        <p className="font-semibold">
                            Actividad #{p.id} · {p.fecha}
                        </p>
                        <p>{p.tipo}</p>
                        <p>
                            {p.agencia}
                            {p.municipio ? ` · ${p.municipio}` : ''}
                        </p>
                        <p>
                            {p.lugar} · {p.estado}
                        </p>
                        {p.precision !== null && <p className="text-slate-500">Precisión ±{p.precision} m</p>}
                    </Popup>
                </CircleMarker>
            ))}
        </MapContainer>
    );
}
