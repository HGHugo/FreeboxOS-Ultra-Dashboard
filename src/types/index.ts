// Re-export all API types
export * from './api';

// UI-specific types
export interface NetworkStat {
  time: string;
  download: number;
  upload: number;
}

export type DeviceType =
  | 'phone'
  | 'tablet'
  | 'laptop'
  | 'desktop'
  | 'tv'
  | 'console'
  | 'speaker'
  | 'camera'
  | 'shutter'
  | 'printer'
  | 'vacuum'
  | 'energy'
  | 'light'
  | 'plug'
  | 'thermostat'
  | 'nas'
  | 'network'
  | 'repeater'
  | 'car'
  | 'iot'
  | 'other';

export interface Device {
  id: string;
  name: string;
  type: DeviceType;
  connection: 'ethernet' | 'wifi' | 'unknown';
  speedDown: number;
  speedUp: number;
  rateDown?: number;  // exact bytes/s (client download)
  rateUp?: number;    // exact bytes/s (client upload)
  active: boolean;
  mac?: string;
  ip?: string;
  vendor?: string;
  isRepeater?: boolean;
  repeaterId?: number;
  parentId?: string;
  accessPoint?: {
    type?: 'gateway' | 'repeater';
    mac?: string;
    uid?: string;
    band?: string;
    signal?: number;
    ssid?: string;
  };
}

export interface WifiNetwork {
  id: string;
  ssid: string;
  band: '2.4GHz' | '5GHz' | '6GHz';
  channelWidth: number;
  channel: number;
  active: boolean;
  connectedDevices: number;
  load: number;
}

export interface VM {
  id: string;
  name: string;
  os: string;
  status: 'running' | 'stopped' | 'starting' | 'stopping';
  vcpus: number;          // Number of virtual CPUs allocated
  cpuUsage: number;       // CPU usage percentage (0-100)
  ramUsage: number;       // RAM usage in GB
  ramTotal: number;       // Total RAM allocated in GB
  diskUsage: number;      // Disk usage in GB
  diskTotal: number;      // Total disk size in GB
}

export interface DownloadTask {
  id: string;
  name: string;
  size: number;
  downloaded: number;
  uploaded: number;
  progress: number;
  downloadSpeed: number;
  uploadSpeed: number;
  seeds?: number;
  peers?: number;
  eta: number;
  status: 'downloading' | 'seeding' | 'paused' | 'queued' | 'error' | 'done';
}

export interface LogEntry {
  id: string;
  timestamp: string;
  message: string;
  type: 'info' | 'warning' | 'error' | 'success';
  icon?: string;
  data?: Record<string, unknown>;
  rawTimestamp?: number;
}

export interface SpeedTestResult {
  download: number;
  upload: number;
  ping: number;
  jitter: number;
  type: string;
  timestamp: string;
}