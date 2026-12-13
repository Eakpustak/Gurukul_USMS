-- Transport slice 1: vehicles, routes with stops, the school's fare rule (transport.md §5).
CREATE TABLE "tra_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "fare_basis" TEXT NOT NULL DEFAULT 'stop',
    "flat_fare_paise" INTEGER,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tra_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tra_settings_basis" CHECK ("fare_basis" IN ('stop', 'route', 'flat')),
    CONSTRAINT "tra_settings_flat" CHECK ("flat_fare_paise" IS NULL OR "flat_fare_paise" BETWEEN 1 AND 10000000)
);
CREATE UNIQUE INDEX "tra_settings_school_id_key" ON "tra_settings"("school_id");
ALTER TABLE "tra_settings" ADD CONSTRAINT "tra_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "tra_vehicles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "number" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'bus',
    "seats" INTEGER NOT NULL,
    "driver_name" TEXT,
    "driver_phone" TEXT,
    "attendant_name" TEXT,
    "attendant_phone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tra_vehicles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tra_vehicles_kind" CHECK ("kind" IN ('bus', 'van', 'other')),
    CONSTRAINT "tra_vehicles_seats" CHECK ("seats" BETWEEN 1 AND 100),
    CONSTRAINT "tra_vehicles_number" CHECK (char_length("number") BETWEEN 3 AND 20)
);
CREATE UNIQUE INDEX "tra_vehicles_number_key" ON "tra_vehicles"("school_id", upper(replace("number", ' ', '')));
ALTER TABLE "tra_vehicles" ADD CONSTRAINT "tra_vehicles_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "tra_routes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "name" TEXT NOT NULL,
    "vehicle_id" UUID,
    "fare_paise" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tra_routes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tra_routes_name" CHECK (char_length("name") BETWEEN 2 AND 60),
    CONSTRAINT "tra_routes_fare" CHECK ("fare_paise" IS NULL OR "fare_paise" BETWEEN 1 AND 10000000)
);
CREATE UNIQUE INDEX "tra_routes_name_key" ON "tra_routes"("school_id", lower("name"));
CREATE INDEX "tra_routes_vehicle_id_idx" ON "tra_routes"("school_id", "vehicle_id");
ALTER TABLE "tra_routes" ADD CONSTRAINT "tra_routes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tra_routes" ADD CONSTRAINT "tra_routes_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "tra_vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "tra_stops" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL DEFAULT app_school_id(),
    "route_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "pickup_time" TEXT NOT NULL,
    "drop_time" TEXT NOT NULL,
    "fare_paise" INTEGER,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "tra_stops_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tra_stops_name" CHECK (char_length("name") BETWEEN 2 AND 80),
    CONSTRAINT "tra_stops_position" CHECK ("position" BETWEEN 0 AND 59),
    CONSTRAINT "tra_stops_times" CHECK ("pickup_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "drop_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT "tra_stops_fare" CHECK ("fare_paise" IS NULL OR "fare_paise" BETWEEN 1 AND 10000000),
    CONSTRAINT "tra_stops_route_position" UNIQUE ("route_id", "position") DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX "tra_stops_route_id_idx" ON "tra_stops"("school_id", "route_id");
ALTER TABLE "tra_stops" ADD CONSTRAINT "tra_stops_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tra_stops" ADD CONSTRAINT "tra_stops_route_id_fkey" FOREIGN KEY ("route_id") REFERENCES "tra_routes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Vehicles and routes are switched off, never deleted (transport.md §5).
REVOKE DELETE ON "tra_vehicles", "tra_routes" FROM usms_app;

ALTER TABLE "tra_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tra_settings" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tra_vehicles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tra_vehicles" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tra_routes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tra_routes" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
ALTER TABLE "tra_stops" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school_isolation" ON "tra_stops" USING ("school_id" = app_school_id()) WITH CHECK ("school_id" = app_school_id());
