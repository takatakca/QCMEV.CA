/** Can this device invoice right now? In words, the same on the dashboard and on the Devices page. */
import React from 'react';
import { MessageKey, useI18n } from '../lib/i18n';
import type { DeviceStatus } from '../lib/mev-status';

/** Nothing until the state is known: no green light by default. */
export default function DeviceStateBadge({ device }: { device?: Pick<DeviceStatus, 'state' | 'offlineMode'> }) {
  const { t } = useI18n();
  if (!device) return null;
  const offline = device.state === 'ready' && device.offlineMode;
  const color = { ready: offline ? 'badge-yellow' : 'badge-green', incomplete: 'badge-yellow', noCertificate: 'badge-yellow', certificateExpired: 'badge-red', wrongEnvironment: 'badge-red', inactive: 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700' }[device.state];
  return <span className={`${color} whitespace-nowrap`}>{t(offline ? 'state.offline' : (`state.${device.state}` as MessageKey))}</span>;
}
