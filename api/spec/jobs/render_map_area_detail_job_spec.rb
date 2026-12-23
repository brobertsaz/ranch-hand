require "rails_helper"

RSpec.describe RenderMapAreaDetailJob do
  let(:area) { create(:map_area, status: :ready, rendered_at: 1.hour.ago, detail_source: "wi-dnr-leaf-off") }

  after { area.detail_tiles.each { |tile| NaipTiles.storage.delete(NaipTiles.key(*tile, area.detail_source)) } }

  it "stores the state's tiles beside the NAIP and tells the crew" do
    allow(NaipTiles).to receive(:fetch).and_return("jpeg")

    expect { described_class.perform_now(area) }.to have_enqueued_job(NotifyMapReadyJob).with(area)

    expect(area.reload).to be_ready
    expect(area).to be_detail_ready
    expect(area).to have_attributes(source: "naip", max_zoom: 19)
    expect(area.detail_tiles).to all(satisfy { |tile| NaipTiles.stored?(*tile, "wi-dnr-leaf-off") })
  end

  it "leaves the area ready on its NAIP when the state's server keeps failing" do
    allow(NaipTiles).to receive(:fetch).and_raise("HTTP 500")
    allow_any_instance_of(described_class).to receive(:sleep)

    expect { described_class.perform_now(area) }.not_to have_enqueued_job(NotifyMapReadyJob)

    expect(area.reload).to be_ready
    expect(area).to be_detail_pending
    expect(MapArea.detail_pending).to eq([ area ])
  end

  it "stops when the area is removed mid-render" do
    stub_const("RenderMapAreaJob::CHECK_EVERY", 1)
    stub_const("RenderMapAreaJob::THREADS", 1)
    allow(NaipTiles).to receive(:fetch) { MapArea.where(id: area.id).delete_all && "jpeg" }

    described_class.perform_now(area)

    expect(NaipTiles).to have_received(:fetch).once
  end
end
