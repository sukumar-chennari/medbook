import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDoorbell } from '../../lib/useDoorbell';
import { listMessages, markRead, type Messages } from './api';

const MINUTE = 60_000;

// The messages of one person, and a way to say "these were seen".
export function useMessages(userId: string) {
  const queryClient = useQueryClient();
  // The user id is part of the key, so one person can never be shown another's cached messages.
  const queryKey = ['notifications', userId];

  const connected = useDoorbell(() => {
    void queryClient.invalidateQueries({ queryKey });
    // Every message is about a visit, so a list of visits on the screen is out of date too.
    void queryClient.invalidateQueries({ queryKey: ['appointments'] });
  });

  const messages = useQuery({
    queryKey,
    queryFn: listMessages,
    // The safety net. With a live connection we hear everything at once, except a ring that got lost
    // on the way; without one, this is all we have. Pauses while the tab is in the background.
    refetchInterval: connected ? 5 * MINUTE : MINUTE,
  });

  const seen = useMutation({
    mutationFn: markRead,
    // Do not wait for the server: the number on the bell goes away at once.
    onMutate: async (ids) => {
      // An answer that is still on its way does not know about this yet, so it may not land.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Messages>(queryKey, (old) => {
        if (!old) return old;
        const notifications = old.notifications.map((message) =>
          ids.includes(message.id) ? { ...message, read: true } : message,
        );
        return { notifications, unread: notifications.filter((m) => !m.read).length };
      });
    },
    // Ask the server how it really is. If saving failed, the number simply comes back.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  return { messages, markSeen: seen.mutate };
}
