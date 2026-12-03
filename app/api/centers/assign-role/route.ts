import { NextResponse } from 'next/server';
import {  createClient  } from '@/lib/supabase/server-db';
import { getAuthUserFromRequest } from '@/lib/supabase/admin';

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
            .select('role, hierarchy')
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

        const isSuperAdmin = requesterRoles.some((r: any) => Number(r) === 8);
        const isTempleLeadership = requesterRoles.some((r: any) => [11, 12, 13, 21].includes(Number(r)));

        // 3. Parse Request
        const body = await request.json();
        const { userId, roles } = body; // Changed from roleId to roles (array)

        if (!userId || !Array.isArray(roles)) {
            console.error('API Error: Invalid payload', { userId, roles, type: typeof roles });
            return NextResponse.json({
                error: `Missing userId (${userId}) or invalid roles array (${JSON.stringify(roles)})`
            }, { status: 400 });
        }

        // 4. Validate Target Roles
        // PMs can assign/revoke center operational roles (excluding Grihstha Counselor 31)
        const MANAGEABLE_ROLES = [1, 17, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 32, 33];
        const MULTI_USER_ROLES = [23, 25, 26, 32, 33]; // Preaching Coordinator, Mentor, Frontliner, Easy Incharge, Prerna Incharge

        // Ensure all requested roles are within the manageable set
        const invalidRoles = roles.filter(r => !MANAGEABLE_ROLES.includes(Number(r)));
        if (invalidRoles.length > 0) {
            return NextResponse.json({ error: `Invalid role assignment. Allowed roles: ${MANAGEABLE_ROLES.join(', ')}` }, { status: 400 });
        }

        // 5. Verify Scope (Center Match)
        if (!isSuperAdmin) {
            // Fetch validation data: Requester's Centers and Target's Center
            const [requesterCentersResult, targetUserResult] = await Promise.all([
                supabase
                    .from('centers')
                    .select('name')
                    .or(`project_manager_id.eq.${requesterUser.id},project_advisor_id.eq.${requesterUser.id},acting_manager_id.eq.${requesterUser.id}`),
                supabase
                    .from('users')
                    .select('hierarchy, current_center')
                    .eq('id', userId)
                    .single()
            ]);

            const managedCenters = ((requesterCentersResult.data || []) as any[]).map((c: any) => c.name?.trim().toLowerCase());
            const targetUser = targetUserResult.data;

            if (!targetUser) {
                return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
            }

            const tH = targetUser.hierarchy || {};
            const targetCenterName = targetUser.current_center || tH.currentCenter?.name || (typeof tH.currentCenter === 'string' ? tH.currentCenter : null);
            const normalizedTargetCenter = (targetCenterName || '').trim().toLowerCase();

            // Check if ANY of the requester's managed centers match the target's center
            let isManaged = managedCenters.includes(normalizedTargetCenter);

            if (!isManaged && isTempleLeadership) {
                const { data: assignedTemples } = await supabase
                    .from('temples')
                    .select('name')
                    .or(`managing_director_id.eq.${requesterUser.id},director_id.eq.${requesterUser.id},central_voice_manager_id.eq.${requesterUser.id},yp_id.eq.${requesterUser.id}`);
                const templeNames = ((assignedTemples || []) as any[]).map(t => t.name?.trim()).filter(Boolean);
                const profileTemple = (requesterProfile as any)?.hierarchy?.currentTemple?.name || (requesterProfile as any)?.hierarchy?.currentTemple || '';
                if (typeof profileTemple === 'string' && profileTemple.trim() && !templeNames.includes(profileTemple.trim())) {
                    templeNames.push(profileTemple.trim());
                }
                if (templeNames.length > 0 && normalizedTargetCenter) {
                    const { data: templeCenters } = await supabase
                        .from('centers')
                        .select('name')
                        .in('temple_name', templeNames);
                    const templeCenterNames = ((templeCenters || []) as any[]).map(c => c.name?.trim().toLowerCase());
                    isManaged = templeCenterNames.includes(normalizedTargetCenter);
                }
            }

            console.log('API: Scope Check:', {
                requesterId: requesterUser.id,
                managedCenters,
                targetCenter: normalizedTargetCenter,
                isManaged
            });

            const isAuthorized = isManaged;

            if (!isAuthorized) {
                console.error('API: Authorization Failed. User does not manage target center.');
                return NextResponse.json({ error: 'You do not manage the center this user belongs to.' }, { status: 403 });
            }
        }

        // 6. Perform Update
        const { data: currentTarget, error: fetchError } = await supabase
            .from('users')
            .select('role')
            .eq('id', userId)
            .single();

        if (fetchError) throw fetchError;

        let currentRoles = currentTarget.role || [];
        if (!Array.isArray(currentRoles)) currentRoles = [currentRoles];
        const currentRolesNumbers = currentRoles.map((r: any) => Number(r));

        // Filter out existing manageable roles from the user's current roles
        // We will replace them with the new 'roles' array
        const preservedRoles = currentRolesNumbers.filter((r: number) => !MANAGEABLE_ROLES.includes(r));

        // Combine preserved roles with new manageable roles
        const newRolesSet = new Set([...preservedRoles, ...roles.map((r: any) => Number(r))]);
        const updatedRoles = Array.from(newRolesSet);

        const { error: updateError } = await supabase
            .from('users')
            .update({ role: updatedRoles, updated_at: new Date().toISOString() })
            .eq('id', userId);

        if (updateError) {
            throw new Error('Failed to update roles in database');
        }

        // 7. Sync with Centers Table
        // We need to update the centers table to reflect these role changes (e.g. set internal_manager_id)
        // Re-fetch target user to get center info (needed for both Super Admin and PMs)
        const { data: syncTargetUser } = await supabase
            .from('users')
            .select('hierarchy, current_center')
            .eq('id', userId)
            .single();

        // Logic to find center ID
        // If Super Admin, we rely on targetUser's center. 
        // If PM, we've already validated they manage this center, so targetUser's center is correct.
        const targetCenterName = (syncTargetUser?.current_center || syncTargetUser?.hierarchy?.currentCenter?.name || syncTargetUser?.hierarchy?.currentCenter || '').trim();

        const oldManageableRoles = currentRolesNumbers.filter((r: number) => MANAGEABLE_ROLES.includes(r));
        const newManageableRoles = roles.map((r: any) => Number(r)).filter((r: number) => MANAGEABLE_ROLES.includes(r));

        const addedRoles = newManageableRoles.filter((r: number) => !oldManageableRoles.includes(r));
        const removedRoles = oldManageableRoles.filter((r: number) => !newManageableRoles.includes(r));

        console.log('API: Target Center Name:', targetCenterName);
        console.log('API: Added Roles:', addedRoles, 'Removed Roles:', removedRoles);

        if (targetCenterName) {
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
                32: 'easy_incharge_id',
                33: 'prerna_incharge_id'
            };

            const { data: syncTargetUser } = await supabase
                .from('users')
                .select('hierarchy, current_center, name')
                .eq('id', userId)
                .single();

            // Fetch center ID and existing multi-user arrays
            const { data: centerData, error: centerError } = await supabase
                .from('centers')
                .select('*')
                .ilike('name', (syncTargetUser?.current_center || syncTargetUser?.hierarchy?.currentCenter?.name || syncTargetUser?.hierarchy?.currentCenter || '').trim())
                .single() as { data: any; error: any };

            if (centerData && !centerError) {
                const centerId = centerData.id;
                const updates: any = {};

                const parseIds = (raw: any): string[] => {
                    if (Array.isArray(raw)) return raw;
                    if (typeof raw === 'string') {
                        try { return JSON.parse(raw || '[]'); } catch { return []; }
                    }
                    return [];
                };

                // Handle Removed Roles
                for (const role of removedRoles) {
                    const col = roleToColumnMap[role];
                    if (!col) continue;
                    const nameCol = col.replace('_id', '_name');

                    if (MULTI_USER_ROLES.includes(role)) {
                        const idsCol = col.replace('_id', '_ids');
                        const namesCol = col.replace('_id', '_names');
                        const currentIds = parseIds(centerData[idsCol]);
                        const currentNames = parseIds(centerData[namesCol]);
                        const idx = currentIds.indexOf(userId);
                        if (idx !== -1) {
                            const nextIds = currentIds.filter((id) => id !== userId);
                            const nextNames = currentNames.filter((_, i) => i !== idx);
                            updates[idsCol] = nextIds;
                            updates[namesCol] = nextNames;
                            centerData[idsCol] = nextIds;
                            centerData[namesCol] = nextNames;
                            if (centerData[col] === userId) {
                                updates[col] = nextIds[0] || null;
                                updates[nameCol] = nextNames[0] || null;
                            }
                        }
                    } else {
                        // Single-user role: only nullify if THIS user is currently the one assigned
                        await supabase
                            .from('centers')
                            .update({ [col]: null, [nameCol]: null })
                            .eq('id', centerId)
                            .eq(col, userId);
                    }
                }

                // Handle Added Roles
                for (const role of addedRoles) {
                    const col = roleToColumnMap[role];
                    if (!col) continue;
                    const nameCol = col.replace('_id', '_name');

                    if (MULTI_USER_ROLES.includes(role)) {
                        // Multi-user role: append to _ids/_names WITHOUT revoking from existing holders
                        const idsCol = col.replace('_id', '_ids');
                        const namesCol = col.replace('_id', '_names');
                        const currentIds = parseIds(centerData[idsCol]);
                        const currentNames = parseIds(centerData[namesCol]);
                        if (!currentIds.includes(userId)) {
                            const nextIds = [...currentIds, userId];
                            const nextNames = [...currentNames, syncTargetUser?.name || ''];
                            updates[idsCol] = nextIds;
                            updates[namesCol] = nextNames;
                            centerData[idsCol] = nextIds;
                            centerData[namesCol] = nextNames;
                        }
                        if (!centerData[col]) {
                            updates[col] = userId;
                            updates[nameCol] = syncTargetUser?.name || '';
                        }
                    } else {
                        // Single-user role: revoke from old holder if someone else held it
                        const oldUserId = centerData[col] || null;

                        if (oldUserId && oldUserId !== userId) {
                            const { data: oldUser } = await supabase.from('users').select('role').eq('id', oldUserId).single();
                            if (oldUser) {
                                let oldUserRoles = oldUser.role || [];
                                if (!Array.isArray(oldUserRoles)) oldUserRoles = [oldUserRoles];
                                const oldUserRolesNum = oldUserRoles.map((r: any) => Number(r));
                                const filteredRoles = oldUserRolesNum.filter((r: number) => r !== role);

                                await supabase
                                    .from('users')
                                    .update({ role: filteredRoles, updated_at: new Date().toISOString() })
                                    .eq('id', oldUserId);
                            }
                        }

                        updates[col] = userId;
                        updates[nameCol] = syncTargetUser?.name || '';
                    }
                }

                if (Object.keys(updates).length > 0) {
                    console.log('API: Updating center', centerId, 'with updates:', updates);
                    const { error: updateError } = await supabase
                        .from('centers')
                        .update(updates)
                        .eq('id', centerId);

                    if (updateError) console.error('API: Center update failed:', updateError);
                } else {
                    console.log('API: No center updates required.');
                }
            } else {
                console.log('API: Center not found for name:', targetCenterName);
            }
        } else {
            console.log('API: No target center name found for user:', userId);
        }

        return NextResponse.json({ success: true, message: 'Roles updated successfully' });

    } catch (error: any) {
        console.error('Error in center role assignment:', error);
        return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 });
    }
}
