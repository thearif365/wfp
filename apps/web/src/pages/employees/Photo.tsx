import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorText } from '@/components/ui';
import { del, getBlob, uploadFile } from '@/lib/api';
import { confirmDelete } from '@/lib/confirm';
import { EMPLOYEES, type Employee } from '@/lib/employees';
import { shrinkPicture } from '@/lib/pictures';

const asDataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/** The photo of a person. Loaded with the sign-in, so its address alone shows nothing. */
export function Photo({ id, photo, name }: { id: string; photo: string; name: string }) {
  const data = useQuery({ queryKey: ['photo', photo], queryFn: async () => asDataUrl(await getBlob(`${EMPLOYEES}/${id}/photo`)), staleTime: Infinity });
  return data.data ? <img className="photo" src={data.data} alt={`Photo of ${name}`} /> : <div className="photo" />;
}

export function PhotoButtons({ employee: e }: { employee: Employee }) {
  const qc = useQueryClient();
  const onSuccess = () => void qc.invalidateQueries({ queryKey: ['employees', 'one', e.id] });
  const save = useMutation({
    mutationFn: async (file: File) => uploadFile(`${EMPLOYEES}/${e.id}/photo`, await shrinkPicture(file, { max: 480, square: true }), 'PUT'), onSuccess,
  });
  const remove = useMutation({ mutationFn: () => del(`${EMPLOYEES}/${e.id}/photo`), onSuccess });
  return (
    <div className="no-print">
      <label className="btn small">
        {save.isPending ? 'Saving…' : e.photo ? 'Change photo' : 'Add photo'}
        <input type="file" hidden accept="image/*" aria-label="Pick a photo" disabled={save.isPending} onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; if (f) save.mutate(f); }} />
      </label>{' '}
      {e.photo && <button type="button" className="btn small" onClick={() => void confirmDelete(`Remove the photo of ${e.name}?`, () => remove.mutateAsync())}>Remove photo</button>}
      <ErrorText error={save.error ?? remove.error} />
    </div>
  );
}
