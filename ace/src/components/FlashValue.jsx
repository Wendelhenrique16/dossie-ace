// src/components/FlashValue.jsx
// Mostra um valor derivado (Vigor, Sanidade, Sorte...) e dá um flash breve
// quando ele muda: verde ao subir, âmbar ao cair. Não pisca na primeira
// renderização. O efeito em si fica em theme.css (só modo escuro).
//
// Uso: <FlashValue value={sanidadeMax} />
//      <FlashValue value={dano} invert />   // aqui subir é ruim (âmbar/vermelho)

import { useState } from 'react';

export default function FlashValue({ value, invert = false, className = '', children }) {
  const [state, setState] = useState({ prev: value, dir: null, tick: 0 });

  if (value !== state.prev) {
    const rose = typeof value === 'number' && typeof state.prev === 'number' ? value > state.prev : true;
    setState({ prev: value, dir: rose !== invert ? 'up' : 'down', tick: state.tick + 1 });
  }

  const flashClass = state.dir ? `value-flash value-flash--${state.dir}` : '';

  return (
    <span key={state.tick} className={`${flashClass} ${className}`.trim()}>
      {children ?? value}
    </span>
  );
}
