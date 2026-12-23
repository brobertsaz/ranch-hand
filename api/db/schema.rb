# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_22_230000) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "pg_catalog.plpgsql"

  create_table "active_storage_attachments", force: :cascade do |t|
    t.string "name", null: false
    t.string "record_type", null: false
    t.string "record_id", null: false
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.string "key", null: false
    t.string "filename", null: false
    t.string "content_type"
    t.text "metadata"
    t.string "service_name", null: false
    t.bigint "byte_size", null: false
    t.string "checksum"
    t.datetime "created_at", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "active_storage_variant_records", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.string "variation_digest", null: false
    t.index ["blob_id", "variation_digest"], name: "index_active_storage_variant_records_uniqueness", unique: true
  end

  create_table "devices", force: :cascade do |t|
    t.bigint "member_id", null: false
    t.string "token", null: false
    t.string "push_token"
    t.string "push_platform"
    t.datetime "last_seen_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["member_id"], name: "index_devices_on_member_id"
    t.index ["token"], name: "index_devices_on_token", unique: true
  end

  create_table "map_areas", force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.string "name", null: false
    t.float "west", null: false
    t.float "south", null: false
    t.float "east", null: false
    t.float "north", null: false
    t.string "status", default: "pending", null: false
    t.integer "tile_count", default: 0, null: false
    t.datetime "rendered_at"
    t.string "error"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "source", default: "naip", null: false
    t.string "detail_source"
    t.datetime "detail_rendered_at"
    t.index ["ranch_id"], name: "index_map_areas_on_ranch_id"
  end

  create_table "members", force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.string "name", null: false
    t.string "role", default: "hand", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "email"
    t.string "google_sub"
    t.datetime "removed_at"
    t.string "apple_sub"
    t.index ["apple_sub"], name: "index_members_on_apple_sub", unique: true
    t.index ["google_sub"], name: "index_members_on_google_sub", unique: true
    t.index ["ranch_id"], name: "index_members_on_ranch_id"
  end

  create_table "observations", id: :string, force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.bigint "member_id", null: false
    t.string "kind", null: false
    t.decimal "latitude", precision: 10, scale: 7, null: false
    t.decimal "longitude", precision: 10, scale: 7, null: false
    t.float "accuracy"
    t.datetime "observed_at", null: false
    t.string "tag_number"
    t.text "note"
    t.string "status", default: "open", null: false
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "waypoint_id"
    t.datetime "resolved_at"
    t.bigint "resolved_by_id"
    t.datetime "claimed_at"
    t.bigint "claimed_by_id"
    t.index ["claimed_by_id"], name: "index_observations_on_claimed_by_id"
    t.index ["member_id"], name: "index_observations_on_member_id"
    t.index ["ranch_id", "updated_at"], name: "index_observations_on_ranch_id_and_updated_at"
    t.index ["ranch_id"], name: "index_observations_on_ranch_id"
    t.index ["resolved_by_id"], name: "index_observations_on_resolved_by_id"
    t.index ["waypoint_id"], name: "index_observations_on_waypoint_id"
  end

  create_table "pastures", id: :string, force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.bigint "member_id", null: false
    t.string "name", null: false
    t.jsonb "outline", default: [], null: false
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["member_id"], name: "index_pastures_on_member_id"
    t.index ["ranch_id", "updated_at"], name: "index_pastures_on_ranch_id_and_updated_at"
    t.index ["ranch_id"], name: "index_pastures_on_ranch_id"
  end

  create_table "photos", id: :string, force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.string "observation_id", null: false
    t.datetime "uploaded_at"
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["observation_id"], name: "index_photos_on_observation_id"
    t.index ["ranch_id", "updated_at"], name: "index_photos_on_ranch_id_and_updated_at"
    t.index ["ranch_id"], name: "index_photos_on_ranch_id"
  end

  create_table "ranches", force: :cascade do |t|
    t.string "name", null: false
    t.string "invite_code", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "hand_limit", default: 3, null: false
    t.float "hq_lat"
    t.float "hq_lng"
    t.string "plan", default: "free", null: false
    t.datetime "pro_until"
    t.string "map_key", null: false
    t.index ["invite_code"], name: "index_ranches_on_invite_code", unique: true
    t.index ["map_key"], name: "index_ranches_on_map_key", unique: true
  end

  create_table "rides", id: :string, force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.bigint "member_id", null: false
    t.datetime "started_at", null: false
    t.datetime "ended_at", null: false
    t.float "distance_meters", default: 0.0, null: false
    t.jsonb "track", default: [], null: false
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "name"
    t.index ["member_id"], name: "index_rides_on_member_id"
    t.index ["ranch_id", "updated_at"], name: "index_rides_on_ranch_id_and_updated_at"
    t.index ["ranch_id"], name: "index_rides_on_ranch_id"
  end

  create_table "signups", force: :cascade do |t|
    t.string "name"
    t.string "email", null: false
    t.string "state"
    t.string "head_count"
    t.string "rides"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "phone"
    t.string "source"
    t.index ["email"], name: "index_signups_on_email", unique: true
  end

  create_table "waypoints", id: :string, force: :cascade do |t|
    t.bigint "ranch_id", null: false
    t.bigint "member_id", null: false
    t.string "kind", null: false
    t.string "name", null: false
    t.decimal "latitude", precision: 10, scale: 7, null: false
    t.decimal "longitude", precision: 10, scale: 7, null: false
    t.text "note"
    t.datetime "deleted_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["member_id"], name: "index_waypoints_on_member_id"
    t.index ["ranch_id", "updated_at"], name: "index_waypoints_on_ranch_id_and_updated_at"
    t.index ["ranch_id"], name: "index_waypoints_on_ranch_id"
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "active_storage_variant_records", "active_storage_blobs", column: "blob_id"
  add_foreign_key "devices", "members"
  add_foreign_key "map_areas", "ranches"
  add_foreign_key "members", "ranches"
  add_foreign_key "observations", "members"
  add_foreign_key "observations", "members", column: "claimed_by_id"
  add_foreign_key "observations", "members", column: "resolved_by_id"
  add_foreign_key "observations", "ranches"
  add_foreign_key "observations", "waypoints"
  add_foreign_key "pastures", "members"
  add_foreign_key "pastures", "ranches"
  add_foreign_key "photos", "observations"
  add_foreign_key "photos", "ranches"
  add_foreign_key "rides", "members"
  add_foreign_key "rides", "ranches"
  add_foreign_key "waypoints", "members"
  add_foreign_key "waypoints", "ranches"
end
