alter table pos.system_branding
  add column if not exists app_logo_light text;
alter table pos.system_branding
  add constraint system_branding_app_logo_light_check
  check (app_logo_light is null or (length(app_logo_light) <= 300000 and app_logo_light ~ '^data:image/(png|jpeg|webp);base64,'));