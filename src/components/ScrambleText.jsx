// src/components/ScrambleText.jsx
// Mostra um texto e, quando ele aparece ou muda (ex.: item sorteado), embaralha
// os caracteres por ~200ms antes de assentar no valor final. Só anima no tema
// escuro e fora de prefers-reduced-motion; no claro mostra o texto direto.
//
// Uso: <ScrambleText text={aspecto.nome} />

import { useEffect, useRef, useState } from 'react';
import { playTick } from '../lib/soundEngine';

const GLYPHS = '!<>-_/[]{}=+*^?#%&@01';
const FRAMES = 4;
const FRAME_MS = 50; // 4 x 50ms = ~200ms

function scramble(text, progress) {
  const keep = Math.floor(text.length * progress);
  return text
    .split('')
    .map((ch, i) => {
      if (ch === ' ' || i < keep) return ch;
      return GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    })
    .join('');
}

export default function ScrambleText({ text, className = '' }) {
  const [scrambled, setScrambled] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    const isDark = ref.current?.closest('.theme-root')?.dataset.theme === 'dark';
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!isDark || reduced || typeof text !== 'string' || text.length === 0) return;

    let frame = 0;
    const timer = setInterval(() => {
      frame += 1;
      playTick(); // o próprio motor espaça os ticks (~60ms)
      if (frame >= FRAMES) {
        clearInterval(timer);
        setScrambled(null);
      } else {
        setScrambled(scramble(text, frame / FRAMES));
      }
    }, FRAME_MS);
    setScrambled(scramble(text, 0));
    playTick();

    return () => {
      clearInterval(timer);
      setScrambled(null);
    };
  }, [text]);

  const active = scrambled !== null;
  return (
    <span ref={ref} className={`${active ? 'scramble-active' : ''} ${className}`.trim()}>
      {active ? scrambled : text}
    </span>
  );
}
