-- Seed data for LocalPros

INSERT INTO service_categories (name, slug, description, active, sort_order) VALUES
('Plumbing', 'plumbing', 'Leaks, installations, repairs', true, 1),
('Electrical', 'electrical', 'Wiring, fixtures, faults', true, 2),
('Appliance Repair', 'appliance-repair', 'ACs, fridges, washing machines', true, 3),
('Carpentry', 'carpentry', 'Furniture, doors, repairs', true, 4),
('Painting', 'painting', 'Interior and exterior', true, 5),
('Cleaning', 'cleaning', 'Residential and deep cleaning', true, 6)
ON CONFLICT (slug) DO NOTHING;

-- Demo users
INSERT INTO users (first_name, last_name, email, phone, role, lat, lng, service_radius_km, verified, rating) VALUES
('Ada', 'Obi', 'ada@example.com', '+2348012345678', 'customer', 9.0623, 7.4837, 10.00, true, 5.00),
('Yusuf', 'Musa', 'yusuf@example.com', '+2348023456789', 'provider', 9.0630, 7.4840, 15.00, true, 4.90)
ON CONFLICT (email) DO NOTHING;

-- Addresses for customer
INSERT INTO addresses (customer_id, label, address_line1, city, state, country, lat, lng, is_default)
SELECT id, 'Default', '12 Kumasi Crescent, Wuse Zone 2', 'Abuja', 'FCT', 'Nigeria', 9.0623, 7.4837, true
FROM users WHERE email = 'ada@example.com'
ON CONFLICT DO NOTHING;

-- Sample pending jobs
INSERT INTO jobs (customer_id, category_id, title, description, status, budget_min, budget_max, address, lat, lng)
SELECT
  u.id AS customer_id,
  sc.id AS category_id,
  'Burst pipe under kitchen sink',
  'Water supply line burst this morning; needs urgent repair.',
  'pending',
  18000, 25000,
  '12 Kumasi Crescent, Wuse Zone 2, Abuja',
  9.0625, 7.4838
FROM users u, service_categories sc
WHERE u.email='ada@example.com' AND sc.slug='plumbing'
ON CONFLICT DO NOTHING;

INSERT INTO jobs (customer_id, category_id, title, description, status, budget_min, budget_max, address, lat, lng)
SELECT
  u.id AS customer_id,
  sc.id AS category_id,
  'Install 3 ceiling fans',
  'Three bedrooms need ceiling fans installed.',
  'pending',
  12000, NULL,
  'Maitama, Abuja',
  9.0810, 7.4920
FROM users u, service_categories sc
WHERE u.email='ada@example.com' AND sc.slug='electrical'
ON CONFLICT DO NOTHING;

INSERT INTO jobs (customer_id, category_id, title, description, status, budget_min, budget_max, address, lat, lng)
SELECT
  u.id AS customer_id,
  sc.id AS category_id,
  'Deep clean — 4-bedroom flat',
  'Move-out deep clean including kitchen, two bathrooms and balcony.',
  'pending',
  45000, NULL,
  'Asokoro, Abuja',
  9.0470, 7.5120
FROM users u, service_categories sc
WHERE u.email='ada@example.com' AND sc.slug='cleaning'
ON CONFLICT DO NOTHING;
