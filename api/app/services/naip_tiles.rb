require "net/http"

# Zoom 17+ aerial tiles for sharp areas. The USGS basemap cache stops at 16, so tiles are rendered
# ahead of time and served from our own storage, under a folder per ImagerySource.
#
# NAIP tiles come from Microsoft Planetary Computer's NAIP mosaic (about 0.1 s a tile). Where it has no
# coverage they come from the USGS ImageServer, which has the same imagery but takes ~10 s a tile.
# A state source's tiles come from that state's own ImageServer.
class NaipTiles
  # No mosaic id to be had right now
  class MosaicUnavailable < StandardError; end

  MIN_ZOOM = 17
  ZOOMS = (MIN_ZOOM..18)
  PLANETARY_URL = "https://planetarycomputer.microsoft.com/api/data/v1".freeze
  # Every NAIP scene, newest on top. Registering returns an id that stops working (410) after 24 hours.
  MOSAIC_SEARCH = { collections: [ "naip" ], sortby: [ { field: "datetime", direction: "desc" } ] }.freeze
  MOSAIC_ID_LIFE = 12.hours
  # After a failed registration, how long to fail fast instead of tying up web threads on a service that's down
  MOSAIC_RETRY_AFTER = 30.seconds
  EXPORT_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage".freeze
  # Half the circumference of the Web Mercator world, in metres
  ORIGIN = 20_037_508.342789244

  class << self
    # Every [z, x, y] at those zooms that touches the box
    def tiles_in(west:, south:, east:, north:, zooms: ZOOMS)
      ranges_in(west:, south:, east:, north:, zooms:).flat_map do |z, (xs, ys)|
        xs.to_a.product(ys.to_a).map { |x, y| [ z, x, y ] }
      end
    end

    # The same tiles as { zoom => [ x range, y range ] }
    def ranges_in(west:, south:, east:, north:, zooms: ZOOMS)
      zooms.index_with { |z| [ tile_x(west, z)..tile_x(east, z), tile_y(north, z)..tile_y(south, z) ] }
    end

    def count_in(west:, south:, east:, north:, zooms: ZOOMS)
      zooms.sum { |z| (tile_x(east, z) - tile_x(west, z) + 1) * (tile_y(south, z) - tile_y(north, z) + 1) }
    end

    def tile_x(lng, z) = ((lng + 180) / 360 * (2**z)).floor

    def tile_y(lat, z)
      rad = lat * Math::PI / 180
      ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math::PI) / 2 * (2**z)).floor
    end

    # The tile's box in EPSG:3857, as the ImageServer wants it
    def mercator_bbox(z, x, y)
      size = 2 * ORIGIN / (2**z)
      [ -ORIGIN + x * size, ORIGIN - (y + 1) * size, -ORIGIN + (x + 1) * size, ORIGIN - y * size ]
    end

    # NAIP keeps the plain naip/ folder it has always had
    def key(z, x, y, source = "naip") = "#{source}/#{z}/#{x}/#{y}.jpg"

    # Plain keys on the Active Storage service, not blobs: a big ranch is tens of thousands of tiles
    def storage = ActiveStorage::Blob.service

    def stored?(z, x, y, source = "naip") = storage.exist?(key(z, x, y, source))

    def read(z, x, y, source = "naip") = storage.download(key(z, x, y, source))

    def delete(z, x, y, source = "naip") = storage.delete(key(z, x, y, source))

    def fetch_and_store(z, x, y, source = ImagerySource::NAIP)
      storage.upload(key(z, x, y, source.key), StringIO.new(fetch(z, x, y, source)))
    end

    def fetch(z, x, y, source = ImagerySource::NAIP)
      return fetch_planetary(z, x, y) || fetch_arcgis(EXPORT_URL, z, x, y) if source.naip?
      fetch_arcgis("#{source.url}/exportImage", z, x, y)
    end

    # The same NAIP tile straight from Planetary Computer, for a phone with signal to load by itself
    # shortcut: a free public service with no uptime promise, move to our own tile cache if it throttles us
    def live_url(z, x, y)
      query = URI.encode_www_form(collection: "naip", assets: "image", asset_bidx: "image|1,2,3", format: "jpg")
      "#{PLANETARY_URL}/mosaic/#{mosaic_id}/tiles/WebMercatorQuad/#{z}/#{x}/#{y}@1x?#{query}"
    end

    # nil where the mosaic has no imagery; any other failure raises so the job retries
    def fetch_planetary(z, x, y)
      response = http_get(URI(live_url(z, x, y)))
      return if response.is_a?(Net::HTTPNotFound) || response.is_a?(Net::HTTPNoContent)
      raise "NAIP tile #{z}/#{x}/#{y}: Planetary Computer HTTP #{response.code}" unless response.is_a?(Net::HTTPSuccess)
      # A 200 with an error page would otherwise be stored, and served, as a tile for good
      unless response.content_type.to_s.start_with?("image/")
        raise "NAIP tile #{z}/#{x}/#{y}: Planetary Computer sent #{response.content_type.inspect}, not an image"
      end
      response.body
    end

    def fetch_arcgis(export_url, z, x, y)
      uri = URI(export_url)
      uri.query = URI.encode_www_form(
        bbox: mercator_bbox(z, x, y).join(","), bboxSR: 3857, imageSR: 3857,
        # The default quality smears grass and fence lines into blocks; 90 is about 1.6 times the bytes
        size: "256,256", format: "jpg", compressionQuality: 90, f: "image"
      )
      response = http_get(uri)
      # The server answers errors with a 200 and a JSON body
      unless response.is_a?(Net::HTTPSuccess) && response.content_type == "image/jpeg"
        raise "Tile #{z}/#{x}/#{y} from #{uri.host}: HTTP #{response.code} #{response.content_type}"
      end
      response.body
    end

    # Threads share one registration, renewed well before it runs out
    def mosaic_id
      MOSAIC_LOCK.synchronize do
        next @mosaic_id if @mosaic_id && @mosaic_registered_at > MOSAIC_ID_LIFE.ago
        raise MosaicUnavailable, "Planetary Computer mosaic: failed a moment ago" if @mosaic_failed_at&.after?(MOSAIC_RETRY_AFTER.ago)

        begin
          @mosaic_id = register_mosaic
          @mosaic_registered_at = Time.current
          @mosaic_failed_at = nil
          @mosaic_id
        rescue StandardError => error
          @mosaic_failed_at = Time.current
          raise MosaicUnavailable, "Planetary Computer mosaic: #{error.message}"
        end
      end
    end

    def forget_mosaic! = @mosaic_id = @mosaic_registered_at = @mosaic_failed_at = nil

    private

    # Short timeouts: phones' tile requests wait on this
    def register_mosaic
      uri = URI("#{PLANETARY_URL}/mosaic/register")
      response = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 5, read_timeout: 10) do |http|
        http.post(uri.request_uri, MOSAIC_SEARCH.to_json, "Content-Type" => "application/json")
      end
      raise "HTTP #{response.code}" unless response.is_a?(Net::HTTPSuccess)
      JSON.parse(response.body).fetch("id")
    end

    def http_get(uri)
      Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 15, read_timeout: 60) { |http| http.get(uri.request_uri) }
    end
  end

  MOSAIC_LOCK = Mutex.new
end
