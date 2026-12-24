import { useQuery } from '@tanstack/react-query';
import { searchDoctors } from './api';

// The specialities of the doctors we really have, so no choice ever leads to an empty list.
export function useSpecialities(): string[] {
  const { data } = useQuery({
    queryKey: ['specialities'],
    queryFn: () => searchDoctors({ page: 1, limit: 50 }),
    staleTime: 5 * 60_000,
  });
  return [...new Set(data?.doctors.map((d) => d.speciality))].sort();
}
