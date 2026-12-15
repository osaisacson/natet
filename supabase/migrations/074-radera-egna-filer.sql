-- 074: Den som raderar sitt konto får också ta bort sina egna filer i meddelanden (bilderna i media gick redan).
drop policy if exists "ta bort egna filer i meddelanden" on storage.objects;
create policy "ta bort egna filer i meddelanden" on storage.objects for delete to authenticated
  using (bucket_id = 'meddelanden' and (storage.foldername(name))[1] = auth.uid()::text);
