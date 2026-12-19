import React from 'react';
import { AlertTriangle, Server, Wifi, HardDrive } from 'lucide-react';
import { useCapabilitiesStore } from '../../stores/capabilitiesStore';
import { useTranslation } from '../../i18n';

type FeatureType = 'vm' | 'wifi6ghz' | 'storage' | 'generic';

interface UnsupportedFeatureProps {
  feature: string;
  featureType?: FeatureType;
  description?: string;
  showModelName?: boolean;
  className?: string;
}

const featureIcons: Record<FeatureType, React.ElementType> = {
  vm: Server,
  wifi6ghz: Wifi,
  storage: HardDrive,
  generic: AlertTriangle
};

export const UnsupportedFeature: React.FC<UnsupportedFeatureProps> = ({
  feature,
  featureType = 'generic',
  description,
  showModelName = true,
  className = ''
}) => {
  const { t } = useTranslation();
  const { capabilities, getModelName } = useCapabilitiesStore();
  const modelName = getModelName();

  const Icon = featureIcons[featureType];

  const defaultDescriptions: Record<FeatureType, string> = {
    vm: t('ui.unsupported.vm'),
    wifi6ghz: t('ui.unsupported.wifi6ghz'),
    storage: t('ui.unsupported.storage'),
    generic: t('ui.unsupported.generic')
  };

  const displayDescription = description || defaultDescriptions[featureType];

  return (
    <div className={`flex flex-col items-center justify-center py-8 px-4 text-center ${className}`}>
      <div className="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center mb-4">
        <Icon size={32} className="text-amber-500" />
      </div>
      <h3 className="text-lg font-medium text-gray-300 mb-2">
        {t('ui.unsupportedFeature', { feature })}
      </h3>
      <p className="text-sm text-gray-500 max-w-sm">
        {displayDescription}
      </p>
      {showModelName && capabilities && (
        <p className="text-xs text-gray-600 mt-3">
          {t('ui.detectedModel')} <span className="text-gray-400">{modelName}</span>
        </p>
      )}
    </div>
  );
};

// Compact version for inline use
interface UnsupportedBadgeProps {
  feature: string;
  className?: string;
}

export const UnsupportedBadge: React.FC<UnsupportedBadgeProps> = ({
  feature,
  className = ''
}) => {
  const { t } = useTranslation();
  return (
    <div className={`inline-flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 rounded-lg border border-amber-500/20 ${className}`}>
      <AlertTriangle size={14} className="text-amber-500" />
      <span className="text-xs text-amber-400">{t('ui.unsupportedBadge', { feature })}</span>
    </div>
  );
};
