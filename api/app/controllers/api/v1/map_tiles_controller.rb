module Api
  module V1
    # Pre-rendered sharp-area tiles, NAIP or a state's (see ImagerySource). Public like the USGS tiles they stand in for: the imagery is
    # public domain, and MapLibre fetches tiles without the app's token.
    class MapTilesController < BaseController
      skip_before_action :authenticate_member!

      def show
        z, x, y = params.values_at(:z, :x, :y).map(&:to_i)
        # A tile is never re-rendered in place (a new NAIP year would get new keys), so it can be cached for good
        expires_in 1.year, public: true
        send_data NaipTiles.read(z, x, y, params.fetch(:source, "naip")), type: "image/jpeg", disposition: "inline"
      rescue ActiveStorage::FileNotFoundError
        head :not_found
      end

      # Close-up NAIP for anywhere, not just sharp areas, while the phone has signal. A redirect, so the image
      # never passes through this server. The app draws it itself: in the style it would be pulled into every
      # offline download.
      def live
        z, x, y = params.values_at(:z, :x, :y).map(&:to_i)
        url = NaipTiles.live_url(z, x, y)
        # Well inside what's left of the mosaic id's 24 hours
        expires_in 1.hour, public: true
        redirect_to url, allow_other_host: true
      rescue NaipTiles::MosaicUnavailable
        head :service_unavailable
      end
    end
  end
end
