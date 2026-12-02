import { createContext, useContext, useState, type ReactNode } from 'react';
import { createDefaultSignal } from '../core/signal/presets';
import type { SignalDefinition } from '../core/signal/types';

interface SignalContextValue {
  activeSignal: SignalDefinition;
  setActiveSignal: (sig: SignalDefinition) => void;
  handoffTarget: string | null;
  sendToModule: (moduleName: string, sig: SignalDefinition) => void;
  clearHandoff: () => void;
}

const SignalContext = createContext<SignalContextValue | null>(null);

export function SignalProvider({ children }: { children: ReactNode }) {
  const [activeSignal, setActiveSignal] = useState<SignalDefinition>(() => createDefaultSignal());
  const [handoffTarget, setHandoffTarget] = useState<string | null>(null);

  const sendToModule = (moduleName: string, sig: SignalDefinition) => {
    setActiveSignal(sig);
    setHandoffTarget(moduleName);
  };

  const clearHandoff = () => setHandoffTarget(null);

  return (
    <SignalContext.Provider
      value={{ activeSignal, setActiveSignal, handoffTarget, sendToModule, clearHandoff }}
    >
      {children}
    </SignalContext.Provider>
  );
}

export function useSignalContext(): SignalContextValue {
  const ctx = useContext(SignalContext);
  if (!ctx) throw new Error('useSignalContext must be used inside SignalProvider');
  return ctx;
}
