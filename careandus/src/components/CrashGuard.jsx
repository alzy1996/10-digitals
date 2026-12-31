import { Component } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Button from './Button.jsx';
import { Empty } from './States.jsx';
import { useT } from '../lib/i18n/useT.js';

/** A page file that is gone: the salon published a new version while this one stayed open. */
const OLD_VERSION = /dynamically imported module|Importing a module script failed|Failed to fetch|ChunkLoadError|preload CSS/i;
const RELOADED = 'careandus.reloaded';

class Guard extends Component {
  state = { error: null, at: this.props.path };

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    // another page is a new try
    return props.path === state.at ? null : { error: null, at: props.path };
  }

  componentDidCatch(error) {
    console.error(error);
    if (!OLD_VERSION.test(error?.message || '')) return;
    try {
      const last = Number(sessionStorage.getItem(RELOADED) || 0);
      if (Date.now() - last < 60000) return; // once a minute, never a reload loop
      sessionStorage.setItem(RELOADED, String(Date.now()));
      window.location.reload();
    } catch { /* storage is blocked: the button below does it */ }
  }

  render() {
    return this.state.error ? <Broken onRetry={() => this.setState({ error: null })} /> : this.props.children;
  }
}

function Broken({ onRetry }) {
  const { t } = useT();
  const navigate = useNavigate();
  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-[var(--gutter)] text-ink" data-testid="crash">
      <Empty
        icon="alert"
        title={t('error.crash')}
        body={t('error.crashBody')}
        action={(
          <div className="flex flex-wrap justify-center gap-3">
            <Button icon="undo" onClick={onRetry}>{t('common.retry')}</Button>
            <Button variant="secondary" onClick={() => navigate('/today')}>{t('nav.today')}</Button>
          </div>
        )}
      />
    </main>
  );
}

/** Around all pages: a mistake in one page shows a way on instead of a white screen. */
export default function CrashGuard({ children }) {
  const { pathname } = useLocation();
  return <Guard path={pathname}>{children}</Guard>;
}
