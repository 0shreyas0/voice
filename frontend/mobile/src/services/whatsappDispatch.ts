import { Linking, Platform } from 'react-native';

export function buildWhatsAppEmergencyUrl(
  phone: string,
  userName?: string,
  location?: { lat?: number | null; lng?: number | null } | null
): string {
  // Strip non-digits
  let cleanPhone = phone.replace(/[^0-9]/g, '');
  // Default to 91 (India) if 10-digit number is provided
  if (!cleanPhone.startsWith('91') && cleanPhone.length === 10) {
    cleanPhone = `91${cleanPhone}`;
  }

  const name = userName || 'Demo User';
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const locStr =
    location?.lat && location?.lng
      ? `\n📍 *Live Location:* https://maps.google.com/?q=${location.lat},${location.lng}`
      : '';

  const message = `🚨 *SILENTSIGNAL EMERGENCY ALERT*\n\nDistress protocol triggered for *${name}* at ${timeStr}.${locStr}\n\n⚠️ Emergency codeword was detected. Please check on me immediately!`;

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export async function openWhatsAppAlert(
  phone: string,
  userName?: string,
  location?: { lat?: number | null; lng?: number | null } | null
): Promise<boolean> {
  const url = buildWhatsAppEmergencyUrl(phone, userName, location);
  try {
    await Linking.openURL(url);
    return true;
  } catch (err) {
    console.warn('Could not launch WhatsApp URL:', err);
    return false;
  }
}
