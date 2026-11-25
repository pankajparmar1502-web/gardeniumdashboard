ALTER TABLE public.inventory_sku_links DROP CONSTRAINT inventory_sku_links_pkey;
ALTER TABLE public.inventory_sku_links ADD CONSTRAINT inventory_sku_links_pkey PRIMARY KEY (sku, item_id);