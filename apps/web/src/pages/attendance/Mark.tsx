import { atWork, type Sheet, type SheetPerson } from '@wfp/shared';
import { stepOvertime, withStatus, type Mark, type Words } from '@/lib/register';

type Status = Sheet['statuses'][number];
interface Props { p: SheetPerson; mark: Mark; w: Words; onChange: (m: Mark) => void }

/** The big buttons of one person; every status beyond `main` is under "Other". Pressing the chosen one again takes the mark away. */
export function MarkButtons({ p, mark, main, others, w, name, onChange, keep }: Props & { main: Status[]; others: Status[]; name: (s: Status) => string; /** There must always be a mark. */ keep?: boolean }) {
  const pick = (s: Status | undefined) => onChange(s ? withStatus(mark, s, p.limits) : { ...mark, statusId: '', hours: '', overtime: '' });
  const other = others.some((s) => s.id === mark.statusId);
  return (
    <div className="register-marks" role="group" aria-label={p.name}>
      {main.filter((s) => s.meaning !== 'half' || p.limits.half).map((s) => <button key={s.id} type="button" className={`mark-btn ${s.meaning}`} aria-pressed={mark.statusId === s.id} onClick={() => pick(mark.statusId === s.id && !keep ? undefined : s)}>{name(s)}</button>)}
      {others.length > 0 && <select aria-label={w.other} className={other ? 'on' : ''} value={other ? mark.statusId : ''} onChange={(e) => pick(others.find((s) => s.id === e.target.value))}>
        <option value="">{w.other}</option>{others.map((s) => <option key={s.id} value={s.id}>{name(s)}</option>)}</select>}
    </div>
  );
}

/** Hours and overtime of somebody who was at work. */
export function WorkBoxes({ p, mark, statuses, w, onChange }: Props & { statuses: Status[] }) {
  const status = statuses.find((s) => s.id === mark.statusId), works = !!status && atWork(status.meaning);
  return (
    <div className="register-work">
      {works && <label className="register-box"><span>{w.hours}</span><input dir="ltr" inputMode="decimal" maxLength={5} value={mark.hours} onChange={(e) => onChange({ ...mark, hours: e.target.value })} /></label>}
      {works && p.limits.overtime > 0 && <div className="register-box"><span>{w.overtime}</span><span className="stepper" dir="ltr">
        <button type="button" aria-label={`${w.less}: ${p.name}`} title={w.less} onClick={() => onChange(stepOvertime(mark, -1, p.limits))}>−</button>
        <input aria-label={w.overtime} inputMode="decimal" maxLength={5} placeholder="0" value={mark.overtime} onChange={(e) => onChange({ ...mark, overtime: e.target.value })} />
        <button type="button" aria-label={`${w.more}: ${p.name}`} title={w.more} onClick={() => onChange(stepOvertime(mark, 1, p.limits))}>+</button>
      </span></div>}
    </div>
  );
}
