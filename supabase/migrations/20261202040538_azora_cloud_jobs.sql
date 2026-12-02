-- Solo el trabajo de mantenimiento puede retirar cargas ya vencidas.
grant delete on azora_private.state_uploads to azora_jobs;
grant select(expires_at) on azora_private.state_uploads to azora_jobs;
create policy jobs_expired_uploads on azora_private.state_uploads for select to azora_jobs using (expires_at<(extract(epoch from clock_timestamp())*1000)::bigint);
create policy jobs_delete_expired_uploads on azora_private.state_uploads for delete to azora_jobs using (expires_at<(extract(epoch from clock_timestamp())*1000)::bigint);

-- Una parte cifrada siempre pertenece a la misma cuenta que su carga.
alter table azora_private.state_uploads add constraint state_upload_owner unique(id,account_id);
alter table azora_private.state_chunks add constraint state_chunk_owner foreign key(upload_id,account_id) references azora_private.state_uploads(id,account_id) on delete cascade;
