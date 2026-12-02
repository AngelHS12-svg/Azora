grant delete on azora_private.reminder_jobs to azora_booking;
grant select(account_id,id) on azora_private.reminder_jobs to azora_booking;
create policy booking_reminder_read on azora_private.reminder_jobs for select to azora_booking using (account_id::text=current_setting('azora.account_id',true));
create policy booking_reminder_delete on azora_private.reminder_jobs for delete to azora_booking using (account_id::text=current_setting('azora.account_id',true));
