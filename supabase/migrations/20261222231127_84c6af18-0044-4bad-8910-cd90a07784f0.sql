alter table pos.products
  add column if not exists variant_item text,
  add column if not exists variant_item_ar text,
  add column if not exists variant_name text;

alter table pos.products
  add constraint products_variant_pair check ((variant_item is null) = (variant_name is null)),
  add constraint products_variant_length check (
    char_length(variant_item) <= 200 and char_length(variant_item_ar) <= 200 and char_length(variant_name) <= 60
  );

comment on column pos.products.variant_item is 'The shared item this row is one choice of, such as English Tea; rows of one group with the same value show as one button on the till.';
comment on column pos.products.variant_name is 'What this choice is called on the till, such as L or Hot.';