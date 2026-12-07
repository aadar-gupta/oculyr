-- Setlists were removed from the product. Applied migrations remain immutable;
-- this forward migration removes only their obsolete objects.
drop function public.save_setlist(uuid,bigint,text,jsonb);
drop function public.delete_setlist(uuid,bigint);
drop trigger invalidate_setlists on public.scripts;
drop function private.touch_referencing_setlists();
drop table public.setlist_items;
drop table public.setlists;
