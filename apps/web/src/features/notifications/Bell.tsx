import { useId, useRef, useState, type ToggleEvent } from 'react';
import { Icon } from '../../components/Icon';
import { errorBox } from '../../components/styles';
import type { User } from '../../stores/auth';
import { MessageRow } from './MessageRow';
import { useMessages } from './useMessages';

// The bell in the header, with the number of new messages, and the panel it opens. Like the account
// menu it uses the browser's own `popover`.
export function Bell({ user }: { user: User }) {
  const panelId = useId();
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const { messages, markSeen } = useMessages(user.id);
  // Opening the panel makes everything "read". These still get their dot until the panel closes,
  // or you could not see which ones are new.
  const [justSeen, setJustSeen] = useState<string[]>([]);

  const { data, isPending, isError, error } = messages;
  const unread = data?.unread ?? 0;

  function onToggle({ newState, currentTarget }: ToggleEvent<HTMLElement>) {
    if (newState === 'open') currentTarget.scrollTop = 0; // the newest message, not where you left
    const fresh = (data?.notifications ?? []).filter((m) => !m.read).map((m) => m.id);
    setJustSeen(newState === 'open' ? fresh : []);
    // On closing too: a message can arrive while the panel is open.
    if (fresh.length > 0) markSeen(fresh);
    else if (newState === 'open') void messages.refetch();
  }

  return (
    <>
      <button
        type="button"
        popoverTarget={panelId}
        aria-label={unread > 0 ? `Notifications, ${unread} new` : 'Notifications'}
        className="relative grid size-11 place-items-center rounded-full text-ink-soft hover:bg-mist hover:text-ink"
      >
        <Icon name="bell" className="size-5.5" />
        {unread > 0 && (
          <span
            key={unread} // a new number is a new element, so it pops again
            aria-hidden="true"
            className="absolute top-1 right-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-ink px-1 text-[0.6875rem] leading-none font-semibold text-page tabular-nums ring-2 ring-page motion-safe:animate-pop"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      <section
        ref={panel}
        id={panelId}
        popover="auto"
        aria-labelledby={titleId}
        onToggle={onToggle}
        className="fixed inset-auto top-16 right-3 m-0 max-h-[min(36rem,calc(100dvh-5rem))] w-[min(25rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border border-rim bg-page text-ink shadow-xl sm:right-5"
      >
        <h2
          id={titleId}
          className="sticky top-0 z-10 border-b border-line bg-page px-5 py-3.5 font-semibold"
        >
          Notifications
        </h2>

        {isPending && (
          <div role="status" aria-label="Loading notifications" className="space-y-3 p-5">
            <div className="skeleton h-14" />
            <div className="skeleton h-14" />
          </div>
        )}
        {isError && !data && (
          <p role="alert" className={`${errorBox} m-4`}>
            {error.message}
          </p>
        )}
        {data?.notifications.length === 0 && (
          <div className="px-5 py-9 text-center">
            <p className="font-medium">Nothing here yet</p>
            <p className="mx-auto mt-1 max-w-64 text-sm text-balance text-ink-soft">
              {user.role === 'doctor'
                ? 'You get a message here when a patient books, moves or cancels a visit.'
                : 'You get a message here before a visit, and when a visit is cancelled.'}
            </p>
          </div>
        )}
        {data && data.notifications.length > 0 && (
          <ul className="divide-y divide-line">
            {data.notifications.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                isNew={!message.read || justSeen.includes(message.id)}
                onLeave={() => panel.current?.hidePopover()}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
