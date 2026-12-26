import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { LanguageSelector } from '../components/LanguageSelector';
import { parseIdentifier } from '../lib/supabase';
import agriLogo from '../assets/agrivision-logo.png';
import authFieldBg from '../assets/auth-field-bg.jpg';

export type AuthMode = 'login' | 'register' | 'forgot';

interface AuthPageProps {
  initialMode?: AuthMode;
}

export function AuthPage({ initialMode = 'login' }: AuthPageProps) {
  const {
    locale,
    setLocale,
    isConfigured,
    session,
    signIn,
    signUp,
    resetPassword,
  } = useAuth();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const isRtl = locale === 'ur';
  const textDir: 'rtl' | 'ltr' = isRtl ? 'rtl' : 'ltr';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setFieldErrors({});
    setFormError(null);
    setFormMessage(null);
  }, [initialMode]);

  useEffect(() => {
    if (session) {
      navigate('/home', { replace: true });
    }
  }, [session, navigate]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFieldErrors({});
    setFormError(null);
    setFormMessage(null);
    if (next === 'register') navigate('/register', { replace: true });
    if (next === 'login') navigate('/login', { replace: true });
    if (next === 'forgot') navigate('/forgot-password', { replace: true });
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const trimmedId = identifier.trim();

    if (mode === 'register' && fullName.trim().length < 2) {
      errors.fullName = t.validationNameRequired;
    }

    if (!trimmedId) {
      errors.identifier = t.validationIdentifierRequired;
    } else {
      const parsed = parseIdentifier(trimmedId);
      if (parsed.kind === 'invalid') {
        errors.identifier = t.validationIdentifierInvalid;
      } else if (mode === 'forgot' && parsed.kind !== 'email') {
        errors.identifier = t.validationPhoneReset;
      }
    }

    if (mode !== 'forgot') {
      if (!password) {
        errors.password = t.validationPasswordRequired;
      } else if (mode === 'register' && password.length < 8) {
        errors.password = t.validationPasswordMin;
      }
    }

    if (mode === 'register' && confirmPassword !== password) {
      errors.confirmPassword = t.validationConfirmMismatch;
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormMessage(null);

    if (!validate()) return;

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await signIn(identifier, password);
        if (res.error) {
          setFormError(res.error);
        } else {
          navigate('/home', { replace: true });
        }
      } else if (mode === 'register') {
        const res = await signUp(fullName, identifier, password);
        if (res.error) {
          setFormError(res.error);
        } else if (res.message) {
          setFormMessage(res.message);
        } else {
          navigate('/home', { replace: true });
        }
      } else {
        const res = await resetPassword(identifier);
        if (res.error) {
          setFormError(res.error);
        } else if (res.message) {
          setFormMessage(res.message);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const clearError = (key: string) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
    if (formError) setFormError(null);
  };

  const heading =
    mode === 'login'
      ? t.signInTitle
      : mode === 'register'
      ? t.registerTitle
      : t.forgotTitle;

  return (
    <div
      className="relative min-h-[100dvh] w-full overflow-x-hidden bg-[#1D4A2A] bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: `url(${authFieldBg})` }}
    >
      {/* Full-viewport scenic sunrise cornfield background (guaranteed visible on desktop & mobile) */}
      <img
        src={authFieldBg}
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full max-w-none object-cover object-center"
      />
      {/* Subtle readability veil across the entire viewport */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.26) 0%, rgba(255,255,255,0.10) 42%, rgba(12,38,20,0.18) 100%)',
        }}
      />

      {/* Unified vertical layout designed to fit cleanly inside 100dvh with NO desktop scrolling */}
      <div className="relative z-10 flex min-h-[100dvh] flex-col justify-between px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-6 lg:h-[100dvh] lg:overflow-hidden lg:py-3">
        {/* Top bar with searchable floating LanguageSelector (pinned on desktop so logo+card sit dead-center) */}
        <header className="flex w-full shrink-0 items-center justify-end lg:pointer-events-none lg:fixed lg:inset-x-0 lg:top-0 lg:z-20 lg:px-6 lg:pt-4">
          <div className="lg:pointer-events-auto">
            <LanguageSelector value={locale} onChange={setLocale} align="right" />
          </div>
        </header>

        {/* Centered vertical stack: 1. Branding → 2. Tagline → 3. Compact Glass Login Card */}
        <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col items-center justify-center py-2 lg:py-0">
          {/* 1. Prominent AgriVision logo & wordmark (+28–31% larger, exact proportions preserved) */}
          <img
            src={agriLogo}
            alt="AgriVision"
            className="mb-2.5 h-auto w-[292px] max-w-[86%] shrink-0 drop-shadow-[0_4px_18px_rgba(255,255,255,0.92)] sm:w-[322px] lg:mb-3 lg:w-[318px]"
          />

          {/* 2. Main tagline centered directly below the logo */}
          <div className="mb-6 px-2 text-center lg:mb-7" dir={textDir}>
            <h1 className="text-[19px] font-bold leading-snug tracking-tight text-[#0F2430] drop-shadow-[0_1px_10px_rgba(255,255,255,0.95)] sm:text-[21px]">
              {t.authHeadlineLine1}
              <br />
              {t.authHeadlineLine2}
            </h1>
          </div>

          {/* 3. Compact semi-transparent white glass Login Card (-10% width: 440px → 396px) */}
          <div className="w-full max-w-[396px] rounded-[22px] border border-white/75 bg-white/80 px-4 py-3.5 shadow-[0_18px_52px_rgba(14,40,22,0.22)] backdrop-blur-md sm:px-5 sm:py-4">
            {/* Auth Form Section */}
            <div>
            <div className="mb-2 flex items-center justify-between gap-2" dir={textDir}>
              <h2 className="text-base font-bold text-[#122634] sm:text-[17px]">
                {heading}
              </h2>
              {mode !== 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs font-semibold text-[#176B45] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
                >
                  {t.backToSignIn}
                </button>
              )}
            </div>

            {/* Honest Supabase config notice when credentials are missing */}
            {!isConfigured && (
              <div
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2.5 text-xs leading-relaxed text-[#6E4713]"
                role="status"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B47A1E]" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t.supabaseNotConfiguredTitle}</p>
                  <p className="mt-0.5 text-[#7A5320]">{t.supabaseNotConfiguredBody}</p>
                </div>
              </div>
            )}

            {/* Form error banner */}
            {formError && (
              <div
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-800"
                role="alert"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            {/* Form success banner */}
            {formMessage && (
              <div
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#B8E1C9] bg-[#EDF8F1] px-3.5 py-2.5 text-xs leading-relaxed text-[#145537]"
                role="status"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#176B45]" aria-hidden="true" />
                <span>{formMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-2" dir={textDir}>
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="mb-1 block text-xs font-semibold text-[#172B3A]"
                  >
                    {t.fullNameLabel}
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      clearError('fullName');
                    }}
                    placeholder={t.fullNamePlaceholder}
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    aria-describedby={fieldErrors.fullName ? 'err-fullname' : undefined}
                    className={`w-full rounded-xl border bg-[#FAFCFB] px-3.5 py-2 text-sm text-[#142B3B] placeholder-[#8A9BA5] transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/25 ${
                      fieldErrors.fullName
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-[#CDDCD3] focus:border-[#176B45]'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p id="err-fullname" className="mt-1 text-xs text-red-700">
                      {fieldErrors.fullName}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-identifier"
                  className="mb-1 block text-xs font-semibold text-[#172B3A]"
                >
                  {t.identifierLabel}
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    clearError('identifier');
                  }}
                  placeholder={t.identifierPlaceholder}
                  aria-invalid={Boolean(fieldErrors.identifier)}
                  aria-describedby={fieldErrors.identifier ? 'err-identifier' : undefined}
                  className={`w-full rounded-xl border bg-[#FAFCFB] px-3.5 py-2 text-sm text-[#142B3B] placeholder-[#8A9BA5] transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/25 ${
                    fieldErrors.identifier
                      ? 'border-red-400 focus:border-red-500'
                      : 'border-[#CDDCD3] focus:border-[#176B45]'
                  }`}
                />
                {fieldErrors.identifier && (
                  <p id="err-identifier" className="mt-1 text-xs text-red-700">
                    {fieldErrors.identifier}
                  </p>
                )}
              </div>

              {mode !== 'forgot' && (
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="text-xs font-semibold text-[#172B3A]"
                    >
                      {t.passwordLabel}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-semibold text-[#176B45] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
                      >
                        {t.forgotPassword}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={
                        mode === 'register' ? 'new-password' : 'current-password'
                      }
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearError('password');
                      }}
                      placeholder={t.passwordPlaceholder}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={fieldErrors.password ? 'err-password' : undefined}
                      className={`w-full rounded-xl border bg-[#FAFCFB] py-2 text-sm text-[#142B3B] placeholder-[#8A9BA5] transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/25 ${
                        isRtl ? 'pl-11 pr-3.5 text-right' : 'pl-3.5 pr-11 text-left'
                      } ${
                        fieldErrors.password
                          ? 'border-red-400 focus:border-red-500'
                          : 'border-[#CDDCD3] focus:border-[#176B45]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className={`absolute inset-y-0 flex w-10 items-center justify-center text-[#5D727D] transition hover:text-[#176B45] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] ${
                        isRtl ? 'left-0' : 'right-0'
                      }`}
                      aria-label={showPassword ? t.hidePassword : t.showPassword}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p id="err-password" className="mt-1 text-xs text-red-700">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="mb-1 block text-xs font-semibold text-[#172B3A]"
                  >
                    {t.confirmPasswordLabel}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        clearError('confirmPassword');
                      }}
                      placeholder={t.confirmPasswordPlaceholder}
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      aria-describedby={
                        fieldErrors.confirmPassword ? 'err-confirm' : undefined
                      }
                      className={`w-full rounded-xl border bg-[#FAFCFB] py-2 text-sm text-[#142B3B] placeholder-[#8A9BA5] transition focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/25 ${
                        isRtl ? 'pl-11 pr-3.5 text-right' : 'pl-3.5 pr-11 text-left'
                      } ${
                        fieldErrors.confirmPassword
                          ? 'border-red-400 focus:border-red-500'
                          : 'border-[#CDDCD3] focus:border-[#176B45]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className={`absolute inset-y-0 flex w-10 items-center justify-center text-[#5D727D] transition hover:text-[#176B45] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] ${
                        isRtl ? 'left-0' : 'right-0'
                      }`}
                      aria-label={
                        showConfirmPassword ? t.hidePassword : t.showPassword
                      }
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {fieldErrors.confirmPassword && (
                    <p id="err-confirm" className="mt-1 text-xs text-red-700">
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>
              )}

              {/* Primary CTA matching reference 1 */}
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#125637] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] focus-visible:ring-offset-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>
                      {mode === 'login'
                        ? t.signingIn
                        : mode === 'register'
                        ? t.creatingAccount
                        : t.sendingReset}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {mode === 'login'
                        ? t.signInButton
                        : mode === 'register'
                        ? t.registerButton
                        : t.resetButton}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {/* Secondary outlined action button */}
            <div className="mt-2">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="flex w-full items-center justify-center rounded-xl border border-[#176B45] bg-white/85 px-4 py-2 text-sm font-semibold text-[#142B3B] transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
                >
                  {t.createAccount}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="flex w-full items-center justify-center rounded-xl border border-[#176B45] bg-white/85 px-4 py-2 text-sm font-semibold text-[#142B3B] transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
                >
                  {t.backToSignIn}
                </button>
              )}
            </div>
          </div>

          {/* Terms footer */}
          <p
            dir={textDir}
            className="mt-3 border-t border-[#142B3B]/10 pt-2 text-center text-[10px] leading-snug text-[#3A505B]"
          >
            {t.termsNote}
          </p>
          </div>
        </main>

        {/* Bottom spacer only on mobile (desktop uses fixed top-right language selector for true vertical centering) */}
        <div className="h-2 shrink-0 lg:hidden" aria-hidden="true" />
      </div>
    </div>
  );
}
