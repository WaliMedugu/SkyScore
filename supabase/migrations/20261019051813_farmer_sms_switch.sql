-- Farmers can ask not to receive SMS. Notifications to them are logged as not sent, and consent codes
-- can't be sent (the officer records a signed consent form instead).
alter table public.farmers add column sms_ok boolean not null default true;
