import type { ReactNode } from 'react';
import { Logo } from './Logo';
import { ThemeSwitch } from './ThemeSwitch';
import { WeekPicture } from './WeekPicture';

// Login and register share this frame: the form, and on a wide screen a picture of what you get.
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <title>{`${title} · MedBook`}</title>
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between gap-4">
          <Logo />
          <ThemeSwitch />
        </div>
        <main className="mx-auto w-full max-w-sm py-12 lg:my-auto">
          <h1 className="title mb-8 text-3xl">{title}</h1>
          {children}
        </main>
      </div>
      <div className="hidden flex-col justify-center gap-10 overflow-hidden bg-mist py-12 pl-14 lg:flex xl:pl-20">
        <p className="title max-w-md text-4xl">The whole week on one screen.</p>
        <WeekPicture />
      </div>
    </div>
  );
}
