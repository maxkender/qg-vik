alter table app_todos drop constraint app_todos_type_check;
alter table app_todos add constraint app_todos_type_check check (type in ('urgent','proposition','dev'));
alter table app_todos add column if not exists sujets text[], add column if not exists origine text;
