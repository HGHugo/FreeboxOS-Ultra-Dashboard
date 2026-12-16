import React, { useEffect, useRef, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { api } from '../../api/client';
import type { Device } from '../../types';

export function repeaterLink(device: Device) {
  if (!device.active) return 'Hors ligne';
  if (device.connection === 'ethernet') return 'Ethernet';
  if (device.connection !== 'wifi') return 'Liaison inconnue';
  const signal = device.accessPoint?.signal;
  return signal == null ? 'Wi-Fi' : `Wi-Fi · ${signal} dBm`;
}

export function useRepeaterModal(devices: Device[]) {
  const [id, openRepeater] = useState<string | null>(null);
  const device = devices.find(d => d.id === id && d.isRepeater);
  useEffect(() => {
    if (!device && id !== null) openRepeater(null);
  }, [device, id]);
  const modal = device && <RepeaterModal key={device.repeaterId ?? device.id}
    device={device} close={() => openRepeater(null)} />;
  return { openRepeater, modal };
}

const RepeaterModal: React.FC<{ device: Device; close: () => void }> = ({ device, close }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'idle' | 'confirm' | 'pending' | 'sent'>('idle');
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const available = device.active && device.repeaterId != null;
  async function reboot() {
    if (!available || state !== 'confirm') return;
    setState('pending');
    const response = await api.post(`/api/lan/repeaters/${device.repeaterId}/reboot`);
    if (response.success) {
      setState('sent');
    } else {
      setState('idle');
      setError(response.error?.message || 'La Freebox a refusé la demande de redémarrage.');
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="repeater-title" onCancel={close}
      className="m-auto w-[min(24rem,92vw)] rounded-2xl border border-gray-700 bg-[#151515] p-5 text-gray-200 shadow-xl backdrop:bg-black/70">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-violet-300">Répéteur Freebox</p>
          <h2 id="repeater-title" className="break-words text-lg font-semibold">{device.name}</h2>
        </div>
        <button aria-label="Fermer" onClick={close} className="p-1 text-gray-400 hover:text-white"><X size={18} /></button>
      </div>
      <p className="mt-4 text-sm">{repeaterLink(device)}</p>
      {device.active && device.connection === 'wifi' && device.accessPoint?.signal == null &&
        <p className="text-xs text-gray-400">Puissance du signal indisponible</p>}
      <p className="mt-1 text-xs text-gray-400">{[device.ip, device.mac].filter(Boolean).join(' · ')}</p>
      <div className="mt-5 border-t border-gray-800 pt-4 text-sm" aria-live="polite">
        {error && <p role="alert" className="mb-3 text-red-300">{error}</p>}
        {state === 'sent' ? <p className="text-emerald-300">La Freebox a accepté la demande de redémarrage.</p>
          : state === 'pending' ? <p>Envoi de la demande…</p>
          : !available ? <p className="text-gray-400">Redémarrage indisponible {device.active ? 'sans identifiant Freebox.' : 'hors ligne.'}</p>
          : state === 'confirm' ? <>
            <p>Redémarrer ce répéteur ? Les appareils qui en dépendent perdront temporairement leur connexion.</p>
            <div className="mt-4 flex justify-end gap-4">
              <button onClick={() => setState('idle')}>Annuler</button>
              <button className="rounded-lg bg-red-700 px-3 py-2 text-white" onClick={reboot}>Confirmer</button>
            </div>
          </> : <button className="flex items-center gap-2 rounded-lg bg-violet-500/15 px-3 py-2 text-violet-200 hover:bg-violet-500/25"
            onClick={() => { setError(''); setState('confirm'); }}>
            <RotateCw size={15} /> Redémarrer ce répéteur
          </button>}
      </div>
    </dialog>
  );
}
