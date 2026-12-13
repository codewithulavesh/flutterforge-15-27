/** Group adjacent identical user retries for display; stored history stays intact. */
export function groupRetryMessages<T extends { role: string; content: string }>(messages: T[]): Array<T & { repeatCount: number }> {
  return messages.reduce<Array<T & { repeatCount: number }>>((groups, message) => {
    const previous = groups.at(-1);
    if (message.role === 'user' && previous?.role === 'user' && previous.content === message.content) {
      previous.repeatCount += 1;
    } else groups.push({ ...message, repeatCount: 1 });
    return groups;
  }, []);
}
