ALTER TABLE public.meesho_catalog_items
 ADD COLUMN settlement_price numeric,
 ADD COLUMN purchase_price numeric,
 ADD COLUMN customer_return_percent numeric,
 ADD COLUMN catalog_name text,
 ADD COLUMN product_id text,
 ADD COLUMN style_id text,
 ADD COLUMN variation text,
 ADD COLUMN system_stock_count numeric,
 ADD COLUMN your_stock_count numeric,
 ADD COLUMN stock_quantity_used text,
 ADD COLUMN is_manual_status boolean NOT NULL DEFAULT false;
ALTER TABLE public.meesho_catalog_items DROP CONSTRAINT meesho_catalog_items_catalog_status_check;
ALTER TABLE public.meesho_catalog_items ADD CONSTRAINT meesho_catalog_items_catalog_status_check CHECK (catalog_status IN ('Live','Blocked','Pending','Inactive','Unknown','Active','Out of Stock','Permanent Pause','Review Required'));