// src/pages/Login.jsx
// Login real via Supabase Auth. A burocracia falsa só roda quando o login
// DEU CERTO — erro de credencial aparece na hora, sem enrolar o jogador.

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import BureaucraticLoader from '../components/BureaucraticLoader';
import { playError } from '../lib/soundEngine';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    if (email.trim() === '' || password.trim() === '') {
      setError('E-mail e senha são obrigatórios.');
      playError();
      return;
    }
    setError(null);
    setIsValidating(true);

    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });

    setIsValidating(false);

    if (authError) {
      // Credencial errada: mostra o erro na hora, sem abrir a burocracia falsa.
      setError(authError.message);
      playError();
      return;
    }

    // Login certo: agora sim roda a burocracia, e só depois navega.
    setIsProcessing(true);
  }

  function handleLoaderComplete() {
    setIsProcessing(false);
    navigate('/dashboard');
  }

  return (
    <div className="h-full flex items-center justify-center p-6">
      <form onSubmit={handleSubmit} className="border p-6 w-full max-w-sm">
        <div className="input-group mb-3">
          <input
            type="email"
            required
            placeholder="E-mail operacional"
            className="w-full"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <span className="block-cursor" />
        </div>
        <div className="input-group mb-2">
          <input
            type="password"
            required
            placeholder="Senha de acesso"
            className="w-full"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className="block-cursor" />
        </div>

        {error && <p className="text-xs text-red-500 mb-2">{error}</p>}

        <button type="submit" disabled={isValidating} className="w-full mt-2 disabled:opacity-50">
          {isValidating ? 'Verificando...' : 'Entrar'}
        </button>

        <button type="button" onClick={() => navigate('/register')} className="w-full mt-2 btn-secondary">
          Ainda não tenho conta
        </button>
      </form>

      <BureaucraticLoader isOpen={isProcessing} onComplete={handleLoaderComplete} />
    </div>
  );
}
