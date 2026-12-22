# Tells the owner someone joined the early-access list. Reply answers the person who signed up.
class SignupMailer < ApplicationMailer
  # shortcut: Resend's shared sender only delivers to the Resend account's own address, upgrade to a verified
  # getranchhand.com sender before mailing the people who sign up
  default from: "Ranch Hand <onboarding@resend.dev>"

  def new_signup(signup)
    @signup = signup
    mail(to: ENV.fetch("SIGNUPS_NOTIFY_TO", "bob@getranchhand.com"), reply_to: signup.email,
      subject: "New Ranch Hand sign-up: #{signup.email}")
  end
end
