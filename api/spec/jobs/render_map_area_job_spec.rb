require "rails_helper"

RSpec.describe RenderMapAreaJob do
  let(:area) { create(:map_area) }

  after { area.tiles.each { |tile| NaipTiles.storage.delete(NaipTiles.key(*tile)) } }

  it "stores every tile and marks the area ready" do
    allow(NaipTiles).to receive(:fetch).and_return("jpeg")

    described_class.perform_now(area)

    expect(area.reload).to be_ready
    expect(area.tile_count).to eq(13)
    expect(area.rendered_at).to be_present
    expect(area.tiles).to all(satisfy { |tile| NaipTiles.stored?(*tile) })
  end

  it "tells the crew, and only then starts on the state's slower imagery" do
    allow(NaipTiles).to receive(:fetch).and_return("jpeg")
    area.update!(detail_source: "wi-dnr-leaf-off")

    expect { described_class.perform_now(area) }
      .to have_enqueued_job(NotifyMapReadyJob).with(area).and have_enqueued_job(RenderMapAreaDetailJob).with(area)
    expect(NaipTiles).to have_received(:fetch).with(anything, anything, anything, ImagerySource::NAIP).exactly(13).times
  end

  it "gives a pasture that was waiting for a free render slot its turn" do
    allow(NaipTiles).to receive(:fetch).and_return("jpeg")
    member = create(:member, ranch: area.ranch)
    create(:map_area, ranch: area.ranch, status: :rendering, west: -100, east: -99.999, south: 40, north: 40.001)
    area.update!(status: :rendering)
    # Far from both areas, and created while both render slots were taken
    pasture = create(:pasture, member: member, outline: [ [ -95.0, 41.0 ], [ -94.999, 41.0 ], [ -94.999, 41.001 ], [ -95.0, 41.0 ] ])
    expect(area.ranch.map_areas.where(name: pasture.name)).not_to exist

    expect { described_class.perform_now(area) }.to have_enqueued_job(described_class)
    expect(area.ranch.map_areas.where(name: pasture.name)).to exist
  end

  it "skips tiles already stored, so a rerun resumes" do
    NaipTiles.storage.upload(NaipTiles.key(18, 65931, 96321), StringIO.new("old"))
    allow(NaipTiles).to receive(:fetch).and_return("jpeg")

    described_class.perform_now(area)

    expect(NaipTiles).to have_received(:fetch).exactly(12).times
    expect(NaipTiles.read(18, 65931, 96321)).to eq("old")
  end

  it "saves progress as it goes, for the app's progress bar" do
    stub_const("#{described_class}::CHECK_EVERY", 5)
    stub_const("#{described_class}::THREADS", 1)
    progress = []
    allow(NaipTiles).to receive(:fetch) { progress << area.reload.tile_count && "jpeg" }

    described_class.perform_now(area)

    expect(progress.uniq).to eq([ 0, 5, 10 ])
  end

  it "stops when the area is removed mid-render" do
    stub_const("#{described_class}::CHECK_EVERY", 1)
    stub_const("#{described_class}::THREADS", 1)
    allow(NaipTiles).to receive(:fetch) { MapArea.where(id: area.id).delete_all && "jpeg" }

    described_class.perform_now(area)

    expect(NaipTiles).to have_received(:fetch).once
  end

  it "marks the area failed when tiles keep failing" do
    allow(NaipTiles).to receive(:fetch).and_raise("HTTP 500")
    allow_any_instance_of(described_class).to receive(:sleep)

    described_class.perform_now(area)

    expect(area.reload).to be_failed
    expect(area.error).to start_with("13 tiles failed")
  end

  it "marks the area failed when something outside a tile goes wrong, instead of leaving it rendering" do
    allow(Thread).to receive(:new).and_raise(ThreadError, "can't create Thread")
    allow(Rails.error).to receive(:report)

    described_class.perform_now(area)

    expect(area.reload).to be_failed
    expect(area.error).to eq("Render stopped: can't create Thread")
    expect(Rails.error).to have_received(:report).with(an_instance_of(ThreadError), handled: true)
  end
end
