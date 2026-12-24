import { useId } from 'react';
import { doctorName } from '../lib/format';
import type { User } from '../stores/auth';
import { Avatar } from './Avatar';
import { quietButton } from './styles';
import { ThemeSwitch } from './ThemeSwitch';

// Built on the browser's own `popover`: it opens above everything, and closes on Escape or on a
// click outside, without any code from us.
export function AccountMenu({ user, onLogout }: { user: User; onLogout: () => void }) {
  const menuId = useId();
  const name = user.role === 'doctor' ? doctorName(user.name) : user.name;
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-label={`Account and theme, logged in as ${name}`}
        className="flex min-h-11 items-center gap-2.5 rounded-full pl-3 font-medium hover:bg-mist sm:pr-1"
      >
        <span className="max-sm:hidden">{name}</span>
        <Avatar name={user.name} size="small" />
      </button>
      <div
        id={menuId}
        popover="auto"
        className="fixed inset-auto top-16 right-3 m-0 w-72 rounded-2xl border border-line bg-page p-2 text-ink shadow-xl sm:right-5"
      >
        <div className="px-3 pt-2 pb-3">
          <p className="font-medium">{name}</p>
          <p className="truncate text-sm text-ink-soft">{user.email}</p>
        </div>
        <ThemeSwitch />
        <button
          type="button"
          className={`${quietButton} mt-2 w-full justify-start px-3`}
          onClick={onLogout}
        >
          Log out
        </button>
      </div>
    </>
  );
}
