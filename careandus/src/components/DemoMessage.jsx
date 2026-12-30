// Demo build only: the customers are examples, so no message leaves the phone. This window shows what would be sent.
import { useEffect, useState } from 'react';
import Sheet from './Sheet.jsx';
import Button from './Button.jsx';
import { useT } from '../lib/i18n/useT.js';

export default function DemoMessage() {
  const { t } = useT();
  const [m, setM] = useState(null);
  useEffect(() => {
    const show = (e) => setM(e.detail);
    window.addEventListener('careandus:message', show);
    return () => window.removeEventListener('careandus:message', show);
  }, []);
  return (
    <Sheet open={Boolean(m)} modal onClose={() => setM(null)} title={t('salon.demo_message')}>
      <p className="mb-3 text-sm text-ink2">{t('salon.demo_message_sub')}</p>
      <p className="max-h-[46vh] overflow-y-auto whitespace-pre-line break-words rounded-[16px] rounded-ee-[4px] bg-surface2 p-4 text-[15px] leading-relaxed" dir="auto">{m?.text}</p>
      <Button className="mt-5" icon="check" onClick={() => setM(null)}>{t('common.close')}</Button>
    </Sheet>
  );
}
