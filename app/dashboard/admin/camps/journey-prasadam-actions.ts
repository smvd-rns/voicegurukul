'use server';

import { revalidatePath } from 'next/cache';
import Razorpay from 'razorpay';
import { query } from '@/lib/db';
import { getAuthUserFromCookies } from '@/lib/supabase/admin';
import {
  ensureJourneyPrasadamSchema,
  JourneyPrasadamConfig,
  JourneyPrasadamCustomField,
  JourneyPrasadamItem,
  JourneyPrasadamOrder,
  JourneyPrasadamSlot,
} from '@/lib/camps/journey-prasadam';

async function getCallerRolesAndAllocations() {
  const user = await getAuthUserFromCookies();
  if (!user?.id) {
    throw new Error('Authentication required');
  }

  const roleRes = await query('SELECT role, name, email FROM users WHERE id = $1', [user.id]);
  if (roleRes.rows.length === 0) {
    throw new Error('User record not found');
  }

  const row = roleRes.rows[0];
  const roleVal = row.role;
  const roles = (Array.isArray(roleVal) ? roleVal : [roleVal])
    .map((r: any) => Number(r))
    .filter((r: number) => !isNaN(r));

  const isSuperAdmin =
    roles.includes(8) ||
    (Array.isArray(roleVal) && roleVal.includes('super_admin')) ||
    roleVal === 'super_admin';

  const allocRes = await query(
    'SELECT camp_id, permission_type FROM camp_admin_allocations WHERE user_id = $1',
    [user.id]
  );

  return {
    user: {
      id: user.id,
      name: row.name || user.user_metadata?.name || 'Admin',
      email: row.email || user.email || '',
    },
    isSuperAdmin,
    campAllocations: allocRes.rows as Array<{ camp_id: string; permission_type: string }>,
  };
}

export async function getJourneyPrasadamConfigAction(campId: string) {
  try {
    const authUser = await getAuthUserFromCookies();
    if (!authUser?.id) {
      return { success: false, error: 'Authentication required' };
    }
    await ensureJourneyPrasadamSchema();

    const [campRes, cfgRes] = await Promise.all([
      query('SELECT id, title, payment_config FROM camps WHERE id = $1', [campId]),
      query('SELECT * FROM public.camp_journey_prasadam_configs WHERE camp_id = $1', [campId]),
    ]);

    if (campRes.rows.length === 0) {
      return { success: false, error: 'Camp not found' };
    }

    const camp = campRes.rows[0];
    const surchargePercent = Number(camp.payment_config?.surcharge_percent ?? 0);

    const cfg = cfgRes.rows[0];
    const config: JourneyPrasadamConfig = {
      campId,
      isEnabled: Boolean(cfg?.is_enabled),
      collectionLocation: cfg?.collection_location || '',
      instructions: cfg?.instructions || '',
      slots: Array.isArray(cfg?.slots) ? cfg.slots : [],
      items: Array.isArray(cfg?.items) ? cfg.items : [],
      customFields: Array.isArray(cfg?.custom_fields) ? cfg.custom_fields : [],
      surchargePercent,
    };

    return { success: true, config, campTitle: camp.title as string };
  } catch (err: any) {
    console.error('getJourneyPrasadamConfigAction error:', err);
    return { success: false, error: err.message || 'Failed to load Journey Prasadam config' };
  }
}

export async function getEnabledJourneyPrasadamCampIdsAction(campIds: string[]) {
  try {
    const authUser = await getAuthUserFromCookies();
    if (!authUser?.id) {
      return { success: false, enabledCampIds: [] as string[], error: 'Authentication required' };
    }
    if (!campIds || campIds.length === 0) {
      return { success: true, enabledCampIds: [] as string[] };
    }
    await ensureJourneyPrasadamSchema();
    const res = await query(
      `SELECT camp_id
       FROM camp_journey_prasadam_configs
       WHERE camp_id = ANY($1::uuid[]) AND is_enabled = TRUE`,
      [campIds]
    );
    return {
      success: true,
      enabledCampIds: res.rows.map((r: any) => String(r.camp_id)),
    };
  } catch (err: any) {
    console.error('getEnabledJourneyPrasadamCampIdsAction error:', err);
    return { success: false, enabledCampIds: [] as string[], error: err.message };
  }
}

export async function saveJourneyPrasadamConfigAction(
  campId: string,
  input: {
    isEnabled: boolean;
    collectionLocation: string;
    instructions?: string;
    slots: JourneyPrasadamSlot[];
    items: JourneyPrasadamItem[];
    customFields: JourneyPrasadamCustomField[];
  }
) {
  try {
    await ensureJourneyPrasadamSchema();
    const { user, isSuperAdmin, campAllocations } = await getCallerRolesAndAllocations();

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(
        (a) => String(a.camp_id) === String(campId) && ['journey_prasadam', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Journey Prasadam Incharge permission required.' };
      }
    }

    const cleanSlots = (input.slots || []).map((s) => ({
      id: s.id || `slot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: String(s.date || '').trim(),
      startTime: String(s.startTime || '').trim(),
      endTime: String(s.endTime || '').trim(),
      label: String(s.label || '').trim(),
      isActive: s.isActive !== false,
    })).filter((s) => s.date && s.startTime);

    const cleanItems = (input.items || []).map((it) => ({
      id: it.id || `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: String(it.name || '').trim(),
      price: Number.isFinite(Number(it.price)) ? Math.max(0, Number(it.price)) : 0,
      description: String(it.description || '').trim(),
      isActive: it.isActive !== false,
    })).filter((it) => it.name);

    const cleanFields = (input.customFields || []).map((f) => ({
      id: f.id || `fld_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label: String(f.label || '').trim(),
      type: (['text', 'number', 'select'].includes(f.type) ? f.type : 'text') as 'text' | 'number' | 'select',
      required: Boolean(f.required),
      options: f.type === 'select'
        ? (Array.isArray(f.options) ? f.options.map((o) => String(o).trim()).filter(Boolean) : [])
        : undefined,
    })).filter((f) => f.label);

    await query(
      `INSERT INTO public.camp_journey_prasadam_configs (
        camp_id, is_enabled, collection_location, instructions, slots, items, custom_fields, updated_by, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, NOW()
      )
      ON CONFLICT (camp_id) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled,
        collection_location = EXCLUDED.collection_location,
        instructions = EXCLUDED.instructions,
        slots = EXCLUDED.slots,
        items = EXCLUDED.items,
        custom_fields = EXCLUDED.custom_fields,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()`,
      [
        campId,
        Boolean(input.isEnabled),
        String(input.collectionLocation || '').trim(),
        String(input.instructions || '').trim(),
        JSON.stringify(cleanSlots),
        JSON.stringify(cleanItems),
        JSON.stringify(cleanFields),
        user.id,
      ]
    );

    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath('/dashboard/camp');

    return { success: true };
  } catch (err: any) {
    console.error('saveJourneyPrasadamConfigAction error:', err);
    return { success: false, error: err.message || 'Failed to save Journey Prasadam settings' };
  }
}

async function reconcilePendingJourneyPrasadamOrders(filter: { campId?: string; userId?: string }) {
  try {
    const keyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) return;

    const pendingSql = filter.campId
      ? `SELECT id, razorpay_order_id, total_paid FROM public.camp_journey_prasadam_orders
         WHERE camp_id = $1 AND payment_status = 'pending' AND razorpay_order_id IS NOT NULL
           AND created_at > NOW() - INTERVAL '7 days'
         ORDER BY created_at DESC LIMIT 20`
      : `SELECT id, razorpay_order_id, total_paid FROM public.camp_journey_prasadam_orders
         WHERE user_id = $1 AND payment_status = 'pending' AND razorpay_order_id IS NOT NULL
           AND created_at > NOW() - INTERVAL '7 days'
         ORDER BY created_at DESC LIMIT 10`;

    const param = filter.campId || filter.userId;
    if (!param) return;

    const pendingRes = await query(pendingSql, [param]);
    if (pendingRes.rows.length === 0) return;

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    for (const row of pendingRes.rows) {
      try {
        const payments: any = await razorpay.orders.fetchPayments(row.razorpay_order_id);
        const expectedPaise = Math.round(Number(row.total_paid || 0) * 100);
        const captured = (payments?.items || []).find(
          (p: any) =>
            (p.status === 'captured' || p.status === 'authorized') &&
            (Number(p.amount) || 0) + 100 >= expectedPaise
        );
        if (captured?.id) {
          await query(
            `UPDATE public.camp_journey_prasadam_orders
             SET payment_status = 'completed',
                 razorpay_payment_id = $2,
                 updated_at = NOW()
             WHERE id = $1`,
            [row.id, captured.id]
          );
        }
      } catch {
        // ignore single order lookup failure
      }
    }
  } catch {
    // ignore reconciliation errors
  }
}

export async function getJourneyPrasadamOrdersAction(campId: string) {
  try {
    await ensureJourneyPrasadamSchema();
    const { isSuperAdmin, campAllocations } = await getCallerRolesAndAllocations();

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(
        (a) =>
          String(a.camp_id) === String(campId) &&
          ['journey_prasadam', 'payment_approvals', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Journey Prasadam or Finance permission required.' };
      }
    }

    await reconcilePendingJourneyPrasadamOrders({ campId });

    const res = await query(
      `SELECT o.*,
              COALESCE(NULLIF(o.temple_name, ''), u.current_temple, u.parent_temple, u.hierarchy->>'currentTemple', u.hierarchy->>'parentTemple', '') AS resolved_temple_name,
              COALESCE(NULLIF(o.center_name, ''), u.current_center, u.center, u.hierarchy->>'currentCenter', u.hierarchy->>'center', '') AS resolved_center_name
       FROM public.camp_journey_prasadam_orders o
       LEFT JOIN public.users u ON u.id = o.user_id
       WHERE o.camp_id = $1 AND o.payment_status = 'completed'
       ORDER BY o.created_at DESC`,
      [campId]
    );

    const orders: JourneyPrasadamOrder[] = res.rows.map((r: any) => ({
      ...r,
      temple_name: r.resolved_temple_name || r.temple_name || '',
      center_name: r.resolved_center_name || r.center_name || '',
      items: Array.isArray(r.items) ? r.items : [],
      custom_field_values: r.custom_field_values || {},
      base_amount: Number(r.base_amount || 0),
      surcharge_percent: Number(r.surcharge_percent || 0),
      surcharge_amount: Number(r.surcharge_amount || 0),
      total_paid: Number(r.total_paid || 0),
      total_meal_count: Number(r.total_meal_count || 0),
      is_collected: Boolean(r.is_collected),
    }));

    return { success: true, orders };
  } catch (err: any) {
    console.error('getJourneyPrasadamOrdersAction error:', err);
    return { success: false, error: err.message || 'Failed to load Journey Prasadam orders' };
  }
}

export async function toggleJourneyPrasadamCollectedAction(orderId: string, isCollected: boolean) {
  try {
    await ensureJourneyPrasadamSchema();
    const { user, isSuperAdmin, campAllocations } = await getCallerRolesAndAllocations();

    const orderRes = await query(
      'SELECT id, camp_id FROM public.camp_journey_prasadam_orders WHERE id = $1',
      [orderId]
    );
    if (orderRes.rows.length === 0) {
      return { success: false, error: 'Journey Prasadam order not found' };
    }
    const campId = orderRes.rows[0].camp_id;

    if (!isSuperAdmin) {
      const hasPerm = campAllocations.some(
        (a) => String(a.camp_id) === String(campId) && ['journey_prasadam', 'both'].includes(a.permission_type)
      );
      if (!hasPerm) {
        return { success: false, error: 'Forbidden: Journey Prasadam Incharge permission required.' };
      }
    }

    const updated = await query(
      `UPDATE public.camp_journey_prasadam_orders
       SET is_collected = $2,
           collected_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
           collected_by = CASE WHEN $2 THEN $3::uuid ELSE NULL END,
           collected_by_name = CASE WHEN $2 THEN $4 ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING is_collected, collected_at, collected_by_name`,
      [orderId, isCollected, user.id, user.name]
    );

    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    return { success: true, row: updated.rows[0] };
  } catch (err: any) {
    console.error('toggleJourneyPrasadamCollectedAction error:', err);
    return { success: false, error: err.message || 'Failed to update collection status' };
  }
}

export async function deleteJourneyPrasadamOrderAction(orderId: string) {
  try {
    await ensureJourneyPrasadamSchema();
    const { isSuperAdmin } = await getCallerRolesAndAllocations();

    if (!isSuperAdmin) {
      return { success: false, error: 'Forbidden: Only Super Admin can delete Journey Prasadam requests.' };
    }

    const delRes = await query(
      'DELETE FROM public.camp_journey_prasadam_orders WHERE id = $1 RETURNING id, camp_id',
      [orderId]
    );

    if (delRes.rows.length === 0) {
      return { success: false, error: 'Journey Prasadam order not found.' };
    }

    const campId = delRes.rows[0].camp_id;
    revalidatePath(`/dashboard/admin/camps/${campId}/registrations`);
    revalidatePath('/dashboard/camp');

    return { success: true };
  } catch (err: any) {
    console.error('deleteJourneyPrasadamOrderAction error:', err);
    return { success: false, error: err.message || 'Failed to delete Journey Prasadam order' };
  }
}

export async function getUserJourneyPrasadamOrdersAction(campId?: string) {
  try {
    await ensureJourneyPrasadamSchema();
    const user = await getAuthUserFromCookies();
    if (!user?.id) {
      return { success: false, error: 'Authentication required', orders: [] as JourneyPrasadamOrder[] };
    }

    await reconcilePendingJourneyPrasadamOrders({ userId: user.id });

    const res = campId
      ? await query(
          `SELECT o.*, c.title AS camp_title
           FROM public.camp_journey_prasadam_orders o
           JOIN public.camps c ON c.id = o.camp_id
           WHERE o.user_id = $1 AND o.camp_id = $2 AND o.payment_status = 'completed'
           ORDER BY o.created_at DESC`,
          [user.id, campId]
        )
      : await query(
          `SELECT o.*, c.title AS camp_title
           FROM public.camp_journey_prasadam_orders o
           JOIN public.camps c ON c.id = o.camp_id
           WHERE o.user_id = $1 AND o.payment_status = 'completed'
           ORDER BY o.created_at DESC`,
          [user.id]
        );

    const orders = res.rows.map((r: any) => ({
      ...r,
      items: Array.isArray(r.items) ? r.items : [],
      custom_field_values: r.custom_field_values || {},
      base_amount: Number(r.base_amount || 0),
      surcharge_percent: Number(r.surcharge_percent || 0),
      surcharge_amount: Number(r.surcharge_amount || 0),
      total_paid: Number(r.total_paid || 0),
      total_meal_count: Number(r.total_meal_count || 0),
      is_collected: Boolean(r.is_collected),
    }));

    return { success: true, orders };
  } catch (err: any) {
    console.error('getUserJourneyPrasadamOrdersAction error:', err);
    return { success: false, error: err.message, orders: [] as JourneyPrasadamOrder[] };
  }
}
