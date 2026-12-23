# Every sharp area starts from NAIP, which renders in minutes. Where a state has better imagery it's the
# area's detail, rendered afterwards and drawn on top.
class AddDetailToMapAreas < ActiveRecord::Migration[8.1]
  def change
    add_column :map_areas, :detail_source, :string
    add_column :map_areas, :detail_rendered_at, :datetime

    # Areas still working through hours of state imagery get their NAIP first; the state tiles they already
    # have are kept, and skipped when their turn comes
    up_only do
      execute <<~SQL.squish
        UPDATE map_areas SET detail_source = source, source = 'naip', status = 'pending', tile_count = 0
        WHERE source <> 'naip' AND status IN ('pending', 'rendering')
      SQL
    end
  end
end
