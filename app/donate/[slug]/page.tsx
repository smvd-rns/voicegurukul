import { Suspense } from 'react';
import { query } from '@/lib/db';
import { DEFAULT_DONATION_THEME_ID, isValidDonationThemeId, type DonationThemeId } from '@/lib/donations/themes';
import DonateClient from './DonateClient';

export const dynamic = 'force-dynamic';

async function getActiveDonationTheme(): Promise<DonationThemeId> {
  try {
    const res = await query('SELECT value FROM app_configs WHERE key = $1 LIMIT 1', ['donation_theme']);
    const raw = res.rows[0]?.value;
    const themeKey = Array.isArray(raw) ? raw[0] : raw;
    return isValidDonationThemeId(themeKey) ? themeKey : DEFAULT_DONATION_THEME_ID;
  } catch (err) {
    console.error('Error loading server donation theme:', err);
    return DEFAULT_DONATION_THEME_ID;
  }
}

export default async function DonationPage() {
  const initialTheme = await getActiveDonationTheme();

  return (
    <Suspense fallback={null}>
      <DonateClient initialTheme={initialTheme} />
    </Suspense>
  );
}
