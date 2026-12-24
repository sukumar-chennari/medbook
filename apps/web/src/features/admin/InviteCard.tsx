import { useRef, useState } from 'react';
import { inkPrimaryButton } from '../../components/styles';
import { formatLongDay, formatTime } from '../../lib/clinic-time';
import { doctorName } from '../../lib/format';
import type { Invite } from './api';

// The link that was just made. This is the only moment anybody can see it.
export function InviteCard({ name, invite }: { name: string; invite: Invite }) {
  const box = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/invite#${invite.token}`;

  async function copy() {
    box.current?.select(); // if the browser refuses to copy, the text is ready for Ctrl+C
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="on-ink mt-7 rounded-2xl p-5 motion-safe:animate-rise sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">
        {invite.emailed
          ? `The invite is on its way to ${doctorName(name)}`
          : `The email did not go out. Send this link to ${doctorName(name)} yourself`}
      </h2>
      <p className="mt-1 max-w-xl opacity-75">
        They choose their own password with it. The link works once, until{' '}
        {formatLongDay(invite.expiresAt)}, {formatTime(invite.expiresAt)}.{' '}
        {invite.emailed
          ? 'Copy it now in case the email does not arrive: it is not shown again.'
          : 'Copy it now: it is not shown again.'}
      </p>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <input
          ref={box}
          readOnly
          aria-label="Invite link"
          value={link}
          onFocus={(e) => e.target.select()}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-lg bg-page/12 px-3.5 text-base"
        />
        <button
          type="button"
          className={`${inkPrimaryButton} min-h-11 min-w-28 max-sm:w-full`}
          onClick={() => void copy()}
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied && 'The link is copied'}
      </p>
    </section>
  );
}
