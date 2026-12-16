import React from 'react';
import {
  Smartphone,
  Tablet,
  Laptop,
  Monitor,
  Tv,
  Gamepad2,
  Speaker,
  Cctv,
  Blinds,
  Printer,
  Bot,
  Zap,
  Lightbulb,
  Plug,
  Thermometer,
  HardDrive,
  Network,
  Radio,
  Car,
  Cpu,
  Globe,
} from 'lucide-react';
import type { DeviceType } from '../../types';

export interface DeviceTypeIconProps {
  type: DeviceType;
  isRepeater?: boolean;
  active?: boolean;
  size?: number;
  className?: string;
  colored?: boolean;
}

function getColorClass(effectiveType: DeviceType, active: boolean, colored: boolean): string {
  if (!active) return 'text-gray-600';
  if (!colored) return 'text-gray-300';

  switch (effectiveType) {
    case 'console':    return 'text-indigo-400';
    case 'speaker':    return 'text-pink-400';
    case 'camera':     return 'text-sky-400';
    case 'shutter':    return 'text-amber-400';
    case 'printer':    return 'text-cyan-400';
    case 'vacuum':     return 'text-teal-400';
    case 'energy':     return 'text-yellow-400';
    case 'light':      return 'text-yellow-300';
    case 'plug':       return 'text-orange-400';
    case 'thermostat': return 'text-rose-400';
    case 'nas':        return 'text-emerald-400';
    case 'network':    return 'text-cyan-300';
    case 'repeater':   return 'text-violet-400';
    case 'iot':        return 'text-slate-300';
    default:           return 'text-gray-200';
  }
}

export const DeviceTypeIcon: React.FC<DeviceTypeIconProps> = ({
  type,
  isRepeater = false,
  active = true,
  size,
  className = '',
  colored = true,
}) => {
  const effectiveType: DeviceType = isRepeater ? 'repeater' : type;
  const colorClass = getColorClass(effectiveType, active, colored);
  const combinedClassName = [colorClass, className].filter(Boolean).join(' ');
  const iconProps = {
    ...(size !== undefined ? { size } : {}),
    className: combinedClassName,
  };

  switch (effectiveType) {
    case 'phone':      return <Smartphone {...iconProps} />;
    case 'tablet':     return <Tablet {...iconProps} />;
    case 'laptop':     return <Laptop {...iconProps} />;
    case 'desktop':    return <Monitor {...iconProps} />;
    case 'tv':         return <Tv {...iconProps} />;
    case 'console':    return <Gamepad2 {...iconProps} />;
    case 'speaker':    return <Speaker {...iconProps} />;
    case 'camera':     return <Cctv {...iconProps} />;
    case 'shutter':    return <Blinds {...iconProps} />;
    case 'printer':    return <Printer {...iconProps} />;
    case 'vacuum':     return <Bot {...iconProps} />;
    case 'energy':     return <Zap {...iconProps} />;
    case 'light':      return <Lightbulb {...iconProps} />;
    case 'plug':       return <Plug {...iconProps} />;
    case 'thermostat': return <Thermometer {...iconProps} />;
    case 'nas':        return <HardDrive {...iconProps} />;
    case 'network':    return <Network {...iconProps} />;
    case 'repeater':   return <Radio {...iconProps} />;
    case 'car':        return <Car {...iconProps} />;
    case 'iot':        return <Cpu {...iconProps} />;
    case 'other':
    default:           return <Globe {...iconProps} />;
  }
};
