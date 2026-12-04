'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import GPTAssistant from './GPTAssistant';

export default function ChatWorkspace() {
  const active = usePathname() === '/chat';
  const [visited, setVisited] = useState(active);

  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);

  if (!active && !visited) return null;

  return (
    <div hidden={!active} className="chat-workspace h-[calc(100dvh-4rem)] min-w-0 overflow-hidden">
      <GPTAssistant active={active} />
    </div>
  );
}
