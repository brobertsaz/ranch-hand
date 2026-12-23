# The second pass over a sharp area, in a state's own imagery, once its NAIP is ready and the crew has a map.
# It can take hours. The area stays "ready" throughout, and if this fails the NAIP is still there; the next
# boot tries again (see MapArea.resume_unfinished).
class RenderMapAreaDetailJob < RenderMapAreaJob
  # A thread of its own, so hours of state imagery never hold up another ranch's first map or a notification.
  # shortcut: one area at a time across all ranches, give it more threads when ranches wait days for theirs
  if queue_adapter.is_a?(ActiveJob::QueueAdapters::AsyncAdapter)
    self.queue_adapter = ActiveJob::QueueAdapters::AsyncAdapter.new(min_threads: 0, max_threads: 1)
  end

  def perform(map_area)
    return unless map_area.detail_pending?

    failures = render_tiles(map_area.detail_tiles, map_area.detail) { MapArea.exists?(map_area.id) }
    return unless MapArea.exists?(map_area.id)
    raise "#{failures.size} detail tiles failed, e.g. #{failures.pop}" unless failures.empty?

    map_area.update!(detail_rendered_at: Time.current)
    NotifyMapReadyJob.perform_later(map_area)
  rescue StandardError => error
    Rails.error.report(error, handled: true, context: { table: "map_areas", id: map_area.id })
  end
end
