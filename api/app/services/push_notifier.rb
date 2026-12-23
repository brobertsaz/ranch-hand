# Tells the rest of the crew's phones what a hand just logged, so the handoff doesn't wait for someone to
# open the app. Each phone registers its own FCM (Android) or APNs (iPhone) token; see Device#register_push!.
class PushNotifier
  PLATFORMS = %w[android ios].freeze
  SENDERS = { "android" => Push::Fcm, "ios" => Push::Apns }.freeze

  # The phone's token is no good any more (the app was removed, or the token rotated), so stop sending to it
  class TokenGone < StandardError; end

  Message = Data.define(:title, :body, :data)

  # observations: what `author` just pushed, all new and open
  def self.logged(author:, observations:)
    return if observations.empty?

    new(author.ranch).deliver(message_for(author, observations), except: author)
  end

  # A sharp area's photos are in (or its sharper ones, later on): download it before riding out
  def self.map_ready(area)
    title = area.detail_ready? ? "Sharper photos of #{area.name}" : "#{area.name} is ready to download"
    body = area.detail_ready? ? "Update the map on your phone while you have signal." : "Save it to your phone while you have signal."
    new(area.ranch).deliver(Message.new(title: title, body: body, data: { map_area_id: area.id }))
  end

  def self.message_for(author, observations)
    if observations.one?
      observation = observations.first
      Message.new(title: "#{observation.headline} · #{author.name}", body: observation.note.presence || "Open on #{author.ranch.name}",
                  data: { observation_id: observation.id })
    else
      Message.new(title: "#{author.name} logged #{observations.size} things", body: observations.map(&:headline).uniq.first(4).join(", "), data: {})
    end
  end

  def initialize(ranch)
    @ranch = ranch
  end

  def deliver(message, except: nil)
    members = @ranch.members.active.where.not(id: except&.id)
    Device.with_push.where(member_id: members.select(:id)).find_each do |device|
      sender = SENDERS.fetch(device.push_platform)
      # Not set up on this server (no Firebase or Apple key yet): nothing to send with
      next unless sender.configured?

      sender.deliver(device.push_token, message)
    rescue TokenGone
      device.forget_push!
    rescue StandardError => error
      # One phone's trouble (a timeout, a bad key) doesn't keep the rest of the crew from hearing
      Rails.error.report(error, handled: true, context: { member_id: device.member_id, platform: device.push_platform })
    end
  end
end
