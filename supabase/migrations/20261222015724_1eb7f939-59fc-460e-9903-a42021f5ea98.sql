alter table pos.system_branding
  add column if not exists app_login jsonb,
  add column if not exists app_login_image text;
alter table pos.system_branding
  add constraint system_branding_app_login_image_check
  check (app_login_image is null or (length(app_login_image) <= 600000 and app_login_image ~ '^data:image/(png|jpeg|webp);base64,'));