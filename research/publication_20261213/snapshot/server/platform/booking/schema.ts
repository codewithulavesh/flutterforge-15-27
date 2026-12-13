export const bookingMigration = {
  id: '0005_local_booking',
  up: `
    CREATE TABLE booking_apps (id TEXT PRIMARY KEY);
    CREATE TABLE booking_users (
      id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES booking_apps(id), name TEXT NOT NULL,
      email TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','customer')),
      UNIQUE(app,email)
    );
    CREATE TABLE booking_sessions (
      digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES booking_users(id), expires_at BIGINT NOT NULL
    );
    CREATE INDEX booking_session_expiry ON booking_sessions(expires_at);
    CREATE TABLE booking_services (
      id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES booking_apps(id), name TEXT NOT NULL,
      description TEXT NOT NULL, duration_minutes INTEGER NOT NULL, price_cents INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX booking_service_catalog ON booking_services(app,active);
    CREATE TABLE booking_slots (
      id TEXT PRIMARY KEY, service_id TEXT NOT NULL REFERENCES booking_services(id),
      starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, UNIQUE(service_id,starts_at)
    );
    CREATE TABLE booking_reservations (
      id TEXT PRIMARY KEY, slot_id TEXT NOT NULL REFERENCES booking_slots(id), customer_id TEXT NOT NULL REFERENCES booking_users(id),
      status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')), price_cents INTEGER NOT NULL,
      service_name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX booking_slot_occupied ON booking_reservations(slot_id) WHERE status='confirmed';
    CREATE INDEX booking_reservation_customer ON booking_reservations(customer_id,created_at);
  `,
};
