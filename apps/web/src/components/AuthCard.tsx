import type { ReactNode } from 'react';

// Login and register share this frame: the painted clinic wall with our nameplate on it,
// and the form beside it (below it on a phone).
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1.1fr_1fr] lg:grid-rows-1">
      <title>{`${title} · MedBook`}</title>
      {/* Two flat colours with a hard edge and a thin painted stripe, like the real thing. */}
      <div className="flex items-center justify-center bg-[linear-gradient(to_bottom,var(--color-wall)_0_58%,var(--color-enamel)_58%_calc(58%+4px),var(--color-dado)_calc(58%+4px))] px-5 py-8 lg:p-12">
        <div className="plate w-full max-w-lg rounded-xl px-8 py-8 lg:px-12 lg:py-14">
          <p className="lettering text-4xl lg:text-6xl">MedBook</p>
          <p className="mt-1 text-lg lg:mt-3 lg:text-2xl">Clinic appointments</p>
          <p className="mt-8 hidden max-w-sm border-t border-white/40 pt-6 text-lg text-white/90 lg:block">
            Choose your doctor and a half-hour visit. Move it or cancel it any time before it
            starts.
          </p>
        </div>
      </div>
      <main className="flex justify-center bg-white px-5 py-10 lg:items-center">
        <div className="w-full max-w-sm">
          <h1 className="lettering mb-7 text-3xl">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
