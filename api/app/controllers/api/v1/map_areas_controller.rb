module Api
  module V1
    # Parts of the ranch with sharp aerial tiles. Creating one queues the render.
    class MapAreasController < BaseController
      # Any hand can sharpen an area (the map offers it), but only the owner can throw one away
      before_action :require_owner!, only: :destroy

      def index
        render json: current_ranch.map_areas.order(:created_at).map { |area| area_json(area) }
      end

      # A box on screen (Sharpen this area), or so many miles around a point (a pasture on the headquarters screen)
      def create
        given = params.require(:map_area)
        box = requested_box(given)
        # The lock makes the ranch's limits (see MapArea#ranch_has_room) hold when two phones ask at once
        area = current_ranch.with_lock do
          covering = covering_area(given)
          return render(json: { error: already_covered(covering) }, status: :unprocessable_content) if covering

          current_ranch.map_areas.create!(
            name: params.dig(:map_area, :name).to_s.strip.presence || default_name, **MapArea.sources_for(**box), **box
          )
        end
        RenderMapAreaJob.perform_later(area)
        render json: area_json(area), status: :created
      rescue MapArea::SwappedBox => e
        render json: { error: e.message }, status: :unprocessable_content
      rescue ArgumentError, TypeError
        render json: { error: "Bounds must be numbers" }, status: :unprocessable_content
      end

      # What sharpening would take, so the app can ask before starting it: for a box on screen, or for
      # so many miles around a point (the headquarters screen)
      def new
        box = requested_box(params)
        area = MapArea.new(box.merge(ranch: current_ranch, name: default_name, **MapArea.sources_for(**box)))
        # Its own context: checks the box (a side off the map would break the estimate) but not whether the ranch has room
        raise ActiveRecord::RecordInvalid, area unless area.valid?(:estimate)

        render json: area.slice(:source).merge(
          source_name: area.imagery.name, max_zoom: area.max_zoom, estimated_tiles: area.estimated_tiles,
          estimated_megabytes: area.estimated_megabytes, estimated_minutes: area.estimated_minutes,
          detail_source_name: area.detail&.name, covered: covering_area(params)&.then { |covering| already_covered(covering) }
        )
      rescue MapArea::SwappedBox => e
        render json: { error: e.message }, status: :unprocessable_content
      rescue ArgumentError, TypeError
        render json: { error: "Bounds must be numbers" }, status: :unprocessable_content
      end

      # Cancels a render in progress too: the job stops once its area is gone. Its tiles are cleared out
      # afterwards, except the ones another area still covers.
      def destroy
        area = current_ranch.map_areas.find(params[:id])
        area.destroy!
        area.sources.each { |source| RemoveMapAreaTilesJob.perform_later(source, area.bounds) }
        head :no_content
      end

      private

      def requested_box(given)
        if given.key?(:miles)
          MapArea.around(lng: Float(given.require(:lng)), lat: Float(given.require(:lat)), miles: Float(given.require(:miles)))
        else
          MapArea.padded(**requested_sides(given))
        end
      end

      # An area that already has all of what was asked for. Without the margin a new area gets: a view a few yards
      # inside headquarters' edge is covered, even if its margin would reach past it.
      def covering_area(given)
        box = given.key?(:miles) ? MapArea.padded(**requested_box(given), margin: -MapArea::MARGIN_METERS) : requested_sides(given)
        current_ranch.map_areas.covering(box)
      end

      def already_covered(area)
        "#{area.name} already covers this. #{area.ready? ? "Download it from the list of sharp areas." : "Its photos are on the way."}"
      end

      def requested_sides(given) = %i[west south east north].index_with { |side| Float(given.require(side)) }

      def default_name = "Area #{current_ranch.map_areas.count + 1}"

      def area_json(area)
        area.slice(:name, :west, :south, :east, :north, :status, :tile_count, :source, :max_zoom)
          .merge(id: area.id.to_s, source_name: area.best_imagery.name, estimated_tiles: area.estimated_tiles,
                 detail_source_name: (area.detail.name if area.detail_pending?), rendered_at: area.updated_imagery_at&.iso8601)
      end
    end
  end
end
