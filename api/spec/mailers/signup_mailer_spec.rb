require "rails_helper"

RSpec.describe SignupMailer do
  it "says who signed up, and Reply goes to them" do
    mail = described_class.new_signup(Signup.new(email: "jess@example.com", phone: "iphone", source: "cowtech"))

    expect(mail.subject).to eq("New Ranch Hand sign-up: jess@example.com")
    expect(mail.reply_to).to eq([ "jess@example.com" ])
    expect(mail.body.encoded).to include("Phones: iphone", "Came from: cowtech", "Name: not given")
  end
end
