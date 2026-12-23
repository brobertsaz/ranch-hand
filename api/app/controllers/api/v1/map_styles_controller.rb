module Api
  module V1
    # MapLibre style for the app. Offline packs are downloaded against this URL,
    # so the tile source can move to self-hosted NAIP tiles without an app release.
    class MapStylesController < BaseController
      skip_before_action :authenticate_member!

      # USGS imagery is public domain (it includes NAIP) and is served up to zoom 16
      DEFAULT_TILE_URL = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}".freeze
      # USGS Topo (contours, creeks, section lines), also public domain and also cached to zoom 16
      DEFAULT_TOPO_TILE_URL = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}".freeze

      # Drawn at half size, so a phone's dense screen gets the next zoom's detail instead of a stretched tile.
      # Topo stays at 256: its place names are part of the picture and would shrink with it.
      AERIAL_TILE_SIZE = 128

      def show
        # The app puts its ranch's map key in the style URL (MapLibre won't send our header on Android) so the
        # style can add the ranch's sharp areas. Without one, the plain style. The key opens nothing else: the
        # tiles themselves are public, and a phone's sign-in token never goes in a URL.
        ranch = params[:key].present? ? Ranch.find_by(map_key: params[:key].to_s) : nil
        areas = ranch ? ranch.map_areas.ready.order(:id).to_a : []
        # Every area's first imagery, then the sharper state imagery over it. Both stay in the style: offline, a
        # phone that saved the area before its detail came falls back to what it has.
        sharp = areas.map { |area| [ "naip-#{area.id}", area, area.imagery ] } +
                areas.select(&:detail_ready?).map { |area| [ "detail-#{area.id}", area, area.detail ] }

        # Rails' default must-revalidate makes MapLibre refuse the copy stored in an offline pack
        # when there's no network, so a cold start offline shows no map.
        # A ranch's style is fetched fresh every time, so an area that just turned Ready shows on the next load.
        # max-age 0 without must-revalidate still lets MapLibre use its stored copy when offline.
        if ranch
          expires_in 0, public: false
        else
          expires_in 1.hour, public: true
        end
        render json: {
          version: 8,
          name: "Ranch Hand imagery",
          sources: {
            imagery: {
              type: "raster",
              tiles: [ ENV.fetch("MAP_TILE_URL", DEFAULT_TILE_URL) ],
              tileSize: AERIAL_TILE_SIZE,
              maxzoom: ENV.fetch("MAP_TILE_MAXZOOM", 16).to_i,
              attribution: "USGS The National Map"
            },
            # No layer here: the app draws it when a hand picks Topo. Being in the style is what
            # makes offline downloads include it, so the switch works with no signal.
            topo: {
              type: "raster",
              tiles: [ ENV.fetch("MAP_TOPO_TILE_URL", DEFAULT_TOPO_TILE_URL) ],
              tileSize: 256,
              maxzoom: 16,
              attribution: "USGS The National Map"
            },
            **sharp.to_h { |id, area, imagery| [ id, sharp_source(area, imagery) ] }
          },
          layers: [
            { id: "background", type: "background", paint: { "background-color": "#d9d3c3" } },
            { id: "imagery", type: "raster", source: "imagery" },
            *sharp.map { |id, _area, _imagery| { id: id, type: "raster", source: id } },
            # The app puts Topo after this, so Topo covers the sharp areas too
            { id: "aerial-top", type: "background", paint: { "background-opacity": 0 } }
          ]
        }
      end

      private

      # NAIP keeps its original URL, so offline packs saved before state imagery still match
      def tile_url(imagery)
        folder = imagery.naip? ? "" : "#{imagery.key}/"
        "#{request.base_url}/api/v1/map/tiles/#{folder}{z}/{x}/{y}.jpg"
      end

      # bounds keeps MapLibre from asking for tiles between pastures, live or in a download
      def sharp_source(area, imagery)
        {
          type: "raster",
          tiles: [ tile_url(imagery) ],
          tileSize: AERIAL_TILE_SIZE,
          minzoom: NaipTiles::MIN_ZOOM,
          maxzoom: imagery.max_zoom,
          bounds: area.bounds.values_at(:west, :south, :east, :north),
          attribution: imagery.attribution
        }
      end
    end
  end
end
