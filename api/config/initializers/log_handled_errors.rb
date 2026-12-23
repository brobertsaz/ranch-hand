# Rails.error.report hands errors to subscribers and there's no error service, so without this one a handled
# error (a bad synced record, a failed map render) would leave no trace at all.
class HandledErrorLogger
  def report(error, handled:, severity:, context:, source: nil)
    return unless handled

    Rails.logger.error("Handled #{error.class}: #{error.message.to_s.first(300)} #{context.slice(:table, :id).to_json} #{error.backtrace&.first}")
  end
end

Rails.error.subscribe(HandledErrorLogger.new)
