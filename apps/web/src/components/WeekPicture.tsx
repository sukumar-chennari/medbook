// A drawing of the booking screen for the login page. Not real data and not clickable, so screen
// readers skip it. It runs off the right edge on purpose.
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIMES = ['10:00', '10:30', '11:00', '11:30', '12:00'];
const taken = new Set(['Mon 10:30', 'Tue 11:30', 'Wed 10:00', 'Fri 11:00', 'Fri 12:00']);

export function WeekPicture() {
  return (
    <div
      aria-hidden="true"
      className="w-[46rem] rounded-2xl bg-page p-6 shadow-[0_20px_60px_rgb(13_15_18/0.09)]"
    >
      <div className="grid grid-cols-7 gap-2 text-center text-sm">
        {DAYS.map((day) => (
          <div key={day} className="space-y-2">
            <p className="pb-1 font-medium text-ink-soft">{day}</p>
            {TIMES.map((time) => {
              const chosen = day === 'Thu' && time === '11:00';
              const free = day !== 'Sat' && day !== 'Sun' && !taken.has(`${day} ${time}`);
              return (
                <p
                  key={time}
                  className={`h-10 rounded-lg leading-10 font-medium ${chosen ? 'bg-ink text-page' : free ? 'bg-free-tint text-free' : 'text-transparent'}`}
                >
                  {time}
                </p>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
