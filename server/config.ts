import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Determine token file path:
// 1. Use FREEBOX_TOKEN_FILE env var if set (Docker/production)
// 2. Otherwise use local file relative to project root
const getTokenFilePath = (): string => {
  if (process.env.FREEBOX_TOKEN_FILE) {
    return process.env.FREEBOX_TOKEN_FILE;
  }
  // Default: .freebox_token in project root (one level up from server/)
  return path.join(__dirname, '..', '.freebox_token');
};

// Server configuration
export const config = {
  // Server
  port: parseInt(process.env.PORT || process.env.SERVER_PORT || '3001', 10),

  // Freebox API
  freebox: {
    // Default URLs - can be overridden by env vars
    // FREEBOX_HOST allows setting just the hostname (used by Docker)
    url: process.env.FREEBOX_URL || `https://${process.env.FREEBOX_HOST || 'mafreebox.freebox.fr'}`,
    localIp: process.env.FREEBOX_LOCAL_IP || '192.168.1.254',

    // App registration details
    appId: process.env.FREEBOX_APP_ID || 'fr.freeboxos.dashboard',
    appName: process.env.FREEBOX_APP_NAME || 'Freebox Dashboard',
    appVersion: process.env.FREEBOX_APP_VERSION || '1.0.0',
    deviceName: process.env.FREEBOX_DEVICE_NAME || 'Dashboard Web App',

    // API version - v14 is used as default for broader compatibility
    // v14: Supported by all current models (Ultra, Delta, Pop, Revolution, Mini 4K)
    // v15: Latest version with pagination support for file listing
    // Can be overridden via FREEBOX_API_VERSION env var
    apiVersion: process.env.FREEBOX_API_VERSION || 'v14',

    // Timeouts
    requestTimeout: 10000,

    // Token storage file path (absolute path for Docker compatibility)
    tokenFile: getTokenFilePath()
  }
};

// API endpoints
export const API_ENDPOINTS = {
  // API Version (no auth required)
  API_VERSION: '/api_version',

  // Auth
  LOGIN: '/login/',
  LOGIN_AUTHORIZE: '/login/authorize/',
  LOGIN_SESSION: '/login/session/',
  LOGIN_LOGOUT: '/login/logout/',

  // System
  SYSTEM: '/system/',
  SYSTEM_REBOOT: '/system/reboot/',

  // Connection
  CONNECTION: '/connection/',
  CONNECTION_CONFIG: '/connection/config/',
  CONNECTION_IPV6: '/connection/ipv6/config/',
  CONNECTION_LOGS: '/connection/logs/',
  CONNECTION_XDSL: '/connection/xdsl/',
  CONNECTION_FTTH: '/connection/ftth/',

  // RRD (monitoring data)
  RRD: '/rrd/',

  // WiFi
  WIFI_CONFIG: '/wifi/config/',
  WIFI_AP: '/wifi/ap/',
  WIFI_BSS: '/wifi/bss/',
  WIFI_STATIONS: '/wifi/stations/',
  WIFI_MAC_FILTER: '/wifi/mac_filter/',
  WIFI_PLANNING: '/wifi/planning/',
  WIFI_WPS: '/wifi/wps/',
  WIFI_TEMP_DISABLE: '/wifi/temp_disable/',  // v13.0 - Temporarily disable WiFi
  WIFI_CUSTOM_KEY: '/wifi/custom_key/',      // v14.0 - Guest network configuration
  WIFI_MLO_CONFIG: '/wifi/mlo/config/',      // v14.0 - Multi Link Operation (WiFi 7)

  // LAN
  LAN_CONFIG: '/lan/config/',
  LAN_BROWSER: '/lan/browser/interfaces/',
  LAN_WOL: '/lan/wol/',
  REPEATER: '/repeater/',

  // DHCP
  DHCP_CONFIG: '/dhcp/config/',
  DHCP_STATIC_LEASES: '/dhcp/static_lease/',
  DHCP_DYNAMIC_LEASES: '/dhcp/dynamic_lease/',

  // Downloads
  DOWNLOADS: '/downloads/',
  DOWNLOADS_STATS: '/downloads/stats/',
  DOWNLOADS_ADD: '/downloads/add/',
  DOWNLOADS_CONFIG: '/downloads/config/',

  // File System
  FS_LIST: '/fs/ls/',
  FS_INFO: '/fs/info/',
  FS_MKDIR: '/fs/mkdir/',
  FS_RENAME: '/fs/rename/',
  FS_REMOVE: '/fs/rm/',
  FS_COPY: '/fs/cp/',
  FS_MOVE: '/fs/mv/',
  FS_HASH: '/fs/hash/',
  FS_DOWNLOAD: '/dl/',

  // Storage
  STORAGE_DISK: '/storage/disk/',
  STORAGE_PARTITION: '/storage/partition/',
  STORAGE_CONFIG: '/storage/config/',

  // Shares
  SHARE_LINK: '/share_link/',

  // Phone / Calls
  CALL_LOG: '/call/log/',
  CALL_LOG_DELETE: '/call/log/delete_all/',
  CALL_LOG_MARK_READ: '/call/log/mark_all_as_read/',

  // Contacts
  CONTACTS: '/contact/',
  CONTACTS_NUMBERS: '/number/',

  // PVR (TV Recording)
  PVR_CONFIG: '/pvr/config/',
  PVR_PROGRAMMED: '/pvr/programmed/',
  PVR_FINISHED: '/pvr/finished/',
  PVR_MEDIA: '/pvr/media/',

  // TV
  TV_CHANNELS: '/tv/channels/',
  TV_BOUQUETS: '/tv/bouquets/',
  TV_EPG_BY_TIME: '/tv/epg/by_time/',

  // Parental Control
  PARENTAL_CONFIG: '/parental/config/',
  PARENTAL_FILTER: '/parental/filter/',

  // Profiles (Network Access)
  PROFILE: '/profile/',
  PROFILE_NETWORK_CONTROL: '/network_control/',

  // VPN Server
  VPN_SERVER_CONFIG: '/vpn/config/',
  VPN_SERVER_USERS: '/vpn/user/',
  VPN_SERVER_CONNECTIONS: '/vpn/connection/',
  VPN_SERVER_IP_POOL: '/vpn/ip_pool/',

  // VPN Client
  VPN_CLIENT_CONFIG: '/vpn_client/config/',
  VPN_CLIENT_CONFIGS: '/vpn_client/',
  VPN_CLIENT_STATUS: '/vpn_client/status/',

  // FTP
  FTP_CONFIG: '/ftp/config/',

  // NAT / Port Forwarding
  NAT_DMZCONFIG: '/fw/dmz/',
  NAT_PORT_FORWARDING: '/fw/redir/',
  NAT_INCOMING: '/fw/incoming/',

  // UPnP IGD
  UPNP_IGD_CONFIG: '/upnpigd/config/',
  UPNP_IGD_REDIRECTIONS: '/upnpigd/redir/',

  // LCD Display
  LCD_CONFIG: '/lcd/config/',

  // Freeplug
  FREEPLUG: '/freeplug/',

  // Switch (ports)
  SWITCH_STATUS: '/switch/status/',
  SWITCH_PORT: '/switch/port/',

  // VM (may not be available on all models)
  VM: '/vm/',
  VM_INFO: '/vm/info/',
  VM_DISTROS: '/vm/distros/',

  // AirMedia
  AIRMEDIA_CONFIG: '/airmedia/config/',
  AIRMEDIA_RECEIVERS: '/airmedia/receivers/',

  // Notifications
  NOTIFICATIONS: '/notifications/'
};