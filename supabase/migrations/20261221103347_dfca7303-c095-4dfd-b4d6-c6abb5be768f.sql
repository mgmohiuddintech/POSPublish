ALTER TABLE pos.products ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE pos.product_groups ADD COLUMN IF NOT EXISTS name_ar text;
ALTER TABLE pos.products ADD CONSTRAINT products_name_ar_length CHECK (name_ar IS NULL OR char_length(name_ar) <= 200);
ALTER TABLE pos.product_groups ADD CONSTRAINT product_groups_name_ar_length CHECK (name_ar IS NULL OR char_length(name_ar) <= 200);