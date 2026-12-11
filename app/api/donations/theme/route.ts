import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { DEFAULT_DONATION_THEME_ID, isValidDonationThemeId } from '@/lib/donations/themes';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const res = await query('SELECT value FROM app_configs WHERE key = $1 LIMIT 1', ['donation_theme']);
    const raw = res.rows[0]?.value;
    const themeKey = Array.isArray(raw) ? raw[0] : raw;
    const theme = isValidDonationThemeId(themeKey) ? themeKey : DEFAULT_DONATION_THEME_ID;
    return NextResponse.json({ theme, error: null });
  } catch (err: any) {
    console.error('Error fetching donation theme:', err);
    return NextResponse.json({ theme: DEFAULT_DONATION_THEME_ID, error: err.message }, { status: 200 });
  }
}
