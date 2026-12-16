// src/components/StepLoadLine.jsx
// Linha de status no topo do painel de conteúdo ao trocar de passo:
//   > CARREGANDO SETOR: ATRIBUTOS... [OK]
// Aparece, marca [OK] e some sozinha. Só é visível no modo escuro (CSS).
//
// Uso: <StepLoadLine stepKey={currentStep} label={currentStepLabel} />
// Dica: use o mesmo `stepKey` no wrapper do conteúdo (`step-content-enter`)
// para reiniciar a animação de entrada a cada troca.

import { useEffect, useState } from 'react';

const OK_AFTER_MS = 200;
const HIDE_AFTER_MS = 900;

export default function StepLoadLine({ stepKey, label }) {
  const [shown, setShown] = useState({ key: stepKey, ok: false, visible: true });

  // Troca de passo: reinicia a linha (ajuste de estado durante a renderização)
  if (shown.key !== stepKey) {
    setShown({ key: stepKey, ok: false, visible: true });
  }

  useEffect(() => {
    const okTimer = setTimeout(() => setShown((s) => ({ ...s, ok: true })), OK_AFTER_MS);
    const hideTimer = setTimeout(() => setShown((s) => ({ ...s, visible: false })), HIDE_AFTER_MS);
    return () => {
      clearTimeout(okTimer);
      clearTimeout(hideTimer);
    };
  }, [stepKey]);

  if (!shown.visible) return null;

  return (
    <div className="step-load-line" role="status" aria-live="polite">
      &gt; CARREGANDO SETOR: {String(label).toUpperCase()}...{' '}
      {shown.ok && <span className="step-load-line-ok">[OK]</span>}
    </div>
  );
}
