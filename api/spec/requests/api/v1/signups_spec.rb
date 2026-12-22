require "rails_helper"

RSpec.describe "Signups", type: :request do
  let(:answers) { { name: "Jess", email: " Jess@Example.com ", state: "Wyoming", head_count: "100-499", rides: "both", phone: "android" } }

  it "puts a ranch on the early-access list without a device token" do
    post "/api/v1/signups", params: { signup: answers }, as: :json

    expect(response).to have_http_status(:created)
    expect(Signup.sole).to have_attributes(name: "Jess", email: "jess@example.com", head_count: "100-499", rides: "both", phone: "android")
  end

  it "takes just an email, then fills in the rest when the crew questions come in" do
    post "/api/v1/signups", params: { signup: { email: "jess@example.com", source: "facebook" } }, as: :json

    expect(response).to have_http_status(:created)
    expect(Signup.sole).to have_attributes(name: nil, email: "jess@example.com", source: "facebook")

    post "/api/v1/signups", params: { signup: answers.merge(name: " ") }, as: :json

    expect(Signup.sole).to have_attributes(name: nil, state: "Wyoming", phone: "android")
  end

  it "emails the owner about a new sign-up, once" do
    expect { post "/api/v1/signups", params: { signup: { email: "jess@example.com", source: "cowtech" } }, as: :json }
      .to have_enqueued_mail(SignupMailer, :new_signup).once
    expect { post "/api/v1/signups", params: { signup: answers }, as: :json }.not_to have_enqueued_mail
  end

  it "updates the answers when the same email signs up again" do
    post "/api/v1/signups", params: { signup: answers }, as: :json
    post "/api/v1/signups", params: { signup: answers.merge(email: "jess@example.com", rides: "horse") }, as: :json

    expect(response).to have_http_status(:created)
    expect(Signup.sole.rides).to eq("horse")
  end

  it "records the link they came from, and keeps the first one when they sign up again" do
    post "/api/v1/signups", params: { signup: answers.merge(source: " Facebook ") }, as: :json
    post "/api/v1/signups", params: { signup: answers.merge(source: "flyer") }, as: :json

    expect(Signup.sole.source).to eq("facebook")
  end

  it "rejects a sign-up without a working email" do
    post "/api/v1/signups", params: { signup: answers.merge(email: "jess") }, as: :json

    expect(response).to have_http_status(:unprocessable_content)
    expect(Signup.count).to eq(0)
  end

  it "lets the landing page on getranchhand.com post across origins, and no other site" do
    preflight = ->(origin) { process :options, "/api/v1/signups", headers: { "Origin" => origin, "Access-Control-Request-Method" => "POST" } }

    preflight.call("https://getranchhand.com")
    expect(response.headers["Access-Control-Allow-Origin"]).to eq("https://getranchhand.com")

    preflight.call("https://example.com")
    expect(response.headers["Access-Control-Allow-Origin"]).to be_nil
  end

  it "updates the row the other request just saved, on a double tap" do
    # Both requests looked before either saved; this one then runs into the unique index
    Signup.create!(email: "jess@example.com", source: "facebook")
    lookups = 0
    allow(Signup).to receive(:find_or_initialize_by).and_wrap_original do |original, **attributes|
      (lookups += 1) == 1 ? Signup.new(**attributes) : original.call(**attributes)
    end
    allow_any_instance_of(Signup).to receive(:update!).and_wrap_original do |original, *args|
      raise ActiveRecord::RecordNotUnique if original.receiver.new_record?
      original.call(*args)
    end

    post "/api/v1/signups", params: { signup: answers.merge(source: "flyer") }, as: :json

    expect(response).to have_http_status(:created)
    expect(Signup.sole).to have_attributes(name: "Jess", state: "Wyoming", source: "facebook")
  end
end
