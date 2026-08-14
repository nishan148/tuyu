-- Align conversations, messages, files, settings, credits, and workspace identity
-- with the same team-driven permission function.

alter table public.workspaces add column if not exists slug text;

create or replace function private.assign_workspace_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.slug is null or trim(new.slug)='' then
    new.slug := trim(both '-' from regexp_replace(lower(new.name), '[^a-z0-9]+', '-', 'g')) || '-' || left(replace(new.id::text, '-', ''), 6);
  end if;
  return new;
end;
$$;

drop trigger if exists assign_workspace_slug on public.workspaces;
create trigger assign_workspace_slug before insert on public.workspaces for each row execute function private.assign_workspace_slug();

update public.workspaces
set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) || '-' || left(replace(id::text, '-', ''), 6)
where slug is null;

alter table public.workspaces alter column slug set not null;
create unique index if not exists workspaces_slug_idx on public.workspaces(slug);

create or replace function public.update_workspace_identity(target_workspace uuid, workspace_name text, workspace_slug text, organization_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare clean_slug text := trim(both '-' from regexp_replace(lower(coalesce(workspace_slug,'')), '[^a-z0-9]+', '-', 'g')); organization_id_value uuid;
begin
  if not private.workspace_permission(target_workspace,'settings',auth.uid()) then raise exception 'SETTINGS_FORBIDDEN'; end if;
  if char_length(trim(workspace_name)) not between 1 and 80 then raise exception 'INVALID_WORKSPACE_NAME'; end if;
  if char_length(clean_slug) not between 3 and 48 then raise exception 'INVALID_WORKSPACE_URL'; end if;
  select organization_id into organization_id_value from public.workspaces where id=target_workspace;
  update public.workspaces set name=trim(workspace_name),slug=clean_slug,updated_at=now() where id=target_workspace;
  if organization_id_value is not null and char_length(trim(coalesce(organization_name,''))) between 1 and 80 then
    update public.organizations set name=trim(organization_name),updated_at=now() where id=organization_id_value;
  end if;
exception when unique_violation then raise exception 'WORKSPACE_URL_TAKEN';
end;
$$;

-- Personal policies remain owner-only and only apply outside a shared workspace.
drop policy if exists "Users create own conversations" on public.conversations;
drop policy if exists "Users delete own conversations" on public.conversations;
drop policy if exists "Users update own conversations" on public.conversations;
drop policy if exists "Users view own conversations" on public.conversations;
create policy "personal_conversations_insert" on public.conversations for insert to authenticated with check (workspace_id is null and user_id=(select auth.uid()));
create policy "personal_conversations_select" on public.conversations for select to authenticated using (workspace_id is null and user_id=(select auth.uid()));
create policy "personal_conversations_update" on public.conversations for update to authenticated using (workspace_id is null and user_id=(select auth.uid())) with check (workspace_id is null and user_id=(select auth.uid()));
create policy "personal_conversations_delete" on public.conversations for delete to authenticated using (workspace_id is null and user_id=(select auth.uid()));

drop policy if exists "shared_conversations_select" on public.conversations;
drop policy if exists "shared_conversations_insert" on public.conversations;
drop policy if exists "shared_conversations_update" on public.conversations;
drop policy if exists "shared_conversations_delete" on public.conversations;
create policy "shared_conversations_select" on public.conversations for select to authenticated using (workspace_id is not null and private.workspace_permission(workspace_id,'chat',(select auth.uid())));
create policy "shared_conversations_insert" on public.conversations for insert to authenticated with check (workspace_id is not null and user_id=(select auth.uid()) and private.workspace_permission(workspace_id,'send_chat_messages',(select auth.uid())));
create policy "shared_conversations_update" on public.conversations for update to authenticated using (workspace_id is not null and private.workspace_permission(workspace_id,'send_chat_messages',(select auth.uid()))) with check (workspace_id is not null and private.workspace_permission(workspace_id,'send_chat_messages',(select auth.uid())));
create policy "shared_conversations_delete" on public.conversations for delete to authenticated using (workspace_id is not null and (user_id=(select auth.uid()) or private.workspace_permission(workspace_id,'manage_settings',(select auth.uid()))));

drop policy if exists "Users create messages in own conversations" on public.messages;
drop policy if exists "Users update messages in own conversations" on public.messages;
drop policy if exists "Users view messages in own conversations" on public.messages;
create policy "messages_select_by_conversation_access" on public.messages for select to authenticated using (exists(select 1 from public.conversations c where c.id=conversation_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'chat',(select auth.uid()))))));
create policy "messages_insert_by_conversation_access" on public.messages for insert to authenticated with check (exists(select 1 from public.conversations c where c.id=conversation_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'send_chat_messages',(select auth.uid()))))));
create policy "messages_update_by_conversation_access" on public.messages for update to authenticated using (exists(select 1 from public.conversations c where c.id=conversation_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'send_chat_messages',(select auth.uid())))))) with check (exists(select 1 from public.conversations c where c.id=conversation_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'send_chat_messages',(select auth.uid()))))));

drop policy if exists "Users create attachments in own conversations" on public.message_attachments;
drop policy if exists "Users delete attachments in own conversations" on public.message_attachments;
drop policy if exists "Users view attachments in own conversations" on public.message_attachments;
create policy "attachments_select_by_conversation_access" on public.message_attachments for select to authenticated using (exists(select 1 from public.messages m join public.conversations c on c.id=m.conversation_id where m.id=message_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'chat',(select auth.uid()))))));
create policy "attachments_insert_by_conversation_access" on public.message_attachments for insert to authenticated with check (exists(select 1 from public.messages m join public.conversations c on c.id=m.conversation_id where m.id=message_id and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'send_chat_messages',(select auth.uid()))))));
create policy "attachments_delete_by_conversation_access" on public.message_attachments for delete to authenticated using (exists(select 1 from public.messages m join public.conversations c on c.id=m.conversation_id where m.id=message_id and (c.user_id=(select auth.uid()) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'manage_settings',(select auth.uid()))))));

drop policy if exists "Users upload own MythMind files" on storage.objects;
drop policy if exists "Users read own MythMind files" on storage.objects;
drop policy if exists "Users delete own MythMind files" on storage.objects;
create policy "workspace_files_insert" on storage.objects for insert to authenticated with check (bucket_id='mythmind-files' and (storage.foldername(name))[1]=(select auth.uid())::text and exists(select 1 from public.conversations c where c.id::text=(storage.foldername(name))[2] and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'send_chat_messages',(select auth.uid()))))));
create policy "workspace_files_select" on storage.objects for select to authenticated using (bucket_id='mythmind-files' and exists(select 1 from public.conversations c where c.id::text=(storage.foldername(name))[2] and ((c.workspace_id is null and c.user_id=(select auth.uid())) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'chat',(select auth.uid()))))));
create policy "workspace_files_delete" on storage.objects for delete to authenticated using (bucket_id='mythmind-files' and exists(select 1 from public.conversations c where c.id::text=(storage.foldername(name))[2] and (c.user_id=(select auth.uid()) or (c.workspace_id is not null and private.workspace_permission(c.workspace_id,'manage_settings',(select auth.uid()))))));

create or replace function public.consume_workspace_credits(target_workspace uuid,usage_action text,usage_model text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare wallet public.workspace_credit_wallets; debit integer; new_balance integer; safe_timezone text;
begin
  if not private.workspace_permission(target_workspace,'send_chat_messages',auth.uid()) then raise exception 'CHAT_FORBIDDEN'; end if;
  debit:=case usage_action when 'Agent run' then 3 when 'Response retry' then 2 else null end;
  if debit is null then raise exception 'INVALID_USAGE_ACTION'; end if;
  insert into public.workspace_credit_wallets(workspace_id) values(target_workspace) on conflict do nothing;
  select * into wallet from public.workspace_credit_wallets where workspace_id=target_workspace for update;
  safe_timezone:=coalesce(nullif(wallet.timezone,''),'UTC');
  if wallet.next_grant_at is null or now()>=wallet.next_grant_at then
    update public.workspace_credit_wallets set balance=allowance,next_grant_at=(((now() at time zone safe_timezone)::date+1)::timestamp at time zone safe_timezone),updated_at=now() where workspace_id=target_workspace returning * into wallet;
  end if;
  update public.workspace_credit_wallets set balance=balance-debit,updated_at=now() where workspace_id=target_workspace and balance>=debit returning balance into new_balance;
  if new_balance is null then raise exception 'INSUFFICIENT_CREDITS'; end if;
  insert into public.workspace_credit_usage(workspace_id,user_id,action,model,credits) values(target_workspace,auth.uid(),usage_action,usage_model,debit);
  if private.workspace_permission(target_workspace,'billing',auth.uid()) or private.workspace_permission(target_workspace,'view_usage',auth.uid()) then
    return jsonb_build_object('plan',wallet.plan_id,'total',wallet.allowance,'remaining',new_balance,'used',wallet.allowance-new_balance,'next_grant_at',wallet.next_grant_at,'workspace_id',target_workspace);
  end if;
  return jsonb_build_object('restricted',true,'workspace_id',target_workspace);
end;
$$;

revoke all on function public.update_workspace_identity(uuid,text,text,text) from public,anon;
grant execute on function public.update_workspace_identity(uuid,text,text,text) to authenticated;