# Pulls every tile of a map area's first imagery (NAIP) into storage. Tiles already stored are
# skipped, so running it again after a crash or restart picks up where it left off.
class RenderMapAreaJob < ApplicationJob
  # The ImageServer is slow per tile but takes parallel requests
  THREADS = 8
  # The ImageServer throws the odd 502 under load; five tries with backoff (about 30 s) rides those out
  ATTEMPTS = 5
  # How many tiles go by between progress saves, which also notice an area that was removed
  CHECK_EVERY = 25

  # Removed before the render started
  discard_on ActiveJob::DeserializationError

  def perform(map_area)
    map_area.update!(status: :rendering, error: nil)
    # Saves progress for the app's bar; no row to save it to means the area was removed
    failures = render_tiles(map_area.tiles, map_area.imagery) do |count|
      MapArea.where(id: map_area.id).update_all(tile_count: count).positive?
    end

    return unless MapArea.exists?(map_area.id)

    if failures.empty?
      map_area.update!(status: :ready, tile_count: map_area.tiles.size, rendered_at: Time.current)
      NotifyMapReadyJob.perform_later(map_area)
      RenderMapAreaDetailJob.perform_later(map_area) if map_area.detail_pending?
    else
      map_area.update!(status: :failed, error: "#{failures.size} tiles failed, e.g. #{failures.pop}")
    end
    # A pasture that arrived while the ranch had two renders going had to wait; this render's slot is free now
    map_area.ranch.pastures.live.each(&:sharpen)
  rescue StandardError => error
    # Anything outside the per-tile rescue (the database, a source that's gone) would otherwise leave the area
    # "rendering" for good, with the app's progress bar stuck. update_all so a broken record can still be marked.
    MapArea.where(id: map_area.id).update_all(status: "failed", error: "Render stopped: #{error.message}".first(250), updated_at: Time.current)
    Rails.error.report(error, handled: true)
  end

  private

  # Every CHECK_EVERY tiles it yields how many are done, and stops when the block says no.
  # Returns the messages of the tiles that failed.
  def render_tiles(tiles, source)
    queue = Queue.new
    tiles.each { |tile| queue << tile }
    queue.close
    failures = Queue.new
    rendered = Concurrent::AtomicFixnum.new

    threads = Array.new(THREADS) do
      Thread.new do
        # Without the executor, a worker that autoloads a constant waits forever on the joining thread
        Rails.application.executor.wrap do
          while (tile = queue.pop)
            count = rendered.increment
            if (count % CHECK_EVERY).zero? && !yield(count)
              # Emptying the queue stops the other threads too
              queue.clear
              break
            end
            begin
              render(tile, source)
            rescue StandardError => e
              failures << e.message
            end
          end
        end
      end
    end
    ActiveSupport::Dependencies.interlock.permit_concurrent_loads { threads.each(&:join) }
    failures
  end

  def render((z, x, y), source)
    return if NaipTiles.stored?(z, x, y, source.key)
    attempt = 0
    begin
      NaipTiles.fetch_and_store(z, x, y, source)
    rescue StandardError
      attempt += 1
      raise if attempt >= ATTEMPTS
      sleep 2**attempt
      retry
    end
  end
end
