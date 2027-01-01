-- Pro Konto separat ausführen. UUID aus Authentication > Users kopieren.
-- Erster eigener Account: 'admin'. Für Angehörige: 'member'.
insert into public.fk_members (id, name, role)
values ('HIER-USER-UUID-EINTRAGEN'::uuid, 'HIER-ANZEIGENAMEN-EINTRAGEN', 'admin');
