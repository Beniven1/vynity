import React, { useState } from 'react';
import { X, Speaker, Laptop2, Radio, Check, Smartphone, Headphones } from 'lucide-react';

const DEVICES = [
  { id: 'dev-1', name: 'Computer Speakers', type: 'Built-in Audio (High Definition)', Icon: Laptop2 },
  { id: 'dev-2', name: 'Studio Reference Monitors', type: 'USB Interface (24-bit / 96kHz)', Icon: Speaker },
  { id: 'dev-3', name: 'AirPods Pro / Wireless', type: 'Bluetooth Stereo (Low Latency)', Icon: Headphones },
  { id: 'dev-4', name: 'Living Room AirPlay Receiver', type: 'AirPlay 2 Wireless Streamer', Icon: Radio },
];

export default function DeviceSwitcherModal({ isOpen, onClose }) {
  const [selectedDevice, setSelectedDevice] = useState('dev-1');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/60 select-none animate-fade-in">
      <div
        className="w-full max-w-sm matte-panel rounded-2xl p-5 text-white shadow-2xl border border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
          <div className="flex items-center gap-2">
            <Speaker className="w-5 h-5 text-blue-400" />
            <h3 className="font-bold text-base text-white">Connect to a Device</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-neutral-400 mb-3">
          Select audio destination for seamless local and wireless output:
        </p>

        <div className="space-y-1.5 mb-4">
          {DEVICES.map((dev) => {
            const isSelected = selectedDevice === dev.id;
            const Icon = dev.Icon;

            return (
              <button
                key={dev.id}
                onClick={() => setSelectedDevice(dev.id)}
                className={`w-full flex items-center justify-between p-3 rounded-xl text-left transition-colors ${
                  isSelected
                    ? 'bg-blue-500/15 border border-blue-500/30 text-white'
                    : 'hover:bg-white/5 border border-transparent text-neutral-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`p-2 rounded-lg ${
                      isSelected ? 'bg-blue-500 text-black' : 'bg-white/5 text-neutral-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold truncate ${isSelected ? 'text-blue-400' : 'text-white'}`}>
                      {dev.name}
                    </p>
                    <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                      {dev.type}
                    </p>
                  </div>
                </div>

                {isSelected && (
                  <Check className="w-4 h-4 text-blue-400 flex-shrink-0 ml-2" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
          <span className="text-neutral-400 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            Active: {DEVICES.find((d) => d.id === selectedDevice)?.name}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-full bg-white text-black font-semibold text-xs hover:bg-neutral-200 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
