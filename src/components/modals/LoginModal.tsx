import React, { useState } from 'react';
import { Router, Wifi, Check, X, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useTranslation } from '../../i18n';

interface LoginModalProps {
  isOpen: boolean;
}

// Check if URL is a local IP address
const isLocalIpUrl = (url: string): boolean => {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname;
    // Check for common private IP patterns
    return /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.|localhost|127\.)/.test(hostname);
  } catch {
    return false;
  }
};

// Extract IP from URL
const extractIpFromUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname;
  } catch {
    return '192.168.1.254';
  }
};

// Detect if error is "app already authorized" or auth error type
const isAuthTokenError = (error: string | null): boolean => {
  if (!error) return false;
  const lowerError = error.toLowerCase();
  return lowerError.includes('already') ||
         lowerError.includes('déjà autorisé') ||
         lowerError.includes('already_authorized') ||
         lowerError.includes('app_token') ||
         lowerError.includes('invalid_token') ||
         lowerError.includes('auth') ||
         lowerError.includes('authentification');
};

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen }) => {
  const { t } = useTranslation();
  const {
    isRegistered,
    isRegistering,
    isLoading,
    registrationStatus,
    error,
    freeboxUrl,
    register,
    login,
    setFreeboxUrl,
    clearError,
    resetToken
  } = useAuthStore();

  // Determine initial state based on saved URL
  const savedIsLocalIp = isLocalIpUrl(freeboxUrl);
  const [urlInput, setUrlInput] = useState(savedIsLocalIp ? 'https://mafreebox.freebox.fr' : freeboxUrl);
  const [useLocalIp, setUseLocalIp] = useState(savedIsLocalIp);
  const [localIp, setLocalIp] = useState(savedIsLocalIp ? extractIpFromUrl(freeboxUrl) : '192.168.1.254');
  const [isResetting, setIsResetting] = useState(false);

  if (!isOpen) return null;

  const handleConnect = async () => {
    const url = useLocalIp ? `http://${localIp}` : urlInput;
    await setFreeboxUrl(url);

    if (isRegistered) {
      await login();
    } else {
      await register();
    }
  };

  const handleReset = async () => {
    setIsResetting(true);
    await resetToken();
    setIsResetting(false);
    // Clear error and allow user to re-register
    clearError();
  };

  const getStatusMessage = () => {
    switch (registrationStatus) {
      case 'pending':
        return t('login.status.pending');
      case 'granted':
        return t('login.status.granted');
      case 'denied':
        return t('login.status.denied');
      case 'timeout':
        return t('login.status.timeout');
      default:
        return '';
    }
  };

  const getStatusIcon = () => {
    switch (registrationStatus) {
      case 'pending':
        return <Loader2 className="animate-spin text-blue-400" size={24} />;
      case 'granted':
        return <Check className="text-green-400" size={24} />;
      case 'denied':
      case 'timeout':
        return <X className="text-red-400" size={24} />;
      default:
        return null;
    }
  };

  const showResetButton = isAuthTokenError(error);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-[#121212] w-full max-w-md rounded-2xl border border-gray-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b border-gray-800 bg-[#0a0a0a] text-center">
          <div className="w-16 h-16 mx-auto mb-4 bg-[#1a1a1a] rounded-full flex items-center justify-center border border-gray-700">
            <Router size={32} className="text-gray-400" />
          </div>
          <h2 className="text-xl font-bold text-white">{t('login.title')}</h2>
          <p className="text-sm text-gray-500 mt-1">
            {isRegistered
              ? t('login.registeredSubtitle')
              : t('login.unregisteredSubtitle')
            }
          </p>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Error message with reset option */}
          {error && (
            <div className="p-3 bg-red-900/20 border border-red-800 rounded-lg">
              <div className="flex items-center gap-2 text-red-400 text-sm">
                <AlertCircle size={16} />
                <span className="flex-1">{error}</span>
                <button onClick={clearError}>
                  <X size={16} />
                </button>
              </div>
              {showResetButton && (
                <div className="mt-3 pt-3 border-t border-red-800/50">
                  <p className="text-xs text-gray-400 mb-2">
                    {t('login.tokenErrorHint')}
                  </p>
                  <button
                    onClick={handleReset}
                    disabled={isResetting}
                    className="flex items-center justify-center gap-2 w-full py-2 bg-orange-600 hover:bg-orange-700 text-white text-sm rounded-lg transition-colors disabled:opacity-50"
                  >
                    {isResetting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    {t('login.resetAndRegister')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* URL Selection */}
          <div className="space-y-3">
            <label className="text-sm text-gray-400">{t('login.addressLabel')}</label>

            {/* Tabs for URL type */}
            <div className="flex gap-2">
              <button
                onClick={() => setUseLocalIp(false)}
                className={`flex-1 py-2 px-3 rounded-lg text-sm transition-colors ${
                  !useLocalIp
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#1a1a1a] text-gray-400 hover:bg-[#252525]'
                }`}
              >
                <Wifi size={14} className="inline mr-2" />
                mafreebox.freebox.fr
              </button>
              <button
                onClick={() => setUseLocalIp(true)}
                className={`flex-1 py-2 px-3 rounded-lg text-sm transition-colors ${
                  useLocalIp
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#1a1a1a] text-gray-400 hover:bg-[#252525]'
                }`}
              >
                {t('login.localIp')}
              </button>
            </div>

            {/* URL/IP Input */}
            {useLocalIp ? (
              <input
                type="text"
                value={localIp}
                onChange={(e) => setLocalIp(e.target.value)}
                placeholder="192.168.1.254"
                className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
              />
            ) : (
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://mafreebox.freebox.fr"
                className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
              />
            )}
          </div>

          {/* Registration status */}
          {isRegistering && (
            <div className="flex flex-col items-center gap-3 p-4 bg-[#1a1a1a] rounded-lg border border-gray-700">
              {getStatusIcon()}
              <p className="text-sm text-gray-300 text-center">{getStatusMessage()}</p>
              {registrationStatus === 'pending' && (
                <p className="text-xs text-gray-500 text-center">
                  {t('login.lcdHint1')}
                  <br />
                  {t('login.lcdHint2')}
                </p>
              )}
            </div>
          )}

          {/* Connect button */}
          <button
            onClick={handleConnect}
            disabled={(isRegistering && registrationStatus === 'pending') || isLoading || isResetting}
            className={`w-full py-3 rounded-lg font-medium transition-colors ${
              (isRegistering && registrationStatus === 'pending') || isLoading || isResetting
                ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {isLoading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 size={16} className="animate-spin" />
                {t('login.connecting')}
              </span>
            ) : isRegistering && registrationStatus === 'pending' ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 size={16} className="animate-spin" />
                {t('login.waiting')}
              </span>
            ) : isRegistered ? (
              t('login.connect')
            ) : (
              t('login.register')
            )}
          </button>

          {/* Help text */}
          <p className="text-xs text-gray-500 text-center">
            {isRegistered
              ? t('login.helpRegistered')
              : t('login.helpUnregistered')}
          </p>
        </div>
      </div>
    </div>
  );
};
