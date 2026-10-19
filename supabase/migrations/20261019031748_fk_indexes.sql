-- Covering indexes for foreign keys, so joins and deletes on the referenced rows stay fast.
create index alerts_ack_by on public.alerts (ack_by);
create index alerts_farm on public.alerts (farm_id);
create index applications_analysis on public.applications (analysis_id);
create index applications_created_by on public.applications (created_by);
create index applications_officer on public.applications (officer_id);
create index farmers_created_by on public.farmers (created_by);
create index farms_mapped_by on public.farms (mapped_by);
create index loans_farm on public.loans (farm_id);
create index payouts_dealer on public.payouts (dealer_id);
create index payouts_loan on public.payouts (loan_id);
create index payouts_settled_by on public.payouts (settled_by);
create index payouts_voucher on public.payouts (voucher_code);
create index policy_versions_changed_by on public.policy_versions (changed_by);
create index profiles_dealer on public.profiles (dealer_id);
create index repayments_recorded_by on public.repayments (recorded_by);
create index settings_updated_by on public.settings (updated_by);
