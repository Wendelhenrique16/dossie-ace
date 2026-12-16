// src/components/SoundToggle.jsx
// Botão de som, mesmo estilo do ThemeToggle e posicionado ao lado dele.
// Começa desligado; o primeiro clique em "ligar" cria o AudioContext (gesto do
// usuário), toca um playConfirm() sutil e inicia o zumbido ambiente.

import { useState } from 'react';
import { isEnabled, setEnabled, playConfirm } from '../lib/soundEngine';

export default function SoundToggle() {
  const [on, setOn] = useState(isEnabled);

  function handleClick() {
    const next = !on;
    setEnabled(next);
    setOn(next);
    if (next) playConfirm();
  }

  return (
    <button
      data-sound-toggle
      onClick={handleClick}
      aria-pressed={on}
      title={on ? 'Desligar o som' : 'Ligar o som'}
      className="fixed bottom-4 right-[9.75rem] md:bottom-auto md:top-4 md:right-[9.75rem] z-[60] px-3 py-1.5 text-xs shadow-lg md:shadow-none backdrop-blur-sm"
    >
      {on ? '♪ Som: ON' : '♪ Som: OFF'}
    </button>
  );
}
