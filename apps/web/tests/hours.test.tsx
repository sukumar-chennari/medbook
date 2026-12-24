import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AvailabilityWindow } from '../src/features/availability/api';
import { answer, doctor } from './helpers/fake-api';
import { openApp } from './helpers/open-app';

const monday = { dayOfWeek: 1, startTime: '10:00', endTime: '13:00' };
const friday = { dayOfWeek: 5, startTime: '16:00', endTime: '18:00' };

async function openHours(windows: AvailabilityWindow[]) {
  answer('GET /doctors/me/availability', () => ({ windows }));
  const saves = answer('PUT /doctors/me/availability', ({ body }) => ({
    ...(body as { windows: AvailabilityWindow[] }),
    slotsCreated: 40,
  }));
  const person = openApp('/availability', { as: doctor });
  await person.click(await screen.findByRole('button', { name: 'Copy Monday to other days' }));
  const panel = within(screen.getByRole('group', { name: /Copy Monday.s hours to/ }));
  return { person, panel, saves };
}

const save = () => screen.queryByRole('button', { name: 'Save my week' });

describe('copying hours to other days', () => {
  it('fills the empty days, not Sunday, and sends nothing before "Save"', async () => {
    const { person, panel, saves } = await openHours([monday]);
    expect(panel.getByRole('checkbox', { name: 'Tuesday' })).toBeChecked();
    expect(panel.getByRole('checkbox', { name: 'Sunday' })).not.toBeChecked();

    await person.click(screen.getByRole('button', { name: 'Copy to 5 days' }));
    expect(screen.getByLabelText('Saturday start')).toHaveValue('10:00');
    expect(screen.queryByLabelText('Sunday start')).not.toBeInTheDocument();
    expect(saves).toHaveLength(0);

    await person.click(save()!);
    expect(await screen.findByText(/40 times are open/)).toBeInTheDocument();
    expect(saves[0].body).toEqual({
      windows: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ ...monday, dayOfWeek })),
    });
  });

  it('leaves a day with other hours alone, unless you tick it, and warns first', async () => {
    const { person, panel } = await openHours([monday, friday]);
    const box = panel.getByRole('checkbox', { name: 'Friday' });
    expect(box).not.toBeChecked();
    expect(screen.queryByText(/will be replaced/)).not.toBeInTheDocument();

    await person.click(box);
    expect(screen.getByText('Friday already has hours. They will be replaced.')).toBeVisible();

    await person.click(screen.getByRole('button', { name: 'Copy to 5 days' }));
    expect(screen.getAllByLabelText('Friday start')).toHaveLength(1);
    expect(screen.getByLabelText('Friday start')).toHaveValue('10:00');
  });

  it('copies and saves nothing while the hours have a mistake', async () => {
    const { person } = await openHours([monday]);
    await person.selectOptions(screen.getByLabelText('Monday end'), '9:00 am');

    expect(screen.getByRole('alert')).toHaveTextContent('The end must be after the start');
    expect(screen.getByRole('button', { name: 'Copy to 5 days' })).toBeDisabled();
    expect(save()).toBeDisabled();
  });

  it('goes back to the saved week with "Undo changes"', async () => {
    const { person } = await openHours([monday]);
    await person.click(screen.getByRole('button', { name: 'Copy to 5 days' }));
    await person.click(screen.getByRole('button', { name: 'Undo changes' }));

    expect(screen.queryByLabelText('Tuesday start')).not.toBeInTheDocument();
    expect(save()).not.toBeInTheDocument();
  });
});
