import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  answer,
  doctorRao,
  failure,
  pageOf,
  patient,
  slotAt,
  visit,
  type Call,
} from './helpers/fake-api';
import { openApp } from './helpers/open-app';

// A clinic with one doctor. `free` can be changed during a test, as if other patients were booking.
function clinic(free: ReturnType<typeof slotAt>[]) {
  const calendar = { free };
  answer('GET /doctors', () => pageOf('doctors', [doctorRao]));
  answer('GET /doctors/d1', () => ({ doctor: doctorRao }));
  answer('GET /doctors/d1/slots', () => ({ slots: calendar.free }));
  return calendar;
}

const eleven = 'Thursday, 24 December, 11:00 am';
const noon = 'Thursday, 24 December, 12:00 pm';

describe('booking a visit', () => {
  it('books the chosen time and shows it under "My visits"', async () => {
    clinic([slotAt(24, '11:00'), slotAt(24, '12:00')]);
    answer('GET /appointments', () => pageOf('appointments', [visit(24, '11:00')]));
    const calls = answer('POST /appointments', () => ({ appointment: visit(24, '11:00') }));
    const person = openApp('/', { as: patient });

    await person.click(await screen.findByRole('button', { name: eleven }));
    await person.type(screen.getByLabelText(/Reason for the visit/), 'Chest pain');
    await person.click(screen.getByRole('button', { name: 'Book visit' }));

    expect(await screen.findByText('Your visit is booked.')).toBeInTheDocument();
    expect(screen.getByText('Thursday, 24 December, 11:00 am')).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ slotId: 'slot-24-11:00', reason: 'Chest pain' });
  });

  it('explains it when somebody else was faster, and offers what is still free', async () => {
    const calendar = clinic([slotAt(24, '11:00'), slotAt(24, '12:00')]);
    answer('POST /appointments', () => {
      calendar.free = [slotAt(24, '12:00')]; // the other patient has 11:00 now
      return failure(409, 'SLOT_TAKEN', 'This slot is no longer available. Please pick another');
    });
    const person = openApp('/', { as: patient });

    await person.click(await screen.findByRole('button', { name: eleven }));
    await person.click(screen.getByRole('button', { name: 'Book visit' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Please pick another');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: eleven })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: noon })).toBeInTheDocument();
    // The old choice is gone, so nobody can press "Book visit" for it again.
    expect(screen.queryByRole('button', { name: 'Book visit' })).not.toBeInTheDocument();
  });

  it('sends one booking when the button is double-clicked', async () => {
    clinic([slotAt(24, '11:00')]);
    answer('GET /appointments', () => pageOf('appointments', [visit(24, '11:00')]));
    const calls = answer('POST /appointments', async () => {
      await new Promise((done) => setTimeout(done, 50)); // a slow server
      return { appointment: visit(24, '11:00') };
    });
    const person = openApp('/', { as: patient });

    await person.click(await screen.findByRole('button', { name: eleven }));
    await person.dblClick(screen.getByRole('button', { name: 'Book visit' }));

    expect(await screen.findByText('Your visit is booked.')).toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('forgets the chosen time when you look at another week', async () => {
    clinic([slotAt(24, '11:00')]);
    const person = openApp('/', { as: patient });

    await person.click(await screen.findByRole('button', { name: eleven }));
    await person.click(screen.getByRole('button', { name: 'Later week' }));

    expect(screen.queryByRole('button', { name: 'Book visit' })).not.toBeInTheDocument();
  });
});

describe('my visits', () => {
  // The list changes after a cancel, like the real one.
  function visits() {
    const list = [visit(24, '11:00'), visit(26, '16:00')];
    answer('GET /appointments', ({ query }: Call) => {
      const wanted = query.get('status');
      return pageOf(
        'appointments',
        list.filter((v) => !wanted || v.status === wanted),
      );
    });
    return list;
  }

  it('cancels only after a second yes', async () => {
    const list = visits();
    const calls = answer('POST /appointments/visit-26-16:00/cancel', () => {
      list[1].status = 'cancelled';
      return {};
    });
    const person = openApp('/appointments', { as: patient });
    const row = within(await screen.findByRole('listitem'));

    await person.click(row.getByRole('button', { name: 'Cancel visit' }));
    await person.click(row.getByRole('button', { name: 'Keep it' }));
    expect(calls).toHaveLength(0);

    await person.click(row.getByRole('button', { name: 'Cancel visit' }));
    await person.click(row.getByRole('button', { name: 'Cancel visit' }));

    await waitFor(() => expect(screen.queryByText('4:00 pm')).not.toBeInTheDocument());
    expect(calls).toHaveLength(1);
    expect(screen.getByText('Thursday, 24 December, 11:00 am')).toBeInTheDocument();
  });

  it('moves a visit to another time of the same doctor', async () => {
    const list = visits();
    answer('GET /doctors/d1/slots', () => ({ slots: [slotAt(25, '10:00')] }));
    const calls = answer('POST /appointments/visit-26-16:00/reschedule', () => {
      Object.assign(list[1], slotAt(25, '10:00'), { id: 'visit-26-16:00' });
      return {};
    });
    const person = openApp('/appointments', { as: patient });
    const row = within(await screen.findByRole('listitem'));

    await person.click(row.getByRole('button', { name: 'Reschedule' }));
    await person.click(await row.findByRole('button', { name: 'Friday, 25 December, 10:00 am' }));
    await person.click(row.getByRole('button', { name: 'Move to Fri, 10:00 am' }));

    expect(await screen.findByText('10:00 am')).toBeInTheDocument();
    expect(calls[0].body).toEqual({ slotId: 'slot-25-10:00' });
  });

  it('explains it when the doctor was switched off in the meantime', async () => {
    visits();
    answer('GET /doctors/d1/slots', () =>
      failure(404, 'DOCTOR_NOT_FOUND', 'No doctor with this id'),
    );
    const person = openApp('/appointments', { as: patient });
    const row = within(await screen.findByRole('listitem'));

    await person.click(row.getByRole('button', { name: 'Reschedule' }));

    expect(await row.findByRole('alert')).toHaveTextContent('not taking new visits right now');
  });

  it('offers no changes once a visit has started', async () => {
    answer('GET /appointments', () => pageOf('appointments', [visit(24, '08:30')])); // it is 9:00
    openApp('/appointments', { as: patient });

    expect(await screen.findByText('8:30 am')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel visit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
  });
});
