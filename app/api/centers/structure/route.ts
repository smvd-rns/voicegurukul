import { NextResponse } from 'next/server';
import {  createClient  } from '@/lib/supabase/server-db';
import { getAuthUserFromRequest } from '@/lib/supabase/admin';

// Roles that support multiple holders
const MULTI_USER_ROLES = [23, 25, 26, 31, 32, 33]; // 23 = Preaching Coordinator, 25 = Mentor, 26 = Frontliner, 31-33 = Grihstha, Easy, Prerna

export async function POST(request: Request) {
    try {

        // 1. Authenticate Requester
        const requesterUser = await getAuthUserFromRequest(request);
        if (!requesterUser) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const supabase = createClient();

        // 2. Fetch Requester Profile & Permissions
        const { data: requesterProfile, error: profileError } = await supabase
            .from('users')
            .select('role, hierarchy, current_center')
            .eq('id', requesterUser.id)
            .single();

        if (profileError || !requesterProfile) {
            return NextResponse.json({ error: 'Profile not found' }, { status: 403 });
        }

        const requesterRoles = Array.isArray(requesterProfile.role) ? requesterProfile.role : [requesterProfile.role];
        // Allow Roles: 8 (Super Admin), 11 (MD), 12 (Director), 13 (Central VOICE Manager), 14 (PA), 15 (PM), 16 (AM), 21 (Youth Preacher)
        const isAuthorized = requesterRoles.some((r: any) => [8, 11, 12, 13, 14, 15, 16, 21].includes(Number(r)));

        if (!isAuthorized) {
            return NextResponse.json({ error: 'Forbidden: Insufficient permissions' }, { status: 403 });
        }

        // 3. Parse Request
        const body = await request.json();
        // userIds: string[] is used for multi-user roles (25, 26)
        // userId: string is used for single-user roles
        const { centerId, roleValue, userId, userIds } = body;

        // 4. Verify Scope
        const isSuperAdmin = requesterRoles.some((r: any) => Number(r) === 8);
        const isTempleLeadership = requesterRoles.some((r: any) => [11, 12, 13, 21].includes(Number(r)));
        if (!isSuperAdmin) {
            const { data: centerData } = await supabase
                .from('centers')
                .select('temple_name, project_manager_id, project_advisor_id, acting_manager_id')
                .eq('id', centerId)
                .single();

            if (!centerData) return NextResponse.json({ error: 'Center not found' }, { status: 404 });

            let managesCenter =
                centerData.project_manager_id === requesterUser.id ||
                centerData.project_advisor_id === requesterUser.id ||
                centerData.acting_manager_id === requesterUser.id;

            if (!managesCenter && isTempleLeadership) {
                const { data: assignedTemples } = await supabase
                    .from('temples')
                    .select('name')
                    .or(`managing_director_id.eq.${requesterUser.id},director_id.eq.${requesterUser.id},central_voice_manager_id.eq.${requesterUser.id},yp_id.eq.${requesterUser.id}`);

                const allowedTempleSet = new Set(
                    ((assignedTemples || []) as any[]).map(t => (t.name || '').trim().toLowerCase()).filter(Boolean)
                );
                const profileTemple = (requesterProfile as any)?.hierarchy?.currentTemple?.name || (requesterProfile as any)?.hierarchy?.currentTemple || '';
                if (typeof profileTemple === 'string' && profileTemple.trim()) {
                    allowedTempleSet.add(profileTemple.trim().toLowerCase());
                }
                const centerTemple = (centerData.temple_name || '').trim().toLowerCase();
                if (centerTemple && allowedTempleSet.has(centerTemple)) {
                    managesCenter = true;
                }
            }

            if (!managesCenter) {
                return NextResponse.json({ error: 'You do not manage this center.' }, { status: 403 });
            }
        }

        // 5. Map Role to Column
        const roleToColumnMap: Record<number, string> = {
            17: 'oc_id',
            20: 'care_giver_id',
            21: 'youth_preacher_id',
            22: 'internal_manager_id',
            23: 'preaching_coordinator_id',
            24: 'morning_program_in_charge_id',
            25: 'mentor_id',
            26: 'frontliner_id',
            27: 'accountant_id',
            28: 'kitchen_head_id',
            29: 'study_in_charge_id',
            30: 'event_admin_id',
            31: 'grihstha_counselor_id',
            32: 'easy_incharge_id',
            33: 'prerna_incharge_id'
        };

        const targetCol = roleToColumnMap[Number(roleValue)];
        if (!targetCol) {
            return NextResponse.json({ error: 'Invalid role for structure assignment' }, { status: 400 });
        }

        const roleNum = Number(roleValue);
        const isMultiUser = MULTI_USER_ROLES.includes(roleNum);

        // =========================================================
        // MULTI-USER PATH (Mentor / Frontliner)
        // =========================================================
        if (isMultiUser) {
            // userIds is the complete new list of assigned userIds
            const newUserIds: string[] = Array.isArray(userIds) ? userIds : [];

            // A. Fetch current center data
            const { data: centerInfo } = await supabase
                .from('centers')
                .select('id, name, mentor_ids, mentor_names, frontliner_ids, frontliner_names, preaching_coordinator_ids, preaching_coordinator_names, grihstha_counselor_ids, grihstha_counselor_names, easy_incharge_ids, easy_incharge_names, prerna_incharge_ids, prerna_incharge_names')
                .eq('id', centerId)
                .single() as { data: any, error: any };

            const idsCol = targetCol.replace('_id', '_ids'); // mentor_ids / frontliner_ids
            const namesCol = targetCol.replace('_id', '_names'); // mentor_names / frontliner_names

            // jsonb columns may be returned as a string or already-parsed array depending on pg driver
            const rawIds = centerInfo?.[idsCol];
            const currentIds: string[] = Array.isArray(rawIds)
                ? rawIds
                : (typeof rawIds === 'string' ? JSON.parse(rawIds || '[]') : []);

            // B. Users to ADD (in new list but not in current)
            const toAdd = newUserIds.filter(id => !currentIds.includes(id));

            // C. Users to REMOVE: anyone in currentIds OR any user in this center holding roleNum who is NOT in newUserIds
            const centerName = (centerInfo?.name || '').trim();
            const { data: centerUsersWithRole } = centerName
                ? await supabase
                    .from('users')
                    .select('id, role')
                    .ilike('current_center', centerName)
                : { data: [] as any[] };

            const dbHolderIds = (centerUsersWithRole || [])
                .filter((u: any) => {
                    const rArr = Array.isArray(u.role) ? u.role : [u.role];
                    return rArr.some((r: any) => Number(r) === roleNum);
                })
                .map((u: any) => u.id);

            const toRemove = Array.from(new Set([...currentIds, ...dbHolderIds])).filter(id => !newUserIds.includes(id));

            // D. Remove role from revoked users
            for (const uid of toRemove) {
                const { data: oldUser } = await supabase.from('users').select('role').eq('id', uid).single();
                if (oldUser) {
                    let oldRoles = Array.isArray(oldUser.role) ? oldUser.role : [oldUser.role];
                    const filtered = oldRoles.map((r: any) => Number(r)).filter((r: number) => r !== roleNum);
                    if (filtered.length === 0) filtered.push(1);
                    await supabase.from('users').update({ role: filtered, updated_at: new Date().toISOString() }).eq('id', uid);
                }
            }

            // E. Add role to new users
            const newUserNames: string[] = [];
            for (const uid of newUserIds) {
                const { data: newUser } = await supabase.from('users').select('role, name').eq('id', uid).single();
                if (newUser) {
                    newUserNames.push(newUser.name);
                    if (toAdd.includes(uid)) {
                        let newRoles = Array.isArray(newUser.role) ? newUser.role : [newUser.role];
                        const newRolesNum = newRoles.map((r: any) => Number(r));
                        if (!newRolesNum.includes(roleNum)) {
                            newRolesNum.push(roleNum);
                            await supabase.from('users').update({ role: newRolesNum, updated_at: new Date().toISOString() }).eq('id', uid);
                        }
                    }
                }
            }

            // F. Update center table with arrays
            // Note: _ids and _names columns are jsonb in the DB — must pass JSON strings, not native arrays
            const updates: any = {};
            updates[idsCol] = JSON.stringify(newUserIds.length > 0 ? newUserIds : []);
            updates[namesCol] = JSON.stringify(newUserNames.length > 0 ? newUserNames : []);
            // Also keep the legacy single-id column pointing at first user (backwards compat)
            updates[targetCol] = newUserIds[0] || null;
            updates[targetCol.replace('_id', '_name')] = newUserNames[0] || null;

            const { error: centerUpdateError } = await supabase.from('centers').update(updates).eq('id', centerId);
            if (centerUpdateError) throw new Error(`Failed to update center: ${centerUpdateError.message}`);

            return NextResponse.json({
                success: true,
                message: 'Multi-user structure updated successfully',
                updated: { role: roleValue, userIds: newUserIds, userNames: newUserNames }
            });
        }

        // =========================================================
        // SINGLE-USER PATH (all other roles)
        // =========================================================
        const targetNameCol = targetCol.replace('_id', '_name');

        const { data: centerInfo } = await supabase.from('centers')
            .select(`id, name, ${targetCol}`)
            .eq('id', centerId)
            .single() as { data: any, error: any };

        const currentHolderId = centerInfo?.[targetCol];

        console.log(`API: Structure Update - Role ${roleValue} at Center ${centerId}. Current: ${currentHolderId}, New: ${userId}`);

        // B. Remove role from previous holder
        if (currentHolderId && currentHolderId !== userId) {
            const { data: oldUser } = await supabase.from('users').select('role').eq('id', currentHolderId).single();
            if (oldUser) {
                let oldRoles = oldUser.role || [];
                if (!Array.isArray(oldRoles)) oldRoles = [oldRoles];
                const oldRolesNum = oldRoles.map((r: any) => Number(r));
                const newOldRoles = oldRolesNum.filter((r: number) => r !== Number(roleValue));
                if (newOldRoles.length !== oldRolesNum.length) {
                    await supabase.from('users').update({ role: newOldRoles, updated_at: new Date().toISOString() }).eq('id', currentHolderId);
                }
            }
        }

        // C. Assign new user
        let newUserName = null;
        if (userId) {
            const { data: newUser } = await supabase.from('users').select('role, name').eq('id', userId).single();
            if (!newUser) return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
            newUserName = newUser.name;
            let newRoles = newUser.role || [];
            if (!Array.isArray(newRoles)) newRoles = [newRoles];
            const newRolesNum = newRoles.map((r: any) => Number(r));
            if (!newRolesNum.includes(Number(roleValue))) {
                newRolesNum.push(Number(roleValue));
                await supabase.from('users').update({ role: newRolesNum, updated_at: new Date().toISOString() }).eq('id', userId);
            }
        }

        // D. Update center table
        const updates: any = {};
        updates[targetCol] = userId || null;
        updates[targetNameCol] = newUserName || null;

        const { error: centerUpdateError } = await supabase.from('centers').update(updates).eq('id', centerId);
        if (centerUpdateError) throw new Error(`Failed to update center: ${centerUpdateError.message}`);

        return NextResponse.json({
            success: true,
            message: 'Structure updated successfully',
            updated: { role: roleValue, userId, userName: newUserName }
        });

    } catch (error: any) {
        console.error('Error in center structure update:', error);
        return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
    }
}
