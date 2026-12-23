import { Layer, RasterSource } from '@maplibre/maplibre-react-native';

import { DEFAULT_API_URL } from '../settings';

// The base imagery stops at zoom 16 and then only stretches. With signal, this fills in close-up government
// photos of whatever is on screen, under any sharp areas. Drawn here and not in the server's map style because
// an offline download saves everything in the style, and this covers the whole country.
export default function LiveImagery({ apiUrl = DEFAULT_API_URL }: { apiUrl?: string }) {
  return (
    <RasterSource id="live-naip" tiles={[`${apiUrl}/api/v1/map/live/{z}/{x}/{y}.jpg`]} minzoom={17} maxzoom={18} tileSize={128} attribution="USDA NAIP">
      <Layer type="raster" id="live-naip" afterId="imagery" />
    </RasterSource>
  );
}

// Past this the sharpest photos we have are only bigger squares
export const MAX_MAP_ZOOM = 19;
