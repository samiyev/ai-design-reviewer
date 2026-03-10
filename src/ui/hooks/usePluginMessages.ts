import { useEffect, useCallback } from 'react';
import type { UIToSandboxMessage, SandboxToUIMessage } from '@shared/types';

type MessageHandler = (msg: SandboxToUIMessage) => void;

export function useSandboxMessage(handler: MessageHandler) {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data.pluginMessage as SandboxToUIMessage | undefined;
      if (msg) handler(msg);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [handler]);
}

export function useSendToSandbox() {
  return useCallback((msg: UIToSandboxMessage) => {
    parent.postMessage({ pluginMessage: msg }, '*');
  }, []);
}
