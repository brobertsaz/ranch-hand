# A sharp area finished rendering, so the crew's phones can download it while they still have signal
class NotifyMapReadyJob < ApplicationJob
  # The area was removed before this ran
  discard_on ActiveJob::DeserializationError

  def perform(map_area)
    PushNotifier.map_ready(map_area)
  end
end
