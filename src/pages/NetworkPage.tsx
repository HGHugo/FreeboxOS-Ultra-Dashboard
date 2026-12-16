import { repeaterLink, useRepeaterModal } from '../components/modals/RepeaterModal';
import React, { useEffect, useRef, useMemo, useState, useCallback } from 'react';
import {
  ChevronLeft,
  Globe,
  Wifi,
  Cable,
  Router,
  Radio,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Maximize
} from 'lucide-react';
import { useLanStore } from '../stores/lanStore';
import { useConnectionStore } from '../stores/connectionStore';
import { useCapabilitiesStore } from '../stores/capabilitiesStore';
import { usePolling } from '../hooks/usePolling';
import { DeviceTypeIcon } from '../components/ui/DeviceTypeIcon';
import { formatSpeed } from '../utils/constants';
import {
  computeNetworkLayout,
  CARD_WIDTH,
  CARD_HEIGHT,
  REPEATER_CARD_HEIGHT,
  HUB_HALF_WIDTH,
  ISP_HALF_WIDTH,
  type PositionedNode
} from '../utils/networkLayout';
import type { Device } from '../types';

interface NetworkPageProps {
  onBack: () => void;
}

// ──── Pan & Zoom constants ────
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.15;
const ZOOM_WHEEL_FACTOR = 0.001;

// ──── logo.dev integration ────
const LOGO_DEV_PUBLIC_KEY = import.meta.env.VITE_LOGO_DEV_TOKEN || '';
const logoUrl = (domain: string, light = false) =>
  LOGO_DEV_PUBLIC_KEY
    ? `https://img.logo.dev/${domain}?token=${LOGO_DEV_PUBLIC_KEY}&format=png${light ? '&theme=dark' : ''}`
    : '';

// Domains that look better with theme=light (dark logos on dark bg)
const LIGHT_THEME_DOMAINS = new Set(['apple.com', 'samsung.com']);

// Map device name / vendor / type to a logo.dev domain
function getLogoDomain(name: string, vendor?: string, type?: string): string | null {
  const lower = `${name} ${vendor || ''}`.toLowerCase();

  // ── Vendor / brand keywords → domain ──
  const BRAND_MAP: [RegExp, string][] = [
    [/apple|iphone|ipad|macbook|mac-?mini|mac-?pro|mac-?studio|imac|airpods|homepod|apple\s?tv/, 'apple.com'],
    [/samsung|galaxy/,       'samsung.com'],
    [/google|pixel|nest|chromecast/, 'google.com'],
    [/huawei/,               'huawei.com'],
    [/honor/,                'honor.com'],
    [/xiaomi|redmi|poco/,    'xiaomi.com'],
    [/oneplus/,              'oneplus.com'],
    [/sony|playstation|ps[45]/, 'sony.com'],
    [/microsoft|xbox|surface/, 'microsoft.com'],
    [/nintendo|switch/,      'nintendo.com'],
    [/raspberry|pi[0-9]/,    'raspberrypi.com'],
    [/docker/,               'docker.com'],
    [/proxmox/,              'proxmox.com'],
    [/synology/,             'synology.com'],
    [/qnap/,                 'qnap.com'],
    [/ubiquiti|unifi|usw|uap/, 'ui.com'],
    [/tp-?link|archer|deco/, 'tp-link.com'],
    [/netgear/,              'netgear.com'],
    [/asus/,                 'asus.com'],
    [/dell/,                 'dell.com'],
    [/hp\b|hewlett/,         'hp.com'],
    [/lenovo|thinkpad/,      'lenovo.com'],
    [/fujitsu/,              'fujitsu.com'],
    [/epson/,                'epson.com'],
    [/brother/,              'brother.com'],
    [/canon/,                'canon.com'],
    [/roborock/,             'roborock.com'],
    [/irobot|roomba/,        'irobot.com'],
    [/dreame/,               'dreametech.com'],
    [/aqara/,                'aqara.com'],
    [/reolink/,              'reolink.com'],
    [/hikvision/,            'hikvision.com'],
    [/ezviz/,                'ezviz.com'],
    [/eufy/,                 'eufy.com'],
    [/\bring\b/,             'ring.com'],
    [/arlo/,                 'arlo.com'],
    [/somfy/,                'somfy.com'],
    [/shelly/,               'shelly.com'],
    [/netatmo/,              'netatmo.com'],
    [/tuya/,                 'tuya.com'],
    [/\btado\b/,             'tado.com'],
    [/legrand/,              'legrand.com'],
    [/enedis|linky/,         'enedis.fr'],
    [/nvidia|shield/,        'nvidia.com'],
    [/amazon|alexa|echo|kindle|fire\s?tv/, 'amazon.com'],
    [/sonos/,                'sonos.com'],
    [/philips|hue/,          'philips.com'],
    [/lg\b/,                 'lg.com'],
    [/bose/,                 'bose.com'],
    [/roku/,                 'roku.com'],
    [/tesla/,                'tesla.com'],
    [/immich/,               'immich.app'],
    [/tailscale/,            'tailscale.com'],
    [/plex/,                 'plex.tv'],
    [/jellyfin/,             'jellyfin.org'],
    [/home-?assistant|hass/, 'home-assistant.io'],
    [/freebox|free\.fr/,     'free.fr'],
  ];

  for (const [re, domain] of BRAND_MAP) {
    if (re.test(lower)) return domain;
  }

  // Fallback by device type
  if (type === 'tv') return 'samsung.com';
  if (type === 'car') return 'tesla.com';

  return null;
}

function formatBandBadge(band?: string): string | null {
  if (!band) return null;
  const lower = band.toLowerCase();
  if (lower.includes('6g')) return '6G';
  if (lower.includes('5g')) return '5G';
  if (lower.includes('2d4') || lower.includes('2g4') || lower.includes('2.4')) return '2.4G';
  return band.toUpperCase();
}

// ──── Logo image with Lucide fallback ────
const LogoImage: React.FC<{
  domain: string | null;
  fallbackType: Device['type'];
  isRepeater?: boolean;
  active?: boolean;
  alt: string;
  size?: string;
}> = ({ domain, fallbackType, isRepeater = false, active = true, alt, size = 'w-7 h-7' }) => {
  const [failed, setFailed] = useState(false);
  const url = domain ? logoUrl(domain, LIGHT_THEME_DOMAINS.has(domain)) : '';

  if (isRepeater || !domain || !url || failed) {
    return (
      <DeviceTypeIcon
        type={fallbackType}
        isRepeater={isRepeater}
        active={active}
        className="w-7 h-7"
      />
    );
  }

  return (
    <img
      src={url}
      alt={`${alt} logo in PNG format`}
      className={`${size} object-contain rounded-sm select-none pointer-events-none`}
      draggable={false}
      onError={() => setFailed(true)}
      loading="lazy"
    />
  );
};

// ──── Animated SVG flow line ────
const FlowLine: React.FC<{
  x1: number; y1: number;
  x2: number; y2: number;
  pathD?: string;
  isWifi: boolean;
  active: boolean;
  index: number;
  dimmed?: boolean;
}> = ({ x1, y1, x2, y2, pathD, isWifi, active, index, dimmed = false }) => {
  const color = active ? (isWifi ? '#3b82f6' : '#10b981') : '#374151';
  const id = `flow-${index}`;

  // Fallback cubic bézier if no pre-computed routed path was supplied
  const dx = x2 - x1;
  const cx1 = x1 + dx * 0.4;
  const cy1 = y1;
  const cx2 = x1 + dx * 0.6;
  const cy2 = y2;
  const resolvedPathD = pathD ?? `M${x1},${y1} C${cx1},${cy1} ${cx2},${cy2} ${x2},${y2}`;

  // Compute path length estimate for animation
  const dy = y2 - y1;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // WiFi: clean accelerating particle stream; Ethernet: single dot on solid line
  const PARTICLE_COUNT = 8;
  // Stagger offsets so particles are evenly spaced along the path
  const baseDur = 1.8 + (index % 3) * 0.3;

  return (
    <g
      style={{
        opacity: dimmed ? 0.12 : 1,
        transition: 'opacity 0.2s ease',
      }}
      pointerEvents="none"
    >
      {/* Background path */}
      {isWifi && active ? (
        // WiFi: dashed faint trail
        <path
          d={resolvedPathD}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeOpacity={0.22}
          strokeLinecap="round"
          strokeDasharray="6 10"
        />
      ) : (
        // Ethernet / inactive: solid line
        <path
          d={resolvedPathD}
          fill="none"
          stroke={color}
          strokeWidth={active ? 2.5 : 1.5}
          strokeOpacity={active ? 0.28 : 0.15}
          strokeLinecap="round"
        />
      )}

      {/* Animated particles (only for active devices) */}
      {active && isWifi && (
        <>
          {/* Stream of accelerating dots along the curve */}
          {Array.from({ length: PARTICLE_COUNT }).map((_, pi) => {
            // Each particle has a slightly different duration (accelerating feel)
            // Earlier particles are faster, later ones slower — creates a burst effect
            const dur = baseDur + pi * 0.15;
            // Stagger start using negative begin offset (SVG trick)
            const delay = (pi / PARTICLE_COUNT) * baseDur;
            // Particle size: leading particles are bigger
            const r = 3.2 - pi * 0.3;
            const opacity = 0.95 - pi * 0.1;

            return (
              <g key={pi}>
                {/* Colored dot */}
                <circle r={Math.max(r, 1.2)} fill={color} opacity={opacity}>
                  <animateMotion
                    dur={`${dur}s`}
                    repeatCount="indefinite"
                    begin={`-${delay}s`}
                    path={resolvedPathD}
                    calcMode="spline"
                    keyTimes="0;1"
                    keySplines="0.4 0 0.2 1"
                  />
                </circle>
                {/* White core on the first 2 particles for extra glow */}
                {pi < 2 && (
                  <circle r={Math.max(r * 0.5, 0.8)} fill="white" opacity={0.7}>
                    <animateMotion
                      dur={`${dur}s`}
                      repeatCount="indefinite"
                      begin={`-${delay}s`}
                      path={resolvedPathD}
                      calcMode="spline"
                      keyTimes="0;1"
                      keySplines="0.4 0 0.2 1"
                    />
                  </circle>
                )}
              </g>
            );
          })}
        </>
      )}

      {/* Ethernet active: gradient sweep + single dot */}
      {active && !isWifi && (
        <>
          <path
            d={resolvedPathD}
            fill="none"
            stroke={`url(#${id})`}
            strokeWidth={3}
            strokeLinecap="round"
          />
          <defs>
            <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
              <stop offset="0%" stopColor={color} stopOpacity="0" />
              <stop offset="50%" stopColor={color} stopOpacity="0.8" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
              <animateTransform
                attributeName="gradientTransform"
                type="translate"
                values={`-${dist},0; ${dist},0`}
                dur={`${2 + (index % 3) * 0.5}s`}
                repeatCount="indefinite"
              />
            </linearGradient>
          </defs>
          <circle r="3.5" fill={color} opacity="0.9">
            <animateMotion
              dur={`${2.5 + (index % 4) * 0.4}s`}
              repeatCount="indefinite"
              path={resolvedPathD}
            />
          </circle>
          <circle r="2" fill="white" opacity="0.7">
            <animateMotion
              dur={`${2.5 + (index % 4) * 0.4}s`}
              repeatCount="indefinite"
              path={resolvedPathD}
            />
          </circle>
        </>
      )}
    </g>
  );
};

// ──── Device / Repeater node card ────
const DeviceNode: React.FC<{
  node: PositionedNode;
  parentName?: string;
  displayRateDown?: number;
  displayRateUp?: number;
  isHighlighted: boolean;
  isDimmed: boolean;
  isSelected: boolean;
  didDragRef: React.MutableRefObject<boolean>;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}> = ({
  node,
  parentName,
  displayRateDown,
  displayRateUp,
  isHighlighted,
  isDimmed,
  isSelected,
  didDragRef,
  onHover,
  onSelect,
}) => {
  const { device, x, y, isRepeaterNode, childCount } = node;
  const rawDown = device.active
    ? (displayRateDown ?? device.rateDown ?? (device.speedDown * 1_000_000) / 8)
    : 0;
  const rawUp = device.active
    ? (displayRateUp ?? device.rateUp ?? (device.speedUp * 1_000_000) / 8)
    : 0;
  const speedDown = device.active ? formatSpeed(rawDown) : '0 b/s';
  const speedUp = device.active ? formatSpeed(rawUp) : '0 b/s';
  const cardHeight = isRepeaterNode ? REPEATER_CARD_HEIGHT : CARD_HEIGHT;
  const bandLabel = device.connection === 'wifi' ? formatBandBadge(device.accessPoint?.band) : null;
  const formattedMac = device.mac ? device.mac.toUpperCase() : null;

  const tooltip = [
    device.name,
    device.ip,
    formattedMac,
    parentName ? `Connecté via ${parentName}` : undefined,
    bandLabel ? `Bande ${bandLabel}` : undefined,
    device.accessPoint?.signal != null ? `Signal ${device.accessPoint.signal} dBm` : undefined,
  ]
    .filter(Boolean)
    .join(' • ');

  const cardClasses = isRepeaterNode
    ? `bg-[#110e1c]/95 border rounded-xl px-2.5 py-1.5 ${
        isSelected || isHighlighted
          ? 'border-violet-400 shadow-[0_0_20px_rgba(139,92,246,0.28)]'
          : 'border-violet-500/40 hover:border-violet-400/70'
      }`
    : `bg-[#0b0b0b]/90 border rounded-xl px-2 py-1.5 ${
        isSelected || isHighlighted
          ? 'border-blue-400/80 shadow-[0_0_16px_rgba(59,130,246,0.22)]'
          : 'border-gray-800/70 hover:border-gray-600/80'
      }`;

  return (
    <foreignObject
      x={x - CARD_WIDTH / 2}
      y={y - cardHeight / 2}
      width={CARD_WIDTH}
      height={cardHeight}
      overflow="visible"
      style={{
        opacity: isDimmed ? 0.2 : 1,
        transition: 'opacity 0.2s ease',
      }}
    >
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-0.5 select-none cursor-pointer transition-colors ${cardClasses}`}
        title={tooltip}
        role="button"
        tabIndex={0}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(device.id);
          }
        }}
        onMouseEnter={() => onHover(device.id)}
        onMouseLeave={() => onHover(null)}
        onClick={(e) => {
          e.stopPropagation();
          if (didDragRef.current) return;
          onSelect(device.id);
        }}
      >
        <div className="w-8 h-8 flex items-center justify-center shrink-0">
          <LogoImage
            domain={getLogoDomain(device.name, device.vendor, device.type)}
            fallbackType={device.type}
            isRepeater={isRepeaterNode}
            active={device.active}
            alt={device.name}
          />
        </div>
        <span
          className={`text-[11px] font-semibold text-center leading-tight max-w-[138px] truncate ${
            isRepeaterNode
              ? 'text-violet-100'
              : device.active
                ? 'text-white'
                : 'text-gray-500'
          }`}
        >
          {device.name}
        </span>
        {isRepeaterNode && (
          <span className="text-center text-[9px] px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30 font-medium leading-none">
            {device.isRepeater && <>{repeaterLink(device)} · </>}{childCount} appareil{childCount > 1 ? 's' : ''}
          </span>
        )}
        {device.ip && (
          <span className="text-[9px] text-gray-500 font-mono leading-tight">{device.ip}</span>
        )}
        {formattedMac && (
          <span className="text-[8.5px] text-gray-500/80 font-mono leading-tight tracking-tight whitespace-nowrap">
            {formattedMac}
          </span>
        )}
        <div className="flex items-center gap-1 text-[9px] leading-tight">
          {device.connection === 'unknown' ? null : device.connection === 'wifi' ? (
            <Wifi size={8} className={device.active ? 'text-blue-400' : 'text-gray-600'} />
          ) : (
            <Cable size={8} className={device.active ? 'text-emerald-400' : 'text-gray-600'} />
          )}
          {bandLabel && (
            <span className="px-1 rounded bg-blue-500/15 text-blue-300 text-[8px] font-medium">
              {bandLabel}
            </span>
          )}
          <span
            className={`whitespace-nowrap tabular-nums ${
              rawDown > 0
                ? 'text-blue-400 font-medium'
                : device.active
                  ? 'text-gray-500'
                  : 'text-gray-600'
            }`}
          >
            ↓ {speedDown}
          </span>
          <span
            className={`whitespace-nowrap tabular-nums ${
              rawUp > 0
                ? 'text-emerald-400 font-medium'
                : device.active
                  ? 'text-gray-500'
                  : 'text-gray-600'
            }`}
          >
            ↑ {speedUp}
          </span>
        </div>
      </div>
    </foreignObject>
  );
};

// ──── Freebox router icons by model (from homarr-labs CDN) ────
const FREEBOX_ICONS: Record<string, string> = {
  ultra: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/freebox-pop.png',
  delta: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/freebox-pop.png',
  pop:   'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/freebox-pop.png',
};
const DEFAULT_FREEBOX_ICON = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/freebox-pop.png';

// ──── Freebox central hub node ────
const FreeboxHub: React.FC<{
  x: number;
  y: number;
  modelName: string;
  model: string;
  connectionStatus: { rate_down: number; rate_up: number; state: string } | null;
  dimmed?: boolean;
}> = ({ x, y, modelName, model, connectionStatus, dimmed = false }) => {
  const speedDown = connectionStatus ? formatSpeed(connectionStatus.rate_down) : '--';
  const speedUp = connectionStatus ? formatSpeed(connectionStatus.rate_up) : '--';
  const isUp = connectionStatus?.state === 'up';
  const [imgFailed, setImgFailed] = useState(false);

  const iconSrc = FREEBOX_ICONS[model] || DEFAULT_FREEBOX_ICON;

  return (
    <foreignObject
      x={x - 60}
      y={y - 50}
      width="120"
      height="110"
      overflow="visible"
      style={{ opacity: dimmed ? 0.2 : 1, transition: 'opacity 0.2s ease' }}
    >
      <div className="flex flex-col items-center gap-1 select-none">
        <div className="w-14 h-14 flex items-center justify-center">
          {imgFailed ? (
            <Router className={`w-8 h-8 ${isUp ? 'text-blue-400' : 'text-gray-500'}`} />
          ) : (
            <img
              src={iconSrc}
              alt={`${modelName} icon`}
              className="w-11 h-11 object-contain select-none pointer-events-none"
              draggable={false}
              onError={() => setImgFailed(true)}
            />
          )}
        </div>
        <span className="text-xs font-bold text-white text-center">{modelName}</span>
        <div className="flex items-center gap-2 text-[9px]">
          <span className="text-blue-400">↓ {speedDown}</span>
          <span className="text-emerald-400">↑ {speedUp}</span>
        </div>
      </div>
    </foreignObject>
  );
};

// ──── ISP node ────
const IspNode: React.FC<{ x: number; y: number; dimmed?: boolean }> = ({ x, y, dimmed = false }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const url = logoUrl('free.fr');

  return (
    <foreignObject
      x={x - 45}
      y={y - 35}
      width="90"
      height="80"
      overflow="visible"
      style={{ opacity: dimmed ? 0.2 : 1, transition: 'opacity 0.2s ease' }}
    >
      <div className="flex flex-col items-center gap-1 select-none">
        <div className="w-11 h-11 flex items-center justify-center">
          {(!url || imgFailed) ? (
            <Globe className="w-6 h-6 text-red-400" />
          ) : (
            <img
              src={url}
              alt="Free ISP logo in PNG format"
              className="w-9 h-9 object-contain select-none pointer-events-none"
              draggable={false}
              onError={() => setImgFailed(true)}
            />
          )}
        </div>
        <span className="text-[10px] font-semibold text-red-400">ISP</span>
      </div>
    </foreignObject>
  );
};

// ──── Main page ────
export const NetworkPage: React.FC<NetworkPageProps> = ({ onBack }) => {
  const { devices, isRefreshing, fetchDevices } = useLanStore();
  const { status } = useConnectionStore();
  const { capabilities } = useCapabilitiesStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [filter, setFilter] = useState<'all' | 'active'>('active');

  // ──── Selection & hover highlighting state ────
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const { openRepeater, modal } = useRepeaterModal(devices);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // ──── Pan & Zoom state ────
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const isPointerDownRef = useRef(false);
  const didDragRef = useRef(false);
  const panStart = useRef({ x: 0, y: 0 });
  const panOrigin = useRef({ x: 0, y: 0 });
  const hasAutoFittedRef = useRef(false);
  const prevFilterRef = useRef(filter);

  // Clamp zoom value
  const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

  // Zoom toward a screen point (for wheel zoom)
  const zoomAtPoint = useCallback((newZoom: number, screenX: number, screenY: number) => {
    const clamped = clampZoom(newZoom);
    if (!containerRef.current) { setZoom(clamped); return; }
    const rect = containerRef.current.getBoundingClientRect();
    const cx = screenX - rect.left;
    const cy = screenY - rect.top;
    const ratio = clamped / zoom;
    setPan(p => ({
      x: cx - ratio * (cx - p.x),
      y: cy - ratio * (cy - p.y),
    }));
    setZoom(clamped);
  }, [zoom]);

  // Zoom toward the container center (for +/- buttons)
  const zoomAtCenter = useCallback((newZoom: number) => {
    if (!containerRef.current) {
      setZoom(clampZoom(newZoom));
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    zoomAtPoint(newZoom, rect.left + rect.width / 2, rect.top + rect.height / 2);
  }, [zoomAtPoint]);

  // Responsive container dimensions
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setDimensions({
            width: rect.width,
            height: rect.height,
          });
        }
      }
    };
    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    return () => window.removeEventListener('resize', updateDimensions);
  }, []);

  // Prevent default wheel on the container (passive: false required)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const prevent = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', prevent, { passive: false });
    return () => el.removeEventListener('wheel', prevent);
  }, []);

  // Live polling every 3s while viewing the network topology graph
  usePolling(fetchDevices, {
    enabled: true,
    interval: 3000,
    immediate: true,
  });

  const modelName = capabilities?.modelName || 'Freebox';

  const layout = useMemo(
    () => computeNetworkLayout(devices, filter),
    [devices, filter]
  );

  // Fit topology graph into container viewport
  const fitToView = useCallback((targetW: number, targetH: number) => {
    const cw = dimensions.width;
    const ch = dimensions.height;
    if (!cw || !ch || !targetW || !targetH) return;
    const padding = 24;
    const scaleX = (cw - padding * 2) / targetW;
    const scaleY = (ch - padding * 2) / targetH;
    const nextZoom = Math.min(1, Math.max(MIN_ZOOM, Math.min(scaleX, scaleY)));
    const scaledW = targetW * nextZoom;
    const scaledH = targetH * nextZoom;
    setZoom(nextZoom);
    setPan({
      x: (cw - scaledW) / 2,
      y: (ch - scaledH) / 2,
    });
  }, [dimensions.width, dimensions.height]);

  // Auto-fit on initial device load and whenever filter changes
  useEffect(() => {
    if (dimensions.width === 0 || dimensions.height === 0) return;

    if (prevFilterRef.current !== filter) {
      prevFilterRef.current = filter;
      fitToView(layout.width, layout.height);
      return;
    }

    if (!hasAutoFittedRef.current && devices.length > 0) {
      hasAutoFittedRef.current = true;
      fitToView(layout.width, layout.height);
    }
  }, [dimensions.width, dimensions.height, devices.length, filter, layout.width, layout.height, fitToView]);

  // ──── Mouse pan handlers (do not capture before drag threshold so card clicks work) ────
  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    isPointerDownRef.current = true;
    didDragRef.current = false;
    panStart.current = { x: e.clientX, y: e.clientY };
    panOrigin.current = { ...pan };
  }, [pan]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isPointerDownRef.current) return;
    const dx = e.clientX - panStart.current.x;
    const dy = e.clientY - panStart.current.y;
    if (!didDragRef.current && Math.hypot(dx, dy) >= 5) {
      didDragRef.current = true;
      setIsPanning(true);
      containerRef.current?.setPointerCapture?.(e.pointerId);
    }
    if (didDragRef.current) {
      setPan({ x: panOrigin.current.x + dx, y: panOrigin.current.y + dy });
    }
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    isPointerDownRef.current = false;
    setIsPanning(false);
    if (containerRef.current?.hasPointerCapture?.(e.pointerId)) {
      containerRef.current.releasePointerCapture(e.pointerId);
    }
    if (didDragRef.current) {
      setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    }
  }, []);

  // ──── Wheel zoom ────
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = -e.deltaY * ZOOM_WHEEL_FACTOR;
    const newZoom = clampZoom(zoom * (1 + delta));
    zoomAtPoint(newZoom, e.clientX, e.clientY);
  }, [zoom, zoomAtPoint]);

  // ──── Highlight computation (ancestors back to Hub/ISP + downstream descendants) ────
  const activeFocusId = hoveredId ?? selectedId;

  const { highlightedNodeIds, highlightedEdgeIds } = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (!activeFocusId) {
      return { highlightedNodeIds: nodeIds, highlightedEdgeIds: edgeIds };
    }

    const nodeById = new Map<string, PositionedNode>(
      layout.nodes.map((n) => [n.device.id, n])
    );
    const childrenByParent = new Map<string, string[]>();
    for (const edge of layout.edges) {
      const list = childrenByParent.get(edge.parentId) ?? [];
      list.push(edge.targetId);
      childrenByParent.set(edge.parentId, list);
    }

    nodeIds.add(activeFocusId);

    // Walk ancestors up to Freebox hub & ISP
    let currId: string | undefined = activeFocusId;
    const visitedUp = new Set<string>([activeFocusId]);
    while (currId) {
      const node = nodeById.get(currId);
      if (!node) break;
      edgeIds.add(`${node.parentId}->${node.device.id}`);
      if (node.parentId === 'hub') {
        nodeIds.add('hub');
        nodeIds.add('isp');
        edgeIds.add('isp->hub');
        break;
      }
      nodeIds.add(node.parentId);
      if (visitedUp.has(node.parentId)) break;
      visitedUp.add(node.parentId);
      currId = node.parentId;
    }

    // Walk downstream descendants (e.g. clients under a repeater)
    const queue = [activeFocusId];
    const visitedDown = new Set<string>([activeFocusId]);
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const childId of childrenByParent.get(id) ?? []) {
        edgeIds.add(`${id}->${childId}`);
        nodeIds.add(childId);
        if (!visitedDown.has(childId)) {
          visitedDown.add(childId);
          queue.push(childId);
        }
      }
    }

    return { highlightedNodeIds: nodeIds, highlightedEdgeIds: edgeIds };
  }, [activeFocusId, layout.nodes, layout.edges]);

  const deviceNameById = useMemo(
    () => new Map<string, string>(devices.map((d) => [d.id, d.name])),
    [devices]
  );

  const repeaterAggRatesById = useMemo(() => {
    const childrenByParent = new Map<string, Device[]>();
    for (const dev of devices) {
      if (!dev.parentId) continue;
      const list = childrenByParent.get(dev.parentId) ?? [];
      list.push(dev);
      childrenByParent.set(dev.parentId, list);
    }

    const agg = new Map<string, { down: number; up: number }>();
    for (const dev of devices) {
      if (!dev.isRepeater) continue;
      let down = 0;
      let up = 0;
      const visited = new Set<string>([dev.id]);
      const queue: Device[] = [...(childrenByParent.get(dev.id) ?? [])];
      while (queue.length > 0) {
        const child = queue.shift()!;
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        if (child.active) {
          down += child.rateDown ?? (child.speedDown * 1_000_000) / 8;
          up += child.rateUp ?? (child.speedUp * 1_000_000) / 8;
        }
        for (const grandChild of childrenByParent.get(child.id) ?? []) {
          if (!visited.has(grandChild.id)) {
            queue.push(grandChild);
          }
        }
      }
      agg.set(dev.id, { down, up });
    }
    return agg;
  }, [devices]);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedId((prev) => (prev === id ? null : id));
  }, []);

  const activeCount = devices.filter(d => d.active).length;
  const wifiCount = devices.filter(d => d.active && d.connection === 'wifi').length;
  const ethCount = devices.filter(d => d.active && d.connection === 'ethernet').length;

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="min-h-screen bg-[#050505] text-gray-300">
      {modal}
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[#0a0a0a]/95 backdrop-blur-md border-b border-gray-800">
        <div className="max-w-[1920px] mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            >
              <ChevronLeft size={20} />
            </button>
            <h1 className="text-lg font-bold text-white">Réseau</h1>
            <div className="flex items-center gap-3 ml-4 text-xs text-gray-500">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                {activeCount} actifs
              </span>
              <span className="flex items-center gap-1">
                <Wifi size={10} className="text-blue-400" />
                {wifiCount}
              </span>
              <span className="flex items-center gap-1">
                <Cable size={10} className="text-emerald-400" />
                {ethCount}
              </span>
              {layout.stats.repeaterCount > 0 && (
                <span className="flex items-center gap-1 text-violet-400">
                  <Radio size={10} />
                  {layout.stats.repeaterCount} répéteur{layout.stats.repeaterCount > 1 ? 's' : ''}
                  {layout.stats.repeaterClientCount > 0 && (
                    <span className="text-gray-500">
                      ({layout.stats.repeaterClientCount} reliés)
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-gray-500 px-2 py-1 rounded-lg bg-[#121212] border border-gray-800/80">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Auto 3s
            </span>
            <button
              onClick={() => setFilter(f => f === 'all' ? 'active' : 'all')}
              className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                filter === 'active'
                  ? 'bg-emerald-900/30 border-emerald-700/50 text-emerald-400'
                  : 'bg-[#151515] border-gray-700 text-gray-400'
              }`}
            >
              {filter === 'active' ? 'Actifs uniquement' : 'Tous les appareils'}
            </button>
            <button
              onClick={() => fetchDevices()}
              className="p-2 hover:bg-gray-800 rounded-lg transition-colors text-gray-400 hover:text-white"
              title="Rafraîchir"
            >
              <RefreshCw size={16} className={isRefreshing ? 'animate-spin text-blue-400' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* Network topology canvas — pannable & zoomable */}
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden select-none"
        style={{
          height: 'calc(100vh - 130px)',
          cursor: isPanning ? 'grabbing' : 'grab',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        onMouseDown={(e) => {
          if (e.button === 0) e.preventDefault();
        }}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => {
          if (!didDragRef.current) {
            setSelectedId(null);
          }
        }}
        onWheel={handleWheel}
      >
        <svg
          ref={svgRef}
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          overflow="visible"
          className="select-none"
          style={{
            width: layout.width,
            height: layout.height,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            transition: isPanning ? 'none' : 'transform 0.1s ease-out',
          }}
        >
          {/* Background glow gradients */}
          <defs>
            <radialGradient id="hub-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="repeater-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={layout.hubPos.x} cy={layout.hubPos.y} r="160" fill="url(#hub-glow)" />

          {/* Repeater glows */}
          {layout.nodes
            .filter((n) => n.isRepeaterNode)
            .map((n) => (
              <circle
                key={`glow-${n.device.id}`}
                cx={n.x}
                cy={n.y}
                r="95"
                fill="url(#repeater-glow)"
                pointerEvents="none"
              />
            ))}

          {/* Repeater client group frames */}
          {layout.repeaterGroups.map((group) => {
            const groupHighlighted = !activeFocusId || highlightedNodeIds.has(group.repeaterId);
            return (
              <g
                key={`group-${group.repeaterId}`}
                style={{
                  opacity: groupHighlighted ? 1 : 0.2,
                  transition: 'opacity 0.2s ease',
                }}
                pointerEvents="none"
              >
                <rect
                  x={group.x}
                  y={group.y}
                  width={group.width}
                  height={group.height}
                  rx={16}
                  fill="rgba(139, 92, 246, 0.04)"
                  stroke="rgba(139, 92, 246, 0.35)"
                  strokeWidth={1.25}
                  strokeDasharray="6 4"
                />
                <text
                  x={group.x + 14}
                  y={group.y + 19}
                  fill="#c4b5fd"
                  fontSize={11}
                  fontWeight={600}
                  className="select-none"
                >
                  via {group.repeaterName} ({group.clientCount})
                </text>
              </g>
            );
          })}

          {/* ISP → Freebox flow line */}
          <FlowLine
            x1={layout.ispPos.x + ISP_HALF_WIDTH}
            y1={layout.ispPos.y}
            x2={layout.hubPos.x - HUB_HALF_WIDTH}
            y2={layout.hubPos.y}
            isWifi={false}
            active={status?.state === 'up'}
            index={9999}
            dimmed={Boolean(activeFocusId && !highlightedEdgeIds.has('isp->hub'))}
          />

          {/* Topology edges (Freebox → Devices/Repeaters and Repeaters → Clients) */}
          {layout.edges.map((edge, i) => (
            <FlowLine
              key={edge.id}
              x1={edge.from.x}
              y1={edge.from.y}
              x2={edge.to.x}
              y2={edge.to.y}
              pathD={edge.pathD}
              isWifi={edge.isWifi}
              active={edge.active}
              index={i}
              dimmed={Boolean(activeFocusId && !highlightedEdgeIds.has(edge.id))}
            />
          ))}

          {/* ISP node */}
          <IspNode
            x={layout.ispPos.x}
            y={layout.ispPos.y}
            dimmed={Boolean(activeFocusId && !highlightedNodeIds.has('isp'))}
          />

          {/* Freebox hub */}
          <FreeboxHub
            x={layout.hubPos.x}
            y={layout.hubPos.y}
            modelName={modelName}
            model={capabilities?.model || 'unknown'}
            connectionStatus={status}
            dimmed={Boolean(activeFocusId && !highlightedNodeIds.has('hub'))}
          />

          {/* Device & Repeater nodes */}
          {layout.nodes.map((node) => {
            const isHighlighted = Boolean(activeFocusId && highlightedNodeIds.has(node.device.id));
            const isDimmed = Boolean(activeFocusId && !isHighlighted);
            const parentName = node.parentId !== 'hub' ? deviceNameById.get(node.parentId) : undefined;
            const ownDown = node.device.rateDown ?? (node.device.speedDown * 1_000_000) / 8;
            const ownUp = node.device.rateUp ?? (node.device.speedUp * 1_000_000) / 8;
            const agg = node.isRepeaterNode ? repeaterAggRatesById.get(node.device.id) : undefined;
            return (
              <DeviceNode
                key={node.device.id}
                node={node}
                parentName={parentName}
                displayRateDown={node.isRepeaterNode ? Math.max(ownDown, agg?.down ?? 0) : undefined}
                displayRateUp={node.isRepeaterNode ? Math.max(ownUp, agg?.up ?? 0) : undefined}
                isHighlighted={isHighlighted}
                isDimmed={isDimmed}
                isSelected={selectedId === node.device.id}
                didDragRef={didDragRef}
                onHover={setHoveredId}
                onSelect={node.device.isRepeater ? openRepeater : handleToggleSelect}
              />
            );
          })}
        </svg>

        {/* Zoom controls (bottom-right, above legend) */}
        <div
          className="absolute bottom-4 right-4 flex flex-col items-center gap-1 bg-[#121212]/90 backdrop-blur-sm border border-gray-800 rounded-xl p-1.5 z-20"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => zoomAtCenter(clampZoom(zoom + ZOOM_STEP))}
            className="p-2 hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-white"
            title="Zoom +"
          >
            <ZoomIn size={16} />
          </button>
          <span className="text-[10px] text-gray-500 font-mono tabular-nums w-10 text-center">
            {zoomPercent}%
          </span>
          <button
            onClick={() => zoomAtCenter(clampZoom(zoom - ZOOM_STEP))}
            className="p-2 hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-white"
            title="Zoom −"
          >
            <ZoomOut size={16} />
          </button>
          <div className="w-6 border-t border-gray-700 my-0.5" />
          <button
            onClick={() => fitToView(layout.width, layout.height)}
            className="p-2 hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-white"
            title="Recentrer"
          >
            <Maximize size={16} />
          </button>
        </div>

        {/* Legend (bottom-left) */}
        <div
          className="absolute bottom-4 left-4 bg-[#121212]/90 backdrop-blur-sm border border-gray-800 rounded-xl px-4 py-3 flex items-center gap-5 text-[10px] z-20"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-0.5 bg-blue-500 rounded-full inline-block" />
            <span className="text-gray-400">WiFi</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-0.5 bg-emerald-500 rounded-full inline-block" />
            <span className="text-gray-400">Ethernet</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-0.5 bg-gray-600 rounded-full inline-block" />
            <span className="text-gray-400">Hors-ligne</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-violet-500 inline-block" />
            <span className="text-gray-400">Répéteur</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500 inline-block animate-pulse" />
            <span className="text-gray-400">Flux actif</span>
          </div>
        </div>
      </div>
    </div>
  );
};
