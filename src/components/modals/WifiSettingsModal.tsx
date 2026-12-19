import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Shield, Clock, Wifi, Loader2, Check, AlertTriangle, Save, Plus, Trash2, ExternalLink, Timer, Users, Link2 } from 'lucide-react';
import { api } from '../../api/client';
import { API_ROUTES } from '../../utils/constants';
import { useAuthStore } from '../../stores/authStore';
import { useSystemStore } from '../../stores';
import { getPermissionErrorMessage, getFreeboxSettingsUrl } from '../../utils/permissions';
import { useWifiStore } from '../../stores/wifiStore';
import { useTranslation } from '../../i18n';

interface WifiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'filter' | 'planning' | 'wps' | 'temp-disable' | 'guest' | 'mlo';
}

type TabType = 'filter' | 'planning' | 'wps' | 'temp-disable' | 'guest' | 'mlo';

interface MacFilterRule {
  mac: string;
  comment?: string;
  type?: 'whitelist' | 'blacklist';
}

interface WifiPlanning {
  enabled: boolean;
  // 24x7 grid: each bit represents 1 hour slot
  // planning is a hex string representing 168 bits (21 bytes)
  planning?: string;
}

// Days of the week in French (starting from Monday for display)
const DAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
// Hours for display
const HOURS = Array.from({ length: 24 }, (_, i) => i);

// Convert hex string to boolean grid (7 days x 24 hours)
const hexToGrid = (hexString: string | undefined): boolean[][] => {
  const grid: boolean[][] = Array.from({ length: 7 }, () => Array(24).fill(true));

  if (!hexString) return grid;

  try {
    // Convert hex to binary string
    let binary = '';
    for (let i = 0; i < hexString.length; i++) {
      const byte = parseInt(hexString[i], 16);
      binary += byte.toString(2).padStart(4, '0');
    }

    // Fill grid from binary (168 bits = 7 days * 24 hours)
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        const bitIndex = day * 24 + hour;
        if (bitIndex < binary.length) {
          grid[day][hour] = binary[bitIndex] === '1';
        }
      }
    }
  } catch {
    // Return default grid on error
  }

  return grid;
};

// Convert boolean grid back to hex string
const gridToHex = (grid: boolean[][]): string => {
  let binary = '';

  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      binary += grid[day]?.[hour] ? '1' : '0';
    }
  }

  // Pad to 168 bits (42 hex chars)
  while (binary.length < 168) {
    binary += '1';
  }

  // Convert binary to hex
  let hex = '';
  for (let i = 0; i < binary.length; i += 4) {
    const nibble = binary.substring(i, i + 4);
    hex += parseInt(nibble, 2).toString(16);
  }

  return hex;
};

export const WifiSettingsModal: React.FC<WifiSettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'filter'
}) => {
  const { t } = useTranslation();
  const daysShort = [0, 1, 2, 3, 4, 5, 6].map((i) => t(`daysShort.${i}`));
  // Get permissions from auth store
  const { permissions, freeboxUrl } = useAuthStore();
  const hasSettingsPermission = permissions.settings === true;

  // Get system info to check model (MLO only available on Ultra/v9)
  const { info: systemInfo } = useSystemStore();
  // Ultra is fbxgw9 (v9) - check board_name (fbxgw9r) or box_model_name (Freebox v9)
  const isUltraModel =
    systemInfo?.board_name?.toLowerCase().includes('fbxgw9') ||
    systemInfo?.box_model_name?.toLowerCase().includes('v9') ||
    systemInfo?.box_model_name?.toLowerCase().includes('ultra');

  // Get WiFi store for v13/v14 features
  const {
    tempDisableStatus,
    guestConfig,
    mloConfig,
    fetchTempDisableStatus,
    setTempDisable,
    cancelTempDisable,
    fetchGuestConfig,
    updateGuestConfig,
    fetchMloConfig,
    updateMloConfig
  } = useWifiStore();

  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // MAC Filter state
  const [macFilterRules, setMacFilterRules] = useState<MacFilterRule[]>([]);
  const [macFilterEnabled, setMacFilterEnabled] = useState(false);
  const [macFilterMode, setMacFilterMode] = useState<'whitelist' | 'blacklist'>('blacklist');
  const [newMacAddress, setNewMacAddress] = useState('');
  const [newMacComment, setNewMacComment] = useState('');
  const [savingMacFilter, setSavingMacFilter] = useState(false);

  // Planning state
  const [planning, setPlanning] = useState<WifiPlanning | null>(null);
  const [planningGrid, setPlanningGrid] = useState<boolean[][]>(() =>
    Array.from({ length: 7 }, () => Array(24).fill(true))
  );
  const [planningModified, setPlanningModified] = useState(false);
  const [savingPlanning, setSavingPlanning] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // v13+ Temp Disable state
  const [tempDisableDuration, setTempDisableDuration] = useState(30); // minutes
  const [countdown, setCountdown] = useState<number | null>(null);
  const countdownRef = useRef<NodeJS.Timeout | null>(null);

  // v14+ Guest Network state
  const [guestSsid, setGuestSsid] = useState('');
  const [guestKey, setGuestKey] = useState('');
  const [savingGuest, setSavingGuest] = useState(false);

  // v14+ MLO state
  const [savingMlo, setSavingMlo] = useState(false);


  // Fetch data when modal opens
  useEffect(() => {
    if (isOpen) {
      if (activeTab === 'filter') fetchMacFilter();
      if (activeTab === 'planning') fetchPlanning();
      if (activeTab === 'temp-disable') fetchTempDisableStatus();
      if (activeTab === 'guest') fetchGuestConfig();
      if (activeTab === 'mlo') fetchMloConfig();
    }
  }, [isOpen, activeTab, fetchTempDisableStatus, fetchGuestConfig, fetchMloConfig]);

  // Sync guest config to local state
  useEffect(() => {
    if (guestConfig) {
      setGuestSsid(guestConfig.ssid || '');
      setGuestKey(guestConfig.key || '');
    }
  }, [guestConfig]);

  // Countdown timer for temp disable
  useEffect(() => {
    if (tempDisableStatus?.enabled && tempDisableStatus.remaining_time && tempDisableStatus.remaining_time > 0) {
      setCountdown(tempDisableStatus.remaining_time);
    } else {
      setCountdown(null);
    }
  }, [tempDisableStatus]);

  // Countdown interval
  useEffect(() => {
    if (countdown !== null && countdown > 0) {
      countdownRef.current = setInterval(() => {
        setCountdown(prev => {
          if (prev === null || prev <= 1) {
            if (countdownRef.current) clearInterval(countdownRef.current);
            fetchTempDisableStatus();
            return null;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, [countdown, fetchTempDisableStatus]);

  // Format countdown display
  const formatCountdown = useCallback((seconds: number): string => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`;
    if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
    return `${s}s`;
  }, []);

  // Handle temp disable
  const handleTempDisable = async () => {
    setLoading(true);
    const success = await setTempDisable(tempDisableDuration * 60);
    if (success) {
      setSuccessMessage(t('modals.wifi.tempDisabledMsg'));
      setTimeout(() => setSuccessMessage(null), 3000);
    }
    setLoading(false);
  };

  // Handle cancel temp disable
  const handleCancelTempDisable = async () => {
    setLoading(true);
    const success = await cancelTempDisable();
    if (success) {
      setSuccessMessage(t('modals.wifi.tempCancelMsg'));
      setTimeout(() => setSuccessMessage(null), 3000);
    }
    setLoading(false);
  };

  // Handle guest config save
  const handleSaveGuestConfig = async () => {
    setSavingGuest(true);
    const success = await updateGuestConfig({
      ssid: guestSsid,
      key: guestKey
    });
    if (success) {
      setSuccessMessage(t('modals.wifi.guestSaved'));
      setTimeout(() => setSuccessMessage(null), 3000);
    }
    setSavingGuest(false);
  };

  // Handle MLO toggle
  const handleToggleMlo = async (enabled: boolean) => {
    setSavingMlo(true);
    const success = await updateMloConfig({ enabled });
    if (success) {
      setSuccessMessage(t('modals.wifi.mloState', { state: enabled ? t('common.enabled') : t('common.disabled') }));
      setTimeout(() => setSuccessMessage(null), 3000);
    }
    setSavingMlo(false);
  };

  const fetchMacFilter = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<{ enabled: boolean; rules?: MacFilterRule[] }>(API_ROUTES.WIFI_MAC_FILTER);
      if (response.success && response.result) {
        setMacFilterEnabled(response.result.enabled);
        setMacFilterRules(response.result.rules || []);
      } else {
        // Silently fail - may not be available
        setMacFilterEnabled(false);
        setMacFilterRules([]);
      }
    } catch {
      // Silently fail
      setMacFilterEnabled(false);
      setMacFilterRules([]);
    }
    setLoading(false);
  };

  const fetchPlanning = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<WifiPlanning>(API_ROUTES.WIFI_PLANNING);
      if (response.success && response.result) {
        setPlanning(response.result);
        // Parse planning string to grid
        if (response.result.planning) {
          setPlanningGrid(hexToGrid(response.result.planning));
        }
        setPlanningModified(false);
      } else {
        setPlanning({ enabled: false });
      }
    } catch {
      setPlanning({ enabled: false });
    }
    setLoading(false);
  };

  const togglePlanningEnabled = async (enabled: boolean) => {
    if (!planning) return;
    setSavingPlanning(true);
    setError(null);
    try {
      const response = await api.put<WifiPlanning>(API_ROUTES.WIFI_PLANNING, {
        ...planning,
        enabled
      });
      if (response.success && response.result) {
        setPlanning(response.result);
        setSuccessMessage(t('modals.wifi.planningState', { state: enabled ? t('common.enabled') : t('common.disabled') }));
        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setError(response.error?.message || t('modals.nat.updateError'));
      }
    } catch {
      setError(t('modals.nat.updateError'));
    }
    setSavingPlanning(false);
  };

  const toggleGridCell = (day: number, hour: number) => {
    setPlanningGrid(prev => {
      const newGrid = prev.map(row => [...row]);
      newGrid[day][hour] = !newGrid[day][hour];
      return newGrid;
    });
    setPlanningModified(true);
  };

  const toggleRow = (day: number) => {
    setPlanningGrid(prev => {
      const newGrid = prev.map(row => [...row]);
      const allEnabled = newGrid[day].every(v => v);
      newGrid[day] = newGrid[day].map(() => !allEnabled);
      return newGrid;
    });
    setPlanningModified(true);
  };

  const toggleColumn = (hour: number) => {
    setPlanningGrid(prev => {
      const newGrid = prev.map(row => [...row]);
      const allEnabled = newGrid.every(row => row[hour]);
      for (let d = 0; d < 7; d++) {
        newGrid[d][hour] = !allEnabled;
      }
      return newGrid;
    });
    setPlanningModified(true);
  };

  const savePlanning = async () => {
    if (!planning) return;
    setSavingPlanning(true);
    setError(null);
    try {
      const planningHex = gridToHex(planningGrid);
      const response = await api.put<WifiPlanning>(API_ROUTES.WIFI_PLANNING, {
        ...planning,
        planning: planningHex
      });
      if (response.success && response.result) {
        setPlanning(response.result);
        setPlanningModified(false);
        setSuccessMessage(t('modals.wifi.planningSaved'));
        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setError(response.error?.message || t('modals.wifi.saveError'));
      }
    } catch {
      setError(t('modals.wifi.saveError'));
    }
    setSavingPlanning(false);
  };

  const setAllGrid = (enabled: boolean) => {
    setPlanningGrid(Array.from({ length: 7 }, () => Array(24).fill(enabled)));
    setPlanningModified(true);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[#151515] w-full max-w-2xl rounded-2xl border border-gray-800 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-800 bg-[#1a1a1a]">
          <div>
            <h2 className="text-xl font-bold text-white">{t('modals.wifi.title')}</h2>
            <p className="text-sm text-gray-500 mt-1">{t('modals.wifi.subtitle')}</p>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-800 rounded-lg text-gray-400 hover:text-white transition-colors"
          >
            <X size={24} />
          </button>
        </div>

        {/* Tabs - scrollable on mobile */}
        <div className="flex border-b border-gray-800 bg-[#1a1a1a] overflow-x-auto">
          <button
            onClick={() => setActiveTab('temp-disable')}
            className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'temp-disable'
                ? 'text-red-400 border-b-2 border-red-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Timer size={16} />
            {t('modals.wifi.tabPause')}
          </button>
          <button
            onClick={() => setActiveTab('guest')}
            className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'guest'
                ? 'text-purple-400 border-b-2 border-purple-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Users size={16} />
            {t('modals.wifi.tabGuest')}
          </button>
          {/* MLO tab - only visible on Freebox Ultra (WiFi 7) */}
          {isUltraModel && (
            <button
              onClick={() => setActiveTab('mlo')}
              className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'mlo'
                  ? 'text-cyan-400 border-b-2 border-cyan-400'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <Link2 size={16} />
              MLO
            </button>
          )}
          <button
            onClick={() => setActiveTab('filter')}
            className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'filter'
                ? 'text-blue-400 border-b-2 border-blue-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Shield size={16} />
            {t('modals.wifi.tabFilter')}
          </button>
          <button
            onClick={() => setActiveTab('planning')}
            className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'planning'
                ? 'text-emerald-400 border-b-2 border-emerald-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Clock size={16} />
            {t('modals.wifi.tabPlanning')}
          </button>
          <button
            onClick={() => setActiveTab('wps')}
            className={`px-4 py-3 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
              activeTab === 'wps'
                ? 'text-orange-400 border-b-2 border-orange-400'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Wifi size={16} />
            WPS
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          {/* Permission warning */}
          {!hasSettingsPermission && (
            <div className="mb-4 p-4 bg-amber-900/20 border border-amber-700/50 rounded-xl">
              <div className="flex items-start gap-3">
                <AlertTriangle className="text-amber-400 flex-shrink-0 mt-0.5" size={20} />
                <div className="flex-1">
                  <p className="text-amber-400 text-sm">{getPermissionErrorMessage('settings')}</p>
                  <a
                    href={getFreeboxSettingsUrl(freeboxUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-2 text-amber-300 hover:text-amber-200 text-sm underline"
                  >
                    {t('common.openSettings')}
                    <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 bg-red-900/30 border border-red-700 rounded-lg text-red-400 text-sm flex items-center gap-2">
              <AlertTriangle size={16} />
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={32} className="text-blue-400 animate-spin" />
            </div>
          ) : (
            <>
              {/* Temp Disable Tab (v13+) */}
              {activeTab === 'temp-disable' && (
                <div className="space-y-4">
                  {/* Status card */}
                  <div className="p-6 bg-[#1a1a1a] rounded-xl border border-gray-800 text-center">
                    <div className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-4 ${
                      countdown !== null ? 'bg-red-500/20' : 'bg-gray-800'
                    }`}>
                      <Timer size={40} className={countdown !== null ? 'text-red-400' : 'text-gray-400'} />
                    </div>

                    {countdown !== null ? (
                      <>
                        <h3 className="text-lg font-medium text-red-400 mb-2">
                          {t('modals.wifi.tempDisabledMsg')}
                        </h3>
                        <div className="text-4xl font-bold text-white mb-4 font-mono">
                          {formatCountdown(countdown)}
                        </div>
                        <button
                          onClick={handleCancelTempDisable}
                          className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-medium transition-colors"
                        >
                          {t('modals.wifi.enableNow')}
                        </button>
                      </>
                    ) : (
                      <>
                        <h3 className="text-lg font-medium text-white mb-2">
                          {t('modals.wifi.tempDisableTitle')}
                        </h3>
                        <p className="text-sm text-gray-500 mb-6">
                          {t('modals.wifi.tempDisableDesc')}
                        </p>

                        {/* Duration selector */}
                        <div className="flex items-center justify-center gap-4 mb-6">
                          <label className="text-sm text-gray-400">{t('modals.wifi.durationLabel')}</label>
                          <select
                            value={tempDisableDuration}
                            onChange={(e) => setTempDisableDuration(parseInt(e.target.value))}
                            className="px-4 py-2 bg-[#252525] border border-gray-700 rounded-lg text-white focus:outline-none focus:border-red-500"
                          >
                            <option value={5}>{t('modals.wifi.min5')}</option>
                            <option value={15}>{t('modals.wifi.min15')}</option>
                            <option value={30}>{t('modals.wifi.min30')}</option>
                            <option value={60}>{t('modals.wifi.h1')}</option>
                            <option value={120}>{t('modals.wifi.h2')}</option>
                            <option value={240}>{t('modals.wifi.h4')}</option>
                            <option value={480}>{t('modals.wifi.h8')}</option>
                          </select>
                        </div>

                        <button
                          onClick={handleTempDisable}
                          className="px-6 py-3 bg-red-600 hover:bg-red-500 text-white rounded-lg font-medium transition-colors"
                        >
                          {t('modals.wifi.disableWifi')}
                        </button>
                      </>
                    )}
                  </div>

                  {/* Success message */}
                  {successMessage && (
                    <div className="p-3 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-400 text-sm flex items-center gap-2">
                      <Check size={16} />
                      {successMessage}
                    </div>
                  )}

                  {/* Info */}
                  <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg">
                    <p className="text-xs text-blue-400">
                      <strong>{t('modals.wifi.tipLabel')}</strong> {t('modals.wifi.tempTip')}
                    </p>
                  </div>
                </div>
              )}

              {/* Guest Network Tab (v14+) */}
              {activeTab === 'guest' && (
                <div className="space-y-4">
                  {/* Header with toggle */}
                  <div className="flex items-center justify-between p-4 bg-[#1a1a1a] rounded-xl border border-gray-800">
                    <div>
                      <h3 className="text-white font-medium">{t('modals.wifi.guestTitle')}</h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {t('modals.wifi.guestDesc')}
                      </p>
                    </div>
                    <div className={`px-3 py-1 rounded-full text-xs font-medium ${
                      guestConfig?.enabled
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-gray-700 text-gray-400'
                    }`}>
                      {guestConfig?.enabled ? t('common.enabled') : t('common.disabled')}
                    </div>
                  </div>

                  {/* Success message */}
                  {successMessage && (
                    <div className="p-3 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-400 text-sm flex items-center gap-2">
                      <Check size={16} />
                      {successMessage}
                    </div>
                  )}

                  {/* Config form */}
                  <div className="p-4 bg-[#1a1a1a] rounded-xl border border-gray-800 space-y-4">
                    <div>
                      <label className="text-xs text-gray-500 mb-1 block">{t('modals.wifi.ssidLabel')}</label>
                      <input
                        type="text"
                        placeholder={t('modals.wifi.ssidPlaceholder')}
                        value={guestSsid}
                        onChange={(e) => setGuestSsid(e.target.value)}
                        className="w-full px-3 py-2 bg-[#252525] border border-gray-700 rounded-lg text-white text-sm placeholder-gray-600 focus:outline-none focus:border-purple-500"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-gray-500 mb-1 block">{t('widgets.wifi.passwordLabel')}</label>
                      <input
                        type="text"
                        placeholder={t('modals.wifi.passwordPlaceholder')}
                        value={guestKey}
                        onChange={(e) => setGuestKey(e.target.value)}
                        className="w-full px-3 py-2 bg-[#252525] border border-gray-700 rounded-lg text-white text-sm font-mono placeholder-gray-600 focus:outline-none focus:border-purple-500"
                      />
                      {guestKey.length > 0 && guestKey.length < 8 && (
                        <p className="text-xs text-orange-400 mt-1">{t('widgets.wifi.passwordMinLength')}</p>
                      )}
                    </div>
                    <button
                      onClick={handleSaveGuestConfig}
                      disabled={savingGuest || (guestKey.length > 0 && guestKey.length < 8)}
                      className="w-full px-4 py-3 bg-purple-600 hover:bg-purple-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
                    >
                      {savingGuest ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <Save size={18} />
                      )}
                      {t('common.save')}
                    </button>
                  </div>

                  {/* Info */}
                  <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg">
                    <p className="text-xs text-blue-400">
                      <strong>{t('modals.reboot.noteLabel')}</strong> {t('modals.wifi.guestNote')}
                    </p>
                  </div>
                </div>
              )}

              {/* MLO Tab (v14+ WiFi 7) - Only for Freebox Ultra */}
              {activeTab === 'mlo' && isUltraModel && (
                <div className="space-y-4">
                  {/* Header */}
                  <div className="p-6 bg-[#1a1a1a] rounded-xl border border-gray-800 text-center">
                    <div className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-4 ${
                      mloConfig?.enabled ? 'bg-cyan-500/20' : 'bg-gray-800'
                    }`}>
                      <Link2 size={40} className={mloConfig?.enabled ? 'text-cyan-400' : 'text-gray-400'} />
                    </div>

                    <h3 className="text-lg font-medium text-white mb-2">
                      Multi-Link Operation (MLO)
                    </h3>
                    <p className="text-sm text-gray-500 mb-6">
                      {t('modals.wifi.mloDesc')}
                    </p>

                    {/* Success message */}
                    {successMessage && (
                      <div className="mb-4 p-3 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-400 text-sm flex items-center justify-center gap-2">
                        <Check size={16} />
                        {successMessage}
                      </div>
                    )}

                    {/* Toggle */}
                    <button
                      onClick={() => handleToggleMlo(!mloConfig?.enabled)}
                      disabled={savingMlo}
                      className={`px-8 py-3 rounded-lg font-medium transition-colors ${
                        mloConfig?.enabled
                          ? 'bg-red-600 hover:bg-red-500 text-white'
                          : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                      }`}
                    >
                      {savingMlo ? (
                        <Loader2 size={18} className="animate-spin mx-auto" />
                      ) : mloConfig?.enabled ? (
                        t('modals.wifi.mloDisable')
                      ) : (
                        t('modals.wifi.mloEnable')
                      )}
                    </button>
                  </div>

                  {/* Info */}
                  <div className="p-4 bg-cyan-900/20 border border-cyan-700/50 rounded-lg">
                    <p className="text-xs text-cyan-400">
                      <strong>{t('modals.wifi.mloWifi7Title')}</strong> {t('modals.wifi.mloWifi7Desc')}
                    </p>
                  </div>

                  <div className="p-4 bg-yellow-900/20 border border-yellow-700/50 rounded-lg">
                    <p className="text-xs text-yellow-400">
                      <strong>{t('modals.wifi.mloCompatTitle')}</strong> {t('modals.wifi.mloCompatDesc')}
                    </p>
                  </div>
                </div>
              )}

              {/* MAC Filter Tab */}
              {activeTab === 'filter' && (
                <div className="space-y-4">
                  {/* Header with toggle */}
                  <div className="flex items-center justify-between p-4 bg-[#1a1a1a] rounded-xl border border-gray-800">
                    <div>
                      <h3 className="text-white font-medium">{t('modals.wifi.macFilterTitle')}</h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {t('modals.wifi.macFilterDesc')}
                      </p>
                    </div>
                    <div className={`px-3 py-1 rounded-full text-xs font-medium ${
                      macFilterEnabled
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-gray-700 text-gray-400'
                    }`}>
                      {macFilterEnabled ? t('common.enabled') : t('common.disabled')}
                    </div>
                  </div>

                  {/* Filter Mode */}
                  <div className="flex gap-2">
                    <button
                      onClick={() => setMacFilterMode('whitelist')}
                      className={`flex-1 px-3 py-2 rounded-lg text-sm transition-colors ${
                        macFilterMode === 'whitelist'
                          ? 'bg-emerald-600/30 text-emerald-400 border border-emerald-600'
                          : 'bg-[#1a1a1a] text-gray-400 border border-gray-800 hover:text-white'
                      }`}
                    >
                      {t('modals.wifi.whitelist')}
                    </button>
                    <button
                      onClick={() => setMacFilterMode('blacklist')}
                      className={`flex-1 px-3 py-2 rounded-lg text-sm transition-colors ${
                        macFilterMode === 'blacklist'
                          ? 'bg-red-600/30 text-red-400 border border-red-600'
                          : 'bg-[#1a1a1a] text-gray-400 border border-gray-800 hover:text-white'
                      }`}
                    >
                      {t('modals.wifi.blacklist')}
                    </button>
                  </div>

                  {/* Add new rule form */}
                  <div className="p-4 bg-[#1a1a1a] rounded-xl border border-gray-800 space-y-3">
                    <h4 className="text-sm font-medium text-white">{t('modals.wifi.addRule')}</h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={t('modals.wifi.macPlaceholder')}
                        value={newMacAddress}
                        onChange={(e) => setNewMacAddress(e.target.value.toUpperCase())}
                        className="flex-1 px-3 py-2 bg-[#252525] border border-gray-700 rounded-lg text-white text-sm font-mono placeholder-gray-600 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={t('modals.nat.commentOpt')}
                        value={newMacComment}
                        onChange={(e) => setNewMacComment(e.target.value)}
                        className="flex-1 px-3 py-2 bg-[#252525] border border-gray-700 rounded-lg text-white text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        onClick={() => {
                          if (newMacAddress.match(/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/)) {
                            setMacFilterRules(prev => [...prev, { mac: newMacAddress, comment: newMacComment || undefined, type: macFilterMode }]);
                            setNewMacAddress('');
                            setNewMacComment('');
                            setSuccessMessage(t('modals.wifi.ruleAddedUnsaved'));
                            setTimeout(() => setSuccessMessage(null), 2000);
                          } else {
                            setError(t('modals.wifi.invalidMac'));
                          }
                        }}
                        disabled={!newMacAddress || savingMacFilter}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
                      >
                        <Plus size={16} />
                        {t('common.add')}
                      </button>
                    </div>
                  </div>

                  {/* Success message */}
                  {successMessage && activeTab === 'filter' && (
                    <div className="p-3 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-400 text-sm flex items-center gap-2">
                      <Check size={16} />
                      {successMessage}
                    </div>
                  )}

                  {/* Rules list */}
                  {macFilterRules.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm text-gray-400">{t('modals.wifi.rulesCount', { count: macFilterRules.length })}</h4>
                      {macFilterRules.map((rule, i) => (
                        <div key={i} className="flex items-center justify-between p-3 bg-[#1a1a1a] rounded-lg border border-gray-800 group">
                          <div className="flex items-center gap-3">
                            <div className={`w-2 h-2 rounded-full ${
                              rule.type === 'whitelist' ? 'bg-emerald-500' : 'bg-red-500'
                            }`} />
                            <div>
                              <span className="font-mono text-sm text-white">{rule.mac}</span>
                              {rule.comment && (
                                <p className="text-xs text-gray-500 mt-0.5">{rule.comment}</p>
                              )}
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              setMacFilterRules(prev => prev.filter((_, idx) => idx !== i));
                              setSuccessMessage(t('modals.wifi.ruleDeletedUnsaved'));
                              setTimeout(() => setSuccessMessage(null), 2000);
                            }}
                            className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors opacity-0 group-hover:opacity-100"
                            title={t('common.delete')}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-6 text-gray-500">
                      <Shield size={32} className="mx-auto mb-2 opacity-50" />
                      <p className="text-sm">{t('modals.wifi.noRules')}</p>
                    </div>
                  )}

                  {/* Info */}
                  <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg">
                    <p className="text-xs text-blue-400">
                      <strong>{t('modals.reboot.noteLabel')}</strong> {t('modals.wifi.macFilterNote')}
                    </p>
                  </div>
                </div>
              )}

              {/* Planning Tab */}
              {activeTab === 'planning' && (
                <div className="space-y-4">
                  {/* Header with toggle */}
                  <div className="flex items-center justify-between p-4 bg-[#1a1a1a] rounded-xl border border-gray-800">
                    <div>
                      <h3 className="text-white font-medium">{t('modals.wifi.planningTitle')}</h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {t('modals.wifi.planningDesc')}
                      </p>
                    </div>
                    <button
                      onClick={() => togglePlanningEnabled(!planning?.enabled)}
                      disabled={savingPlanning}
                      className={`relative w-12 h-6 rounded-full transition-colors ${
                        planning?.enabled ? 'bg-emerald-500' : 'bg-gray-700'
                      }`}
                    >
                      <div className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${
                        planning?.enabled ? 'translate-x-6' : 'translate-x-0'
                      }`} />
                    </button>
                  </div>

                  {/* Success message */}
                  {successMessage && (
                    <div className="p-3 bg-emerald-900/30 border border-emerald-700 rounded-lg text-emerald-400 text-sm flex items-center gap-2">
                      <Check size={16} />
                      {successMessage}
                    </div>
                  )}

                  {/* Quick actions */}
                  <div className="flex gap-2">
                    <button
                      onClick={() => setAllGrid(true)}
                      className="flex-1 px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 rounded-lg text-sm transition-colors"
                    >
                      {t('modals.wifi.enableAll')}
                    </button>
                    <button
                      onClick={() => setAllGrid(false)}
                      className="flex-1 px-3 py-2 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-lg text-sm transition-colors"
                    >
                      {t('modals.wifi.disableAll')}
                    </button>
                  </div>

                  {/* Planning Grid */}
                  <div className="bg-[#1a1a1a] rounded-xl border border-gray-800 p-4 overflow-x-auto">
                    <div className="min-w-[600px]">
                      {/* Hours header */}
                      <div className="flex mb-1">
                        <div className="w-12 flex-shrink-0" />
                        {HOURS.map(hour => (
                          <button
                            key={hour}
                            onClick={() => toggleColumn(hour)}
                            className="flex-1 text-center text-[10px] text-gray-500 hover:text-white transition-colors py-1"
                            title={t('modals.wifi.toggleHour', { hour })}
                          >
                            {hour}
                          </button>
                        ))}
                      </div>

                      {/* Grid rows */}
                      {daysShort.map((day, dayIndex) => (
                        <div key={dayIndex} className="flex items-center mb-0.5">
                          <button
                            onClick={() => toggleRow(dayIndex)}
                            className="w-12 flex-shrink-0 text-xs text-gray-400 hover:text-white transition-colors text-left pr-2"
                            title={t('modals.wifi.toggleDay', { day })}
                          >
                            {day}
                          </button>
                          <div className="flex-1 flex gap-0.5">
                            {HOURS.map(hour => (
                              <button
                                key={hour}
                                onClick={() => toggleGridCell(dayIndex, hour)}
                                className={`flex-1 h-5 rounded-sm transition-all ${
                                  planningGrid[dayIndex]?.[hour]
                                    ? 'bg-emerald-500 hover:bg-emerald-400'
                                    : 'bg-gray-700 hover:bg-gray-600'
                                }`}
                                title={`${day} ${hour}h-${hour + 1}h: ${planningGrid[dayIndex]?.[hour] ? t('modals.wifi.wifiActive') : t('modals.wifi.wifiInactive')}`}
                              />
                            ))}
                          </div>
                        </div>
                      ))}

                      {/* Legend */}
                      <div className="flex items-center justify-end gap-4 mt-3 pt-3 border-t border-gray-800">
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <div className="w-3 h-3 rounded-sm bg-emerald-500" />
                          <span>{t('modals.wifi.wifiActive')}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <div className="w-3 h-3 rounded-sm bg-gray-700" />
                          <span>{t('modals.wifi.wifiInactive')}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Save button */}
                  {planningModified && (
                    <button
                      onClick={savePlanning}
                      disabled={savingPlanning}
                      className="w-full px-4 py-3 bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 text-white rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
                    >
                      {savingPlanning ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <Save size={18} />
                      )}
                      {t('modals.wifi.saveChanges')}
                    </button>
                  )}

                  {/* Info */}
                  <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg">
                    <p className="text-xs text-blue-400">
                      <strong>{t('modals.wifi.tipLabel')}</strong> {t('modals.wifi.planningTip')}
                    </p>
                  </div>
                </div>
              )}

              {/* WPS Tab */}
              {activeTab === 'wps' && (
                <div className="space-y-4">
                  <div className="p-6 bg-[#1a1a1a] rounded-xl border border-gray-800 text-center">
                    <div className="w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-4 bg-gray-800">
                      <Wifi size={40} className="text-gray-400" />
                    </div>

                    <h3 className="text-lg font-medium text-white mb-2">
                      Wi-Fi Protected Setup
                    </h3>

                    <p className="text-sm text-gray-500 mb-6">
                      {t('modals.wifi.wpsSubtitle')}
                    </p>

                    <div className="p-4 bg-blue-900/20 border border-blue-700/50 rounded-lg text-left mb-4">
                      <p className="text-sm text-blue-400 mb-3">
                        <strong>{t('modals.wifi.wpsHowTo')}</strong>
                      </p>
                      <ol className="text-xs text-blue-300 space-y-2 list-decimal list-inside">
                        <li>{t('modals.wifi.wpsStep1')}</li>
                        <li>{t('modals.wifi.wpsStep2')}</li>
                        <li>{t('modals.wifi.wpsStep3')}</li>
                      </ol>
                    </div>
                  </div>

                  <div className="p-4 bg-yellow-900/20 border border-yellow-700/50 rounded-lg">
                    <p className="text-xs text-yellow-400">
                      <strong>{t('modals.reboot.noteLabel')}</strong> {t('modals.wifi.wpsNote')}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};