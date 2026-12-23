ALTER TABLE pos.products
  ADD COLUMN IF NOT EXISTS barcode text,
  ADD COLUMN IF NOT EXISTS international_code text,
  ADD COLUMN IF NOT EXISTS qr_code text;

COMMENT ON COLUMN pos.products.barcode IS 'Barcode printed on the product';
COMMENT ON COLUMN pos.products.international_code IS 'International product code';
COMMENT ON COLUMN pos.products.qr_code IS 'QR code value of the product';