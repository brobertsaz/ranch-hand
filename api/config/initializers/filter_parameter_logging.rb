# Be sure to restart your server when you modify this file.

# Configure parameters to be partially matched (e.g. passw matches password) and filtered from the log file.
# Use this to limit dissemination of sensitive information.
# See the ActiveSupport::ParameterFilter documentation for supported notations and behaviors.
Rails.application.config.filter_parameters += [
  :passw, :email, :secret, :token, :invite_code, :_key, :crypt, :salt, :certificate, :otp, :ssn, :cvv, :cvc,
  # A crew's notes, pins and tracks, and the map key: whole sync payloads, plus the bare names elsewhere
  /\Achanges\z/, /\A(lat|lng|west|south|east|north|key)\z/
]
