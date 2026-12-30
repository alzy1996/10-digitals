// Half hours of a day in one list: no typing, no wrong format.
import { STEP, toHm } from '../../salon/logic.js';

const ALL = Array.from({ length: 1440 / STEP }, (_, i) => toHm(i * STEP));

export function TimeSelect({ value, onChange, label }) {
  return (
    <select className="field num !w-auto min-w-[104px]" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {(ALL.includes(value) ? ALL : [value, ...ALL]).map((x) => <option key={x}>{x}</option>)}
    </select>
  );
}
