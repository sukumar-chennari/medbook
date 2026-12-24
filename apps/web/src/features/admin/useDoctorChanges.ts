import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createDoctor,
  renewInvite,
  setDoctorActive,
  updateDoctor,
  type AdminDoctor,
  type DoctorDetails,
} from './api';

// Every change here can move numbers on several admin screens (lists, visits, the overview), so
// after each one all admin data counts as old and is asked again.
function useAfterChange() {
  const queryClient = useQueryClient();
  return ({ doctor }: { doctor: AdminDoctor }) => {
    // The answer already holds the new doctor: show it at once, without waiting for a refetch.
    queryClient.setQueryData(['admin', 'doctor', doctor.id], { doctor });
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
    void queryClient.invalidateQueries({ queryKey: ['specialities'] });
  };
}

export function useCreateDoctor() {
  return useMutation({ mutationFn: createDoctor, onSuccess: useAfterChange() }).mutateAsync;
}

export function useDoctorChanges(id: string) {
  const onSuccess = useAfterChange();
  return {
    update: useMutation({
      mutationFn: (details: DoctorDetails) => updateDoctor(id, details),
      onSuccess,
    }),
    invite: useMutation({ mutationFn: () => renewInvite(id), onSuccess }),
    setActive: useMutation({
      mutationFn: (active: boolean) => setDoctorActive(id, active),
      onSuccess,
    }),
  };
}
