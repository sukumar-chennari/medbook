import { Icon } from './Icon';
import { secondaryButton } from './styles';

interface PagerProps {
  page: number;
  total: number;
  limit: number;
  busy: boolean;
  onChange: (page: number) => void;
}

// Previous / next. Shows nothing when everything fits on one page.
export function Pager({ page, total, limit, busy, onChange }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages === 1) return null;
  return (
    <nav className="mt-8 flex items-center justify-between gap-3" aria-label="Pages">
      <button
        type="button"
        className={secondaryButton}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        <Icon name="left" /> Previous
      </button>
      <span className="text-ink-soft">
        Page {page} of {pages}
      </span>
      <button
        type="button"
        className={secondaryButton}
        disabled={page >= pages || busy}
        onClick={() => onChange(page + 1)}
      >
        Next <Icon name="right" />
      </button>
    </nav>
  );
}
