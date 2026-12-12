-- CARO X O: chạy trong Supabase Dashboard > SQL Editor
create table if not exists public.caro_rooms (
  code text primary key check (char_length(code) = 4),
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.caro_rooms enable row level security;

-- Bản demo không cần đăng nhập: ai có mã phòng đều có thể đọc/cập nhật phòng.
-- Không dùng cách mở quyền này cho game có dữ liệu riêng tư/quan trọng.
drop policy if exists "caro rooms public read" on public.caro_rooms;
drop policy if exists "caro rooms public insert" on public.caro_rooms;
drop policy if exists "caro rooms public update" on public.caro_rooms;

create policy "caro rooms public read" on public.caro_rooms
for select to anon using (true);

create policy "caro rooms public insert" on public.caro_rooms
for insert to anon with check (true);

create policy "caro rooms public update" on public.caro_rooms
for update to anon using (true) with check (true);

-- Bật realtime cho bảng để hai điện thoại nhận nước đi.
do $$
begin
  alter publication supabase_realtime add table public.caro_rooms;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
